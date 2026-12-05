"""Score the frozen U5 rule on the full development validation assignment."""

import argparse
import json
import math
import time
from collections import Counter, deque
from dataclasses import dataclass
from pathlib import Path

import numpy as np

from ml.analysis.corrections_v3 import archive_people, check_output, development_inputs, matched_residuals, trial_counts, verified
from ml.analysis.eligibility_v2_bias import estimate as a2_effect, sha
from ml.coach.model import COACH_Z, GAP, MIN_COUNT, PAIRS, RANGE_Z, Model, Speed, suggestion, update
from ml.coach.replay import Intervals, binary_estimate, estimate
from ml.coach.validation import ROOT, grouped_intervals, text_hash
from ml.features import _pair_index
from ml.full_archive.ingest import sha_file, write_json

BANDS = {"<40": (0, 40), "40-<80": (40, 80), "80-<120": (80, 120), "120+": (120, math.inf)}
HISTORY_LIMIT, FIT_WINDOW, FIT_MIN_SENTENCES, FIT_THRESHOLD = 200, 20, 8, 0.70


def shipped_model(table):
    constants = table["MIN_COUNT"], table["GAP"], table["COACH_Z"], table["RANGE_Z"]
    if constants != (MIN_COUNT, GAP, COACH_Z, RANGE_Z):
        raise ValueError("Browser and Python L5 decision parameters disagree")
    # L5 update uses a and b. The separate L0 population baseline is never evaluated.
    speed = Speed(table["center"], table["low"], table["high"], np.full(PAIRS, np.nan),
                  np.array(table["a"]), np.array(table["b"]))
    return Model(speed, np.array(table["tau2"]), np.array(table["sigma2"])), np.array(table["frequency"])


class CoachPrefix:
    """Incremental evaluateCoach: 200 eligible sentences, 20 checked, stop at 8 below 70%."""

    def __init__(self, model, frequency):
        self.model, self.frequency = model, frequency
        self.history = deque(maxlen=HISTORY_LIMIT)
        self.checks = deque(maxlen=FIT_WINDOW)
        self.counts, self.sums = np.zeros(PAIRS), np.zeros(PAIRS)
        self.state = update(model, self.counts, self.sums)
        self.stopped = False

    def append(self, counts, sums):
        pairs = np.flatnonzero(counts)
        if self.history and len(pairs):
            m = counts[pairs]
            observed = sums[pairs] / m
            mean = self.state.prediction[pairs]
            radius = RANGE_Z * np.sqrt(self.state.variance[pairs] + self.model.sigma2[pairs] / m)
            inside = np.count_nonzero((mean - radius <= observed) & (observed <= mean + radius))
            self.checks.append((len(pairs), int(inside)))
        at_limit = len(self.history) == HISTORY_LIMIT
        self.history.append((counts, sums))
        if at_limit:
            # The browser folds the current slice oldest first, including empty eligible sentences.
            self.counts.fill(0)
            self.sums.fill(0)
            for n, total in self.history:
                self.counts += n
                self.sums += total
        else:
            self.counts += counts
            self.sums += sums
        self.state = update(self.model, self.counts, self.sums)
        self.stopped = (len(self.checks) >= FIT_MIN_SENTENCES and
                        sum(inside for _, inside in self.checks) / sum(n for n, _ in self.checks) < FIT_THRESHOLD)
        return None if self.stopped else suggestion(self.state, self.model, self.counts, self.frequency)


def extra_intervals(trials, offsets):
    order, pair, y, position = [], [], [], []
    for i, trial in enumerate(trials):
        for m, distance in trial.extra:
            order.append(i)
            pair.append(_pair_index(m.pair))
            y.append(math.log(m.ms) - offsets[trial.speed, distance])
            position.append(m.end)
    return Intervals(np.asarray(order, dtype=int), np.asarray(pair, dtype=int), np.asarray(y),
                     np.asarray(position, dtype=int))


def later_errors(model, clean, extra, trial_count):
    cut = trial_count // 2
    n, sums = clean.take(clean.order < cut).totals()
    m, targets = clean.take(clean.order >= cut).totals()
    cells = (n >= MIN_COUNT) & (m >= MIN_COUNT)
    if not cells.any():
        return 0, math.nan, math.nan
    observed = targets[cells] / m[cells]
    extra_n, extra_sums = extra.take(extra.order < cut).totals()
    clean_prediction = update(model, n, sums).prediction[cells]
    augmented = update(model, n + extra_n, sums + extra_sums).prediction[cells]
    return int(cells.sum()), float(np.abs(clean_prediction - observed).mean()), float(np.abs(augmented - observed).mean())


@dataclass
class Person:
    typed: int = 0
    clean: int = 0
    clean_hit: int = 0         # one-based all-sentence index, zero means censored
    hit_clean_count: int = 0   # clean-sentence index at that same first issue
    augmented_hit: int = 0
    matched: int = 0
    raw_residual: float = 0.0
    adjusted_residual: float = 0.0
    cells: int = 0
    clean_mae: float = math.nan
    augmented_mae: float = math.nan


def score_person(model, frequency, pid, trials, clean, offsets):
    result = Person(typed=len(trials))
    n, residuals = matched_residuals(pid, trials)
    result.matched = int(n.sum())
    result.raw_residual = float(residuals.sum())
    result.adjusted_residual = float(residuals.sum() - (n * offsets).sum())
    extra = extra_intervals(trials, offsets)
    result.cells, result.clean_mae, result.augmented_mae = later_errors(model, clean, extra, len(trials))
    clean_prefix, augmented_prefix = CoachPrefix(model, frequency), CoachPrefix(model, frequency)
    for order, trial in enumerate(trials):
        if trial.audit.clean_copy:
            result.clean += 1
            if result.clean_hit and result.augmented_hit:
                continue
            values = clean.take(clean.order == order).totals()
            if not result.clean_hit and clean_prefix.append(*values) is not None:
                result.clean_hit, result.hit_clean_count = order + 1, result.clean
        elif trial.extra and not result.augmented_hit:
            values = extra.take(extra.order == order).totals()
        else:
            continue
        if not result.augmented_hit and augmented_prefix.append(*values) is not None:
            result.augmented_hit = order + 1
    return result


def quantiles(values):
    """Inverse empirical CDF. None denotes an unbounded endpoint or an empty sample."""
    ordered = np.sort(values)
    result = []
    for probability in (0.25, 0.5, 0.75):
        value = ordered[math.ceil(len(ordered) * probability) - 1] if len(ordered) else math.inf
        result.append(int(value) if math.isfinite(value) else None)
    return result


def timing_bounds(issue, seen):
    hit = issue > 0
    return {"quantile_lower": quantiles(np.where(hit, issue, seen + 1)),
            "quantile_upper": quantiles(np.where(hit, issue, math.inf)),
            "observed_recipient_quartiles": quantiles(issue[hit])}


def horizon(issue, seen, limit):
    issued = int(np.count_nonzero((issue > 0) & (issue <= limit)))
    waiting = int(np.count_nonzero((issue > limit) | ((issue == 0) & (seen >= limit))))
    n = len(seen)
    return {"known_issued": issued, "known_waiting": waiting, "unresolved": n - issued - waiting,
            "followed_to_horizon": int(np.count_nonzero(seen >= limit)),
            "issued_share_bounds": [issued / n, 1 - waiting / n],
            "waiting_share_bounds": [waiting / n, 1 - issued / n]}


def readiness(rows):
    typed, clean, hit, hit_clean, augmented = (np.array([getattr(p, key) for p in rows]) for key in
                                                ("typed", "clean", "clean_hit", "hit_clean_count", "augmented_hit"))
    clean_time, augmented_time = timing_bounds(hit, typed), timing_bounds(augmented, typed)
    baseline_40, augmented_40 = horizon(hit, typed, 40), horizon(augmented, typed, 40)
    # Conservatively compare the extremes allowed by censoring. An infinite upper
    # baseline median permits a reduction arbitrarily close to one.
    base_low, base_high = clean_time["quantile_lower"][1], clean_time["quantile_upper"][1]
    aug_low, aug_high = augmented_time["quantile_lower"][1], augmented_time["quantile_upper"][1]
    median_gain = [1 - aug_high / base_low if aug_high is not None else None,
                   1 - aug_low / base_high if base_high is not None else 1.0]
    b_low, b_high = baseline_40["issued_share_bounds"]
    a_low, a_high = augmented_40["issued_share_bounds"]
    share_gain = [a_low / b_high - 1 if b_high else None, a_high / b_low - 1 if b_low else None]
    return {"assigned": len(rows), "followup_typed_histogram": dict(sorted(Counter(map(int, typed)).items())),
            "clean_typed": clean_time, "augmented_typed": augmented_time, "clean_evidence": timing_bounds(hit_clean, clean),
            "observed_clean": binary_estimate((hit > 0).astype(float)),
            "observed_augmented": binary_estimate((augmented > 0).astype(float)),
            "paired_observed_share_difference": estimate((augmented > 0).astype(float) - (hit > 0).astype(float)),
            "clean_by_40": baseline_40, "augmented_by_40": augmented_40, "clean_by_200": horizon(hit, typed, 200),
            "median_relative_reduction_bounds": median_gain, "by_40_relative_gain_bounds": share_gain,
            "passed": ((median_gain[0] is not None and median_gain[0] >= 0.25)
                       or (share_gain[0] is not None and share_gain[0] >= 0.20))}


def within(effect, limit):
    interval = effect["ci95"]
    return bool(interval is not None and -limit <= interval[0] and interval[1] <= limit)


def summarize(people, wpm):
    results = {}
    for band, (low, high) in {"all": (-math.inf, math.inf), **BANDS}.items():
        rows = [p for p, speed in zip(people, wpm, strict=True) if low <= speed < high]
        if not rows:
            results[band] = {"assigned": 0}
            continue
        matched = [p.matched for p in rows]
        raw = a2_effect(matched, [p.raw_residual for p in rows])
        adjusted = a2_effect(matched, [p.adjusted_residual for p in rows])
        mae = np.array([p.clean_mae for p in rows])
        aug = np.array([p.augmented_mae for p in rows])
        results[band] = {"assigned": len(rows), "C1": {"raw": raw, "adjusted": adjusted},
                         "C2": {"cells": sum(p.cells for p in rows), "clean": estimate(mae), "augmented": estimate(aug),
                                "paired_augmented_minus_clean": estimate(aug - mae)},
                         "readiness": readiness(rows)}
    all_rows = results["all"]
    c1 = within(all_rows["C1"]["adjusted"], 2)
    for name in ("<40", "40-<80", "80-<120"):
        group = results[name]
        if group["assigned"] and group["C1"]["adjusted"]["typists"] >= 100:
            c1 = c1 and within(group["C1"]["adjusted"], 3)
    c2_ci = all_rows["C2"]["paired_augmented_minus_clean"]["ci95"]
    gates = {"C1": c1, "C2": c2_ci is not None and c2_ci[1] <= 0.005, "C3": all_rows["readiness"]["passed"]}
    return {"bands": results, "gates": gates, "decision": "go" if all(gates.values()) else "no-go"}


def validate(data, archive, fit_path):
    started = time.perf_counter()
    fit = json.loads(fit_path.read_bytes())
    offsets = np.asarray(fit["log_ms_offsets"])
    if fit["rule"] != "U5-exact-2-2" or offsets.shape != (3, 3) or not np.isfinite(offsets).all():
        raise ValueError("Invalid frozen U5 fit")
    _, _, ids, shards, hashes = development_inputs(data, archive, "validation")
    reference_path = ROOT / "ml/coach/validation.json"
    reference = json.loads(reference_path.read_bytes())
    table_path = ROOT / "typing-app/client/src/generated/coach-model.json"
    table = json.loads(table_path.read_bytes())
    if (table["modelSha256"] != reference["training"]["model_sha256"]
            or table["trainSha256"] != reference["input_sha256"]["train.npz"]):
        raise ValueError("L5 fit mismatch")
    model, frequency = shipped_model(table)
    val_path = archive / "dataset-v2/validation.npz"
    hashes.update(validation_npz=verified(val_path, reference["input_sha256"]["validation.npz"]),
                  coach_table=sha_file(table_path), fitted_l5=table["modelSha256"],
                  b4_validation_lf=text_hash(reference_path), training_receipt=sha_file(fit_path),
                  offsets_f64le=sha(offsets.astype("<f8").tobytes()))
    with np.load(val_path, allow_pickle=False) as dataset:
        wpm = dataset["typist_avg_wpm_15"]
        length = dataset["typist_trials_replayed"]
        if not np.array_equal(dataset["typist_index"], np.arange(len(ids))) or not np.isfinite(wpm).all():
            raise ValueError("B3 speed roster mismatch")
        edges = np.r_[0, np.cumsum(length, dtype=int)]
        reasons = dataset["trial_reason"]
        clean_code = list(dataset["reason_labels"]).index("")
        clean, bounds = grouped_intervals(dataset, edges, reasons, clean_code)
    people = [Person() for _ in ids]
    totals = Counter(assigned=len(ids), shards=len(shards))
    for index, (path, digest) in enumerate(shards.items(), 1):
        for who, pid, trials in archive_people(archive / "ingest-v1" / path, digest, ids):
            clean_mask = reasons[edges[who]:edges[who + 1]] == clean_code
            if people[who].typed or not np.array_equal([t.audit.clean_copy for t in trials], clean_mask):
                raise ValueError("Raw replay disagrees with B3 trial ownership, eligibility or chronology")
            observed = clean.take(slice(bounds[who], bounds[who + 1]))
            people[who] = score_person(model, frequency, pid, trials, observed, offsets)
            totals.update(trial_counts(trials))
        if index % 20 == 0:
            print(f"Validation shards {index}/{len(shards)}", flush=True)
    if not np.array_equal(length, [p.typed for p in people]) or totals["clean_intervals"] != len(clean.y):
        raise ValueError("Validation follow-up or clean interval totals disagree with B3")
    results = summarize(people, wpm)
    baseline = results["bands"]["all"]["C2"]
    old = reference["bands"]["all"]
    if (baseline["cells"] != old["scored_cells"] or baseline["clean"]["typists"] != old["mae_L5"]["typists"]
            or not np.isclose(baseline["clean"]["mean"], old["mae_L5"]["mean"], rtol=0, atol=1e-12)):
        raise ValueError("Clean later-timing baseline disagrees with the original L5 validation")
    return {"task": "U5", "fit": fit, "validation_input_sha256": hashes, "validation": dict(totals),
            "validation_runtime_seconds": round(time.perf_counter() - started, 2), **results}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("data", type=Path)
    parser.add_argument("archive", type=Path)
    parser.add_argument("fit", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    check_output(args.output, args.data, args.archive, args.fit)
    write_json(args.output, validate(args.data, args.archive, args.fit))
