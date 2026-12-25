import io
import os
import tempfile
import time
from typing import Any
import httpx
from fastapi import HTTPException
from .config import settings

# Sunucu taraflı opsiyonel paketler (yüklü değilse zarif fallback)
try:
    from faster_whisper import WhisperModel  # type: ignore
except ImportError:
    WhisperModel = None

try:
    import edge_tts  # type: ignore
except ImportError:
    edge_tts = None

_WHISPER_MODEL: Any = None
_WHISPER_MODEL_NAME = os.getenv("WHISPER_MODEL", "base")
_WHISPER_DEVICE = os.getenv("WHISPER_DEVICE", "cpu")
_WHISPER_COMPUTE = os.getenv("WHISPER_COMPUTE_TYPE", "int8")

# Klonlanan aktif Cartesia Voice ID (bellek içi, KVKK uyumlu)
_ACTIVE_CLONED_VOICE_ID: str = settings.CARTESIA_DEFAULT_VOICE_ID

EDGE_VOICES: dict[str, str] = {
    "tr": "tr-TR-AhmetNeural",
    "en": "en-US-GuyNeural",
    "de": "de-DE-ConradNeural",
    "fr": "fr-FR-HenriNeural",
    "es": "es-ES-AlvaroNeural",
    "ar": "ar-SA-HamedNeural",
}


def get_speech_capabilities() -> dict[str, Any]:
    return {
        "serverSttAvailable": WhisperModel is not None,
        "serverTtsAvailable": bool(settings.has_cartesia_key() or edge_tts is not None),
        "voiceCloningAvailable": settings.has_cartesia_key(),
        "activeClonedVoiceId": _ACTIVE_CLONED_VOICE_ID or None,
    }


def _get_whisper_model() -> Any:
    global _WHISPER_MODEL
    if WhisperModel is None:
        raise HTTPException(
            status_code=503,
            detail="Sunucuda faster-whisper kurulu değil (pip install faster-whisper).",
        )
    if _WHISPER_MODEL is None:
        _WHISPER_MODEL = WhisperModel(
            _WHISPER_MODEL_NAME,
            device=_WHISPER_DEVICE,
            compute_type=_WHISPER_COMPUTE,
        )
    return _WHISPER_MODEL


async def transcribe_audio_bytes(
    audio_bytes: bytes, filename: str = "chunk.webm", language: str = "tr-TR"
) -> dict[str, Any]:
    """Tarayıcıdan gelen ses parçasını sunucuda Faster-Whisper ile yazıya döker."""
    model = _get_whisper_model()
    short_lang = language.split("-")[0].lower().strip() or None
    suffix = os.path.splitext(filename)[1] or ".webm"

    started = time.perf_counter()
    with tempfile.NamedTemporaryFile(delete=False, suffix=suffix) as tmp:
        tmp.write(audio_bytes)
        tmp_path = tmp.name

    try:
        segments, info = model.transcribe(
            tmp_path,
            language=short_lang,
            vad_filter=True,
            beam_size=1,
            condition_on_previous_text=False,
        )
        text = " ".join(seg.text.strip() for seg in segments if seg.text).strip()
        return {
            "text": text,
            "language": getattr(info, "language", short_lang or "auto"),
            "latencyMs": int((time.perf_counter() - started) * 1000),
            "engine": f"faster-whisper ({_WHISPER_MODEL_NAME})",
        }
    finally:
        if os.path.exists(tmp_path):
            os.remove(tmp_path)


async def clone_voice_cartesia(
    audio_bytes: bytes,
    filename: str = "sample.webm",
    name: str = "User-Voice",
    language: str = "tr",
) -> dict[str, Any]:
    """Cartesia Sonic Instant Voice Cloning (POST /voices/clone/clip).
    5-10 sn'lik ses örneğinden konuşmacının ses kimliğini çıkarır.
    """
    global _ACTIVE_CLONED_VOICE_ID
    if not settings.CARTESIA_API_KEY:
        raise HTTPException(
            status_code=503,
            detail="CARTESIA_API_KEY .env dosyasında tanımlı değil.",
        )

    short_lang = language.split("-")[0].lower().strip() or "tr"
    started = time.perf_counter()

    async with httpx.AsyncClient(timeout=30.0) as client:
        resp = await client.post(
            "https://api.cartesia.ai/voices/clone/clip",
            headers={
                "X-API-Key": settings.CARTESIA_API_KEY,
                "Cartesia-Version": settings.CARTESIA_API_VERSION,
            },
            data={"name": name, "language": short_lang},
            files={"clip": (filename, audio_bytes, "audio/webm")},
        )

    if resp.status_code >= 400:
        raise HTTPException(
            status_code=resp.status_code,
            detail=f"Cartesia klonlama hatası (HTTP {resp.status_code}): {resp.text}",
        )

    data = resp.json()
    voice_id = str(data.get("id") or data.get("voice_id") or "").strip()
    if not voice_id:
        raise HTTPException(status_code=502, detail=f"Cartesia geçerli voice_id döndürmedi: {data}")

    _ACTIVE_CLONED_VOICE_ID = voice_id
    return {
        "voiceId": voice_id,
        "name": name,
        "language": short_lang,
        "latencyMs": int((time.perf_counter() - started) * 1000),
    }


async def synthesize_speech_audio(
    text: str, lang: str = "en-US", rate: float = 1.0, voice_id: str = ""
) -> tuple[bytes, str]:
    """Öncelik sırası:
    1) Cartesia Sonic (~75-90ms): klonlanmış voice_id veya varsayılan sesle.
    2) Edge-TTS (ücretsiz Neural MP3 fallback).
    """
    clean = text.strip()
    if not clean:
        raise HTTPException(status_code=400, detail="Seslendirilecek metin boş olamaz.")

    short_lang = lang.split("-")[0].lower().strip() or "en"
    chosen_voice = voice_id.strip() or _ACTIVE_CLONED_VOICE_ID

    if settings.CARTESIA_API_KEY and chosen_voice:
        async with httpx.AsyncClient(timeout=20.0) as client:
            resp = await client.post(
                "https://api.cartesia.ai/tts/bytes",
                headers={
                    "X-API-Key": settings.CARTESIA_API_KEY,
                    "Cartesia-Version": settings.CARTESIA_API_VERSION,
                    "Content-Type": "application/json",
                },
                json={
                    "model_id": settings.CARTESIA_MODEL_ID,
                    "transcript": clean,
                    "language": short_lang,
                    "voice": {"mode": "id", "id": chosen_voice},
                    "output_format": {
                        "container": "wav",
                        "encoding": "pcm_s16le",
                        "sample_rate": 24000,
                    },
                },
            )
        if resp.status_code < 400 and resp.content:
            return resp.content, "audio/wav"

    # Fallback: Edge-TTS
    if edge_tts is None:
        raise HTTPException(
            status_code=503,
            detail="Sunucuda ne Cartesia API anahtarı ne de edge-tts kurulu.",
        )

    voice = EDGE_VOICES.get(short_lang, "en-US-GuyNeural")
    pct = max(-40, min(60, int(round((rate - 1.0) * 100))))
    rate_str = f"{pct:+d}%"

    communicate = edge_tts.Communicate(clean, voice=voice, rate=rate_str)
    buf = io.BytesIO()
    async for chunk in communicate.stream():
        if chunk["type"] == "audio":
            buf.write(chunk["data"])
    return buf.getvalue(), "audio/mpeg"
