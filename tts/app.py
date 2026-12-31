"""A tiny Arabic speech service.

The console's hold banner asks this for a sentence and gets mp3 back. Edge TTS
is driven over the websocket the Edge browser uses for read-aloud, so there is
no key and no cloud account to configure, and it speaks Egyptian Arabic rather
than Modern Standard.

Every sentence is cached on disk by its hash: a repeated hold is served from
the cache and never synthesised twice.
"""
import asyncio
import hashlib
import json
import os
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

import edge_tts

VOICES = {
    "female": os.environ.get("TTS_VOICE_FEMALE", "ar-EG-SalmaNeural"),
    "male": os.environ.get("TTS_VOICE_MALE", "ar-EG-ShakirNeural"),
}
DEFAULT_VOICE = VOICES["female"]
CACHE_DIR = os.environ.get("TTS_CACHE_DIR", "/cache")
RATE = os.environ.get("TTS_RATE", "+0%")
MAX_CHARS = 600

os.makedirs(CACHE_DIR, exist_ok=True)


def cache_path(text: str, voice: str) -> str:
    key = hashlib.sha256(f"{voice}|{RATE}|{text}".encode("utf-8")).hexdigest()
    return os.path.join(CACHE_DIR, key + ".mp3")


async def synthesise(text: str, voice: str) -> bytes:
    communicate = edge_tts.Communicate(text, voice, rate=RATE)
    chunks = bytearray()
    async for chunk in communicate.stream():
        if chunk.get("type") == "audio" and chunk.get("data"):
            chunks.extend(chunk["data"])
    return bytes(chunks)


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, fmt, *args):  # keep the container log quiet
        sys.stderr.write("%s\n" % (fmt % args))

    def _send(self, code: int, body: bytes, ctype: str, extra: dict | None = None):
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        for key, value in (extra or {}).items():
            self.send_header(key, value)
        self.end_headers()
        if body:
            self.wfile.write(body)

    def do_GET(self):
        parsed = urlparse(self.path)
        query = parse_qs(parsed.query)

        if parsed.path == "/health":
            self._send(200, json.dumps({"ok": True, "voices": VOICES}).encode(), "application/json")
            return

        if parsed.path != "/speak":
            self._send(404, b'{"error":"not found"}', "application/json")
            return

        text = " ".join(query.get("text", [])).strip()[:MAX_CHARS]
        if not text:
            self._send(400, b'{"error":"no_text"}', "application/json")
            return

        voice = VOICES.get("female")
        if query.get("voice", [""])[0] in VOICES:
            voice = VOICES[query["voice"][0]]

        path = cache_path(text, voice)
        if os.path.exists(path):
            with open(path, "rb") as handle:
                audio = handle.read()
            self._send(200, audio, "audio/mpeg", {"X-Voice-Id": voice, "X-Cache": "hit"})
            return

        try:
            audio = asyncio.run(synthesise(text, voice))
        except Exception as error:  # noqa: BLE001 - the caller turns this into a 502
            payload = json.dumps({"error": "tts_failed", "detail": str(error)[:200]}).encode()
            self._send(502, payload, "application/json")
            return

        if not audio:
            self._send(502, b'{"error":"empty_audio"}', "application/json")
            return

        with open(path, "wb") as handle:
            handle.write(audio)
        self._send(200, audio, "audio/mpeg", {"X-Voice-Id": voice, "X-Cache": "miss"})


if __name__ == "__main__":
    port = int(os.environ.get("PORT", "8000"))
    ThreadingHTTPServer(("0.0.0.0", port), Handler).serve_forever()

