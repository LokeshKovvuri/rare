"""Verify the CDN build stays usable during a backend outage."""
import os
from playwright.sync_api import sync_playwright

with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.environ.get("RARE_CHROMIUM_PATH", "/tmp/chromium"),args=["--no-sandbox","--disable-dev-shm-usage","--single-process","--no-zygote"])
    page=browser.new_page(viewport={"width":390,"height":844})
    errors=[]
    page.on("pageerror",lambda e:errors.append(str(e)))
    requests=[]
    def respond(route):
        requests.append(route.request.url)
        if len(requests)<=2:
            route.fulfill(status=502,body="gateway unavailable",headers={"Access-Control-Allow-Origin":"*"})
        else:
            route.fulfill(json={"configured":False,"model":None,"accessCodeRequired":False},headers={"Access-Control-Allow-Origin":"*"})
    page.route("https://rare-ai.onrender.com/api/status",respond)
    page.goto(os.environ.get("RARE_STATIC_URL","http://127.0.0.1:4180"))
    page.get_by_role("button",name="Make a plan").click()
    assert page.locator("#prompt").input_value().startswith("Help me")
    page.get_by_text("Backend unavailable",exact=True).wait_for(timeout=15000)
    assert page.locator("body").evaluate("b=>b.scrollWidth<=innerWidth")
    # An explicit user retry rechecks the backend and retains the draft.
    page.get_by_role("button",name="Send").click()
    page.get_by_text("AI not configured",exact=True).wait_for()
    assert page.locator("#prompt").input_value().startswith("Help me")
    assert len(requests)==3
    assert not errors,errors
    print("Static page remained usable across two 502 responses and recovered on explicit retry.")
    browser.close()
