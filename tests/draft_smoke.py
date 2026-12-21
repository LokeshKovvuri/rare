"""Browser regression: tab-local drafts survive reloads, but access codes do not."""
import os
from playwright.sync_api import sync_playwright

base=os.environ.get("RARE_PREVIEW_URL","http://127.0.0.1:4179")
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.environ.get("RARE_CHROMIUM_PATH","/tmp/chromium"),args=["--no-sandbox","--disable-dev-shm-usage"])
    context=browser.new_context(viewport={"width":390,"height":844})
    page=context.new_page()
    errors=[]
    page.on("pageerror",lambda e: errors.append(str(e)))
    status={"ready":False}
    def provider(route):
        if status["ready"]:
            route.fulfill(json={"configured":True,"model":"fixture","accessCodeRequired":True})
        else:
            route.fulfill(status=502,body="Injected gateway error")
    page.route("**/api/status",provider)
    page.goto(base)
    prompt=page.locator("#prompt")
    draft="A draft that stays in this tab."
    prompt.fill(draft)
    page.reload()
    assert prompt.input_value()==draft
    other=context.new_page()
    other.route("**/api/status",provider)
    other.goto(base)
    assert other.locator("#prompt").input_value()==""
    other.close()
    status["ready"]=True
    page.reload()
    page.get_by_role("button",name="Access code required").wait_for()
    assert prompt.input_value()==draft
    page.route("**/api/access/verify",lambda route:route.fulfill(json={"verified":True}))
    def authorize():
        page.get_by_role("button",name="Access code required").click()
        page.get_by_label("Workspace access code",exact=True).fill("fixture-access-code")
        page.get_by_role("button",name="Verify access code").click()
        page.get_by_text("Access verified",exact=True).wait_for()
    authorize()
    state={"failure":True}
    def chat(route):
        if state["failure"]:
            route.fulfill(status=200,json={"reply":""})
        else:
            route.fulfill(json={"reply":"Fixture only -- no actual AI"})
    page.route("**/api/chat",chat)
    page.get_by_role("button",name="Send").click()
    page.get_by_text("AI returned an empty reply. Please retry. Your draft was restored.").wait_for()
    assert prompt.input_value()==draft
    assert "fixture-access-code" not in page.evaluate("JSON.stringify(sessionStorage)")
    assert "fixture-access-code" not in page.evaluate("JSON.stringify(localStorage)")
    page.reload()
    page.get_by_role("button",name="Access code required").wait_for()
    authorize()
    assert prompt.input_value()==draft
    state["failure"]=False
    page.get_by_role("button",name="Send").click()
    page.get_by_text("Fixture only -- no actual AI",exact=True).wait_for()
    assert prompt.input_value()==""
    assert page.evaluate("sessionStorage.getItem('rare-unsent-draft-v1')") is None
    # Draft in an existing conversation restores with that chat on reload.
    prompt.fill("Follow-up draft")
    page.reload()
    page.get_by_text("Fixture only -- no actual AI",exact=True).wait_for()
    assert prompt.input_value()=="Follow-up draft"
    assert page.locator("#title").inner_text()==draft
    page.get_by_role("button",name="Open navigation").click()
    page.get_by_role("button",name="New conversation").click()
    assert prompt.input_value()==""
    assert page.evaluate("sessionStorage.getItem('rare-unsent-draft-v1')") is None
    assert not errors,errors
    browser.close()
    print("Draft reload recovery, per-tab isolation, malformed response recovery, success clearing, conversation association, and access-code privacy passed.")
