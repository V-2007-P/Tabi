import unittest
from datetime import date, timedelta
from unittest.mock import AsyncMock, MagicMock, patch

from app.agent.nodes import discover_node, get_catalog_index, inspect_node, route_entry
from app.db.session import engine
from app.services.property_matcher import (
    phonetic_key,
    resolve_property_clarification_reply,
    resolve_property_mention,
)
from app.services.voice import MAX_AUDIO_BYTES, MAX_AUDIO_DURATION_MS, transcribe_audio_bytes


class Phase5VoiceAndPropertyMatchingTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self) -> None:
        await engine.dispose()

    async def asyncTearDown(self) -> None:
        await engine.dispose()

    async def test_1_voice_transcription_validation_and_gemini_model(self) -> None:
        # Empty audio
        res_empty = await transcribe_audio_bytes(b"", mime_type="audio/webm")
        self.assertEqual(res_empty["error_code"], "empty_audio")
        self.assertEqual(res_empty["transcript"], "")

        # Invalid MIME format
        res_mime = await transcribe_audio_bytes(b"1234", mime_type="image/png")
        self.assertEqual(res_mime["error_code"], "invalid_audio_format")

        # Oversized audio
        res_big = await transcribe_audio_bytes(b"x" * (MAX_AUDIO_BYTES + 1), mime_type="audio/webm")
        self.assertEqual(res_big["error_code"], "audio_too_large")

        # Overlong duration
        res_long = await transcribe_audio_bytes(
            b"valid-audio-bytes",
            mime_type="audio/webm",
            duration_ms=MAX_AUDIO_DURATION_MS + 1000,
        )
        self.assertEqual(res_long["error_code"], "audio_too_long")

        # Successful transcription with configured gemini-3.5-transcribe
        mock_resp = MagicMock()
        mock_resp.text = "Show me Manali Deodar Glass Chalet"
        mock_client = MagicMock()
        mock_client.aio.models.generate_content = AsyncMock(return_value=mock_resp)
        with patch("app.services.voice.settings.gemini_api_key", "test-key"), patch(
            "google.genai.Client", return_value=mock_client
        ):
            res_ok = await transcribe_audio_bytes(b"fake-webm-bytes", mime_type="audio/webm")
        self.assertEqual(res_ok["transcript"], "Show me Manali Deodar Glass Chalet")
        self.assertEqual(res_ok["mode"], "gemini-3.5-transcribe")

        # Processing / provider failure
        mock_client_err = MagicMock()
        mock_client_err.aio.models.generate_content = AsyncMock(side_effect=RuntimeError("upstream failure"))
        with patch("app.services.voice.settings.gemini_api_key", "test-key"), patch(
            "google.genai.Client", return_value=mock_client_err
        ):
            res_err = await transcribe_audio_bytes(b"fake-webm-bytes", mime_type="audio/webm")
        self.assertEqual(res_err["mode"], "error")
        self.assertEqual(res_err["transcript"], "")
        self.assertTrue(bool(res_err.get("error")))

    async def test_2_property_matching_exact_partial_phonetic_ambiguous_and_none(self) -> None:
        catalog = await get_catalog_index()
        self.assertGreaterEqual(len(catalog), 50)

        # Phonetic key checks
        self.assertEqual(phonetic_key("Stok"), phonetic_key("Stock"))
        self.assertEqual(phonetic_key("Deodar"), phonetic_key("Deodhar"))
        self.assertEqual(phonetic_key("Agonda"), phonetic_key("Agunda"))

        # Exact title match
        r_exact = resolve_property_mention("Show me Deodar Forest Glass Chalet", catalog)
        self.assertEqual(r_exact["status"], "exact")
        self.assertEqual(r_exact["match"]["slug"], "manali-deodar-glass-chalet")

        # Partial match
        r_partial = resolve_property_mention("I want to book Agonda Palm Cove", catalog)
        self.assertEqual(r_partial["status"], "exact")
        self.assertEqual(r_partial["match"]["slug"], "agonda-palolem-palm-cove-villa")

        # Descriptor + city match
        r_desc = resolve_property_mention("Find that glass chalet in Manali", catalog)
        self.assertEqual(r_desc["status"], "exact")
        self.assertEqual(r_desc["match"]["slug"], "manali-deodar-glass-chalet")

        # ASR phonetic variation -> confirm (not silent wrong selection)
        r_phonetic = resolve_property_mention("Show me Stock Valley Mudbrik", catalog)
        self.assertIn(r_phonetic["status"], ("confirm", "exact"))
        self.assertEqual(r_phonetic["match"]["slug"], "leh-stok-mudbrick-sanctuary")

        # Ambiguous generic multi-match
        synthetic_catalog = [
            {"id": "s1", "slug": "goa-palm-villa", "title": "Goa Palm Villa", "location": "Goa, India"},
            {"id": "s2", "slug": "kerala-palm-villa", "title": "Kerala Palm Villa", "location": "Kochi, India"},
        ]
        r_ambig = resolve_property_mention("Show me Palm Villa", synthetic_catalog)
        self.assertEqual(r_ambig["status"], "ambiguous")
        self.assertEqual(len(r_ambig["candidates"]), 2)

        # Clarification reply resolution
        st, chosen = resolve_property_clarification_reply("second", r_ambig["candidates"])
        self.assertEqual(st, "resolved")
        self.assertEqual(chosen["slug"], "kerala-palm-villa")

        # No-match: must NOT silently pick an unrelated property
        r_none = resolve_property_mention("Show me Atlantis Moonbase Resort", catalog)
        self.assertEqual(r_none["status"], "none")
        self.assertIsNone(r_none["match"])

    async def test_3_multi_turn_property_clarification_and_context_preservation(self) -> None:
        with patch("app.agent.nodes._call_gemini_text", new=AsyncMock(return_value=None)):
            ci = (date.today() + timedelta(days=30)).isoformat()
            co = (date.today() + timedelta(days=33)).isoformat()

            # Turn 1: ASR-garbled property name + dates + guests + budget
            r1 = await discover_node(
                {
                    "user_input": f"Show me Stock Valley Mudbrik for 2 guests from {ci} to {co} with ₹100,000 total trip budget",
                    "display_currency": "INR",
                }
            )
            # Either confirmed directly if high confidence or asks property_clarify;
            # if property_clarify, confirm in Turn 2 and verify dates/guests/budget are preserved!
            if r1["last_question_type"] == "property_clarify":
                self.assertGreater(len(r1["pending_property_candidates"]), 0)
                self.assertEqual(r1["trip_context"]["guests"], 2)
                self.assertEqual(r1["trip_context"]["total_budget"], 100000)
                self.assertEqual(
                    route_entry(
                        {
                            "user_input": "yes",
                            "last_question_type": "property_clarify",
                            "phase": "discover",
                        }
                    ),
                    "discover",
                )
                r2 = await discover_node(
                    {
                        "user_input": "yes",
                        "last_question_type": "property_clarify",
                        "pending_property_candidates": r1["pending_property_candidates"],
                        "trip_context": r1["trip_context"],
                        "candidate_stays": r1["candidate_stays"],
                        "display_currency": "INR",
                    }
                )
            else:
                r2 = r1

            self.assertIsNotNone(r2["selected_stay"])
            self.assertEqual(r2["selected_stay"]["slug"], "leh-stok-mudbrick-sanctuary")
            self.assertEqual(r2["trip_context"]["guests"], 2)
            self.assertEqual(r2["trip_context"]["total_budget"], 100000)
            self.assertEqual(r2["trip_context"]["check_in"], ci)
            self.assertEqual(r2["trip_context"]["check_out"], co)
            # Must NEVER auto-confirm a booking from voice/property match
            self.assertFalse(bool((r2.get("booking_draft") or {}).get("confirmed", False)))

            # Unknown property request in inspect_node -> asks to clarify, no silent wrong stay
            r_unknown = await inspect_node(
                {
                    "user_input": "Inspect Atlantis Moonbase Resort",
                    "display_currency": "INR",
                }
            )
            self.assertEqual(r_unknown["last_question_type"], "property_clarify")
            self.assertIsNone(r_unknown.get("selected_stay"))


if __name__ == "__main__":
    unittest.main()
