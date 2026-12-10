"""Phone-controlled party golf.

Run:  python server.py
Then open the display page on the PC/TV and scan the QR code with phones.

The display (browser) owns the game; this server only manages players and
relays messages between the display and the phone controllers over WebSockets.
Phones need HTTPS for motion sensors, so a self-signed certificate is created.
"""
import asyncio
import datetime
import hashlib
import io
import ipaddress
import json
import os
import secrets
import socket
import ssl
import sys
import time
import webbrowser
from pathlib import Path

from aiohttp import WSMsgType, web

from spotify import Spotify, load_client_id

ROOT = Path(__file__).resolve().parent
STATIC = ROOT / "static"
# A fingerprint of the game's files: pages still running an older version (left open across a deploy)
# see it change when they reconnect and reload themselves at a quiet moment.
BUILD = os.environ.get("GOLF_BUILD") or hashlib.sha1(
    b"".join(p.read_bytes() for p in sorted(STATIC.rglob("*")) if p.is_file())).hexdigest()[:12]
CERT_DIR = ROOT / "certs"
HTTP_PORT = int(os.environ.get("GOLF_HTTP_PORT", 8000))
HTTPS_PORT = int(os.environ.get("GOLF_HTTPS_PORT", 8443))
# Cloud hosting (Render, etc.): the platform gives one port and terminates HTTPS itself.
CLOUD_PORT = os.environ.get("PORT")
PUBLIC_URL = (os.environ.get("PUBLIC_URL") or os.environ.get("RENDER_EXTERNAL_URL") or "").rstrip("/")
MAX_PLAYERS = 6
ROOM_IDLE_S = 30 * 60          # forget a room nobody has used for this long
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


def public_base(request) -> str:
    """Join URL as seen through the host's proxy (used when no fixed URL is known)."""
    proto = request.headers.get("X-Forwarded-Proto", request.scheme).split(",")[0].strip()
    return f"{proto}://{request.host}/play"


class Hub:
    """One room: its display (the game), any remote viewers, and the players; relays messages."""

    def __init__(self, code: str):
        self.code = code
        self.displays: set[web.WebSocketResponse] = set()
        self.viewers: dict[int, web.WebSocketResponse] = {}
        self.next_viewer = 1
        self.players: dict[int, dict] = {}
        self.tokens: dict[str, int] = {}
        self.next_id = 1
        self.idle_since = time.monotonic()
        # Set once the display has told us which players it already has (see "restore"): until then a
        # phone with a token we don't know may belong to one of them, so it waits instead of taking a new id.
        self.ready = asyncio.Event()
        self.owner = ""        # secret of the display that opened the room (see the display handler)
        self.info: dict = {}   # what the display says it is playing, for the public room list (see clean_info)

    @staticmethod
    def public(p: dict) -> dict:
        return {"id": p["id"], "name": p["name"], "color": p["color"], "connected": p["ws"] is not None,
                "key": p["key"]}

    def restore(self, players) -> None:
        """After a server restart the room comes back empty while the display still has its game. It sends
        its roster (id, name, colour, key); reserve those ids so each phone gets its own place back when it
        reconnects with its token, and new players can't take them."""
        for q in players if isinstance(players, list) else ():
            if not isinstance(q, dict):
                continue
            pid, key = q.get("id"), q.get("key")
            if not isinstance(pid, int) or isinstance(pid, bool) or not 0 < pid < 10_000 or pid in self.players:
                continue
            if not isinstance(key, str) or not key or any(p["key"] == key for p in self.players.values()):
                continue
            color = q.get("color") if q.get("color") in COLORS else self.free_color()
            self.players[pid] = {"id": pid, "name": clean_name(q.get("name")), "color": color,
                                 "token": None, "key": key, "ws": None}
            self.next_id = max(self.next_id, pid + 1)
        self.ready.set()

    def claim(self, token: str):
        """A reserved (restored) player whose key matches this token, or None."""
        key = token_key(token)
        return next((p for p in self.players.values() if p["token"] is None and p["key"] == key), None)

    async def send(self, ws, msg: dict):
        await ws_send(ws, msg)

    async def to_displays(self, msg: dict):
        for ws in list(self.displays):
            await self.send(ws, msg)

    async def to_viewers(self, msg: dict, skip=()):
        for vid, ws in list(self.viewers.items()):
            if vid not in skip:
                await self.send(ws, msg)

    async def to_peer(self, key, msg: dict):
        """key 'p:<player id>' or 'v:<viewer id>' (used to relay WebRTC setup messages)."""
        kind, _, num = str(key).partition(":")
        try:
            num = int(num)
        except ValueError:
            return
        if kind == "p":
            await self.to_player(num, msg)
        elif kind == "v" and num in self.viewers:
            await self.send(self.viewers[num], msg)

    def viewer_info(self) -> dict:
        return {"type": "viewers", "n": len(self.viewers), "ids": list(self.viewers)}

    async def to_player(self, pid, msg: dict):
        p = self.players.get(pid)
        if p and p["ws"] is not None:
            await self.send(p["ws"], msg)

    def connected_count(self) -> int:
        return sum(1 for p in self.players.values() if p["ws"] is not None)

    def empty(self) -> bool:
        return not self.displays and not self.viewers and not self.connected_count()

    def free_color(self) -> str:
        # prefer colours nobody has had (players who briefly left keep theirs), then any not in use
        taken = {p["color"] for p in self.players.values()}
        used = {p["color"] for p in self.players.values() if p["ws"] is not None}
        return next((c for c in COLORS if c not in taken), None) or next((c for c in COLORS if c not in used), COLORS[0])


class Rooms:
    """All rooms by room number. Every display opens its own room, so groups never collide."""

    def __init__(self, join_base: str | None):
        self.join_base = join_base          # e.g. https://<lan-ip>:8443/play; None = take it from the request
        self.rooms: dict[str, Hub] = {}

    def join_url(self, request, code: str) -> str:
        return f"{self.join_base or public_base(request)}?room={code}"

    def new_code(self) -> str:
        for _ in range(1000):
            code = f"{secrets.randbelow(9000) + 1000}"
            if code not in self.rooms:
                return code
        return secrets.token_hex(3).upper()

    def get(self, code, create: bool = True) -> "Hub | None":
        code = clean_code(code)
        if not code:
            return None
        if code not in self.rooms and create:
            self.rooms[code] = Hub(code)
        return self.rooms.get(code)

    def all(self) -> list:
        return list(self.rooms.values())

    def sweep(self):
        now = time.monotonic()
        for code, hub in list(self.rooms.items()):
            if not hub.empty():
                hub.idle_since = now
            elif now - hub.idle_since > ROOM_IDLE_S:
                del self.rooms[code]


def token_key(token: str) -> str:
    """A one-way id for a player's token: the display keeps it to recognise them after a server restart."""
    return hashlib.sha256(token.encode()).hexdigest()[:20]


def clean_code(raw) -> str:
    return "".join(ch for ch in str(raw or "") if ch.isascii() and ch.isalnum())[:8].upper()


def clean_name(raw) -> str:
    name = "".join(ch for ch in str(raw or "") if ch.isprintable()).strip()[:12]
    return name or "Player"


UNNAMED = {"", "player", "玩家"}


def join_name(raw, pid: int, word=None) -> str:
    """The typed name, or "<word><n>" by join order (玩家1, Player 2) for a phone that left it empty."""
    name = "".join(ch for ch in str(raw or "") if ch.isprintable()).strip()[:12]
    if name.lower() not in UNNAMED:
        return name
    word = clean_name(word)[:8]
    return f"{word} {pid}" if word.isascii() else f"{word}{pid}"


async def ws_send(ws, msg: dict):
    try:
        await ws.send_str(json.dumps(msg))
    except (ConnectionResetError, RuntimeError):
        pass


async def ws_handler(request: web.Request):
    rooms: Rooms = request.app["rooms"]
    role = request.query.get("role")
    ws = web.WebSocketResponse(heartbeat=10)
    await ws.prepare(request)

    if role == "display":
        # The display runs the game. With no room number it opens a new room. A room belongs to the display
        # that opened it: only a display holding the room's owner key may reopen it (a reload, or after a
        # server restart). Anyone else with the number - a copied link, a stale tab, a new room that drew
        # the same number after a restart - gets a room of its own, so two groups never end up together.
        key = request.query.get("key") or ""
        if not isinstance(key, str) or len(key) > 64:
            key = ""
        hub = rooms.get(request.query.get("room"), create=False)
        if hub is not None and not (key and hub.owner and secrets.compare_digest(hub.owner, key)):
            hub = None
        elif hub is None and key and clean_code(request.query.get("room")):
            hub = rooms.get(request.query.get("room"))   # the owner reopening its room after a restart
            hub.owner = key
        if hub is None:
            hub = rooms.get(rooms.new_code())
        if not hub.owner:
            hub.owner = secrets.token_urlsafe(16)
        for old in list(hub.displays):
            await hub.send(old, {"type": "replaced"})
            await old.close()
        hub.displays.clear()
        hub.displays.add(ws)
        join_url = rooms.join_url(request, hub.code)
        await hub.send(ws, {"type": "hello", "room": hub.code, "joinUrl": join_url, "build": BUILD,
                            "qr": make_qr(join_url),   # inline, so the lobby shows it with the room number
                            "owner": hub.owner,
                            "players": [hub.public(p) for p in hub.players.values()],
                            "viewers": len(hub.viewers), "viewerIds": list(hub.viewers),
                            "spotify": request.app["spotify"].status()})
        if request.app["spotify"].last.get("active"):
            await hub.send(ws, {"type": "music", **request.app["spotify"].last})
        await hub.to_viewers({"type": "display", "on": True})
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
                elif kind == "viewers":
                    skip = data.get("skip") or ()
                    await hub.to_viewers(data.get("msg", {}), skip=set(skip) if isinstance(skip, list) else ())
                elif kind == "rtc":
                    await hub.to_peer(data.get("to"), {"type": "rtc", "data": data.get("data")})
                elif kind == "restore":
                    hub.restore(data.get("players"))
                elif kind == "info":
                    hub.info = clean_info(data.get("info"))
                elif kind == "close":
                    # the host went back to the start screen: end the room for everyone
                    rooms.rooms.pop(hub.code, None)
                    for p in list(hub.players.values()):
                        sock, p["ws"] = p["ws"], None
                        if sock is not None:
                            await hub.send(sock, {"type": "closed"})
                            await sock.close()
                    for sock in list(hub.viewers.values()):
                        await hub.send(sock, {"type": "closed"})
                        await sock.close()
                    hub.players.clear(); hub.tokens.clear()
                    break
        finally:
            hub.displays.discard(ws)
            if not hub.displays:
                await hub.to_viewers({"type": "display", "on": False})
        return ws

    # Viewers and phones join an existing room by its number.
    hub = rooms.get(request.query.get("room"), create=False)
    if hub is None:
        await ws_send(ws, {"type": "noroom"})
        await ws.close()
        return ws

    if role == "viewer":
        # A remote screen: it mirrors the room's game (the display sends it the game state).
        vid = hub.next_viewer
        hub.next_viewer += 1
        hub.viewers[vid] = ws
        join_url = rooms.join_url(request, hub.code)
        await hub.send(ws, {"type": "hello", "room": hub.code, "joinUrl": join_url, "qr": make_qr(join_url),
                            "display": bool(hub.displays), "id": vid, "build": BUILD})
        await hub.to_displays(hub.viewer_info())
        try:
            async for msg in ws:
                if msg.type != WSMsgType.TEXT:
                    continue
                try:
                    data = json.loads(msg.data)
                except ValueError:
                    continue
                if data.get("type") == "rtc":
                    await hub.to_displays({"type": "rtc", "from": f"v:{vid}", "data": data.get("data")})
        finally:
            hub.viewers.pop(vid, None)
            await hub.to_displays(hub.viewer_info())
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
                if not isinstance(token, str) or len(token) > 64:
                    token = None
                if token and token not in hub.tokens and not hub.ready.is_set():
                    try:   # the display may be about to restore this player after a server restart
                        await asyncio.wait_for(hub.ready.wait(), 4)
                    except asyncio.TimeoutError:
                        pass
                pid = hub.tokens.get(token) if token else None
                if pid is None and token and (claimed := hub.claim(token)):
                    claimed["token"] = token
                    hub.tokens[token] = pid = claimed["id"]
                if pid is not None:
                    player = hub.players[pid]
                    old = player["ws"]
                    if old is not None and old is not ws:
                        player["ws"] = None
                        await hub.send(old, {"type": "replaced"})
                        await old.close()
                    if (raw := str(data.get("name") or "").strip()).lower() not in UNNAMED:
                        player["name"] = clean_name(raw)
                else:
                    if hub.connected_count() >= MAX_PLAYERS:
                        await hub.send(ws, {"type": "full", "max": MAX_PLAYERS})
                        break
                    token = secrets.token_urlsafe(16)
                    player = {"id": hub.next_id, "name": join_name(data.get("name"), hub.next_id, data.get("word")),
                              "color": hub.free_color(), "token": token, "key": token_key(token), "ws": None}
                    hub.next_id += 1
                    hub.players[player["id"]] = player
                    hub.tokens[token] = player["id"]
                player["ws"] = ws
                await hub.send(ws, {"type": "welcome", "build": BUILD, "id": player["id"], "name": player["name"],
                                    "color": player["color"], "token": player["token"], "room": hub.code,
                                    "display": bool(hub.displays)})
                await hub.to_displays({"type": "player_joined", "player": hub.public(player)})
            elif data.get("type") == "rtc":
                await hub.to_displays({"type": "rtc", "from": f"p:{player['id']}", "data": data.get("data")})
            elif data.get("type") == "leave":
                # the player quit the game for good: forget them (a later join is a new player)
                hub.players.pop(player["id"], None)
                hub.tokens.pop(player["token"], None)
                player["ws"] = None
                await hub.to_displays({"type": "player_gone", "id": player["id"]})
                break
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


async def service_worker(request):
    # served from the root so it may cover the whole site (needed to install the game as an app)
    return web.FileResponse(STATIC / "sw.js", headers={"Content-Type": "text/javascript"})


def clean_info(raw) -> dict:
    """A display's summary of its game for the room list: small, plain, and only these fields."""
    if not isinstance(raw, dict):
        return {}
    text = lambda v, n: "".join(ch for ch in str(v or "") if ch.isprintable())[:n]
    num = lambda v: v if isinstance(v, int) and not isinstance(v, bool) and 0 <= v <= 999 else 0
    names = raw.get("players") if isinstance(raw.get("players"), list) else []
    return {"public": raw.get("public") is not False, "online": raw.get("mode") in ("online", "practice"),
            "phase": text(raw.get("phase"), 12), "course": text(raw.get("course"), 40),
            "hole": num(raw.get("hole")), "holes": num(raw.get("holes")), "practice": raw.get("practice") is True,
            "players": [clean_name(n) for n in names[:8]]}


async def room_list(request):
    """Online rooms anyone may watch (the host can make theirs private): what is on and who is playing."""
    out = []
    for h in request.app["rooms"].all():
        i = h.info
        if not h.displays or not i.get("online") or not i.get("public"):
            continue
        out.append({"room": h.code, "viewers": len(h.viewers),
                    **{k: i[k] for k in ("phase", "course", "hole", "holes", "practice", "players")}})
    out.sort(key=lambda r: (r["phase"] == "lobby", r["room"]))   # games under way first
    return web.json_response({"rooms": out[:30]})


async def online(request):
    """How many people are playing right now: connected phones and open rooms (numbers only)."""
    hubs = request.app["rooms"].all()
    return web.json_response({"players": sum(h.connected_count() for h in hubs),
                              "rooms": sum(1 for h in hubs if h.displays)})


def make_qr(url: str) -> str | None:
    """The QR code for a join link as SVG text (None without the qrcode package)."""
    try:
        import qrcode
        import qrcode.image.svg
    except ImportError:
        return None
    img = qrcode.make(url, image_factory=qrcode.image.svg.SvgPathFillImage, border=2)
    buf = io.BytesIO()
    img.save(buf)
    return buf.getvalue().decode()


async def qr_svg(request):
    rooms: Rooms = request.app["rooms"]
    code = clean_code(request.query.get("room"))
    svg = make_qr(rooms.join_url(request, code)) if code else None
    if svg is None:
        raise web.HTTPNotFound()
    return web.Response(text=svg, content_type="image/svg+xml")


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
    await to_all_displays(request.app, {"type": "spotify_status", **sp.status()})
    raise web.HTTPFound("/")


async def spotify_logout(request):
    sp: Spotify = request.app["spotify"]
    sp.logout()
    await to_all_displays(request.app, {"type": "spotify_status", **sp.status()})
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
    np = await sp.now_playing()
    await to_all_displays(app, {"type": "music", **np})


async def to_all_displays(app, msg: dict):
    for hub in app["rooms"].all():
        await hub.to_displays(msg)


async def spotify_poll(app):
    """Refresh 'now playing' every few seconds while a display is open."""
    sp: Spotify = app["spotify"]
    while True:
        await asyncio.sleep(3)
        if sp.logged_in and any(h.displays for h in app["rooms"].all()):
            try:
                await push_music(app)
            except Exception as e:                  # never let the poller die
                print("Spotify poll error:", e)


async def room_sweeper(app):
    while True:
        await asyncio.sleep(60)
        app["rooms"].sweep()


async def on_startup(app):
    app["spotify_task"] = asyncio.create_task(spotify_poll(app))
    app["sweep_task"] = asyncio.create_task(room_sweeper(app))


async def on_cleanup(app):
    app["spotify_task"].cancel()
    app["sweep_task"].cancel()
    await app["spotify"].close()


@web.middleware
async def no_cache(request, handler):
    resp = await handler(request)
    # three.js never changes between deploys: let browsers keep it for a day; everything else is revalidated
    vendor = request.path.startswith("/static/vendor/")
    resp.headers["Cache-Control"] = "public, max-age=86400" if vendor else "no-cache"
    return resp


def make_app(rooms: Rooms, spotify: Spotify) -> web.Application:
    app = web.Application(middlewares=[no_cache])
    app["rooms"] = rooms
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
    app.router.add_get("/watch", index)
    app.router.add_get("/ws", ws_handler)
    app.router.add_get("/qr.svg", qr_svg)
    app.router.add_get("/online", online)
    app.router.add_get("/rooms", room_list)
    app.router.add_get("/sw.js", service_worker)
    app.router.add_static("/static", STATIC)
    return app


async def main_cloud():
    """Single plain-HTTP port behind the host's HTTPS proxy; Spotify is off (it needs a local login)."""
    rooms = Rooms(f"{PUBLIC_URL}/play" if PUBLIC_URL else None)
    spotify = Spotify(None, "", ROOT / ".spotify_token.json")
    runner = web.AppRunner(make_app(rooms, spotify))
    await runner.setup()
    await web.TCPSite(runner, "0.0.0.0", int(CLOUD_PORT)).start()
    print(f"Pocket Swing Golf (cloud) on port {CLOUD_PORT}; phones join at {rooms.join_base or '<this host>/play'}", flush=True)
    await asyncio.Event().wait()


async def main(open_browser: bool):
    ip = lan_ip()
    cert, key = ensure_cert(ip)
    join_url = f"https://{ip}:{HTTPS_PORT}/play"
    rooms = Rooms(join_url)
    redirect_uri = f"http://127.0.0.1:{HTTP_PORT}/spotify/callback"
    spotify = Spotify(load_client_id(ROOT), redirect_uri, ROOT / ".spotify_token.json")
    app = make_app(rooms, spotify)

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
