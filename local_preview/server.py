"""Sıfır dış bağımlılıklı yerel test sunucusu (Python 3.11 stdlib).
Kullanım: python local_preview/server.py
Adres: http://localhost:8090
"""
from __future__ import annotations

import importlib.util
import json
import os
import time
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
HTML_FILE = Path(__file__).resolve().parent / "index.html"


def load_env_file() -> dict[str, str]:
    env_map: dict[str, str] = {}
    env_path = ROOT / ".env"
    if env_path.exists():
        for line in env_path.read_text(encoding="utf-8").splitlines():
            line = line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            k, v = line.split("=", 1)
            env_map[k.strip()] = v.strip()
    return env_map


ENV = load_env_file()
ACTIVE_VOICE_ID = ENV.get("CARTESIA_DEFAULT_VOICE_ID", "").strip()

# Mevcut ServerPhraseCache modülünü doğrudan yükle
_spec = importlib.util.spec_from_file_location(
    "phrase_cache", ROOT / "fastapi_module" / "phrase_cache.py"
)
assert _spec and _spec.loader
_pc_mod = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(_pc_mod)
phrase_cache = _pc_mod.phrase_cache

LANG_NAMES = {
    "tr-TR": "Turkish",
    "en-US": "English",
    "de-DE": "German",
    "fr-FR": "French",
    "es-ES": "Spanish",
    "ar-SA": "Arabic",
}


def call_claude(text: str, source_lang: str, target_lang: str, context: str = "") -> dict:
    api_key = ENV.get("ANTHROPIC_API_KEY", "").strip()
    if not api_key:
        raise RuntimeError("ANTHROPIC_API_KEY .env dosyasında eksik.")

    model = ENV.get("ANTHROPIC_MODEL", "claude-sonnet-5-5").strip()
    url = ENV.get("ANTHROPIC_API_URL", "https://api.anthropic.com/v1/messages").strip()
    src = LANG_NAMES.get(source_lang, source_lang)
    tgt = LANG_NAMES.get(target_lang, target_lang)

    user_msg = (
        f"Prior context (already translated, do NOT repeat): {context.strip()}\n"
        f"Translate ONLY this new segment from {src} to {tgt}:\n{text}"
        if context.strip()
        else f"Translate from {src} to {tgt}:\n{text}"
    )

    payload = json.dumps(
        {
            "model": model,
            "max_tokens": 256,
            "system": (
                "You are a simultaneous real-time voice call translator. "
                "Translate ONLY the new segment into natural target language (SOV/SVO). "
                "If prior context is provided, keep continuity without repeating it. "
                "Return ONLY the translation, no quotes or explanations."
            ),
            "messages": [{"role": "user", "content": user_msg}],
        }
    ).encode("utf-8")

    t0 = time.perf_counter()
    req = urllib.request.Request(
        url,
        data=payload,
        method="POST",
        headers={
            "Content-Type": "application/json",
            "x-api-key": api_key,
            "anthropic-version": "2023-06-01",
        },
    )
    with urllib.request.urlopen(req, timeout=20) as resp:
        body = json.loads(resp.read().decode("utf-8"))

    blocks = body.get("content", [])
    translated = " ".join(
        b.get("text", "") for b in blocks if b.get("type") == "text" and b.get("text")
    ).strip()
    return {
        "originalText": text,
        "translatedText": translated,
        "model": model,
        "latencyMs": int((time.perf_counter() - t0) * 1000),
    }


def call_sixg(text: str, target_phone: str = "") -> tuple[dict | None, str | None]:
    base = ENV.get("SIXG_API_URL", "http://localhost:3001").rstrip("/")
    url = f"{base}/api/6g/transmit"
    payload = json.dumps(
        {
            "source": "voice_translation",
            "text": text,
            "raw_media_kb": 1200,
            "target_phone": target_phone.strip(),
        }
    ).encode("utf-8")
    t0 = time.perf_counter()
    req = urllib.request.Request(
        url, data=payload, method="POST", headers={"Content-Type": "application/json"}
    )
    try:
        with urllib.request.urlopen(req, timeout=8) as resp:
            raw = resp.read().decode("utf-8", errors="replace")
            return {
                "ok": 200 <= resp.status < 300,
                "status": resp.status,
                "latencyMs": int((time.perf_counter() - t0) * 1000),
                "data": raw,
            }, None
    except Exception as exc:
        return None, f"6G servisine ulaşılamadı ({exc})"


class Handler(BaseHTTPRequestHandler):
    def log_message(self, format: str, *args: object) -> None:
        return

    def _send_json(self, code: int, data: object) -> None:
        raw = json.dumps(data, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def _read_json(self) -> dict:
        length = int(self.headers.get("Content-Length", "0") or 0)
        if length <= 0:
            return {}
        return json.loads(self.rfile.read(length).decode("utf-8"))

    def do_GET(self) -> None:
        if self.path == "/" or self.path.startswith("/index.html"):
            html = HTML_FILE.read_bytes()
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Length", str(len(html)))
            self.end_headers()
            self.wfile.write(html)
            return

        if self.path.startswith("/api/config/webrtc"):
            self._send_json(
                200,
                {
                    "wssUrl": ENV.get("SIP_WSS_URL", "wss://cls.ncvav.com:4443/ws"),
                    "sipDomain": ENV.get("SIP_DOMAIN", "cls.ncvav.com"),
                    "sixGWsUrl": ENV.get("SIXG_WS_URL", "ws://localhost:3001/ws/6g/stream"),
                    "sixGApiUrl": ENV.get("SIXG_API_URL", "http://localhost:3001"),
                    "apiConfigured": bool(ENV.get("NCVAV_TOKEN")),
                    "claudeConfigured": bool(ENV.get("ANTHROPIC_API_KEY")),
                    "voiceCloningAvailable": bool(ENV.get("CARTESIA_API_KEY")),
                    "activeClonedVoiceId": ACTIVE_VOICE_ID or None,
                },
            )
            return

        if self.path.startswith("/api/health"):
            self._send_json(
                200,
                {
                    "ok": True,
                    "mode": "local-preview",
                    "apiConfigured": bool(ENV.get("NCVAV_TOKEN")),
                    "claudeConfigured": bool(ENV.get("ANTHROPIC_API_KEY")),
                    "cacheHits": phrase_cache.cache_hits,
                    "claudeHits": phrase_cache.claude_hits,
                },
            )
            return

        if self.path.startswith("/api/phrases"):
            self._send_json(200, {"ok": True, "phrases": phrase_cache.list_quick_phrases()})
            return

        self._send_json(404, {"ok": False, "error": "Not found"})

    def do_POST(self) -> None:
        global ACTIVE_VOICE_ID
        if self.path == "/api/speech/clone":
            cartesia_key = ENV.get("CARTESIA_API_KEY", "").strip()
            if not cartesia_key:
                self._send_json(503, {"ok": False, "error": "CARTESIA_API_KEY .env dosyasında eksik."})
                return
            length = int(self.headers.get("Content-Length", "0") or 0)
            raw_body = self.rfile.read(length) if length > 0 else b""
            ctype = self.headers.get("Content-Type", "multipart/form-data")
            req = urllib.request.Request(
                "https://api.cartesia.ai/voices/clone/clip",
                data=raw_body,
                method="POST",
                headers={
                    "X-API-Key": cartesia_key,
                    "Cartesia-Version": ENV.get("CARTESIA_API_VERSION", "2026-08-14"),
                    "Content-Type": ctype,
                },
            )
            try:
                with urllib.request.urlopen(req, timeout=30) as resp:
                    data = json.loads(resp.read().decode("utf-8"))
                vid = str(data.get("id") or data.get("voice_id") or "").strip()
                if not vid:
                    self._send_json(502, {"ok": False, "error": f"Cartesia voice_id dönmedi: {data}"})
                    return
                ACTIVE_VOICE_ID = vid
                self._send_json(200, {"ok": True, "voiceId": vid})
            except urllib.error.HTTPError as err:
                self._send_json(err.code, {"ok": False, "error": err.read().decode("utf-8", "replace")})
            except Exception as exc:
                self._send_json(502, {"ok": False, "error": str(exc)})
            return

        try:
            body = self._read_json()
        except Exception:
            self._send_json(400, {"ok": False, "error": "Geçersiz JSON"})
            return

        if self.path == "/api/speech/tts":
            cartesia_key = ENV.get("CARTESIA_API_KEY", "").strip()
            vid = str(body.get("voiceId") or ACTIVE_VOICE_ID or "").strip()
            if not cartesia_key or not vid:
                self._send_json(503, {"ok": False, "error": "Klon ses veya CARTESIA_API_KEY yok."})
                return
            payload = json.dumps(
                {
                    "model_id": ENV.get("CARTESIA_MODEL_ID", "sonic-3.6"),
                    "transcript": str(body.get("text", "")),
                    "language": str(body.get("lang", "en-US")).split("-")[0].lower(),
                    "voice": {"mode": "id", "id": vid},
                    "output_format": {"container": "wav", "encoding": "pcm_s16le", "sample_rate": 24000},
                }
            ).encode("utf-8")
            req = urllib.request.Request(
                "https://api.cartesia.ai/tts/bytes",
                data=payload,
                method="POST",
                headers={
                    "X-API-Key": cartesia_key,
                    "Cartesia-Version": ENV.get("CARTESIA_API_VERSION", "2026-08-14"),
                    "Content-Type": "application/json",
                },
            )
            try:
                with urllib.request.urlopen(req, timeout=20) as resp:
                    wav = resp.read()
                self.send_response(200)
                self.send_header("Content-Type", "audio/wav")
                self.send_header("Content-Length", str(len(wav)))
                self.end_headers()
                self.wfile.write(wav)
            except Exception as exc:
                self._send_json(502, {"ok": False, "error": str(exc)})
            return

        if self.path in ("/api/translate", "/api/translate-and-transmit"):
            text = str(body.get("text", "")).strip()
            src = str(body.get("sourceLang", "tr-TR"))
            tgt = str(body.get("targetLang", "en-US"))
            phone = str(body.get("targetPhone", ""))
            ctx = str(body.get("context", ""))
            if not text:
                self._send_json(400, {"ok": False, "error": "Metin boş olamaz"})
                return

            t0 = time.perf_counter()
            cached = phrase_cache.lookup(text, src, tgt)
            if cached is not None:
                phrase_cache.cache_hits += 1
                engine = "cache"
                translated = cached
                latency = max(1, int((time.perf_counter() - t0) * 1000))
                model = "server-cache"
            else:
                try:
                    res = call_claude(text, src, tgt, ctx)
                except urllib.error.HTTPError as err:
                    self._send_json(
                        err.code,
                        {"ok": False, "error": f"Claude API hatası ({err.code}): {err.read().decode('utf-8', 'replace')}"},
                    )
                    return
                except Exception as exc:
                    self._send_json(502, {"ok": False, "error": str(exc)})
                    return
                phrase_cache.claude_hits += 1
                phrase_cache.remember(text, res["translatedText"], src, tgt)
                engine = "claude"
                translated = res["translatedText"]
                latency = res["latencyMs"]
                model = res["model"]

            sixg, sixg_err = (None, None)
            if self.path == "/api/translate-and-transmit":
                sixg, sixg_err = call_sixg(translated, phone)

            self._send_json(
                200,
                {
                    "ok": True,
                    "engine": engine,
                    "originalText": text,
                    "translatedText": translated,
                    "model": model,
                    "translateLatencyMs": latency,
                    "sixG": sixg,
                    "sixGError": sixg_err,
                },
            )
            return

        self._send_json(404, {"ok": False, "error": "Not found"})


if __name__ == "__main__":
    port = int(os.getenv("LOCAL_PREVIEW_PORT", "8090"))
    server = ThreadingHTTPServer(("127.0.0.1", port), Handler)
    print(f"[Yerel Önizleme] http://localhost:{port} adresinde çalışıyor", flush=True)
    server.serve_forever()
