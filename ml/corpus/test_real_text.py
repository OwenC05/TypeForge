import json
import re
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

from build_banks import CACHE, HERE, SOURCE_BYTES, SOURCE_URL, SOURCE_SHA256, source_rows, word_pattern
from build_real_text import BANK_PATH, build, encoded


class RealTextBank(unittest.TestCase):
    def test_builder_rejects_same_length_source_with_the_wrong_digest(self):
        with TemporaryDirectory() as tmp, patch("build_banks.CACHE", Path(tmp)):
            (Path(tmp) / SOURCE_URL.rsplit("/", 1)[1]).write_bytes(bytes(SOURCE_BYTES))
            with self.assertRaisesRegex(SystemExit, "differs from the pin"):
                build()

    def test_committed_bank(self):
        bank = json.loads(BANK_PATH.read_bytes())
        self.assertEqual(bank["sha256"], SOURCE_SHA256)
        blocked = word_pattern((HERE / "blocklist.txt").read_text(encoding="utf-8"))
        all_rows = bank["practice"] + bank["assessment"]
        self.assertEqual(len({row["id"] for row in all_rows}), 600)
        self.assertEqual(len({row["text"].lower() for row in all_rows}), 600)
        for group in [bank["practice"], bank["assessment"]]:
            self.assertEqual(len(group), 300)
            self.assertEqual(sum(p["id"].startswith("tatoeba-") for p in group), 225)
            text = " ".join(row["text"] for row in group)
            for mark in """',?":-""":
                self.assertIn(mark, text)
            self.assertRegex(text, r"[0-9]")
            for row in group:
                self.assertLessEqual(len(row["text"]), 49)
                self.assertIsNotNone(re.fullmatch(r"[!-~]+(?: [!-~]+)*", row["text"]))
                self.assertIsNone(blocked.search(row["text"].lower()))

    @unittest.skipUnless((CACHE / SOURCE_URL.rsplit("/", 1)[1]).exists(), "pinned offline export required")
    def test_exact_rebuild_and_original_punctuation(self):
        bank = build()
        self.assertEqual(encoded(bank).decode("ascii"), BANK_PATH.read_text(encoding="ascii"))
        rows = source_rows()
        authored = (HERE / "real-text-tasks.txt").read_text(encoding="ascii").splitlines()
        for p in bank["practice"] + bank["assessment"]:
            source, n = p["id"].split("-")
            expected = rows[int(n)] if source == "tatoeba" else authored[int(n) - 1]
            self.assertEqual(p["text"], expected)
