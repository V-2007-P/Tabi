"""Phase 3B tests: Production configuration validation, cookie security, and CORS hardening."""

import os
import unittest

from app.core.auth import resolve_cookie_config
from app.core.config import Settings, validate_production_config


class Phase3BProdConfigTests(unittest.TestCase):
    def _valid_prod_settings(self, **overrides) -> Settings:
        key_hex = os.urandom(32).hex()
        base = dict(
            environment="production",
            database_url="postgresql+asyncpg://tabi_prod:StrongDbPass99@db:5432/tabi_prod",
            sync_database_url="postgresql://tabi_prod:StrongDbPass99@db:5432/tabi_prod",
            redis_url="redis://redis:6379/0",
            tabi_recovery_key=key_hex,
            smtp_host="smtp.gmail.com",
            smtp_port=587,
            smtp_username="tabi@gmail.com",
            smtp_password="dummy-app-password",
            smtp_from_email="Tabi <tabi@gmail.com>",
            smtp_use_tls=True,
            gemini_api_key="dummy_gemini_test_key",
            frontend_origin="https://tabi.example",
            frontend_allowed_origins="https://tabi.example,https://www.tabi.example",
            auth_cookie_secure=True,
            auth_cookie_samesite="lax",
        )
        base.update(overrides)
        return Settings(**base)

    def test_valid_production_settings_pass(self) -> None:
        cfg = self._valid_prod_settings()
        validate_production_config(cfg)
        cookie = resolve_cookie_config(cfg)
        self.assertTrue(cookie["secure"])
        self.assertTrue(cookie["httponly"])
        self.assertEqual(cookie["samesite"], "lax")

    def test_missing_or_malformed_recovery_key_fails_without_leaking_key(self) -> None:
        bad_key = "not-a-valid-key-secret-value"
        for val in ("", bad_key):
            cfg = self._valid_prod_settings(tabi_recovery_key=val)
            with self.assertRaises(RuntimeError) as ctx:
                validate_production_config(cfg)
            self.assertNotIn(bad_key, str(ctx.exception))

    def test_unsafe_db_creds_and_missing_required_secrets_rejected(self) -> None:
        cases = [
            {"database_url": "postgresql+asyncpg://tabi:tabi_secret@db:5432/tabi_db"},
            {"sync_database_url": "postgresql://tabi:tabi_secret@db:5432/tabi_db"},
            {"redis_url": ""},
            {"smtp_host": ""},
            {"smtp_port": 0},
            {"smtp_username": ""},
            {"smtp_password": ""},
            {"smtp_from_email": "invalid-sender"},
            {"gemini_api_key": ""},
            {"gemini_api_key": "your_gemini_api_key_here"},
            {"frontend_origin": "http://tabi.example"},
            {"frontend_allowed_origins": "https://tabi.example,*"},
            {"frontend_allowed_origins": "http://insecure.example"},
            {"auth_cookie_secure": False},
        ]
        for override in cases:
            cfg = self._valid_prod_settings(**override)
            with self.assertRaises(RuntimeError, msg=f"Expected failure for {override}"):
                validate_production_config(cfg)
