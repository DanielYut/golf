"""Phone-controlled party golf.

Run:  python server.py
Then open the display page on the PC/TV and scan the QR code with phones.

The display (browser) owns the game; this server only manages players and
relays messages between the display and the phone controllers over WebSockets.
Phones need HTTPS for motion sensors, so a self-signed certificate is created.
"""
import asyncio
import datetime
import io
import ipaddress
import json
import os
import secrets
import socket
import ssl
import sys
import webbrowser
from pathlib import Path

from aiohttp import WSMsgType, web

from spotify import Spotify, load_client_id

ROOT = Path(__file__).resolve().parent
STATIC = ROOT / "static"
CERT_DIR = ROOT / "certs"
HTTP_PORT = int(os.environ.get("GOLF_HTTP_PORT", 8000))
HTTPS_PORT = int(os.environ.get("GOLF_HTTPS_PORT", 8443))
# Cloud hosting (Render, etc.): the platform gives one port and terminates HTTPS itself.
CLOUD_PORT = os.environ.get("PORT")
PUBLIC_URL = (os.environ.get("PUBLIC_URL") or os.environ.get("RENDER_EXTERNAL_URL") or "").rstrip("/")
MAX_PLAYERS = 6
COLORS = ["#e74c3c", "#3498db", "#f1c40f", "#9b59b6", "#e67e22", "#1abc9c", "#ff7eb6", "#ecf0f1"]


def lan_ip() -> str:
    """Best-guess LAN address (no packets are actually sent)."""
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.connect(("10.255.255.255", 1))
        return s.getsockname()[0]
    except OSError:
        return "127.0.0.1"
    finally:
        s.close()


def ensure_cert(ip: str) -> tuple[Path, Path]:
    """Create (or reuse) a self-signed cert valid for localhost and the LAN IP."""
    CERT_DIR.mkdir(exist_ok=True)
    cert_path, key_path, ip_path = CERT_DIR / "cert.pem", CERT_DIR / "key.pem", CERT_DIR / "ip.txt"
    if cert_path.exists() and key_path.exists() and ip_path.exists() and ip_path.read_text().strip() == ip:
        return cert_path, key_path

    from cryptography import x509
    from cryptography.hazmat.primitives import hashes, serialization
    from cryptography.hazmat.primitives.asymmetric import ec
    from cryptography.x509.oid import NameOID

    key = ec.generate_private_key(ec.SECP256R1())
    name = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, "Pocket Swing Golf (local)")])
    now = datetime.datetime.now(datetime.timezone.utc)
    san = [x509.DNSName("localhost"), x509.IPAddress(ipaddress.ip_address("127.0.0.1"))]
    if ip != "127.0.0.1":
        san.append(x509.IPAddress(ipaddress.ip_address(ip)))
    cert = (
        x509.CertificateBuilder()
        .subject_name(name)
        .issuer_name(name)
        .public_key(key.public_key())
        .serial_number(x509.random_serial_number())
        .not_valid_before(now - datetime.timedelta(days=1))
        .not_valid_after(now + datetime.timedelta(days=390))
        .add_extension(x509.SubjectAlternativeName(san), critical=False)
        .add_extension(x509.BasicConstraints(ca=False, path_length=None), critical=True)
        .sign(key, hashes.SHA256())
    )
    key_path.write_bytes(key.private_bytes(
        serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()))
    cert_path.write_bytes(cert.public_bytes(serialization.Encoding.PEM))
    ip_path.write_text(ip)
    return cert_path, key_path


def public_join_url(request) -> str:
    """Join URL as seen through the host's proxy (used when no fixed URL is known)."""
    proto = request.headers.get("X-Forwarded-Proto", request.scheme).split(",")[0].strip()
    return f"{proto}://{request.host}/play"


class Hub:
    """Tracks the display(s) and players, relays messages."""

    def __init__(self, join_url: str | None):
        self.join_url = join_url
        self.displays: set[web.WebSocketResponse] = set()
        self.players: dict[int, dict] = {}
        self.tokens: dict[str, int] = {}
        self.next_id = 1

    @staticmethod
    def public(p: dict) -> dict:
        return {"id": p["id"], "name": p["name"], "color": p["color"], "connected": p["ws"] is not None}

    async def send(self, ws, msg: dict):
        try:
            await ws.send_str(json.dumps(msg))
        except (ConnectionResetError, RuntimeError):
            pass

    async def to_displays(self, msg: dict):
        for ws in list(self.displays):
            await self.send(ws, msg)

    async def to_player(self, pid, msg: dict):
        p = self.players.get(pid)
        if p and p["ws"] is not None:
            await self.send(p["ws"], msg)

    def connected_count(self) -> int:
        return sum(1 for p in self.players.values() if p["ws"] is not None)

    def free_color(self) -> str:
        # prefer colours nobody has had (players who briefly left keep theirs), then any not in use
        taken = {p["color"] for p in self.players.values()}
        used = {p["color"] for p in self.players.values() if p["ws"] is not None}
        return next((c for c in COLORS if c not in taken), None) or next((c for c in COLORS if c not in used), COLORS[0])


def clean_name(raw) -> str:
    name = "".join(ch for ch in str(raw or "") if ch.isprintable()).strip()[:12]
    return name or "Player"


async def ws_handler(request: web.Request):
    hub: Hub = request.app["hub"]
    ws = web.WebSocketResponse(heartbeat=10)
    await ws.prepare(request)

    if request.query.get("role") == "display":
        # Only one display runs the game: a newly opened display replaces older ones.
        for old in list(hub.displays):
            await hub.send(old, {"type": "replaced"})
            await old.close()
        hub.displays.clear()
        hub.displays.add(ws)
        await hub.send(ws, {"type": "hello", "joinUrl": hub.join_url or public_join_url(request),
                            "players": [hub.public(p) for p in hub.players.values()],
                            "spotify": request.app["spotify"].status()})
        if request.app["spotify"].last.get("active"):
            await hub.send(ws, {"type": "music", **request.app["spotify"].last})
        try:
            async for msg in ws:
                if msg.type != WSMsgType.TEXT:
                    continue
                try:
                    data = json.loads(msg.data)
                except ValueError:
                    continue
                kind = data.get("type")
                if kind == "to":
                    await hub.to_player(data.get("id"), data.get("msg", {}))
                elif kind == "broadcast":
                    for pid in list(hub.players):
                        await hub.to_player(pid, data.get("msg", {}))
        finally:
            hub.displays.discard(ws)
        return ws

    # ---- phone controller ----
    player = None
    try:
        async for msg in ws:
            if msg.type != WSMsgType.TEXT:
                continue
            try:
                data = json.loads(msg.data)
            except ValueError:
                continue
            if player is None:
                if data.get("type") != "join":
                    continue
                token = data.get("token")
                pid = hub.tokens.get(token) if isinstance(token, str) else None
                if pid is not None:
                    player = hub.players[pid]
                    old = player["ws"]
                    if old is not None and old is not ws:
                        player["ws"] = None
                        await hub.send(old, {"type": "replaced"})
                        await old.close()
                    player["name"] = clean_name(data.get("name") or player["name"])
                else:
                    if hub.connected_count() >= MAX_PLAYERS:
                        await hub.send(ws, {"type": "full", "max": MAX_PLAYERS})
                        break
                    token = secrets.token_urlsafe(16)
                    player = {"id": hub.next_id, "name": clean_name(data.get("name")),
                              "color": hub.free_color(), "token": token, "ws": None}
                    hub.next_id += 1
                    hub.players[player["id"]] = player
                    hub.tokens[token] = player["id"]
                player["ws"] = ws
                await hub.send(ws, {"type": "welcome", "id": player["id"], "name": player["name"],
                                    "color": player["color"], "token": player["token"],
                                    "display": bool(hub.displays)})
                await hub.to_displays({"type": "player_joined", "player": hub.public(player)})
            else:
                await hub.to_displays({"type": "input", "id": player["id"], "msg": data})
    finally:
        if player is not None and player["ws"] is ws:
            player["ws"] = None
            await hub.to_displays({"type": "player_left", "id": player["id"]})
    return ws


async def index(request):
    return web.FileResponse(STATIC / "display.html")


async def play(request):
    return web.FileResponse(STATIC / "controller.html")


async def qr_svg(request):
    hub: Hub = request.app["hub"]
    try:
        import qrcode
        import qrcode.image.svg
    except ImportError:
        raise web.HTTPNotFound()
    img = qrcode.make(hub.join_url or public_join_url(request), image_factory=qrcode.image.svg.SvgPathFillImage, border=2)
    buf = io.BytesIO()
    img.save(buf)
    return web.Response(body=buf.getvalue(), content_type="image/svg+xml")


# ---------------------------------------------------------------- Spotify
SPOTIFY_PAGE = """<!DOCTYPE html><meta charset="utf-8"><title>Spotify</title>
<body style="font-family:system-ui;background:#191414;color:#fff;display:flex;align-items:center;justify-content:center;height:100vh;margin:0">
<div style="max-width:560px;text-align:center"><h1>{title}</h1><p style="line-height:1.5">{text}</p>
<p><a style="color:#1ed760" href="/">Back to the game</a></p></div></body>"""


def spotify_page(title: str, text: str) -> web.Response:
    import html
    return web.Response(text=SPOTIFY_PAGE.format(title=html.escape(title), text=html.escape(text)), content_type="text/html")


async def spotify_login(request):
    sp: Spotify = request.app["spotify"]
    if not sp.configured:
        return spotify_page("Spotify not set up", "Create a Spotify app and put its Client ID in spotify.json "
                            "(see README), then restart the server.")
    if request.host.split(":")[0] != "127.0.0.1":
        # Spotify only accepts loopback IPs (not 'localhost') for http redirect URIs.
        raise web.HTTPFound(f"http://127.0.0.1:{HTTP_PORT}/spotify/login")
    raise web.HTTPFound(sp.login_url())


async def spotify_callback(request):
    sp: Spotify = request.app["spotify"]
    if "error" in request.query:
        return spotify_page("Spotify login cancelled", request.query["error"])
    err = await sp.finish_login(request.query.get("code", ""), request.query.get("state", ""))
    if err:
        return spotify_page("Spotify login failed", err)
    await request.app["hub"].to_displays({"type": "spotify_status", **sp.status()})
    raise web.HTTPFound("/")


async def spotify_logout(request):
    sp: Spotify = request.app["spotify"]
    sp.logout()
    await request.app["hub"].to_displays({"type": "spotify_status", **sp.status()})
    return web.json_response({"ok": True})


async def spotify_post(request):
    sp: Spotify = request.app["spotify"]
    try:
        body = await request.json()
    except ValueError:
        body = {}
    if request.path.endswith("/duck"):
        ok, err = await sp.duck(bool(body.get("on")))
    else:
        ok, err = await sp.command(str(body.get("action", "")))
    await asyncio.sleep(0.25)                       # let Spotify apply the change, then refresh
    await push_music(request.app)
    return web.json_response({"ok": ok, "error": err})


async def push_music(app):
    sp: Spotify = app["spotify"]
    hub: Hub = app["hub"]
    np = await sp.now_playing()
    await hub.to_displays({"type": "music", **np})


async def spotify_poll(app):
    """Refresh 'now playing' every few seconds while a display is open."""
    sp: Spotify = app["spotify"]
    while True:
        await asyncio.sleep(3)
        if sp.logged_in and app["hub"].displays:
            try:
                await push_music(app)
            except Exception as e:                  # never let the poller die
                print("Spotify poll error:", e)


async def on_startup(app):
    app["spotify_task"] = asyncio.create_task(spotify_poll(app))


async def on_cleanup(app):
    app["spotify_task"].cancel()
    await app["spotify"].close()


@web.middleware
async def no_cache(request, handler):
    resp = await handler(request)
    resp.headers["Cache-Control"] = "no-cache"
    return resp


def make_app(hub: Hub, spotify: Spotify) -> web.Application:
    app = web.Application(middlewares=[no_cache])
    app["hub"] = hub
    app["spotify"] = spotify
    app.on_startup.append(on_startup)
    app.on_cleanup.append(on_cleanup)
    app.router.add_get("/spotify/login", spotify_login)
    app.router.add_get("/spotify/callback", spotify_callback)
    app.router.add_post("/spotify/logout", spotify_logout)
    app.router.add_post("/spotify/cmd", spotify_post)
    app.router.add_post("/spotify/duck", spotify_post)
    app.router.add_get("/", index)
    app.router.add_get("/play", play)
    app.router.add_get("/ws", ws_handler)
    app.router.add_get("/qr.svg", qr_svg)
    app.router.add_static("/static", STATIC)
    return app


async def main_cloud():
    """Single plain-HTTP port behind the host's HTTPS proxy; Spotify is off (it needs a local login)."""
    hub = Hub(f"{PUBLIC_URL}/play" if PUBLIC_URL else None)
    spotify = Spotify(None, "", ROOT / ".spotify_token.json")
    runner = web.AppRunner(make_app(hub, spotify))
    await runner.setup()
    await web.TCPSite(runner, "0.0.0.0", int(CLOUD_PORT)).start()
    print(f"Pocket Swing Golf (cloud) on port {CLOUD_PORT}; phones join at {hub.join_url or '<this host>/play'}", flush=True)
    await asyncio.Event().wait()


async def main(open_browser: bool):
    ip = lan_ip()
    cert, key = ensure_cert(ip)
    join_url = f"https://{ip}:{HTTPS_PORT}/play"
    hub = Hub(join_url)
    redirect_uri = f"http://127.0.0.1:{HTTP_PORT}/spotify/callback"
    spotify = Spotify(load_client_id(ROOT), redirect_uri, ROOT / ".spotify_token.json")
    app = make_app(hub, spotify)

    ctx = ssl.create_default_context(ssl.Purpose.CLIENT_AUTH)
    ctx.load_cert_chain(cert, key)

    runner = web.AppRunner(app)
    await runner.setup()
    await web.TCPSite(runner, "0.0.0.0", HTTP_PORT).start()
    await web.TCPSite(runner, "0.0.0.0", HTTPS_PORT, ssl_context=ctx).start()

    display_url = f"http://localhost:{HTTP_PORT}/"
    print("=" * 60)
    print(" Pocket Swing Golf")
    print(f"  Display (open on PC/TV):  {display_url}")
    print(f"  Phones join at:           {join_url}")
    print("  (phones will show a certificate warning - tap 'Advanced' > 'Proceed')")
    if not spotify.configured:
        print("  Spotify: not set up (optional - see README)")
    else:
        print(f"  Spotify: {'connected' if spotify.logged_in else 'click Connect Spotify on the display'}"
              f"  (redirect URI: {redirect_uri})")
    print("=" * 60)
    if open_browser:
        webbrowser.open(display_url)
    await asyncio.Event().wait()


if __name__ == "__main__":
    try:
        asyncio.run(main_cloud() if CLOUD_PORT else main(open_browser="--no-browser" not in sys.argv))
    except KeyboardInterrupt:
        pass
