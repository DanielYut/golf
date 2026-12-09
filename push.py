"""Web Push (RFC 8030 / 8291 / 8292) with only `cryptography` and aiohttp: tells a player whose phone is
in their pocket that it's their turn.

The server's VAPID key comes from the VAPID_PRIVATE_KEY environment variable (base64url of the raw
32-byte P-256 private key, or any secret string) so it survives redeploys; without it a key is kept in
certs/vapid.txt, or made up for this run. Phones subscribe afresh each time they join, so a changed key only means the
next join re-subscribes.
"""
import base64
import hashlib
import json
import os
import struct
import time
from pathlib import Path
from urllib.parse import urlsplit

import aiohttp
from cryptography.hazmat.primitives import hashes, hmac, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.asymmetric.utils import decode_dss_signature
from cryptography.hazmat.primitives.ciphers.aead import AESGCM


def b64u(b: bytes) -> str:
    return base64.urlsafe_b64encode(b).rstrip(b"=").decode()


def unb64u(s: str) -> bytes:
    return base64.urlsafe_b64decode(s + "=" * (-len(s) % 4))


def _hmac(key: bytes, data: bytes) -> bytes:
    h = hmac.HMAC(key, hashes.SHA256())
    h.update(data)
    return h.finalize()


def _raw_public(key: ec.EllipticCurvePrivateKey) -> bytes:
    return key.public_key().public_bytes(serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint)


def encrypt(payload: bytes, p256dh: str, auth: str) -> bytes:
    """aes128gcm content encoding for one push message (RFC 8291)."""
    ua_public, auth_secret = unb64u(p256dh), unb64u(auth)
    eph = ec.generate_private_key(ec.SECP256R1())
    as_public = _raw_public(eph)
    shared = eph.exchange(ec.ECDH(), ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), ua_public))
    ikm = _hmac(_hmac(auth_secret, shared), b"WebPush: info\x00" + ua_public + as_public + b"\x01")
    salt = os.urandom(16)
    prk = _hmac(salt, ikm)
    cek = _hmac(prk, b"Content-Encoding: aes128gcm\x00\x01")[:16]
    nonce = _hmac(prk, b"Content-Encoding: nonce\x00\x01")[:12]
    body = AESGCM(cek).encrypt(nonce, payload + b"\x02", None)      # \x02: the last (only) record
    return salt + struct.pack(">IB", 4096, len(as_public)) + as_public + body


class Pusher:
    def __init__(self, contact: str):
        self.contact = contact or "https://localhost"
        self.key = self._load_key()
        self.public_key = b64u(_raw_public(self.key))
        self.session: aiohttp.ClientSession | None = None

    @staticmethod
    def _load_key() -> ec.EllipticCurvePrivateKey:
        def from_raw(s: str):
            # base64 / base64url of 32 raw bytes; any other secret (e.g. one the host generated) is hashed down
            s = s.strip()
            try:
                raw = unb64u(s.replace("+", "-").replace("/", "_").rstrip("="))
            except ValueError:
                raw = b""
            if len(raw) != 32:
                raw = hashlib.sha256(s.encode()).digest()
            return ec.derive_private_key(int.from_bytes(raw, "big"), ec.SECP256R1())
        env = os.environ.get("VAPID_PRIVATE_KEY")
        if env:
            return from_raw(env)
        path = Path(__file__).resolve().parent / "certs" / "vapid.txt"
        try:
            return from_raw(path.read_text())
        except (OSError, ValueError):
            pass
        key = ec.generate_private_key(ec.SECP256R1())
        try:
            path.parent.mkdir(exist_ok=True)
            path.write_text(b64u(key.private_numbers().private_value.to_bytes(32, "big")))
        except OSError:
            pass
        return key

    def _jwt(self, endpoint: str) -> str:
        u = urlsplit(endpoint)
        head = b64u(json.dumps({"typ": "JWT", "alg": "ES256"}).encode())
        claims = b64u(json.dumps({"aud": f"{u.scheme}://{u.netloc}", "exp": int(time.time()) + 12 * 3600,
                                  "sub": self.contact}).encode())
        r, s = decode_dss_signature(self.key.sign(f"{head}.{claims}".encode(), ec.ECDSA(hashes.SHA256())))
        return f"{head}.{claims}.{b64u(r.to_bytes(32, 'big') + s.to_bytes(32, 'big'))}"

    async def send(self, sub: dict, data: dict, ttl: int = 60) -> bool:
        """Deliver one message. False if the subscription is gone for good (forget it)."""
        try:
            endpoint, keys = sub["endpoint"], sub["keys"]
            body = encrypt(json.dumps(data).encode(), keys["p256dh"], keys["auth"])
        except (KeyError, TypeError, ValueError):
            return False
        if self.session is None or self.session.closed:
            self.session = aiohttp.ClientSession(timeout=aiohttp.ClientTimeout(total=10))
        headers = {"Content-Encoding": "aes128gcm", "Content-Type": "application/octet-stream", "TTL": str(ttl),
                   "Urgency": "high", "Authorization": f"vapid t={self._jwt(endpoint)}, k={self.public_key}"}
        try:
            async with self.session.post(endpoint, data=body, headers=headers) as r:
                return r.status not in (404, 410)
        except (aiohttp.ClientError, TimeoutError, OSError):
            return True

    async def close(self):
        if self.session is not None:
            await self.session.close()


# the browsers' push services; the server never posts anywhere else
PUSH_HOSTS = ("fcm.googleapis.com", ".push.services.mozilla.com", ".push.apple.com", ".notify.windows.com")


def valid_subscription(sub) -> bool:
    """A browser PushSubscription.toJSON() pointing at a known push service."""
    try:
        u = urlsplit(sub["endpoint"])
        host = u.hostname or ""
        return (u.scheme == "https" and len(sub["endpoint"]) < 1000
                and any(host == h or (h.startswith(".") and host.endswith(h)) for h in PUSH_HOSTS)
                and len(unb64u(sub["keys"]["p256dh"])) == 65
                and len(unb64u(sub["keys"]["auth"])) == 16)
    except (KeyError, TypeError, ValueError):
        return False
