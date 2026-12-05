"""Build real-text-v1 from the pinned English CC0 export and the authored CC0 lines."""

import hashlib
import json
import re
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.request import urlopen

import build_banks as source
from build_banks import HERE, OUTPUT, SOURCE_SHA256, source_rows, word_pattern

BANK_PATH = OUTPUT / "real-text-v1.json"


def cache_source_if_missing():
    path = source.CACHE / source.SOURCE_URL.rsplit("/", 1)[1]
    if path.is_file():
        return
    with urlopen(source.SOURCE_URL, timeout=30) as response:
        raw = response.read(source.SOURCE_BYTES + 1)
    if len(raw) != source.SOURCE_BYTES or hashlib.sha256(raw).hexdigest() != source.SOURCE_SHA256:
        raise SystemExit(f"The official export differs from the pin. Place the archived 2026-11-21 file at {path}.")
    path.parent.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(dir=path.parent) as scratch:
        pending = Path(scratch) / path.name
        pending.write_bytes(raw)
        pending.replace(path)


def build():
    cache_source_if_missing()
    rows = source_rows()  # Verifies both the compressed byte count and SHA-256.
    ids = [int(value) for line in (HERE / "real-text-ids.txt").read_text().splitlines()
           for value in line.partition("#")[0].split()]
    authored = (HERE / "real-text-tasks.txt").read_text(encoding="ascii").splitlines()
    blocked = word_pattern((HERE / "blocklist.txt").read_text(encoding="utf-8"))
    sources = [
        [{"id": f"tatoeba-{n}", "text": rows[n]} for n in ids],
        [{"id": f"task-{i:03}", "text": line} for i, line in enumerate(authored, 1)],
    ]
    seen = set()
    bank = {"version": 1, "sha256": SOURCE_SHA256, "practice": [], "assessment": []}
    for group in sources:
        # A stable order independent of the Python random implementation or hash seed.
        ordered = sorted(group, key=lambda p: hashlib.sha256(p["id"].encode()).digest())
        for i, passage in enumerate(ordered):
            text = passage["text"]
            if (not re.fullmatch(r"[!-~]+(?: [!-~]+)*", text) or len(text) > 49
                    or text.casefold() in seen or blocked.search(text.lower())):
                raise ValueError(f"Invalid, blocked or duplicate passage: {text!r}")
            seen.add(text.casefold())
            bank["practice" if i % 2 == 0 else "assessment"].append(passage)
    return bank


def encoded(bank):
    return (json.dumps(bank, ensure_ascii=True, indent=2) + "\n").encode("ascii")


if __name__ == "__main__":
    BANK_PATH.write_bytes(encoded(build()))
