"""Genuine browser inference test against actual pinned public model bytes.
Start the real Rare server (npm run build && PORT=4179 npm start).
If RARE_MODEL_FIXTURE_DIR is set, fulfil ONLY the pinned model file downloads
with byte-identical, previously downloaded public files; never mock the model,
worker, runtime, inference result, UI or chat endpoint.
"""
import os
from pathlib import Path
from urllib.parse import urlparse,unquote
from playwright.sync_api import sync_playwright
BASE=os.environ.get("RARE_PREVIEW_URL","http://127.0.0.1:4179")
REVISION="12fd25f77366fa6b3b4b768ec3050bf629380bac"
fixture=os.environ.get("RARE_MODEL_FIXTURE_DIR")
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.environ.get("RARE_CHROMIUM_PATH","/tmp/chromium"),args=["--no-sandbox","--disable-dev-shm-usage","--single-process","--no-zygote"])
    context=browser.new_context(viewport={"width":390,"height":850})
    seen=[]; errors=[]
    if fixture:
        allow={"config.json","tokenizer.json","tokenizer_config.json","generation_config.json","onnx/model_quantized.onnx"}
        def model_route(route):
            path=unquote(urlparse(route.request.url).path)
            prefix="/HuggingFaceTB/SmolLM2-135M-Instruct/resolve/"+REVISION+"/"
            if not path.startswith(prefix): route.abort();return
            suffix=path[len(prefix):]
            if suffix not in allow: route.fulfill(status=404);return
            seen.append(suffix)
            path=Path(fixture)/suffix
            route.fulfill(path=path,headers={"Access-Control-Allow-Origin":"*","Content-Length":str(path.stat().st_size),"Content-Type":"application/octet-stream"})
        context.route("https://huggingface.co/**",model_route)
    page=context.new_page()
    page.on("console",lambda msg: print("browser:",msg.text[:400]) if msg.type in ("warning","error") else None)
    page.on("pageerror",lambda e:errors.append(str(e)))
    server_posts=[]
    context.on("request",lambda req:server_posts.append(req.url) if req.method=="POST" and "/api/chat" in req.url else None)
    page.goto(BASE)
    page.get_by_text("AI not configured",exact=True).wait_for()
    # No model downloads or key before explicit consent.
    assert not seen
    page.locator("#prompt").fill("What is the opposite of hot? Answer in one word.")
    page.locator("#local-welcome").click()
    assert page.locator("#local-dialog").is_visible()
    assert not seen
    page.get_by_role("button",name="Download & enable local AI").click()
    try:
        page.get_by_text("Local AI ready",exact=True).wait_for(timeout=240000)
    except:
        print("local model dialog:",page.locator("#local-dialog").inner_text())
        print("downloaded:",seen)
        raise
    page.get_by_role("button",name="Send").click()
    answer=page.locator(".message.assistant .message-text")
    answer.wait_for(timeout=120000)
    first=answer.inner_text().strip()
    print("Actual browser model answer:",first[:300],flush=True)
    assert first
    assert not server_posts,server_posts
    page.set_viewport_size({"width":1440,"height":850})
    page.locator("#prompt").fill("Name one fruit that is yellow.")
    page.get_by_role("button",name="Send").click()
    answer.nth(1).wait_for(timeout=120000)
    second=answer.nth(1).inner_text().strip()
    print("Second actual browser model answer:",second[:300],flush=True)
    assert second and not server_posts
    for width in [320,390,768,1024,1440]:
        page.set_viewport_size({"width":width,"height":850})
        assert page.locator("body").evaluate("b=>b.scrollWidth<=innerWidth"),width
    # Server mode must not silently receive local history.
    page.locator("#mode-toggle").click()
    if page.locator("#open-nav").is_visible():page.locator("#open-nav").click()
    page.get_by_role("button",name="What is the opposite of hot? Answer in one word.",exact=True).click()
    page.locator("#prompt").fill("Follow-up that must not be sent to the server")
    page.get_by_role("button",name="Send").click()
    assert "history will not be sent across modes" in page.locator("#composer-alert").inner_text()
    assert not server_posts
    assert not errors,errors
    if fixture: assert "onnx/model_quantized.onnx" in seen,seen
    print("Genuine no-key browser model result, two turns, responsive layout, isolated history and no server chat posts verified.",flush=True)
    browser.close()
