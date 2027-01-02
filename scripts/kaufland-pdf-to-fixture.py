#!/usr/bin/env python3
"""Extract the PDF's embedded word layer using top-down PyMuPDF coordinates."""
import json
import sys
import hashlib
from pathlib import Path
import fitz

source, target = map(Path, sys.argv[1:3])
pdf = fitz.open(source)
if len(pdf) != 54:
    raise SystemExit(f"Expected 54 PDF pages; got {len(pdf)}")
pages = []
for number, page in enumerate(pdf, 1):
    words = []
    for x0, y0, x1, y1, text, block, line, _ in page.get_text("words"):
        words.append({"text": text, "x": x0, "y": y0, "w": x1 - x0, "h": y1 - y0, "block": block, "line": line})
    pages.append({"page": number, "words": words})
fixture = {
    "source_file": source.name,
    "sha256": hashlib.sha256(source.read_bytes()).hexdigest(),
    "page_count": 54,
    "extraction": "PyMuPDF embedded PDF text with word coordinates; not raster OCR",
    "pages": pages,
}
target.parent.mkdir(parents=True, exist_ok=True)
target.write_text(json.dumps(fixture, ensure_ascii=False), encoding="utf-8")
print(f"Extracted {len(pages)} pages and {sum(len(p['words']) for p in pages)} words")
