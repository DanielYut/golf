"""Spotify remote control for the golf game (Spotify Premium required).

Uses the Spotify Web API to show what's playing and to play/pause/skip and
lower the volume during shots, on whatever device the Spotify app is running.
Login uses the Authorization Code + PKCE flow, so no client secret is needed.
Tokens are stored locally in .spotify_token.json (keep it private).
"""
import asyncio
import base64
import hashlib
import json
import os
import secrets
import time
from pathlib import Path
from urllib.parse import urlencode

import aiohttp

ACCOUNTS = os.environ.get("SPOTIFY_ACCOUNTS_BASE", "https://accounts.spotify.com")
API = os.environ.get("SPOTIFY_API_BASE", "https://api.spotify.com") + "/v1"
SCOPES = "user-read-playback-state user-modify-playback-state user-read-currently-playing"
DUCK_FACTOR = 0.35          # music volume while a shot is in progress


def load_client_id(root: Path) -> str | None:
    cid = os.environ.get("SPOTIFY_CLIENT_ID")
    cfg = root / "spotify.json"
    if not cid and cfg.exists():
        try:
            cid = json.loads(cfg.read_text(encoding="utf-8")).get("client_id")
        except (ValueError, OSError):
            cid = None
    cid = (cid or "").strip()
    return cid if cid and not cid.startswith("PASTE") else None


class Spotify:
    def __init__(self, client_id: str | None, redirect_uri: str, token_path: Path):
        self.client_id = client_id
        self.redirect_uri = redirect_uri
        self.token_path = token_path
        self.pending: dict[str, str] = {}          # state -> PKCE verifier
        self.tokens: dict = {}
        self.session: aiohttp.ClientSession | None = None
        self.last: dict = {"active": False}
        self.base_volume: int | None = None          # volume before ducking
        if token_path.exists():
            try:
                self.tokens = json.loads(token_path.read_text(encoding="utf-8"))
            except (ValueError, OSError):
                self.tokens = {}

    # ------------------------------------------------------------ status
    @property
    def configured(self) -> bool:
        return bool(self.client_id)

    @property
    def logged_in(self) -> bool:
        return self.configured and bool(self.tokens.get("refresh_token"))

    def status(self) -> dict:
        return {"configured": self.configured, "loggedIn": self.logged_in, "redirectUri": self.redirect_uri}

    async def _http(self) -> aiohttp.ClientSession:
        if self.session is None or self.session.closed:
            self.session = aiohttp.ClientSession(timeout=aiohttp.ClientTimeout(total=8))
        return self.session

    async def close(self):
        if self.session and not self.session.closed:
            await self.session.close()

    # ------------------------------------------------------------ login (PKCE)
    def login_url(self) -> str:
        verifier = secrets.token_urlsafe(64)[:100]
        challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).rstrip(b"=").decode()
        state = secrets.token_urlsafe(16)
        self.pending = {state: verifier}             # only the latest login attempt is valid
        q = {"client_id": self.client_id, "response_type": "code", "redirect_uri": self.redirect_uri,
             "code_challenge_method": "S256", "code_challenge": challenge, "state": state, "scope": SCOPES}
        return f"{ACCOUNTS}/authorize?{urlencode(q)}"

    async def finish_login(self, code: str, state: str) -> str | None:
        verifier = self.pending.pop(state, None)
        if not verifier:
            return "Login expired or invalid – please try again."
        ok, data = await self._token_request({
            "grant_type": "authorization_code", "code": code, "redirect_uri": self.redirect_uri,
            "client_id": self.client_id, "code_verifier": verifier})
        return None if ok else f"Spotify login failed: {data}"

    def logout(self):
        self.tokens = {}
        try:
            self.token_path.unlink()
        except OSError:
            pass

    async def _token_request(self, form: dict) -> tuple[bool, str]:
        s = await self._http()
        try:
            async with s.post(f"{ACCOUNTS}/api/token", data=form) as r:
                data = await r.json(content_type=None)
                if r.status != 200:
                    return False, data.get("error_description") or data.get("error") or str(r.status)
        except (aiohttp.ClientError, asyncio.TimeoutError, ValueError) as e:
            return False, str(e)
        self.tokens = {
            "access_token": data["access_token"],
            "refresh_token": data.get("refresh_token") or self.tokens.get("refresh_token"),
            "expires_at": time.time() + int(data.get("expires_in", 3600)) - 60,
        }
        self.token_path.write_text(json.dumps(self.tokens), encoding="utf-8")
        return True, ""

    async def _access_token(self) -> str | None:
        if not self.logged_in:
            return None
        if time.time() >= self.tokens.get("expires_at", 0) or not self.tokens.get("access_token"):
            ok, _ = await self._token_request({"grant_type": "refresh_token", "client_id": self.client_id,
                                               "refresh_token": self.tokens["refresh_token"]})
            if not ok:
                return None
        return self.tokens["access_token"]

    # ------------------------------------------------------------ Web API
    async def api(self, method: str, path: str, *, params=None, body=None) -> tuple[int, dict | None]:
        token = await self._access_token()
        if not token:
            return 401, None
        s = await self._http()
        try:
            async with s.request(method, API + path, params=params, json=body,
                                 headers={"Authorization": f"Bearer {token}"}) as r:
                if r.status == 401:                  # token revoked/expired early: force refresh next time
                    self.tokens["expires_at"] = 0
                text = await r.text()
                try:
                    data = json.loads(text) if text else None
                except ValueError:
                    data = None
                return r.status, data
        except (aiohttp.ClientError, asyncio.TimeoutError):
            return 599, None

    async def now_playing(self) -> dict:
        status, d = await self.api("GET", "/me/player")
        if status != 200 or not d:
            self.last = {"active": False, "loggedIn": self.logged_in}
            return self.last
        item = d.get("item") or {}
        dev = d.get("device") or {}
        images = (item.get("album") or {}).get("images") or []
        self.last = {
            "active": True, "loggedIn": True,
            "playing": bool(d.get("is_playing")),
            "id": item.get("id"),
            "title": item.get("name") or "",
            "artist": ", ".join(a.get("name", "") for a in item.get("artists") or []) or (item.get("show") or {}).get("name", ""),
            "art": images[-1]["url"] if images else None,      # smallest image
            "progress": d.get("progress_ms") or 0,
            "duration": item.get("duration_ms") or 0,
            "volume": dev.get("volume_percent"),
            "device": dev.get("name") or "",
            "ducked": self.base_volume is not None,
        }
        return self.last

    @staticmethod
    def _error(status: int, data) -> str:
        reason = ((data or {}).get("error") or {}).get("reason") or ((data or {}).get("error") or {}).get("message") or ""
        if status == 404:
            return "No active Spotify device – open Spotify on your PC or phone and play something."
        if status == 403:
            return f"Spotify refused the request ({reason or 'Premium required?'})."
        if status == 401:
            return "Not logged in to Spotify."
        return f"Spotify error {status} {reason}".strip()

    async def command(self, action: str) -> tuple[bool, str]:
        if action == "toggle":
            action = "pause" if self.last.get("playing") else "play"
        route = {"play": ("PUT", "/me/player/play"), "pause": ("PUT", "/me/player/pause"),
                 "next": ("POST", "/me/player/next"), "prev": ("POST", "/me/player/previous")}.get(action)
        if not route:
            return False, "unknown action"
        status, data = await self.api(*route)
        if status == 404 and action == "play":
            # Nothing active: start playback on the first available device.
            st, devs = await self.api("GET", "/me/player/devices")
            devices = (devs or {}).get("devices") or []
            if not devices:
                return False, self._error(404, None)
            pick = next((d for d in devices if d.get("type") == "Computer"), devices[0])
            status, data = await self.api("PUT", "/me/player", body={"device_ids": [pick["id"]], "play": True})
        if status in (200, 202, 204):
            return True, ""
        return False, self._error(status, data)

    async def duck(self, on: bool) -> tuple[bool, str]:
        """Lower the volume during a shot (on=True) and restore it afterwards."""
        if on:
            if self.base_volume is not None or not self.last.get("playing") or self.last.get("volume") is None:
                return True, ""
            self.base_volume = int(self.last["volume"])
            target = max(5, round(self.base_volume * DUCK_FACTOR))
        else:
            if self.base_volume is None:
                return True, ""
            target, self.base_volume = self.base_volume, None
        status, data = await self.api("PUT", "/me/player/volume", params={"volume_percent": str(target)})
        if status in (200, 202, 204):
            return True, ""
        if on:
            self.base_volume = None
        return False, self._error(status, data)
