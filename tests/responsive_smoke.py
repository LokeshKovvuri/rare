"""Browser smoke test. Start npm start on PORT 4179 before running."""
import os
from playwright.sync_api import sync_playwright

base = os.environ.get("RARE_PREVIEW_URL", "http://127.0.0.1:4179")
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.environ.get("RARE_CHROMIUM_PATH","/tmp/chromium"),args=["--no-sandbox","--disable-dev-shm-usage","--single-process","--no-zygote"])
    page=browser.new_page(viewport={"width":320,"height":850})
    for width in [320,390,768,1024,1440]:
        page.set_viewport_size({"width":width,"height":850})
        errors=[]
        page.on("pageerror",lambda e:errors.append(str(e)))
        page.goto(base)
        page.get_by_text("AI not configured",exact=True).wait_for()
        assert page.locator("body").evaluate("body=>body.scrollWidth <= innerWidth"),f"Overflow at {width}"
        page.get_by_role("button",name="Make a plan").click()
        assert page.locator("#prompt").input_value().startswith("Help me")
        page.get_by_role("button",name="Send").click()
        assert "not been sent" in page.locator("#composer-alert").inner_text()
        if width<=850:
            page.get_by_role("button",name="Open navigation").click()
            assert page.locator("#sidebar").get_attribute("class").endswith("open")
        page.get_by_role("button",name="Light appearance").click()
        assert page.locator("html").get_attribute("data-theme")=="light"
        page.get_by_role("button",name="Dark appearance").click()
        if width<=850: page.get_by_role("button",name="Close navigation").click()
        page.get_by_role("button",name="AI not configured").click()
        assert page.locator("#access-dialog").is_visible()
        page.get_by_role("button",name="Close access settings").click()
        assert not errors,errors
        screenshot_dir=os.environ.get("RARE_SCREENSHOT_DIR")
        if screenshot_dir:
            os.makedirs(screenshot_dir,exist_ok=True)
            page.reload()
            page.get_by_text("AI not configured",exact=True).wait_for()
            page.screenshot(path=f"{screenshot_dir}/rare-{width}.png")
        print("Responsive and unconfigured flow passed:",width)
    page.set_viewport_size({"width":390,"height":850})
    page.route("**/api/status",lambda route:route.fulfill(json={"configured":True,"model":"test-model","accessCodeRequired":True}))
    requests=[]
    def fake(route):
        requests.append(route.request.post_data_json)
        route.fulfill(json={"reply":"Fixture response. Not a live AI answer."})
    page.route("**/api/access/verify",lambda route:route.fulfill(json={"verified":True}))
    page.route("**/api/chat",fake)
    page.goto(base)
    page.get_by_role("button",name="Access code required").click()
    page.get_by_label("Workspace access code",exact=True).fill("fixture-access-code")
    page.get_by_role("button",name="Verify access code").click()
    page.get_by_text("Access verified",exact=True).wait_for()
    page.locator("#prompt").fill("Hello")
    page.get_by_role("button",name="Send").click()
    page.get_by_text("Fixture response. Not a live AI answer.",exact=True).wait_for()
    assert requests[0]["messages"]==[{"role":"user","content":"Hello"}]
    page.get_by_role("button",name="Open navigation").click()
    page.get_by_role("button",name="New conversation").click()
    page.get_by_role("button",name="Open navigation").click()
    page.get_by_role("button",name="Hello",exact=True).click()
    page.get_by_text("Fixture response. Not a live AI answer.",exact=True).wait_for()
    page.reload()
    page.get_by_role("button",name="Access code required").wait_for()
    page.get_by_role("button",name="Open navigation").click()
    page.get_by_role("button",name="Hello",exact=True).click()
    page.get_by_text("Fixture response. Not a live AI answer.",exact=True).wait_for()
    assert "fixture-access-code" not in page.evaluate("JSON.stringify(localStorage)")
    print("Mock configured flow, local history and access-code privacy passed.")
    browser.close()
