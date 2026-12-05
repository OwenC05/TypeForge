"""Print the v2/v3 comparison from the committed banks and the pinned, reviewed pool."""

from collections import Counter
from statistics import median

import build_pair_banks as v3
import build_banks as v2


def stats(texts, pair):
    hits = [len(v2.occurrences(text, pair)) for text in texts]
    return sum(hits) / len(texts), median(hits), 100 * sum(hits) / sum(map(len, texts))


def report():
    old = v3.read("practice-bank-v2.json")
    assessment = v3.read("assessment-bank-v2.json")["sentences"]
    assessed, characters = v2.pair_counts(p["text"] for p in assessment)
    drill = v3.read("pair-bank-v3.json")
    measurement = v3.read("measurement-bank-v3.json")
    pool = v3.sources(v2.source_rows(), v2.everyday_ids(v2.HERE / "everyday-ids-v3.txt"))
    pairs, _ = v3.targets()
    fresh = [p["text"] for p in measurement["sentences"]]
    qualified = [p for p in pairs if measurement["coverage"][p]["available"]]
    result = [
        "# Pair drill density and measurement coverage",
        "",
        f"The {len(pairs)} targets use {len(drill['sentences'])} distinct drill sentences. "
        f"The separate measurement bank contains {len(fresh)} sentences. "
        f"{len(qualified)} targets qualify for three visits with 25 opportunities each " +
        "(" + ", ".join(qualified) + ").",
        "",
        "The comparison covers whole drill sentences only. Both rates count overlapping pairs within words. "
        "Characters include spaces. The warm-up adds at least five opportunities at the start of each block. "
        "All figures count opportunities in the text. Clean keyboard timings depend on what the typist submits.",
        "",
        "| Pair | Passages v2 → v3 | Mean hits/passage v2 → v3 | Median hits/passage v2 → v3 | Hits/100 characters v2 → v3 | Most frequent v3 carrier (% of hits) |",
        "| --- | ---: | ---: | ---: | ---: | --- |",
    ]
    ceilings = []
    for pair in pairs:
        before = [p["text"] for p in old["sentences"] if old["pairOnly"].get(p["id"], pair) == pair
                  and pair in p["text"] and len(v2.occurrences(p["text"], pair)) * characters >= 2 * assessed[pair] * len(p["text"])]
        after = [pool[k] for k in drill["pairs"][pair]]
        average, middle, rate = stats(before, pair)
        new_average, new_middle, new_rate = stats(after, pair)
        carriers = Counter(word for t in after for _, _, word in v2.occurrences(t, pair))
        word, hits = carriers.most_common(1)[0]
        result.append(f"| {pair} | {len(before)} → {len(after)} | {average:.2f} → {new_average:.2f} | "
                      f"{middle:g} → {new_middle:g} | {rate:.2f} → {new_rate:.2f} | {word} ({hits / carriers.total():.0%}) |")
        source_hits = sorted((len(v2.occurrences(t, pair)) for t in pool.values() if pair in t), reverse=True)
        info = measurement["coverage"][pair]
        ceilings.append(f"| {pair} | {len(source_hits)} | {sum(n >= 3 for n in source_hits)} | "
                        f"{median(source_hits[:v3.DRILL_SIZE]):g} | {len(measurement['pairs'][pair])} | "
                        f"{info['occurrences']} | {sum(len(v2.occurrences(t, pair)) for t in fresh)} | "
                        f"{'Yes' if info['available'] else 'No'} |")
    result.extend([
        "", "## Source ceilings and experiment availability", "",
        f"The reviewed pool has {len(pool)} whole sentences after the length, language, editorial, "
        "near-duplicate and historical-bank exclusions. The source median ceiling takes the densest "
        "40 matching sentences, or all of them for a smaller pool. It precedes the carrier-diversity "
        "constraint and reservation of fresh text. Each measurement sentence is assigned to one pair. "
        "The fresh-text ceiling counts all occurrences outside the drill and historical banks, "
        "including sentences assigned to other measurement targets. These ceilings describe the reviewed pool.",
        "", "| Pair | Matching source sentences | With 3+ hits | Source median ceiling | Reserved sentences | Reserved hits | Fresh-text ceiling | Experiment |",
        "| --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |", *ceilings,
    ])
    return "\n".join(result) + "\n"


if __name__ == "__main__":
    (v2.HERE / "pair-density-v3.md").write_bytes(report().encode("utf-8"))
