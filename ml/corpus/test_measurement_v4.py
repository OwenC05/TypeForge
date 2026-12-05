"""Check the shipped passages independently of the editorial allocation."""

from collections import Counter
import csv
import hashlib
import re
import unittest

import build_banks as v2
import build_measurement_v4 as v4
import build_pair_banks as v3
import report_measurement_v4


PAIRS = "th he in ou re er an to at on ng ar or ha ed yo st es te is ve en ea nd ne".split()
RELEASE = {
    "assessment-bank-v2.json": "b3425cbb22dcf1348f7a585c9ce0856b74428c0e1b49b18acff602313827bb39",
    "practice-bank-v2.json": "7d81862fbd48c471706098d30a203215915e632cb74f70f6fdbeeefcbacbba4f",
    "manual-pairs-v2.json": "8fcf4c67204212266dbec29e4a57a63f8f457cdec9eea2cc785c7916f40333d2",
    "pair-bank-v3.json": "2b7c80009791791c104492cdf56b05bd69e41468045997f2296c5aa2c2c8bdce",
    "measurement-bank-v3.json": "e263ba23c9a56a9c25492497c7617df271504a464412b2662dd85ed7abfda888",
}


class MeasurementTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.bank = v3.read(v4.BANK.name)
        cls.data = cls.bank["pairs"]

    def test_immutable_predecessors(self):
        for name, digest in RELEASE.items():
            raw = (v2.OUTPUT / name).read_bytes()
            # v2 predates the v3 LF checkout attributes. Git can check out
            # the entire v2 file with CRLF on Windows. Hash its release bytes.
            if name.endswith("-v2.json") and b"\r\n" in raw:
                self.assertEqual(raw.count(b"\r\n"), raw.count(b"\n"), name)
                raw = raw.replace(b"\r\n", b"\n")
            self.assertEqual(hashlib.sha256(raw).hexdigest(), digest, name)

    def test_report_matches_published_forms(self):
        self.assertEqual((v2.HERE / "measurement-v4.md").read_text(encoding="utf-8"), report_measurement_v4.report())

    def test_opportunities_balance_and_editorial_manifest(self):
        self.assertEqual(list(self.data), PAIRS)
        self.assertEqual(self.bank["version"], "4")
        self.assertEqual(self.bank["sha256"], v2.SOURCE_SHA256)
        self.assertEqual(self.bank["licence"], "CC0-1.0")
        self.assertEqual(self.bank["minimumOccurrencesPerForm"], 30)
        with v4.REVIEW.open(encoding="utf-8", newline="") as handle:
            reviewed = list(csv.DictReader(handle, delimiter="\t"))
        actual = []
        for pair, entry in self.data.items():
            counts, lengths, carriers = [], [], []
            self.assertEqual(list(entry["forms"]), ["A", "B"])
            for form, passages in entry["forms"].items():
                words = Counter()
                for prompt in passages:
                    key, text = prompt["id"], prompt["text"]
                    self.assertRegex(key, r"^(?:tatoeba|typeforge-m)-[1-9][0-9]*$")
                    self.assertRegex(text, r"^[a-z]+(?: [a-z]+)+$")
                    self.assertTrue(30 <= len(text) <= 49, key)
                    self.assertIn(pair, text, key)
                    for word in text.split():
                        words[word] += len(re.findall(f"(?={pair})", word))
                    actual.append((key, pair, form, text))
                counts.append(words.total())
                lengths.append(sum(len(p["text"]) for p in passages))
                carriers.append(words)
            self.assertEqual(counts, entry["occurrences"], pair)
            self.assertGreaterEqual(min(counts), 30, pair)
            self.assertLessEqual(abs(counts[0] - counts[1]), 3, pair)
            self.assertLessEqual(10 * max(lengths), 11 * min(lengths), pair)
            for word in carriers[0].keys() | carriers[1].keys():
                self.assertLessEqual(abs(carriers[0][word] - carriers[1][word]), 2, (pair, word))
        self.assertTrue(all(row["reason"].strip() for row in reviewed))
        self.assertEqual(actual, [(r["id"], r["pair"], r["form"], r["text"]) for r in reviewed])
        self.assertEqual(len(actual), len({row[0] for row in actual}))
        self.assertEqual(len(actual), len({row[3] for row in actual}))

    def test_global_freshness_including_real_text_and_word_drills(self):
        originals = v4.other_passages()
        ids = {key for key, _ in originals}
        self.assertTrue({"practice-001", "assessment-040", "task-150"}.issubset(ids))
        near = v2.NearDuplicates()
        for text in sorted({text for _, text in originals}):
            near.add(text, original=True)
        warmups = list(v4.warmup_vocabularies())
        for entry in self.data.values():
            for prompts in entry["forms"].values():
                for prompt in prompts:
                    key, text = prompt["id"], prompt["text"]
                    self.assertNotIn(key, ids)
                    ids.add(key)
                    self.assertTrue(near.add(text), (key, text))
                    self.assertFalse(v4.near_possible_warmup(text, warmups), (key, text))
        # A possible generated line and its one-word edit both trip the guard.
        words = v3.read("pair-bank-v3.json")["warmupWords"]["th"][:5]
        self.assertTrue(v4.near_possible_warmup(" ".join(words), warmups))
        self.assertTrue(v4.near_possible_warmup(" ".join(["read", *words[1:]]), warmups))

    def test_retain_each_fresh_v3_reservation_with_its_owner(self):
        old = v3.read("measurement-bank-v3.json")
        by_id = {p["id"]: p["text"] for p in old["sentences"]}
        real = v3.read("real-text-v1.json")
        real_ids = {p["id"] for form in ("practice", "assessment") for p in real[form]}
        near = v2.NearDuplicates()
        for key, text in v4.other_passages():
            if key in real_ids:
                near.add(text, original=True)
        for pair in PAIRS:
            ids = {p["id"] for form in self.data[pair]["forms"].values() for p in form}
            for number in old["pairs"][pair]:
                key = f"tatoeba-{number}"
                self.assertEqual(key in ids, key not in real_ids and near.add(by_id[key]), (pair, key))
            if pair in ("in", "ou"):
                self.assertLessEqual(ids, by_id.keys(), pair)

    @unittest.skipUnless((v2.CACHE / v2.SOURCE_URL.rsplit("/", 1)[1]).is_file(), "pinned CC0 export is not cached")
    def test_byte_identical_rebuild_from_pinned_export(self):
        self.assertEqual(v4.encoded(v4.build()), v4.BANK.read_bytes())
