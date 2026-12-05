"""Build the two reviewed measurement forms per pair from the pinned CC0 sources."""

from collections import Counter
import csv
import hashlib
import json
import re
import string

import build_banks as v2
import build_pair_banks as v3


REVIEW = v2.HERE / "measurement-v4-review.tsv"
BANK = v2.OUTPUT / "measurement-bank-v4.json"
MINIMUM = 30
FORMS = ("A", "B")


def target_pairs():
    return v3.targets()[0][:25]


def other_passages():
    # Word drills select from these same General banks. Pair and Suggested
    # drills share the v3 sentences and generate a separate opening warm-up.
    legacy = re.findall(r"id: '([^']+)', text: '([a-z ]+)'",
                        (v2.CLIENT / "corpus.ts").read_text(encoding="utf-8"))
    for name in ("assessment-bank-v2.json", "practice-bank-v2.json", "pair-bank-v3.json"):
        legacy.extend((p["id"], p["text"]) for p in v3.read(name)["sentences"])
    real = v3.read("real-text-v1.json")
    for prompt in real["practice"] + real["assessment"]:
        raw = prompt["text"].lower()
        # Also catch a hyphen or slash being read as a word boundary.
        variants = (raw.translate(str.maketrans("", "", string.punctuation)),
                    re.sub(r"[^a-z0-9 ]", " ", raw))
        legacy.extend((prompt["id"], " ".join(text.split())) for text in variants)
    return legacy


def trigrams(text):
    return {text[i:i + 3] for i in range(len(text) - 2)}


def warmup_vocabularies():
    for words in v3.read("pair-bank-v3.json")["warmupWords"].values():
        # Every trigram of every possible ordering falls in this union.
        grams = {gram for word in words for gram in trigrams(" " + word + " ")}
        grams.update(left[-1] + " " + right[0] for left in words for right in words if left != right)
        yield set(words), grams


def near_possible_warmup(text, vocabularies):
    tokens = text.split()
    words, grams = set(tokens), trigrams(text)
    for allowed, possible_grams in vocabularies:
        # Warm-ups have 5-7 distinct words. A one-word edit leaves at least
        # four in common. This also covers exact matches and reordered words.
        if 4 <= len(tokens) <= 8 and len(words & allowed) >= max(4, len(tokens) - 1):
            return True
        # The largest possible Dice score occurs if the line consists ONLY of
        # the shared trigrams. An upper bound below 85% proves separation.
        shared = len(grams & possible_grams)
        if 40 * shared >= 17 * (len(grams) + shared):
            return True
    return False


def build():
    rows = v2.source_rows()
    terms = Counter(re.findall("[a-z]+", "\n".join(rows.values()).lower()))
    vocabulary = set(sorted(terms, key=lambda word: (-terms[word], word))[:20_000])
    excluded = v2.word_pattern((v2.HERE / "blocklist.txt").read_text(encoding="utf-8") + "\n" + v2.US_SPELLINGS)
    originals = other_passages()
    ids = {key for key, _ in originals}
    near = v2.NearDuplicates()
    for text in sorted({text for _, text in originals}):
        near.add(text, original=True)
    warmups = list(warmup_vocabularies())
    pairs = {pair: {"forms": {form: [] for form in FORMS}, "occurrences": []} for pair in target_pairs()}
    with REVIEW.open(encoding="utf-8", newline="") as handle:
        for row in csv.DictReader(handle, delimiter="\t"):
            key, pair, form, text = (row[field] for field in ("id", "pair", "form", "text"))
            if key in ids or not row["reason"].strip():
                raise ValueError(f"{key}: repeated ID or missing editorial review")
            if key.startswith("tatoeba-") and re.fullmatch(r"tatoeba-[1-9][0-9]*", key):
                raw = rows[int(key[8:])]
                match = re.fullmatch(r"([A-Za-z]+(?: [a-z]+)+)[.?!]?", raw)
                if not match or match[1].lower() != text:
                    raise ValueError(f"{key}: reviewed text differs from the pinned sentence")
            elif not re.fullmatch(r"typeforge-m-[1-9][0-9]*", key):
                raise ValueError(f"{key}: unrecognised source ID")
            words = text.split()
            if (not 30 <= len(text) <= v2.MAX_PASSAGE_LENGTH or not re.fullmatch(r"[a-z]+(?: [a-z]+)+", text)
                    or 100 * sum(w in vocabulary for w in words) < 95 * len(words) or excluded.search(text)):
                raise ValueError(f"{key}: outside v2 length, spelling, vocabulary or topic rules: {text}")
            if not v2.occurrences(text, pair) or not near.add(text) or near_possible_warmup(text, warmups):
                raise ValueError(f"{key}: missing target or insufficient separation: {text}")
            ids.add(key)
            pairs[pair]["forms"][form].append({"id": key, "text": text})
    for pair, data in pairs.items():
        chars = []
        for form in data["forms"].values():
            data["occurrences"].append(sum(len(v2.occurrences(p["text"], pair)) for p in form))
            chars.append(sum(len(p["text"]) for p in form))
        a, b = data["occurrences"]
        if min(a, b) < MINIMUM or abs(a - b) > 3 or 10 * max(chars) > 11 * min(chars):
            raise ValueError(f"{pair}: unbalanced or incomplete forms: {a}/{b} hits, {chars} characters")
    return {
        "version": "4", "source": v2.SOURCE_URL, "sha256": v2.SOURCE_SHA256, "licence": "CC0-1.0",
        "reviewSha256": hashlib.sha256(REVIEW.read_text(encoding="utf-8").encode("utf-8")).hexdigest(),
        "licenceNotes": "Tatoeba contributors dedicated the source sentences and TypeForge dedicates its authored measurement sentences to CC0 1.0 Universal.",
        "minimumOccurrencesPerForm": MINIMUM, "pairs": pairs,
    }


def encoded(bank):
    # No line endings for Git to translate on checkout. The editable review
    # sheet has one passage per line in the same order as each published form.
    return json.dumps(bank, ensure_ascii=True, separators=(",", ":")).encode("ascii")


if __name__ == "__main__":
    bank = build()
    raw = encoded(bank)
    BANK.write_bytes(raw)
    print(f"{BANK.name}: {len(bank['pairs'])} pairs, {len(raw)} bytes, SHA-256 {hashlib.sha256(raw).hexdigest()}")
