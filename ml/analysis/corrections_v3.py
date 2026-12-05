"""Fit U5 correction offsets on development training typists. Emit aggregates only."""

import argparse
import json
import math
import time
from collections import Counter, defaultdict
from concurrent.futures import ProcessPoolExecutor
from dataclasses import dataclass, field
from itertools import groupby
from pathlib import Path

import numpy as np

from ml.analysis.eligibility_v2_bias import MANIFEST_SHA, SEED, clean_pair_means, opposite_folds, sha, tsv
from ml.dataset_v2 import INGEST_SHA256
from ml.eligibility_v2 import Measurement, Replay, replay_aalto
from ml.full_archive.ingest import BLOCK, sha_file, write_json
from ml.split import partition_participants

SPEED_LABELS = ("<40", "40-<80", "80+")
DISTANCE_LABELS = ("3-4", "5-9", "10+")
PRIOR_TYPISTS = 50


def verified(path, expected):
    if sha_file(path) != expected:
        raise ValueError(f"SHA-256 mismatch for {path}")
    return expected


def member_digest(entries):
    return sha("".join(f"{name}\t{value}\n" for name, value in sorted(entries.items())).encode())


def check_output(path, *inputs):
    if any(path.resolve().is_relative_to(source.resolve()) for source in inputs):
        raise ValueError("Aggregate output must be separate from the read-only sources")


def development_inputs(data, archive, split):
    if split not in ("train", "validation"):
        raise ValueError("U5 can read only development splits")
    snapshot = archive / "ingest-v1"
    verified(data / "manifest.json", MANIFEST_SHA)
    verified(snapshot / "manifest.json", INGEST_SHA256)
    prior = json.loads((data / "manifest.json").read_bytes())
    manifest = json.loads((snapshot / "manifest.json").read_bytes())
    split_sha = verified(snapshot / "split-manifest.json", manifest["splitManifestSha256"])
    assignments = json.loads((snapshot / "split-manifest.json").read_bytes())
    if assignments["priorManifestFileSha256"] != MANIFEST_SHA or prior["seed"] != SEED:
        raise ValueError("Historical assignment pin mismatch")
    members = {Path(x["name"]).name: x["sha256"] for x in prior["members"]}
    original = partition_participants(
        [name.removesuffix("_keystrokes.txt") for name in members if name.endswith("_keystrokes.txt")],
        prior["seed"])
    roster_path = snapshot / split / "ids.txt"
    roster_sha = verified(roster_path, assignments["splits"][split]["sha256"])
    ids = roster_path.read_text(encoding="utf-8").splitlines()
    if len(set(ids)) != len(ids) or len(ids) != assignments["splits"][split]["participants"]:
        raise ValueError("Unexpected development roster")
    historical = {pid for pid, group in original.items() if group in ("train", "validation")}
    if set(original).intersection(ids) != (historical if split == "train" else set()):
        raise ValueError("Split overlaps the wrong historical participants")
    shards = {s["path"]: s["sha256"] for s in manifest["shards"] if Path(s["path"]).parent == Path(split)}
    if not shards:
        raise ValueError("Missing development shards")
    hashes = {"historical_manifest": MANIFEST_SHA, "ingest_manifest": INGEST_SHA256,
              "split_manifest": split_sha, "roster": roster_sha, "shard_list": member_digest(shards)}
    return members, original, ids, shards, hashes


def distance_band(m):
    if not m.first or m.error:
        return None
    nearest = min(x if x is not None else math.inf for x in (m.post, m.pre))
    if nearest <= 2:
        return None
    return 0 if nearest <= 4 else 1 if nearest <= 9 else 2


@dataclass
class Trial:
    section: str
    audit: Replay
    speed: int | None
    extra: list[tuple[Measurement, int]]


def study_trial(section, target, final, layout, keyboard, rows):
    audit = replay_aalto(rows, layout=layout, keyboard_type=keyboard)
    if audit.reason or audit.clean_copy or target != final:
        return Trial(section, audit, None, [])
    times = [float(row["PRESS_TIME"]) for row in rows]
    elapsed = max(times) - min(times)
    if elapsed <= 0:
        return Trial(section, audit, None, [])
    wpm = 12000 * len(target) / elapsed
    speed = int(wpm >= 40) + int(wpm >= 80)
    kept = [(m, band) for m in audit.measurements if (band := distance_band(m)) is not None]
    return Trial(section, audit, speed, kept)


def matched_residuals(pid, trials):
    """Nine cell counts and log sums for one typist, against opposite-fold clean references."""
    candidates = {t.section: t for t in trials if t.speed is not None}
    measurable = [(t.section, t.audit) for t in trials if t.audit.measurements
                  and (t.audit.clean_copy or t.speed is not None)]
    counts, sums = np.zeros((3, 3), dtype=int), np.zeros((3, 3))
    for fit, score in opposite_folds(pid, measurable):
        references = clean_pair_means(fit)
        for section, _ in score:
            if section not in candidates:
                continue
            trial = candidates[section]
            for m, distance in trial.extra:
                if m.pair in references:
                    counts[trial.speed, distance] += 1
                    sums[trial.speed, distance] += math.log(m.ms) - references[m.pair]
    return counts, sums


def trial_counts(trials):
    return Counter(replayed_typists=1, trials=len(trials), clean_sentences=sum(t.audit.clean_copy for t in trials),
                   clean_intervals=sum(len(t.audit.measurements) for t in trials if t.audit.clean_copy),
                   exact_corrected_sentences=sum(t.speed is not None for t in trials),
                   extra_sentences=sum(bool(t.extra) for t in trials), extra_intervals=sum(len(t.extra) for t in trials))


@dataclass
class Calibration:
    # Last row pools sentence speeds. Last column pools distances.
    typists: np.ndarray = field(default_factory=lambda: np.zeros((4, 4), dtype=int))
    intervals: np.ndarray = field(default_factory=lambda: np.zeros((4, 4), dtype=int))
    person_means: np.ndarray = field(default_factory=lambda: np.zeros((4, 4)))

    def add(self, counts, sums):
        def with_margins(grid):
            extended = np.vstack((grid, grid.sum(axis=0)))
            return np.column_stack((extended, extended.sum(axis=1)))
        n, total = with_margins(counts), with_margins(sums)
        self.intervals += n
        self.typists += n > 0
        self.person_means += np.divide(total, n, out=np.zeros((4, 4)), where=n > 0)

    def offsets(self):
        if not self.typists[-1, -1]:
            raise ValueError("No training typist has a matched corrected interval")
        overall = self.person_means[-1, -1] / self.typists[-1, -1]
        distance = np.divide(self.person_means[-1, :3], self.typists[-1, :3],
                             out=np.full(3, overall), where=self.typists[-1, :3] > 0)
        return (self.person_means[:3, :3] + PRIOR_TYPISTS * distance) / (self.typists[:3, :3] + PRIOR_TYPISTS)


def archive_people(path, digest, ids, *, skip=frozenset()):
    """Decode A8 press rows in B3 chronology. Its published tables omit edit distance and section IDs."""
    verified(path, digest)
    with np.load(path, allow_pickle=False) as shard:
        trials = json.loads(shard["trials_json"].tobytes())
        letters = json.loads(shard["letters_json"].tobytes())
        bounds = np.searchsorted(shard["trial_index"][::2], np.arange(len(trials) + 1)).tolist()
        times, strokes, codes, chars = (shard[key][::2].tolist() for key in
                                       ("timestamp_ms", "keystroke_id", "keycode", "letter_index"))

    def chronology(i):
        return trials[i][0], min(times[bounds[i]:bounds[i + 1]]), trials[i][1]

    for who, indices in groupby(sorted(range(len(trials)), key=chronology), key=lambda i: trials[i][0]):
        pid = ids[who]
        if pid in skip:
            continue
        person = []
        for i in indices:
            _, section, target, final, layout, keyboard, consistent = trials[i]
            rows = []
            if consistent:
                rows = [{"PARTICIPANT_ID": who, "TEST_SECTION_ID": section, "SENTENCE": target, "USER_INPUT": final,
                         "PRESS_TIME": times[j], "KEYCODE": codes[j], "LETTER": letters[chars[j]],
                         "KEYSTROKE_ID": strokes[j] if strokes[j].is_integer() else str(strokes[j])}
                        for j in range(bounds[i], bounds[i + 1])]
            person.append(study_trial(section, target, final, layout, keyboard, rows))
        yield who, pid, person


def historical_people(data, members, ids, counts, hashes):
    metadata = data / "raw/metadata_participants.txt"
    hashes["metadata"] = verified(metadata, members[metadata.name])
    metadata_rows = {row["PARTICIPANT_ID"]: row for row in tsv(metadata.read_bytes()) if row["PARTICIPANT_ID"] in ids}
    if metadata_rows.keys() != ids:
        raise ValueError("Missing historical training metadata")
    opened = {}
    for pid in sorted(ids):
        meta = metadata_rows[pid]
        layout, keyboard = meta["LAYOUT"], meta["KEYBOARD_TYPE"]
        if layout != "qwerty" or keyboard not in ("full", "laptop"):
            counts["unsupported_typists"] += 1
            continue
        name = pid + "_keystrokes.txt"
        raw = (data / "raw" / name).read_bytes()
        opened[name] = sha(raw)
        if opened[name] != members[name]:
            raise ValueError("Historical training keystroke hash mismatch")
        sections = defaultdict(list)
        try:
            for row in tsv(raw):
                if row["PARTICIPANT_ID"] != pid:
                    raise RuntimeError("Participant member mismatch")
                float(row["PRESS_TIME"])
                float(row["KEYSTROKE_ID"])
                int(row["KEYCODE"])
                sections[row["TEST_SECTION_ID"]].append(row)
        except (UnicodeDecodeError, ValueError, OverflowError):
            counts["unreadable_typists"] += 1
            continue
        yield pid, [study_trial(section, rows[0]["SENTENCE"], rows[0]["USER_INPUT"], layout, keyboard, rows)
                    for section, rows in sections.items()]
    counts["raw_files_opened"] = len(opened)
    hashes["historical_train_members"] = member_digest(opened)


def train_shard(job):
    path, digest, roster, skip = job
    totals, matches = Counter(), []
    for _, pid, trials in archive_people(path, digest, roster, skip=skip):
        totals.update(trial_counts(trials))
        matches.append(matched_residuals(pid, trials))
    return totals, matches


def training_jobs(archive, shards, ids, original):
    for path, digest in shards.items():
        start = int(Path(path).stem) * BLOCK
        roster = dict(enumerate(ids[start:start + BLOCK], start))
        yield archive / "ingest-v1" / path, digest, roster, original.keys() & set(roster.values())


def fit_offsets(data, archive, processes):
    started = time.perf_counter()
    members, original, ids, shards, hashes = development_inputs(data, archive, "train")
    original_train = {pid for pid, group in original.items() if group == "train"}
    historical = Counter(assigned=len(original_train))
    additional = Counter(assigned=len(set(ids) - original.keys()), shards=len(shards))
    calibration = Calibration()
    for pid, trials in historical_people(data, members, original_train, historical, hashes):
        historical.update(trial_counts(trials))
        calibration.add(*matched_residuals(pid, trials))
    # Integrate individual typists in the original manifest order for any process count.
    jobs = training_jobs(archive, shards, ids, original)
    with ProcessPoolExecutor(max_workers=processes) as pool:
        for index, (totals, matches) in enumerate(pool.map(train_shard, jobs, buffersize=2 * processes), 1):
            additional.update(totals)
            for counts, sums in matches:
                calibration.add(counts, sums)
            if index % 50 == 0:
                print(f"Training shards {index}/{len(shards)}", flush=True)
    return {"rule": "U5-exact-2-2", "input_sha256": hashes,
            "historical_train": dict(historical), "additional_archive_train": dict(additional),
            "original_validation_excluded": sum(group == "validation" for group in original.values()),
            "speed_rows": SPEED_LABELS, "distance_columns": DISTANCE_LABELS,
            "matched_typists_with_margins": calibration.typists.tolist(),
            "matched_intervals_with_margins": calibration.intervals.tolist(),
            "shrinkage_typists": PRIOR_TYPISTS, "log_ms_offsets": calibration.offsets().tolist(),
            "runtime_seconds": round(time.perf_counter() - started, 2)}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("data", type=Path)
    parser.add_argument("archive", type=Path)
    parser.add_argument("output", type=Path, help="Aggregate fit receipt outside both source directories")
    parser.add_argument("--processes", type=int, default=2, help="Concurrent shard decoders")
    args = parser.parse_args()
    check_output(args.output, args.data, args.archive)
    write_json(args.output, fit_offsets(args.data, args.archive, args.processes))
