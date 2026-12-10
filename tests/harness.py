"""Test harness: a game server on a free port plus headless Chrome tabs driven over the DevTools protocol.

Everything it creates (Chrome profiles, screenshots) lives in one temporary folder that is deleted at
the end, so test runs don't pile up files.
"""
import asyncio
import json
import os
import re
import shutil
import socket
import subprocess
import sys
import tempfile
import time
from pathlib import Path

import aiohttp

ROOT = Path(__file__).resolve().parent.parent


def free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def find_chrome() -> str:
    if os.environ.get("CHROME"):
        return os.environ["CHROME"]
    candidates = [
        r"C:\Program Files\Google\Chrome\Application\chrome.exe",
        r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
        os.path.expandvars(r"%LOCALAPPDATA%\Google\Chrome\Application\chrome.exe"),
        r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
        "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
        "/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser",
    ]
    for c in candidates:
        if os.path.exists(c):
            return c
    found = shutil.which("chrome") or shutil.which("google-chrome") or shutil.which("chromium")
    if found:
        return found
    raise RuntimeError("Chrome not found: set the CHROME environment variable to its path")


# Injected into every page before it loads: frame times, WebGL program links (shader compiles),
# and which channel (direct WebRTC link or WebSocket) delivered each message.
PAGE_PROBE = r"""
(() => {
  window.__f = []; window.__sh = []; window.__msg = { dc: {}, ws: {} }; window.__welcome = [];
  let last = 0;
  const tick = (t) => { if (last) window.__f.push([t, t - last]); last = t; requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
  for (const G of [WebGLRenderingContext.prototype, WebGL2RenderingContext.prototype]) {
    const lp = G.linkProgram;
    G.linkProgram = function (p) { window.__sh.push(performance.now()); return lp.call(this, p); };
  }
  for (const [P, ch] of [[WebSocket.prototype, 'ws'], [RTCDataChannel.prototype, 'dc']]) {
    const d = Object.getOwnPropertyDescriptor(P, 'onmessage');
    Object.defineProperty(P, 'onmessage', { configurable: true, get() { return d.get.call(this); }, set(fn) {
      d.set.call(this, fn && function (e) {
        try {
          const m = JSON.parse(e.data), t = m.type === 'input' ? m.msg?.type : m.type;
          window.__msg[ch][t] = (window.__msg[ch][t] || 0) + 1;
          if (m.type === 'welcome') window.__welcome.push(m.id);
        } catch {}
        return fn.call(this, e);
      });
    } });
  }
  // draws (gl.clear calls on the screen) and which motion-sensor listeners are attached
  window.__clears = 0; window.__sensors = { deviceorientation: 0, devicemotion: 0 };
  for (const G of [WebGLRenderingContext.prototype, WebGL2RenderingContext.prototype]) {
    const c = G.clear; G.clear = function (...a) { window.__clears++; return c.apply(this, a); };
  }
  const ael = window.addEventListener, rel = window.removeEventListener;
  window.addEventListener = function (t, ...a) { if (t in window.__sensors) window.__sensors[t]++; return ael.call(this, t, ...a); };
  window.removeEventListener = function (t, ...a) { if (t in window.__sensors) window.__sensors[t]--; return rel.call(this, t, ...a); };
})();
"""


class Tab:
    """One Chrome page, driven over the DevTools protocol."""

    def __init__(self, ws):
        self.ws, self.n, self.pending, self.errors = ws, 0, {}, []

    async def reader(self):
        async for msg in self.ws:
            d = json.loads(msg.data)
            if "id" in d:
                fut = self.pending.pop(d["id"], None)
                if fut and not fut.done():
                    fut.set_result(d)
            elif d.get("method") == "Runtime.exceptionThrown":
                ex = d["params"]["exceptionDetails"]
                self.errors.append((ex.get("exception") or {}).get("description") or ex.get("text"))
            elif d.get("method") == "Runtime.consoleAPICalled" and d["params"]["type"] == "error":
                self.errors.append(" ".join(str(a.get("value", a.get("description", ""))) for a in d["params"]["args"]))

    async def call(self, method, **params):
        self.n += 1
        fut = asyncio.get_running_loop().create_future()
        self.pending[self.n] = fut
        await self.ws.send_str(json.dumps({"id": self.n, "method": method, "params": params}))
        return await asyncio.wait_for(fut, 30)

    async def ev(self, expr):
        r = await self.call("Runtime.evaluate", expression=expr, returnByValue=True, awaitPromise=True)
        return r.get("result", {}).get("result", {}).get("value")

    async def wait(self, expr, timeout=30.0, every=0.25):
        """Poll a JS expression until it is truthy; returns its value (or None on timeout)."""
        end = time.monotonic() + timeout
        while time.monotonic() < end:
            v = await self.ev(expr)
            if v:
                return v
            await asyncio.sleep(every)
        return None

    async def goto(self, url, settle=2.0):
        """Navigate and wait until the new page has fully loaded (several Chromes starting at once can be slow)."""
        await self.call("Page.navigate", url=url)
        path = url.split("//", 1)[-1].split("/", 1)[-1].split("?")[0]
        await self.wait(f"document.readyState === 'complete' && location.pathname === '/{path}'", 20, 0.1)
        await asyncio.sleep(settle)

    async def text(self, el_id):
        return (await self.ev(f"document.getElementById('{el_id}')?.innerText") or "").replace("\n", " | ")

    async def click(self, el_id):
        await self.ev(f"document.getElementById('{el_id}').click()")

    async def mouse_click(self, el_id):
        """A real mouse click in the middle of the element: it goes to whatever is on top there (an element that
        lets clicks through, or one covered by another, doesn't get it)."""
        box = await self.ev(f"(() => {{ const r = document.getElementById('{el_id}').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }})()")
        for kind in ("mousePressed", "mouseReleased"):
            await self.call("Input.dispatchMouseEvent", type=kind, x=box[0], y=box[1], button="left", clickCount=1)

    async def press(self, key, code, vk):
        """A real key press (down and up) on the page, as the keyboard sends it."""
        for kind in ("rawKeyDown", "keyUp"):
            await self.call("Input.dispatchKeyEvent", type=kind, key=key, code=code, windowsVirtualKeyCode=vk, nativeVirtualKeyCode=vk)

    async def click_confirm(self, el_id):
        """Click a button that asks "are you sure?" in the in-game dialog, and answer yes."""
        await self.click(el_id)
        if not await self.wait("document.getElementById('dlg')?.classList.contains('on')", 5):
            raise AssertionError(f"{el_id}: no confirmation dialog")
        await self.click("dlgOk")

    async def pointer(self, kind, x, y):
        """Dispatch a pointer event at (x, y) on whatever element is there (touch-like, pointer id 1)."""
        await self.ev(f"""(() => {{ const el = document.elementFromPoint({x}, {y}) || document.body;
          el.dispatchEvent(new PointerEvent('{kind}', {{ bubbles: true, cancelable: true, pointerId: 1, pointerType: 'touch',
            isPrimary: true, clientX: {x}, clientY: {y}, buttons: {0 if kind == 'pointerup' else 1} }})); }})()""")

    async def shot(self, path):
        import base64
        r = await self.call("Page.captureScreenshot", format="png")
        Path(path).write_bytes(base64.b64decode(r["result"]["data"]))


class Env:
    """A server and any number of headless Chrome tabs; everything is torn down by close()."""

    def __init__(self):
        self.tmp = Path(tempfile.mkdtemp(prefix="golf-tests-"))
        self.port = free_port()
        self.base = f"http://localhost:{self.port}"
        self.chrome = find_chrome()
        self.server = None
        self.procs, self.tabs = [], []
        self.session = None

    async def __aenter__(self):
        self.session = aiohttp.ClientSession()
        await self.start_server()
        return self

    async def __aexit__(self, *exc):
        await self.close()

    async def start_server(self, **extra_env):
        env = dict(os.environ, PORT=str(self.port), **extra_env)
        self.server = subprocess.Popen([sys.executable, "server.py", "--no-browser"], cwd=ROOT, env=env,
                                       stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        for _ in range(100):
            try:
                async with self.session.get(self.base + "/") as r:
                    if r.status == 200:
                        return
            except aiohttp.ClientError:
                pass
            await asyncio.sleep(0.1)
        raise RuntimeError("server did not start")

    def stop_server(self):
        if self.server and self.server.poll() is None:
            self.server.terminate()
            try:
                self.server.wait(5)
            except subprocess.TimeoutExpired:
                self.server.kill()

    async def tab(self, kind="display", width=1280, height=720, flags=()):
        """A new headless Chrome with one page: kind 'display' (desktop), 'phone' or 'tablet' (touch).
        `flags`: extra Chrome switches (e.g. a fake camera)."""
        port = free_port()
        prof = self.tmp / f"chrome{len(self.procs)}"
        args = [self.chrome, "--headless=new", f"--remote-debugging-port={port}", f"--user-data-dir={prof}",
                f"--window-size={width},{height}", "--enable-gpu", "--ignore-gpu-blocklist", "--no-first-run",
                "--no-default-browser-check", "--autoplay-policy=no-user-gesture-required", "--mute-audio",   # tests make no sound
                *flags, "about:blank"]
        if sys.platform == "win32":
            args.insert(-1, "--use-angle=d3d11")
        p = subprocess.Popen(args, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        self.procs.append(p)
        tabs = None
        for _ in range(100):
            try:
                async with self.session.get(f"http://127.0.0.1:{port}/json") as r:
                    tabs = await r.json()
                    break
            except aiohttp.ClientError:
                await asyncio.sleep(0.1)
        page = next(t for t in tabs if t["type"] == "page")
        t = Tab(await self.session.ws_connect(page["webSocketDebuggerUrl"], max_msg_size=0))
        asyncio.create_task(t.reader())
        await t.call("Runtime.enable")
        await t.call("Page.enable")
        touch = kind in ("phone", "tablet")
        if kind == "phone":
            width, height = 390, 844
        await t.call("Emulation.setDeviceMetricsOverride", width=width, height=height,
                     deviceScaleFactor=2 if touch else 1, mobile=touch)
        if touch:
            await t.call("Emulation.setTouchEmulationEnabled", enabled=True, maxTouchPoints=5)
        probe = PAGE_PROBE
        if kind == "phone":   # no motion sensors headless: swing with the touch pad
            probe += "\ntry { localStorage.setItem('golf_mode', '\"touch\"'); } catch {}"
        await t.call("Page.addScriptToEvaluateOnNewDocument", source=probe)
        self.tabs.append(t)
        return t

    async def close(self):
        for p in self.procs:
            if p.poll() is None:
                p.terminate()
        for p in self.procs:
            try:
                p.wait(5)
            except subprocess.TimeoutExpired:
                p.kill()
        self.stop_server()
        if self.session:
            await self.session.close()
        for _ in range(10):   # Chrome can hold files for a moment after exiting
            shutil.rmtree(self.tmp, ignore_errors=True)
            if not self.tmp.exists():
                break
            await asyncio.sleep(0.5)

    # ---- game helpers ----
    async def open_room(self, display, mode="play"):
        """Open a room on a display tab (play: Play, then Create a room; practice: Practice Range); returns its room number."""
        await display.goto(self.base + "/", 3)
        await display.wait("document.getElementById('modePick').classList.contains('on')", 10)
        for el in (["mPlay", "mCreate"] if mode == "play" else ["mPractice"]):
            await display.mouse_click(el)
        loc = await display.wait("(location.search.match(/room=(\\w+)/) || [])[1]", 15)
        if not loc:
            raise AssertionError("display did not open a room")
        return loc

    async def join(self, phone, room, name):
        await phone.goto(f"{self.base}/play?room={room}", 2.5)
        await phone.ev(f"document.getElementById('nameIn').value={json.dumps(name)}; document.getElementById('joinBtn').click()")
        if not await phone.wait("window.__welcome.length", 10):
            raise AssertionError(f"{name} could not join room {room}")


async def take_turn(phone):
    """If it's this phone's turn, swipe a sensible shot on the pad; returns True if it swung."""
    if not await phone.ev("document.getElementById('pTurn').classList.contains('on')"):
        return False
    await asyncio.sleep(1.0)
    txt = (await phone.text("clubName")).replace(" | ", " ")
    if "距離球洞" in txt or "to the hole" in txt:
        d = float((re.findall(r"(\d+(?:\.\d+)?) ?(?:公尺|m)", txt) or ["5"])[0])
        power = min(1.1, (d + 1.2) / 15.5)
    else:
        mx = re.search(r"(?:最遠約|max ~) ?(\d+)", txt)
        pin = re.search(r"(?:旗桿|pin) ?(\d+)", txt)
        power = min(1.0, int(pin.group(1)) / int(mx.group(1)) * 0.97) if mx and pin else 0.8
    r = json.loads(await phone.ev("JSON.stringify(document.getElementById('pad').getBoundingClientRect())"))
    cx, cy = r["x"] + r["width"] / 2, r["y"] + r["height"] * 0.25
    dy = power / 1.15 * 0.6 * r["height"]
    await phone.pointer("pointerdown", cx, cy)
    for i in range(1, 16):
        await phone.pointer("pointermove", cx, cy + dy * i / 15)
        await asyncio.sleep(0.03)
    await phone.pointer("pointerup", cx, cy + dy)
    return True
