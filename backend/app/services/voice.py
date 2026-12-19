"""Multimodal voice service (dedicated Gemini STT under llm_guard + browser-speech TTS)."""

import time
from typing import Any

from app.core.config import settings
from app.services.llm_guard import invoke_with_backoff


def _classify_stt_error(exc: Exception) -> tuple[str, str]:
    status_code = getattr(exc, "status_code", None) or getattr(
        getattr(exc, "response", None), "status_code", None
    )
    msg = str(exc).lower()

    if status_code in (401, 403) or any(
        tok in msg for tok in ("401", "403", "invalid api key", "api_key_invalid", "permission")
    ):
        return "invalid_credentials", "Voice transcription credentials are invalid or unauthorized."

    if status_code == 429 or any(
        tok in msg for tok in ("429", "resource exhausted", "quota", "rate limit")
    ):
        return "quota_exhausted", "Voice transcription quota is temporarily exhausted. Please try again shortly."

    if "timeout" in msg or "timed out" in msg or "deadline" in msg:
        return "timeout", "Voice transcription timed out. Please try again."

    if status_code in (404, 503) or any(
        tok in msg for tok in ("404", "not found", "503", "unavailable", "not supported")
    ):
        return "model_unavailable", "Voice transcription model is currently unavailable."

    if status_code == 400 or any(tok in msg for tok in ("400", "invalid_argument", "malformed")):
        return "invalid_audio_format", "Audio format could not be processed. Please try recording again."

    return "transcription_failed", "Could not transcribe audio. Please try again."


def _is_model_fallback_eligible(exc: Exception) -> bool:
    status_code = getattr(exc, "status_code", None) or getattr(
        getattr(exc, "response", None), "status_code", None
    )
    if status_code == 404:
        return True
    msg = str(exc).lower()
    if any(tok in msg for tok in ("401", "403", "invalid api key", "api_key_invalid")):
        return False
    return any(tok in msg for tok in ("404", "not found", "not supported", "model_not_found"))


def _normalize_audio_mime(mime_type: str | None) -> str:
    raw = (mime_type or "audio/webm").split(";")[0].strip().lower()
    return raw or "audio/webm"


MAX_AUDIO_BYTES = 10 * 1024 * 1024  # 10 MB server-side cap
MAX_AUDIO_DURATION_MS = 120_000  # 2 minutes max recording duration


def _is_valid_audio_mime(base_mime: str) -> bool:
    if base_mime.startswith("audio/"):
        return True
    return base_mime in ("video/webm", "application/octet-stream")


async def transcribe_audio_bytes(
    audio_bytes: bytes,
    mime_type: str = "audio/webm",
    language: str = "en",
    duration_ms: int | None = None,
) -> dict[str, Any]:
    """Transcribe uploaded audio via GEMINI_TRANSCRIBE_MODEL with fallback to GEMINI_CHAT_MODEL on 404."""
    started = time.perf_counter()

    if not audio_bytes:
        elapsed_ms = int((time.perf_counter() - started) * 1000)
        return {
            "transcript": "",
            "mode": "error",
            "duration_ms": elapsed_ms,
            "error_code": "empty_audio",
            "error": "No audio detected. Please try again.",
        }

    if len(audio_bytes) > MAX_AUDIO_BYTES:
        elapsed_ms = int((time.perf_counter() - started) * 1000)
        return {
            "transcript": "",
            "mode": "error",
            "duration_ms": elapsed_ms,
            "error_code": "audio_too_large",
            "error": "Audio recording exceeds the 10 MB limit. Please record a shorter message.",
        }

    if duration_ms is not None and duration_ms > MAX_AUDIO_DURATION_MS:
        elapsed_ms = int((time.perf_counter() - started) * 1000)
        return {
            "transcript": "",
            "mode": "error",
            "duration_ms": elapsed_ms,
            "error_code": "audio_too_long",
            "error": "Audio recording exceeds the 2-minute limit. Please record a shorter message.",
        }

    base_mime = _normalize_audio_mime(mime_type)
    if not _is_valid_audio_mime(base_mime):
        elapsed_ms = int((time.perf_counter() - started) * 1000)
        return {
            "transcript": "",
            "mode": "error",
            "duration_ms": elapsed_ms,
            "error_code": "invalid_audio_format",
            "error": f"Unsupported audio format: {base_mime}",
        }

    api_key = (settings.gemini_api_key or "").strip()
    if not api_key or api_key == "your_gemini_api_key_here":
        elapsed_ms = int((time.perf_counter() - started) * 1000)
        return {
            "transcript": "",
            "mode": "error",
            "duration_ms": elapsed_ms,
            "error_code": "invalid_credentials",
            "error": "Gemini API key is not configured for voice transcription.",
        }

    try:
        from google import genai
        from google.genai import types

        client = genai.Client(api_key=api_key)
        prompt = (
            f"Transcribe this spoken travel query accurately in language '{language}'. "
            "Return only the plain transcript text without quotes or commentary."
        )
        audio_part = types.Part.from_bytes(
            data=audio_bytes,
            mime_type=base_mime,
        )

        async def _transcribe_with_model(model_name: str) -> str | None:
            resp = await client.aio.models.generate_content(
                model=model_name,
                contents=[prompt, audio_part],
            )
            text = (resp.text or "").strip()
            return text or None

        try:
            transcript = await invoke_with_backoff(
                _transcribe_with_model,
                settings.gemini_transcribe_model,
                raise_on_error=True,
            )
            if transcript:
                elapsed_ms = int((time.perf_counter() - started) * 1000)
                return {
                    "transcript": transcript,
                    "mode": settings.gemini_transcribe_model,
                    "duration_ms": elapsed_ms,
                }
            elapsed_ms = int((time.perf_counter() - started) * 1000)
            return {
                "transcript": "",
                "mode": "error",
                "duration_ms": elapsed_ms,
                "error_code": "empty_transcript",
                "error": "No speech detected in audio. Please try again.",
            }
        except Exception as primary_exc:
            if _is_model_fallback_eligible(primary_exc):
                try:
                    transcript = await invoke_with_backoff(
                        _transcribe_with_model,
                        settings.gemini_chat_model,
                        raise_on_error=True,
                    )
                    if transcript:
                        elapsed_ms = int((time.perf_counter() - started) * 1000)
                        return {
                            "transcript": transcript,
                            "mode": settings.gemini_chat_model,
                            "duration_ms": elapsed_ms,
                        }
                    elapsed_ms = int((time.perf_counter() - started) * 1000)
                    return {
                        "transcript": "",
                        "mode": "error",
                        "duration_ms": elapsed_ms,
                        "error_code": "empty_transcript",
                        "error": "No speech detected in audio. Please try again.",
                    }
                except Exception as fallback_exc:
                    err_code, err_msg = _classify_stt_error(fallback_exc)
                    elapsed_ms = int((time.perf_counter() - started) * 1000)
                    return {
                        "transcript": "",
                        "mode": "error",
                        "duration_ms": elapsed_ms,
                        "error_code": err_code,
                        "error": err_msg,
                    }

            err_code, err_msg = _classify_stt_error(primary_exc)
            elapsed_ms = int((time.perf_counter() - started) * 1000)
            return {
                "transcript": "",
                "mode": "error",
                "duration_ms": elapsed_ms,
                "error_code": err_code,
                "error": err_msg,
            }
    except Exception as exc:
        err_code, err_msg = _classify_stt_error(exc)
        elapsed_ms = int((time.perf_counter() - started) * 1000)
        return {
            "transcript": "",
            "mode": "error",
            "duration_ms": elapsed_ms,
            "error_code": err_code,
            "error": err_msg,
        }


async def synthesize_speech_payload(
    text: str,
    voice_style: str = "editorial",
) -> dict[str, Any]:
    """Return TTS metadata so frontend can speak via Web Speech API cleanly."""
    return {
        "mode": "browser-speech",
        "text": text,
        "voice_style": voice_style,
    }
