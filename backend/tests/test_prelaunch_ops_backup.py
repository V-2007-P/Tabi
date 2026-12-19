import fcntl
from pathlib import Path
import shutil
import sys
import tempfile
import unittest
from unittest.mock import MagicMock, patch

SCRIPTS_DIR = Path(__file__).resolve().parents[1] / "scripts"
if str(SCRIPTS_DIR.parent) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR.parent))

from scripts.backup_db import prune_old_backups, run_backup
from scripts.check_ops_health import evaluate_readiness_payload
from scripts.verify_backup_restore import verify_restore


class PrelaunchOpsBackupTests(unittest.TestCase):
    def test_1_backup_overlap_lock_and_disk_space_and_retention(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            bdir = Path(tmp)
            # 1. Overlap lock prevents concurrent backup
            lock_path = bdir / ".backup.lock"
            fh = lock_path.open("w", encoding="utf-8")
            fcntl.flock(fh.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
            try:
                res_lock = run_backup(backup_dir=bdir, db_url="postgresql://u:p@localhost:5432/db")
                self.assertEqual(res_lock["status"], "skipped_overlap")
            finally:
                fcntl.flock(fh.fileno(), fcntl.LOCK_UN)
                fh.close()

            # 2. Insufficient disk space fails safely
            with patch("scripts.backup_db.shutil.disk_usage", return_value=MagicMock(free=1024)):
                res_disk = run_backup(backup_dir=bdir, db_url="postgresql://u:p@localhost:5432/db")
                self.assertEqual(res_disk["status"], "failed")
                self.assertIn("disk space", res_disk["error"].lower())

            # 3. Retention pruning keeps newest N dumps
            for i in range(5):
                f = bdir / f"tabi_2026120{i}T000000Z.dump"
                f.write_bytes(b"PGDMP")
            removed = prune_old_backups(bdir, retention_count=2, retention_days=30)
            self.assertEqual(len(removed), 3)
            self.assertEqual(len(list(bdir.glob("tabi_*.dump"))), 2)

    def test_2_live_backup_and_isolated_restore_verification(self) -> None:
        if not shutil.which("pg_dump") and not shutil.which("docker"):
            self.skipTest("Neither pg_dump nor docker CLI available inside this container.")
        with tempfile.TemporaryDirectory() as tmp:
            bdir = Path(tmp)
            b_res = run_backup(backup_dir=bdir, retention_count=3, retention_days=7)
            self.assertEqual(b_res["status"], "success")
            dump_path = Path(b_res["file"])
            self.assertTrue(dump_path.exists())
            self.assertGreater(dump_path.stat().st_size, 0)

            r_res = verify_restore(dump_path)
            self.assertEqual(r_res["restore_status"], "passed")
            self.assertTrue(r_res["pgvector_enabled"])
            self.assertEqual(r_res["required_tables_found"], r_res["required_tables_expected"])
            self.assertGreaterEqual(r_res["stays_count"], 56)
            self.assertGreaterEqual(r_res["embedded_stays_count"], 56)
            self.assertGreaterEqual(r_res["room_types_count"], 56)
            # Original backup file must be preserved
            self.assertTrue(dump_path.exists())

    def test_3_ops_health_evaluation_detects_degradation_and_outbox_failures(self) -> None:
        healthy_payload = {
            "status": "ok",
            "database": "connected",
            "pgvector": True,
            "schema_ready": True,
            "redis": {"connected": True},
            "workers": {
                "email_outbox": {"status": "healthy", "consecutive_failures": 0},
                "recovery_cleanup": {"status": "healthy", "consecutive_failures": 0},
            },
            "email_outbox": {"failed_count": 0},
        }
        ok, alerts = evaluate_readiness_payload(
            healthy_payload,
            max_failed_outbox=2,
            backup_status={"status": "success"},
        )
        self.assertTrue(ok)
        self.assertEqual(alerts, [])

        degraded_payload = {
            "status": "degraded",
            "database": "connected",
            "pgvector": True,
            "schema_ready": True,
            "redis": {"connected": False},
            "workers": {
                "email_outbox": {"status": "unhealthy", "consecutive_failures": 3, "last_error": "timeout"},
            },
            "email_outbox": {"failed_count": 7},
        }
        ok2, alerts2 = evaluate_readiness_payload(
            degraded_payload,
            max_failed_outbox=2,
            backup_status={"status": "failed", "error": "disk full"},
        )
        self.assertFalse(ok2)
        self.assertTrue(any("Redis" in a for a in alerts2))
        self.assertTrue(any("email_outbox.failed_count=7" in a for a in alerts2))
        self.assertTrue(any("latest backup status=failed" in a for a in alerts2))


if __name__ == "__main__":
    unittest.main()
