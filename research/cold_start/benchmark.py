#!/usr/bin/env python3
"""Controlled browser-path replay of Rare AI's released frontend. No live network requests."""
import argparse
import asyncio
import csv
import hashlib
import json
import os
import platform
import random
import statistics
import subprocess
import time
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urlsplit

from playwright.async_api import Error, async_playwright

BASE = Path(__file__).resolve().parents[2]
ORIGIN = "https://rare-ui.example.invalid"
API = "https://rare-api.example.invalid"
DRAFT = "Synthetic benchmark prompt -- no user data."
REPLY = "Fixture answer -- no model involved."
CODE = "fixture-access-code"
PROFILES = {"warm": 0.0, "gateway_502": 1.4, "connection_timeout": 2.4}
ASSETS = {"/":("index.html","text/html; charset=utf-8"),"/app.js":("app.js","application/javascript; charset=utf-8"),"/styles.css":("styles.css","text/css; charset=utf-8"),"/favicon.svg":("favicon.svg","image/svg+xml")}

def released_assets(ref):
    files={}
    for url,(name,mime) in ASSETS.items():
        files[url]=(subprocess.check_output(["git","show",f"{ref}:public/{name}"],cwd=BASE),mime)
    return files

async def trial(browser, ref_assets, profile, arm, pair, cap=15.0):
    context=await browser.new_context(viewport={"width":390,"height":844}, service_workers="block")
    page=await context.new_page()
    ready_at=PROFILES[profile]
    row={"profile":profile,"arm":arm,"pair":pair,"startup_ms":round(ready_at*1000),"document_attempts":0,"status_attempts":0,
         "composer_ms":None,"api_ready_ms":None,"ui_ready_ms":None,"mock_chat_ms":None,"draft_retained":None,
         "draft_before_ready":None,"success":False,"error":""}
    errors=[]
    page.on("pageerror",lambda error: errors.append(str(error)))
    origin=API if arm=="cohosted" else ORIGIN
    t0=time.monotonic()
    def elapsed(): return time.monotonic()-t0
    def ms(): return round(elapsed()*1000)
    async def route_request(route):
        url=urlsplit(route.request.url)
        host=url.scheme+"://"+url.netloc
        if host not in (ORIGIN,API):
            await route.abort("blockedbyclient")
            return
        headers={"Cache-Control":"no-store","Access-Control-Allow-Origin":origin,
                 "Access-Control-Allow-Methods":"GET, POST, OPTIONS",
                 "Access-Control-Allow-Headers":"Content-Type, X-Rare-Access-Code"}
        if route.request.method=="OPTIONS":
            await route.fulfill(status=204,headers=headers)
            return
        if url.path=="/" and route.request.is_navigation_request():
            row["document_attempts"]+=1
        if url.path=="/api/status":
            row["status_attempts"]+=1
        # Gateway faults apply to every request that reaches the backend origin.
        # A pre-ready timeout aborts the request after 500ms; this is a mock
        # connection failure, not measurement of Rare's own 45s fetch timeout.
        if host==API and elapsed()<ready_at:
            if profile=="gateway_502":
                await route.fulfill(status=502,body="Injected gateway failure",headers=headers)
            else:
                await asyncio.sleep(.5)
                await route.abort("timedout")
            return
        if url.path=="/api/status":
            await asyncio.sleep(.08)
            if row["api_ready_ms"] is None:
                row["api_ready_ms"]=ms()
            await route.fulfill(status=200,json={"configured":True,"model":"fixture-model","accessCodeRequired":True},headers=headers)
            return
        if url.path=="/api/chat":
            payload=route.request.post_data_json
            valid=payload=={"messages":[{"role":"user","content":DRAFT}]} and route.request.headers.get("x-rare-access-code")==CODE
            await asyncio.sleep(.12)
            await route.fulfill(status=200 if valid else 400,json={"reply":REPLY} if valid else {"error":"Invalid fixture payload"},headers=headers)
            return
        if url.path in ref_assets:
            body,mime=ref_assets[url.path]
            if url.path=="/" and arm=="split":
                body=body.replace(b"</head>", f'<meta name="rare-api-base" content="{API}">\n</head>'.encode())
            await route.fulfill(status=200,body=body,content_type=mime,headers=headers)
            return
        await route.fulfill(status=404,headers=headers)
    await page.route("**/*",route_request)
    try:
        # Same deterministic navigation-retry schedule for both arms: if the
        # gateway cannot serve the document, retry until cap.
        while elapsed()<cap:
            try:
                response=await page.goto(origin+"/",wait_until="domcontentloaded",timeout=3000)
                if response and response.status==200:
                    break
            except Error:
                pass
            await asyncio.sleep(.35)
        else:
            raise RuntimeError("Navigation cap exceeded")
        await page.locator("#prompt").fill(DRAFT,timeout=2000)
        if await page.locator("#prompt").input_value()!=DRAFT or await page.get_by_role("button",name="Send").is_disabled():
            raise AssertionError("Composer cannot accept input")
        row["composer_ms"]=ms()
        row["draft_before_ready"]=row["api_ready_ms"] is None
        # Both arms use the same released provider check/retry implementation.
        # If its two automatic attempts fail, wait for the retryable UI state
        # and click Send to explicitly recheck without dropping the draft.
        while elapsed()<cap:
            label=await page.locator("#status-label").inner_text(timeout=1000)
            if label=="Access code required":
                break
            if label=="Backend waking up":
                await page.get_by_role("button",name="Send").click(timeout=1000)
            await page.wait_for_timeout(40)
        else:
            raise RuntimeError("Status cap exceeded")
        row["ui_ready_ms"]=ms()
        row["draft_retained"]=await page.locator("#prompt").input_value()==DRAFT
        if not row["draft_retained"]:
            raise AssertionError("Draft disappeared before status recovery")
        await page.get_by_role("button",name="Access code required").click(timeout=1000)
        await page.get_by_label("Workspace access code",exact=True).fill(CODE,timeout=1000)
        await page.get_by_role("button",name="Save access code").click(timeout=1000)
        await page.get_by_role("button",name="Send").click(timeout=1000)
        await page.get_by_text(REPLY,exact=True).wait_for(timeout=3000)
        row["mock_chat_ms"]=ms()
        assert not errors,errors
        row["success"]=True
    except Exception as error:
        row["error"]=repr(error)
    finally:
        await context.close()
    return row

def summarize(rows):
    results=[]
    for profile in PROFILES:
        for arm in ("cohosted","split"):
            group=[r for r in rows if r["arm"]==arm and r["profile"]==profile]
            entry={"profile":profile,"arm":arm,"trials":len(group),"successful":sum(r["success"] for r in group),
                   "draft_retained":sum(r["draft_retained"] is True for r in group),
                   "draft_before_ready":sum(r["draft_before_ready"] is True for r in group)}
            for key in ("composer_ms","api_ready_ms","ui_ready_ms","mock_chat_ms"):
                measurements=[r[key] for r in group if r[key] is not None]
                entry[key]={"n":len(measurements),"median":statistics.median(measurements),"min":min(measurements),"max":max(measurements)} if measurements else None
            results.append(entry)
    return results

async def main():
    p=argparse.ArgumentParser()
    p.add_argument("--repetitions",type=int,default=5)
    p.add_argument("--ref",default="d81ef4d")
    p.add_argument("--chromium",default=os.environ.get("RARE_CHROMIUM_PATH","/tmp/chromium"))
    p.add_argument("--out",type=Path,default=Path(__file__).with_name("results"))
    p.add_argument("--seed",type=int,default=20261221)
    args=p.parse_args()
    if args.repetitions<1:
        p.error("repetitions must be positive")
    ref=subprocess.check_output(["git","rev-parse",args.ref],cwd=BASE,text=True).strip()
    assets=released_assets(ref)
    rng=random.Random(args.seed)
    pairs=[(profile,i) for profile in PROFILES for i in range(1,args.repetitions+1)]
    rng.shuffle(pairs)
    args.out.mkdir(parents=True,exist_ok=True)
    rows=[]
    async with async_playwright() as p:
        browser=await p.chromium.launch(executable_path=args.chromium,args=["--no-sandbox","--disable-dev-shm-usage"])
        metadata={"run_utc":datetime.now(timezone.utc).isoformat(),"ref":ref,
                  "asset_sha256":{path:hashlib.sha256(raw).hexdigest() for path,(raw,_) in assets.items()},
                  "chromium":browser.version,"platform":platform.platform(),"python":platform.python_version(),
                  "repetitions":args.repetitions,"seed":args.seed,"viewport":[390,844],
                  "mock_profiles_seconds":PROFILES,"network":"all Playwright routes intercepted; no live provider",
                  "document_retry_seconds":.35,"timeout_abort_seconds":.5}
        for profile,i in pairs:
            arms=["cohosted","split"]
            rng.shuffle(arms)
            for arm in arms:
                row=await trial(browser,assets,profile,arm,i)
                rows.append(row)
                print(json.dumps(row),flush=True)
        await browser.close()
    with (args.out/"trials.csv").open("w",newline="") as f:
        w=csv.DictWriter(f,fieldnames=rows[0].keys(),lineterminator="\n");w.writeheader();w.writerows(rows)
    (args.out/"summary.json").write_text(json.dumps({"metadata":metadata,"groups":summarize(rows)},indent=2)+"\n")
    print("Successful",sum(r["success"] for r in rows),"of",len(rows),"trials.",flush=True)
    if not all(r["success"] for r in rows):
        raise SystemExit(1)

if __name__=="__main__":
    asyncio.run(main())
