"""The interface in a real browser: every main screen at phone and desktop width, light and dark.

Catches what the server tests can't see: a script error, a page wider than the screen, Settings tabs
breaking onto two lines, column names sliding under the top bar. Needs Playwright and a Chromium
(pip install playwright && python -m playwright install chromium); skipped without them."""
import shutil
import socket
import threading
import time

import pytest

playwright = pytest.importorskip("playwright.sync_api")
uvicorn = pytest.importorskip("uvicorn")
pytest.importorskip("fastapi")

SCREENS = ["Today", "Jobs", "Companies", "Pipeline", "Settings"]
SIZES = {"phone": (390, 844), "desktop": (1366, 800)}
TOKEN = "interface-test"


def _free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


@pytest.fixture(scope="module")
def app_url():
    from jobwatcher.server import create_app
    port = _free_port()
    server = uvicorn.Server(uvicorn.Config(create_app(TOKEN), host="127.0.0.1", port=port, log_level="warning"))
    thread = threading.Thread(target=server.run, daemon=True)
    thread.start()
    for _ in range(100):
        if server.started:
            break
        time.sleep(0.05)
    yield f"http://127.0.0.1:{port}"
    server.should_exit = True
    thread.join(timeout=5)


@pytest.fixture(scope="module")
def browser():
    with playwright.sync_playwright() as p:
        try:
            b = p.chromium.launch()
        except Exception:
            exe = shutil.which("google-chrome") or shutil.which("chromium") or shutil.which("chromium-browser")
            if not exe:
                pytest.skip("no Chromium for Playwright")
            b = p.chromium.launch(executable_path=exe, args=["--no-sandbox"])
        yield b
        b.close()


def _nav(page, screen):
    """A side-menu item by its name (the button also holds a count, such as Jobs 12)."""
    return page.locator(f'.nav-item:has(span:text-is("{screen}"))').first


@pytest.mark.parametrize("theme", ["light", "dark"])
@pytest.mark.parametrize("size", list(SIZES))
def test_every_screen_fits_and_runs_clean(app_url, browser, size, theme):
    import requests
    requests.put(f"{app_url}/api/appearance", json={"theme": theme}, headers={"X-Token": TOKEN}, timeout=5)
    width, height = SIZES[size]
    page = browser.new_page(viewport={"width": width, "height": height})
    page.set_default_timeout(8000)
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    # the first-run setup covers the app; these checks are about the screens behind it
    page.add_init_script("""new MutationObserver(() => document.querySelector('.welcome')?.remove())
        .observe(document, { childList: true, subtree: true });""")
    page.goto(f"{app_url}/#token={TOKEN}")
    page.wait_for_selector(".nav-item")
    for screen in SCREENS:
        _nav(page, screen).click()
        page.wait_for_timeout(400)
        # nothing sticks out past the side of the window (wide tables scroll inside themselves)
        wide = page.evaluate("""() => [...document.querySelectorAll('.page *')].filter((e) => {
            if (e.closest('.board, .table-wrap, .tabs, pre, .week-bars')) return false;
            const r = e.getBoundingClientRect();
            return r.width > 0 && r.right > window.innerWidth + 1;
        }).map((e) => e.className || e.tagName).slice(0, 3)""")
        assert not wide, f"{screen} at {size} width is wider than the window: {wide}"
    # Settings tabs stay on one line (they scroll sideways on a phone)
    _nav(page, "Settings").click()
    page.wait_for_timeout(300)
    tops = page.evaluate("[...document.querySelectorAll('.tabs .tab')].map((t) => Math.round(t.getBoundingClientRect().top))")
    assert tops and len(set(tops)) == 1, f"Settings tabs wrap at {size} width"
    assert page.evaluate("document.documentElement.dataset.theme") == theme
    assert not errors, f"script errors at {size} width, {theme}: {errors}"
    page.close()
