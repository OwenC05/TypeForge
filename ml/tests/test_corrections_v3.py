"""Synthetic checks for U5 matching, chronology, browser decisions and censored horizons."""

import json
import math
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import numpy as np

from ml.analysis import corrections_v3 as fit
from ml.analysis import corrections_v3_validation as val
from ml.coach.model import PAIRS, Model, Speed
from ml.coach.replay import Intervals, replay_person
from ml.coach.validation import ROOT
from ml.eligibility_v2 import Measurement, Replay
from ml.full_archive.ingest import sha_file
from ml.tests.test_dataset_v2 import fixture


def measurement(pair="ab", ms=100, end=1, *, first=True, error=False, post=None, pre=None):
    return Measurement(pair, end, ms, first, error, post, pre, None)


def section(target, typed, *, final=None, duration=4000):
    rows = []
    for i, char in enumerate(typed):
        code = {"<": 8, "^": 16}.get(char, ord(char.upper()))
        rows.append({"PARTICIPANT_ID": "p", "TEST_SECTION_ID": "s", "SENTENCE": target,
                     "USER_INPUT": target if final is None else final,
                     "PRESS_TIME": duration * i / (len(typed) - 1),
                     "KEYSTROKE_ID": i, "KEYCODE": code, "LETTER": char})
    return fit.study_trial("s", target, rows[0]["USER_INPUT"], "qwerty", "full", rows[::-1])


def simple_model():
    zeros = np.zeros(PAIRS)
    speed = Speed(0.0, -1.0, 1.0, zeros, zeros, np.ones(PAIRS))
    return Model(speed, np.full(PAIRS, 0.25), np.full(PAIRS, 0.75))


def pair_totals(pair, count, log_sum):
    n, sums = np.zeros(PAIRS), np.zeros(PAIRS)
    n[pair], sums[pair] = count, log_sum
    return n, sums


def intervals(order, pairs, y):
    return Intervals(np.array(order, dtype=int), np.array(pairs, dtype=int), np.array(y), np.ones(len(y), dtype=int))


class OffsetTests(unittest.TestCase):
    def test_window_and_distance_include_only_correct_first_attempts(self):
        for post, pre, expected in [(1, None, None), (None, 2, None), (3, None, 0), (4, 10, 0),
                                    (9, 5, 1), (10, 9, 1), (None, 10, 2), (12, None, 2)]:
            with self.subTest(post=post, pre=pre):
                self.assertEqual(fit.distance_band(measurement(post=post, pre=pre)), expected)
        self.assertIsNone(fit.distance_band(measurement(first=False, pre=20)))
        self.assertIsNone(fit.distance_band(measurement(error=True, post=20)))

    def test_exact_final_and_whole_sentence_observable_speed(self):
        target = "abcdefghijklmnopqrst"
        typed = "^" + target[:8] + "z<" + target[8:]
        for ms, speed in ((6001, 0), (6000, 1), (3001, 1), (3000, 2)):
            t = section(target, typed, duration=ms)
            self.assertEqual(t.speed, speed)
            self.assertEqual([m.end for m, _ in t.extra], [1, 2, 3, 4, 5, *range(11, 20)])
        wrong = section(target, typed[:-1] + "z", final=target[:-1] + "z")
        self.assertEqual((wrong.speed, wrong.extra), (None, []))
        failed = section(target, typed, final="disagrees with the replay")
        self.assertEqual((failed.audit.reason, failed.extra), ("final-mismatch", []))
        self.assertTrue(section(target, target).audit.clean_copy)
        self.assertEqual(section(target, target).extra, [])

    def test_sole_clean_reference_matches_only_the_same_intended_pair(self):
        clean = fit.Trial("clean", Replay(None, True, (measurement(),)), None, [])
        ab, cd = measurement(ms=200), measurement(pair="cd")
        edited = fit.Trial("edit", Replay(None, False, (ab, cd)), 2, [(ab, 0), (cd, 1)])
        n, sums = fit.matched_residuals("p", [clean, edited])
        self.assertEqual((n.sum(), n[2, 0]), (1, 1))
        self.assertAlmostEqual(sums[2, 0], math.log(2))
        self.assertEqual(fit.matched_residuals("q", [edited])[0].sum(), 0)
        offsets = np.zeros((3, 3))
        offsets[2, 0] = -0.1
        actual = val.extra_intervals([clean, edited], offsets)
        self.assertEqual(actual.order.tolist(), [1, 1])
        self.assertAlmostEqual(actual.y[0], math.log(200) + 0.1)

    def test_offsets_average_people_and_supply_empty_cell_fallbacks(self):
        c = fit.Calibration()
        for count, residual in ((100, 0.4), (1, -0.2)):
            n, total = np.zeros((3, 3), dtype=int), np.zeros((3, 3))
            n[0, 1], total[0, 1] = count, count * residual
            c.add(n, total)
        np.testing.assert_allclose(c.offsets(), 0.1)
        self.assertEqual(c.typists[-1, -1], 2)
        n, total = np.zeros((3, 3), dtype=int), np.zeros((3, 3))
        n[1, 1], total[1, 1] = 1, 1
        c.add(n, total)
        self.assertAlmostEqual(c.offsets()[1, 1], (1 + 50 * 0.4) / 51)

    def test_development_lists_only_and_historical_disjointness(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            prior, manifest_sha = fixture(root)
            with patch.object(fit, "MANIFEST_SHA", sha_file(prior / "manifest.json")), \
                    patch.object(fit, "INGEST_SHA256", manifest_sha):
                for split in ("train", "validation"):
                    _, original, ids, shards, _ = fit.development_inputs(prior, root, split)
                    self.assertEqual(list(shards), [f"{split}/0000.npz"])
                    people = list(fit.archive_people(root / "ingest-v1" / next(iter(shards)),
                                                     next(iter(shards.values())), ids, skip=original))
                    self.assertTrue(all(pid not in original for _, pid, _ in people))
                for split in ("test", "legacy_test", "../train"):
                    with self.assertRaisesRegex(ValueError, "only development"):
                        fit.development_inputs(prior, root, split)
                with self.assertRaisesRegex(ValueError, "read-only"):
                    fit.check_output(prior / "raw/overwrite", prior, root / "ingest-v1")


class ValidationTests(unittest.TestCase):
    def test_later_targets_and_mask_are_clean_in_both_arms(self):
        # Eight typed, cut at four. Only pair 0 has two clean observations in both halves.
        clean = intervals([1, 3, 3, 4, 5, 5, 6], [0, 0, 1, 0, 0, 1, 1], [1, 2, 9, 3, 3, 7, 8])
        early = intervals([2, 2], [0, 1], [2, 3])
        both = intervals([2, 2, 5], [0, 1, 0], [2, 3, 99])
        model = simple_model()
        cells, baseline, extra = val.later_errors(model, clean, early, 8)
        self.assertEqual(cells, 1)
        self.assertEqual((cells, baseline, extra), val.later_errors(model, clean, both, 8))
        self.assertNotEqual(baseline, extra)
        clean.position = np.where(clean.pair == 0, 1, 2)
        ridge = np.zeros(PAIRS + 6), 0, 0
        original = replay_person(model, model, ridge, np.ones(PAIRS), clean, both,
                                 np.isin(np.arange(8), clean.order), ["aab"] * 4, 50)
        self.assertEqual((cells, baseline, extra), (original["cells"], original["mae_L5"], original["mae_D2"]))
        missing = intervals([], [], [])
        self.assertEqual(val.later_errors(model, missing, both, 8)[0], 0)

    def test_historical_fit_fixture_matches_each_browser_prefix(self):
        table = json.loads((ROOT / "typing-app/client/src/generated/coach-model.json").read_bytes())
        model, frequency = val.shipped_model(table)
        fixture_data = json.loads((ROOT / "ml/fixtures/fit-check-parity.json").read_bytes())
        self.assertEqual(table["modelSha256"], fixture_data["modelSha256"])
        for case in fixture_data["cases"]:
            prefix = val.CoachPrefix(model, frequency)
            for sentence, expected in zip(case["sentences"], case["expected"], strict=True):
                n, sums = np.zeros(PAIRS), np.zeros(PAIRS)
                for pair, values in sentence.items():
                    p = (ord(pair[0]) - 97) * 26 + ord(pair[1]) - 97
                    n[p], sums[p] = values["count"], values["logSum"]
                prefix.append(n, sums)
                self.assertEqual(prefix.checks[-1] if prefix.checks else (0, 0),
                                 (expected["checks"], expected["inside"]), case["name"])

    @unittest.skipUnless(shutil.which("node") or shutil.which("node.exe"), "requires the client Node runtime")
    def test_actual_browser_coach_agrees_on_every_synthetic_prefix(self):
        table = json.loads((ROOT / "typing-app/client/src/generated/coach-model.json").read_bytes())
        prefix = val.CoachPrefix(*val.shipped_model(table))
        history, expected = [], []
        pairs = ["th", "er", "in", "ed", "he"]
        for i in range(225):
            n, sums, packet = np.zeros(PAIRS), np.zeros(PAIRS), {}
            if i % 13:
                for j, name in enumerate(pairs):
                    p = (ord(name[0]) - 97) * 26 + ord(name[1]) - 97
                    n[p] = 2 + (i + j) % 3
                    change = (-1) ** (i + j) * 1.6 if i < 14 else (0.55 if j == 0 else -0.15)
                    sums[p] = n[p] * (table["a"][p] + change)
                    packet[name] = {"count": int(n[p]), "logSum": sums[p]}
            history.append({"submitted": True, "eligible": True, "pairs": packet})
            pick = prefix.append(n, sums)
            focus = None if pick is None else chr(97 + pick // 26) + chr(97 + pick % 26)
            expected.append([focus, len(prefix.checks), sum(k for k, _ in prefix.checks),
                             sum(k for _, k in prefix.checks), prefix.stopped])
        js = """
            import { readFileSync } from 'node:fs';
            import { evaluateCoach } from './typing-app/client/src/coach.ts';
            const model = JSON.parse(readFileSync('typing-app/client/src/generated/coach-model.json'));
            const history = JSON.parse(readFileSync(0));
            const result = history.map((_, i) => {
                const { focus, fit } = evaluateCoach(model, history.slice(0, i + 1));
                return [focus?.pair ?? null, fit.sentences, fit.checks, fit.inside, fit.stopped];
            });
            process.stdout.write(JSON.stringify(result));
        """
        run = subprocess.run([shutil.which("node") or shutil.which("node.exe"), "--experimental-strip-types",
                              "--input-type=module", "-e", js], input=json.dumps(history), cwd=ROOT,
                             capture_output=True, check=True, text=True)
        self.assertEqual(json.loads(run.stdout), expected)
        self.assertTrue(any(row[0] is not None for row in expected))
        self.assertTrue(any(row[-1] for row in expected))
        self.assertFalse(expected[-1][-1])

    def test_fit_warmup_boundary_recovery_and_history_eviction(self):
        prefix = val.CoachPrefix(simple_model(), np.ones(PAIRS))
        empty, miss = pair_totals(0, 0, 0), pair_totals(0, 1, 99)
        prefix.append(*empty)
        for i in range(8):
            prefix.append(*pair_totals(i, 1, (i + 1) * 99))
            self.assertEqual(prefix.stopped, i == 7)
        prefix.checks.clear()
        prefix.checks.extend([(1, 1)] * 6 + [(3, 0)])
        # Exactly 7/10 checked pairs inside at the eighth checked sentence.
        p = 8
        prefix.append(*pair_totals(p, 1, prefix.state.prediction[p]))
        self.assertFalse(prefix.stopped)
        for _ in range(21):
            prefix.append(*pair_totals(0, 1, prefix.state.prediction[0]))
        self.assertEqual(len(prefix.checks), 20)
        self.assertFalse(prefix.stopped)
        for _ in range(200):
            prefix.append(*empty)
        self.assertEqual(prefix.counts.sum(), 0)
        self.assertEqual(len(prefix.checks), 20)
        self.assertIsNone(prefix.append(*miss))

    def test_issue_at_first_sentence_uses_one_based_counts_and_l5_bank(self):
        model = simple_model()
        clean = fit.Trial("c", Replay(None, True), None, [])
        rejected = fit.Trial("bad", Replay("unsupported-edit"), None, [])
        rows = intervals([1] * 12, [0] * 6 + [1] * 6, [5] * 6 + [0] * 6)
        result = val.score_person(model, np.ones(PAIRS), "p", [rejected, clean], rows, np.zeros((3, 3)))
        self.assertEqual((result.clean_hit, result.hit_clean_count, result.augmented_hit), (2, 1, 2))
        no_bank = val.score_person(model, np.zeros(PAIRS), "p", [rejected, clean], rows, np.zeros((3, 3)))
        self.assertEqual((no_bank.clean_hit, no_bank.augmented_hit), (0, 0))

    def test_short_followup_gives_bounds_and_can_still_prove_a_median_gain(self):
        rows = [val.Person(typed=15, clean=3, clean_hit=14, hit_clean_count=2, augmented_hit=8)]
        rows.extend(val.Person(typed=15, clean=2, augmented_hit=10) for _ in range(3))
        r = val.readiness(rows)
        self.assertEqual(r["clean_typed"]["quantile_lower"], [14, 16, 16])
        self.assertEqual(r["clean_typed"]["quantile_upper"], [14, None, None])
        self.assertEqual(r["clean_evidence"]["observed_recipient_quartiles"], [2, 2, 2])
        self.assertEqual(r["clean_by_200"]["waiting_share_bounds"], [0, 0.75])
        self.assertEqual(r["by_40_relative_gain_bounds"], [0, 3])
        self.assertEqual(r["median_relative_reduction_bounds"][0], 0.375)
        self.assertTrue(r["passed"])
        censored = val.readiness([val.Person(), val.Person(typed=15)])
        self.assertFalse(censored["passed"])
        self.assertEqual(censored["clean_by_40"]["unresolved"], 2)
        h = val.horizon(np.array([0, 0, 41, 40]), np.array([200, 15, 50, 41]), 40)
        self.assertEqual((h["known_issued"], h["known_waiting"], h["unresolved"]), (1, 2, 1))


if __name__ == "__main__":
    unittest.main()
