"""Unit tests for backend voice transcription, fallback, and error classification."""

import asyncio
import sys
import types
import unittest
from unittest.mock import AsyncMock, patch

from app.core.config import settings
from app.services import llm_guard, voice


class _HttpError(Exception):
    def __init__(self, message: str, status_code: int, retry_after: str | None = None):
        super().__init__(message)
        self.status_code = status_code
        self.response = types.SimpleNamespace(
            status_code=status_code,
            headers={"Retry-After": retry_after} if retry_after else {},
        )


class VoicePipelineTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self) -> None:
        self._orig_key = settings.gemini_api_key
        self._orig_transcribe = settings.gemini_transcribe_model
        self._orig_chat = settings.gemini_chat_model
        settings.gemini_api_key = "test-valid-key"
        settings.gemini_transcribe_model = "gemini-3.5-transcribe"
        settings.gemini_chat_model = "gemini-3.5-flash-lite"

    async def asyncTearDown(self) -> None:
        settings.gemini_api_key = self._orig_key
        settings.gemini_transcribe_model = self._orig_transcribe
        settings.gemini_chat_model = self._orig_chat

    def _install_fake_genai(self, generate_mock: AsyncMock):
        fake_client = types.SimpleNamespace(
            aio=types.SimpleNamespace(
                models=types.SimpleNamespace(generate_content=generate_mock)
            )
        )
        fake_types = types.SimpleNamespace(
            Part=types.SimpleNamespace(from_bytes=lambda data, mime_type: (data, mime_type))
        )
        fake_genai = types.SimpleNamespace(Client=lambda api_key: fake_client, types=fake_types)
        fake_google = types.SimpleNamespace(genai=fake_genai)
        return patch.dict(
            sys.modules,
            {
                "google": fake_google,
                "google.genai": fake_genai,
                "google.genai.types": fake_types,
            },
        )

    async def test_1_successful_gemini_transcription(self) -> None:
        gen = AsyncMock(return_value=types.SimpleNamespace(text="Quiet cabin in Manali"))
        with self._install_fake_genai(gen), patch(
            "app.services.llm_guard.acquire_llm_slot", new=AsyncMock(return_value=True)
        ):
            res = await voice.transcribe_audio_bytes(b"fake-audio", "audio/webm;codecs=opus", "en")
        self.assertEqual(res["transcript"], "Quiet cabin in Manali")
        self.assertEqual(res["mode"], "gemini-3.5-transcribe")
        self.assertNotIn("error_code", res)
        self.assertEqual(gen.await_count, 1)

    async def test_2_primary_404_falls_back_to_chat_model(self) -> None:
        async def _side_effect(model: str, contents):
            if model == "gemini-3.5-transcribe":
                raise _HttpError("404 model not found", 404)
            return types.SimpleNamespace(text="Beachfront villa in Goa")

        gen = AsyncMock(side_effect=_side_effect)
        with self._install_fake_genai(gen), patch(
            "app.services.llm_guard.acquire_llm_slot", new=AsyncMock(return_value=True)
        ):
            res = await voice.transcribe_audio_bytes(b"fake-audio", "audio/mp4", "en")
        self.assertEqual(res["transcript"], "Beachfront villa in Goa")
        self.assertEqual(res["mode"], "gemini-3.5-flash-lite")
        self.assertEqual(gen.await_count, 2)

    async def test_3_both_models_unavailable(self) -> None:
        gen = AsyncMock(side_effect=_HttpError("404 model not found", 404))
        with self._install_fake_genai(gen), patch(
            "app.services.llm_guard.acquire_llm_slot", new=AsyncMock(return_value=True)
        ):
            res = await voice.transcribe_audio_bytes(b"fake-audio", "audio/webm", "en")
        self.assertEqual(res["transcript"], "")
        self.assertEqual(res["mode"], "error")
        self.assertEqual(res["error_code"], "model_unavailable")
        self.assertEqual(gen.await_count, 2)

    async def test_4_invalid_api_key_no_retry_no_fallback(self) -> None:
        gen = AsyncMock(side_effect=_HttpError("401 API_KEY_INVALID", 401))
        with self._install_fake_genai(gen), patch(
            "app.services.llm_guard.acquire_llm_slot", new=AsyncMock(return_value=True)
        ):
            res = await voice.transcribe_audio_bytes(b"fake-audio", "audio/webm", "en")
        self.assertEqual(res["transcript"], "")
        self.assertEqual(res["error_code"], "invalid_credentials")
        self.assertEqual(gen.await_count, 1)

    async def test_5_quota_exhaustion(self) -> None:
        gen = AsyncMock()
        with self._install_fake_genai(gen), patch(
            "app.services.llm_guard.acquire_llm_slot", new=AsyncMock(return_value=False)
        ):
            res = await voice.transcribe_audio_bytes(b"fake-audio", "audio/webm", "en")
        self.assertEqual(res["transcript"], "")
        self.assertEqual(res["error_code"], "quota_exhausted")
        self.assertEqual(gen.await_count, 0)

    async def test_6_empty_audio(self) -> None:
        res = await voice.transcribe_audio_bytes(b"", "audio/webm", "en")
        self.assertEqual(res["transcript"], "")
        self.assertEqual(res["error_code"], "empty_audio")

    async def test_7_invalid_audio_format(self) -> None:
        res = await voice.transcribe_audio_bytes(b"hello", "text/plain", "en")
        self.assertEqual(res["transcript"], "")
        self.assertEqual(res["error_code"], "invalid_audio_format")

    async def test_8_timeout_and_retry_behavior(self) -> None:
        calls = 0

        async def _flaky(model: str, contents):
            nonlocal calls
            calls += 1
            if calls < 3:
                raise _HttpError("503 service unavailable timeout", 503, retry_after="0.05")
            return types.SimpleNamespace(text="Recovered after retry")

        gen = AsyncMock(side_effect=_flaky)
        with self._install_fake_genai(gen), patch(
            "app.services.llm_guard.acquire_llm_slot", new=AsyncMock(return_value=True)
        ):
            res = await voice.transcribe_audio_bytes(b"fake-audio", "audio/webm", "en")
        self.assertEqual(res["transcript"], "Recovered after retry")
        self.assertEqual(calls, 3)


if __name__ == "__main__":
    unittest.main()
