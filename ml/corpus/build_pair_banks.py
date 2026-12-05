"""Build the pair drills and reserved measurement text from the pinned CC0 export."""

from collections import Counter
import json
import re

import build_banks as v2


VERSION = "3"
DRILL_SIZE = 40
VISITS = 3
TIMINGS_PER_VISIT = 25


def read(name):
    return json.loads((v2.OUTPUT / name).read_bytes())


def sources(rows, additions):
    legacy = re.findall(r"text: '([a-z ]+)'", (v2.CLIENT / "corpus.ts").read_text(encoding="utf-8"))
    for kind in ("assessment", "practice"):
        legacy.extend(p["text"] for p in read(f"{kind}-bank-v2.json")["sentences"])
    reviewed = v2.everyday_ids(v2.HERE / "everyday-ids.txt") | additions
    pool, _ = v2.filtered_pool(rows, legacy, reviewed_ids=reviewed, maximum_length=v2.MAX_PASSAGE_LENGTH)
    return pool


def targets():
    frequencies = read("coach-model.json")["frequency"]
    suggested = {chr(97 + i // 26) + chr(97 + i % 26): f for i, f in enumerate(frequencies) if f > 0}
    pairs = set(read("manual-pairs-v2.json")) | suggested.keys()
    return sorted(pairs, key=lambda p: (-suggested.get(p, 0), p)), suggested


def carriers(text, pair):
    return Counter(word for _, _, word in v2.occurrences(text, pair))


def choose_drills(pool, pairs):
    """Use high-density sentences first. Reuse one sentence across drill targets where possible."""
    choices = {p: {k: carriers(t, p) for k, t in pool.items() if p in t} for p in pairs}
    drills = {p: [] for p in pairs}
    used = set()
    # Thin banks have fewer choices. Select those first to keep other whole sentences fresh.
    for pair in sorted(pairs, key=lambda p: (len(choices[p]), p)):
        words_used = Counter()
        remaining = dict(choices[pair])
        while remaining and len(drills[pair]) < DRILL_SIZE:
            def priority(key):
                words = remaining[key]
                count = words.total()
                # Prefer 3+ hits then 2. Avoid concentrating the bank on a single carrier.
                # If all candidates use an overrepresented word, prefer its least repeated form.
                pressure = max(words_used[w] + n for w, n in words.items())
                return (pressure > DRILL_SIZE // 2, -min(count, 3), -(100 * count // len(pool[key])),
                        pressure, -len(words), key not in used, len(pool[key]), key)

            key = min(remaining, key=priority)
            drills[pair].append(key)
            words_used.update(remaining.pop(key))
            used.add(key)
    return drills


def measurement_visits(texts, pair):
    """Whole passages per visit. Surplus timings from a visit cannot fill the next one."""
    visits = current = 0
    for text in texts:
        current += len(v2.occurrences(text, pair))
        if current >= TIMINGS_PER_VISIT:
            visits += 1
            current = 0
    return visits


def reserve_measurements(pool, pairs, suggested):
    """Protect attainable drill sizes and medians before allocating non-overlapping visits."""
    buckets = {}
    supply = Counter()
    for key, text in pool.items():
        counts, _ = v2.pair_counts([text])
        buckets[key] = [(p, n) for p in pairs for n in range(1, min(counts[p], 3) + 1)]
        supply.update(buckets[key])
    spare = Counter(supply)
    for pair in pairs:
        size = min(DRILL_SIZE, supply[pair, 1])
        middle = size // 2
        doubles = supply[pair, 2]
        # Retain every achievable median, including the two middle passages in even banks.
        # When doubles cannot reach the middle, still protect at least half of them.
        spare[pair, 1] -= size
        spare[pair, 2] -= min(middle + 1, doubles) if doubles >= middle else (doubles + 1) // 2
        spare[pair, 3] -= min(middle + 1, supply[pair, 3])
    fresh = [k for k, groups in buckets.items() if all(spare[g] > 0 for g in groups)]
    candidates = {p: [k for k in fresh if p in pool[k]] for p in pairs if p in suggested}
    feasible = [p for p, keys in candidates.items()
                if sum(len(v2.occurrences(pool[k], p)) for k in keys) >= VISITS * TIMINGS_PER_VISIT]

    def try_order(order):
        remaining, reserved, complete = spare.copy(), set(), {}
        for pair in order:
            available = [k for k in candidates[pair] if k not in reserved]
            available.sort(key=lambda k: (abs(len(v2.occurrences(pool[k], pair)) - 2),
                                          sum(n == 2 and p != pair and p not in complete
                                              for p, n in buckets[k]),
                                          -min(remaining[g] for g in buckets[k]), k))
            chosen, trial = [], remaining.copy()
            visits = hits = 0
            for key in available:
                if any(trial[g] <= 0 for g in buckets[key]):
                    continue
                chosen.append(key)
                trial.subtract(buckets[key])
                hits += len(v2.occurrences(pool[key], pair))
                if hits >= TIMINGS_PER_VISIT:
                    visits += 1
                    hits = 0
                if visits == VISITS:
                    complete[pair] = chosen
                    reserved.update(chosen)
                    remaining = trial
                    break
        score = (len(complete), sum(suggested[p] for p in complete), -len(reserved))
        return score, complete, reserved, remaining

    # One common pair can use another's only fresh passages. Give every potentially
    # complete pair first choice once, retaining the most complete, most frequent set.
    orders = [feasible[i:] + feasible[:i] for i in range(len(feasible))] or [[]]
    _, complete, reserved, spare = max((try_order(order) for order in orders), key=lambda trial: trial[0])
    banks = {p: complete.get(p, []) for p in candidates}
    # A complete three-visit comparison takes precedence over extra or partial visits.
    # Add a margin to complete sets, then one fresh example for each other pair where
    # the source can spare it without shrinking the drills.
    for pair, keys in sorted(banks.items(), key=lambda item: not item[1]):
        have = sum(len(v2.occurrences(pool[k], pair)) for k in keys)
        goal = 90 if keys else 1
        candidates = sorted((k for k in pool if k not in reserved and pair in pool[k]),
                            key=lambda k: (abs(len(v2.occurrences(pool[k], pair)) - 2), k))
        for key in candidates:
            if have >= goal:
                break
            if all(spare[g] > 0 for g in buckets[key]):
                keys.append(key)
                reserved.add(key)
                spare.subtract(buckets[key])
                have += len(v2.occurrences(pool[key], pair))
    return banks, reserved


def finish_measurements(pool, drills, banks, reserved):
    fresh = set(pool) - reserved - {k for keys in drills.values() for k in keys}
    # Keep a few additional timings for common, qualified pairs. Distribute remaining
    # passages across thinner targets without ever sharing a sentence between two targets.
    for key in sorted(fresh):
        matches = [p for p in banks if p in pool[key]]
        if matches:
            def priority(p):
                hits = sum(len(v2.occurrences(pool[k], p)) for k in banks[p])
                return (hits >= 100, abs(len(v2.occurrences(pool[key], p)) - 2), hits, p)
            banks[min(matches, key=priority)].append(key)


def warmup_words(rows, word_sources, pairs):
    """Rank eligible words by frequency in the pinned export, using only attested spellings."""
    frequency = Counter(re.findall("[a-z]+", "\n".join(rows.values()).lower()))
    vocabulary = {word for text in word_sources for word in text.split()}
    blocked = v2.word_pattern((v2.HERE / "blocklist.txt").read_text(encoding="utf-8"))
    ranked = sorted((w for w in vocabulary if len(w) <= 9 and not blocked.search(w)),
                    key=lambda w: (-frequency[w], w))
    return {p: [w for w in ranked if p in w][:16] for p in pairs}


def bank_data(pool, pairs):
    ids = sorted({k for keys in pairs.values() for k in keys})
    return {
        "version": VERSION, "source": v2.SOURCE_URL, "licence": "CC0-1.0", "sha256": v2.SOURCE_SHA256,
        "sentences": [{"id": f"tatoeba-{k}", "text": pool[k]} for k in ids],
        "pairs": dict(sorted(pairs.items())),
    }


def build(rows, additions):
    pool = sources(rows, additions)
    pairs, suggested = targets()
    measurement, reserved = reserve_measurements(pool, pairs, suggested)
    drills = choose_drills({k: t for k, t in pool.items() if k not in reserved}, pairs)
    finish_measurements(pool, drills, measurement, reserved)
    drill = bank_data(pool, drills)
    measurement_bank = bank_data(pool, measurement)
    measurement_bank["coverage"] = {
        p: {"available": measurement_visits([pool[k] for k in keys], p) >= VISITS,
            "occurrences": sum(len(v2.occurrences(pool[k], p)) for k in keys)}
        for p, keys in sorted(measurement.items())
    }
    vocabulary = [p["text"] for p in read("practice-bank-v2.json")["sentences"]]
    vocabulary.extend(p["text"] for p in drill["sentences"])
    drill["warmupWords"] = warmup_words(rows, vocabulary, pairs)
    for p in pairs:
        if not drills[p] or len(drill["warmupWords"][p]) < 5:
            raise ValueError(f"Review more source text for the {p} drill and its five-word warm-up.")
    return drill, measurement_bank


def main():
    rows = v2.source_rows()
    additions = v2.everyday_ids(v2.HERE / "everyday-ids-v3.txt")
    for kind, bank in zip(("pair", "measurement"), build(rows, additions)):
        raw = v2.json_bytes(bank)
        (v2.OUTPUT / f"{kind}-bank-v3.json").write_bytes(raw)
        print(f"{kind}: {len(bank['sentences'])} sentences, {len(raw)} bytes")


if __name__ == "__main__":
    main()
