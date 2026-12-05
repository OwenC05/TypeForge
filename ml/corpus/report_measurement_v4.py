"""Regenerate the coverage table and legacy reservation audit from the shipped bank."""

from collections import Counter
import hashlib

import build_banks as v2
import build_measurement_v4 as v4
import build_pair_banks as v3


def report():
    bank = v3.read(v4.BANK.name)
    previous = v3.read("measurement-bank-v3.json")
    real = v3.read("real-text-v1.json")
    real_by_id = {p["id"]: p["text"] for group in ("practice", "assessment") for p in real[group]}
    old_text = {p["id"]: p["text"] for p in previous["sentences"]}
    prompts = [p for pair in bank["pairs"].values() for form in pair["forms"].values() for p in form]
    ids = {p["id"] for p in prompts}
    carried = len(ids & old_text.keys())
    tatoeba = sum(p["id"].startswith("tatoeba-") for p in prompts)
    lines = [
        "# Fresh measurement forms for 25 letter pairs",
        "",
        f"All 25 pairs have two available forms. The bank contains {len(prompts)} distinct whole passages. "
        f"Of these, {carried} retain a v3 reservation, {tatoeba - carried} are newly reviewed sentences from "
        f"the pinned Tatoeba CC0 export and {len(prompts) - tatoeba} were written for TypeForge and dedicated to CC0.",
        "",
        "A check needs 20 clean timings per target. Each form provides at least 30 opportunities in whole passages. "
        "The table counts overlapping pairs within words, and characters include spaces. Each source column gives "
        "Tatoeba and authored passage counts for that form. The percentages give both shares across the pair. "
        "Carrier counts show how often the target occurs in each word.",
        "",
        "| Pair | Passages A/B | Occurrences A/B | Characters A/B | Tatoeba/authored A | Tatoeba/authored B | Share Tatoeba/authored | Leading carriers A | Leading carriers B | Available |",
        "| --- | ---: | ---: | ---: | ---: | ---: | ---: | --- | --- | --- |",
    ]
    char_gaps, carrier_gaps, hit_gaps = [], [], []
    for pair, entry in bank["pairs"].items():
        forms = [entry["forms"][k] for k in v4.FORMS]
        counts = [len(f) for f in forms]
        lengths = [sum(len(p["text"]) for p in f) for f in forms]
        sources = [sum(p["id"].startswith("tatoeba-") for p in f) for f in forms]
        carriers = [Counter(w for p in f for _, _, w in v2.occurrences(p["text"], pair)) for f in forms]
        hits = [c.total() for c in carriers]
        char_gaps.append(max(lengths) / min(lengths) - 1)
        hit_gaps.append(abs(hits[0] - hits[1]))
        carrier_gaps.extend(abs(carriers[0][w] - carriers[1][w]) for w in carriers[0].keys() | carriers[1].keys())
        top = [", ".join(f"{w} ({n})" for w, n in sorted(c.items(), key=lambda x: (-x[1], x[0]))[:3])
               for c in carriers]
        source_share = round(100 * sum(sources) / sum(counts))
        cells = [pair, f"{counts[0]}/{counts[1]}", f"{hits[0]}/{hits[1]}", f"{lengths[0]}/{lengths[1]}",
                 *(f"{n}/{size - n}" for n, size in zip(sources, counts)), f"{source_share}%/{100 - source_share}%",
                 *top, "yes" if min(hits) >= v4.MINIMUM else "no"]
        lines.append("| " + " | ".join(cells) + " |")
    lines += [
        "", f"The largest A/B difference in target occurrences is {max(hit_gaps)}. The longer form has at most "
        f"{max(char_gaps):.1%} more characters than its partner. The two counts for any individual carrier "
        f"word differ by at most {max(carrier_gaps)}.",
        "", "## Freshness and the v3 reserve", "",
        "All 715 passages in the reviewed U4 pool already belonged to drills or measurement. Further candidates "
        "from the same archive were read individually. The editorial selection favours ordinary standalone speech "
        "and skips names, slogans, specialist language and contrived repetition. New writing went through the "
        "same 30–49 character, spelling, common-vocabulary and topic checks. For example, the draft about a shop "
        "selling nectarines was rejected because *nectarines* falls outside the pinned vocabulary. "
        "The review sheet gives the specific reason for keeping each authored sentence. "
        "[Sentence review](measurement-v4-review.tsv)",
        "",
        "The builder checks v1 and v2 General and assessment text, word-drill sources, Pair/Suggested sentences, "
        "real-text practice and assessment, and every other measurement form. It lowercases real text and strips "
        "punctuation, also checking punctuation read as a word break. The v2 near-duplicate rules catch identical "
        "or reordered words, one-word edits and at least 85% Dice similarity on character trigrams. For generated "
        "warm-ups, the builder tests word overlap and a conservative upper bound on trigram similarity across all "
        "word orderings.",
        "",
        f"Of the {len(old_text)} v3 reservations, {len(old_text) - carried} already appeared in real text under the "
        "same Tatoeba IDs and with the same words. They could already have been typed. The remaining reservations "
        "stay with their original pair, including the single reserved *er* passage. In the five original full sets, "
        "*in* and *ou* needed no additions. The shortfalls were seven occurrences for *th*, three for *he* and "
        "five for *re*. The numbers below are Tatoeba IDs shared by v3 measurement and real text.",
        "",
        "| Original pair | Reserved in v3 | Carried into v4 | Shared with real text and excluded from v4 |",
        "| --- | ---: | ---: | --- |",
    ]
    for pair, numbers in previous["pairs"].items():
        if not numbers:
            continue
        lost = [n for n in numbers if f"tatoeba-{n}" not in ids]
        for number in lost:
            key = f"tatoeba-{number}"
            assert real_by_id[key].rstrip(".?!").lower() == old_text[key], key
        lines.append(f"| {pair} | {len(numbers)} | {len(numbers) - len(lost)} | "
                     + (", ".join(str(n) for n in sorted(lost)) or "None") + " |")
    lines += [
        "", "## Reproduction", "",
        f"The pinned compressed Tatoeba SHA-256 is `{bank['sha256']}`. The UTF-8 review sheet with LF endings "
        f"has SHA-256 `{bank['reviewSha256']}`. The shipping v4 bank has SHA-256 "
        f"`{hashlib.sha256(v4.BANK.read_bytes()).hexdigest()}`.",
        "",
        "From the repository root, run `python ml/corpus/build_measurement_v4.py` with the pinned archive in "
        "`ml/corpus/.cache/`. Run `python ml/corpus/report_measurement_v4.py` to regenerate this table. "
        "The release comparison uses the committed v2 and v3 bytes so Windows checkout line endings do not "
        "affect the result. [Rebuild hashes](evidence/U4b-rebuild.log) · "
        "[Corpus unit tests](evidence/U4b-unittest.log) · [Client checks](evidence/U4b-npm-check.log)",
    ]
    return "\n".join(lines) + "\n"


if __name__ == "__main__":
    (v2.HERE / "measurement-v4.md").write_bytes(report().encode("utf-8"))
