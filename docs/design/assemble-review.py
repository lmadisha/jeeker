"""Collect completed Stitch exports into the screen inventory and flag copy for review."""
from pathlib import Path
from html.parser import HTMLParser
import json
import re

ROOT = Path(__file__).resolve().parent
STITCH = ROOT / "stitch"
manifest = json.loads((STITCH / "manifest.json").read_text())
by_id = {s["id"]: s for s in manifest["screens"]}
for s in by_id.values():
    s["designs"] = []

class Text(HTMLParser):
    def __init__(self):
        super().__init__()
        self.parts, self.skip = [], 0
    def handle_starttag(self, tag, attrs):
        if tag in ("script", "style"):
            self.skip += 1
    def handle_endtag(self, tag):
        if tag in ("script", "style"):
            self.skip = max(0, self.skip - 1)
    def handle_data(self, data):
        if not self.skip and data.strip():
            self.parts.append(data.strip())

records, flags, unmatched = {}, [], []
for path in sorted(STITCH.glob("batch-*.json")):
    if path.name == "batch-01.json":
        continue  # Superseded first pass contained rejected product claims.
    batch = json.loads(path.read_text())
    for screen in batch.get("screens", []):
        match = re.search(r"(?:SH|WK|CL|AD|HP|LT)-\d{2}", screen.get("title", ""))
        if not match or match[0] not in by_id:
            unmatched.append(screen.get("title"))
            continue
        sid, device = match[0], screen.get("deviceType", "MOBILE")
        stem = f"{sid}-{device.lower()}"
        image, source = STITCH / "screens" / (stem + ".png"), STITCH / "screens" / (stem + ".html")
        if not image.exists() or not source.exists():
            continue
        assert image.read_bytes()[:8] == b"\x89PNG\r\n\x1a\n", f"Invalid PNG: {image}"
        parser = Text()
        parser.feed(source.read_text())
        text = " ".join(parser.parts)
        expressions = [r"\bescrow\b", r"\bguarantee\w*\b", r"verified identity", r"ID verified", r"\bCapitec\b", r"\bwallet\b", r"100% completion", r"\bR\s?\d+[,.]?\d*\s*/\s*(?:hr|hour)", r"24/7"]
        findings = []
        for expression in expressions:
            for m in re.finditer(expression, text, re.I):
                findings.append(text[max(0,m.start()-70):m.end()+100])
        if findings:
            flags.append({"id": sid, "device": device, "snippets": findings})
        (STITCH / "screens" / (stem + ".txt")).write_text(text + "\n")
        records[(sid, device)] = {
            "device": device,
            "label": "Web / desktop" if device == "DESKTOP" else "Mobile",
            "image": "stitch/screens/" + image.name,
            "html": "stitch/screens/" + source.name,
            "stitch_name": screen.get("name"),
            "source_batch": path.name,
            "source_prompt": screen.get("prompt"),
            "width": screen.get("width"),
            "height": screen.get("height"),
            "review_note": "Static Stitch design. Product-copy and visual checks are recorded in the review notes. Interaction, native device and accessibility testing remain for implementation."
        }
for (sid, _), design in records.items():
    by_id[sid]["designs"].append(design)
for s in by_id.values():
    s["designs"].sort(key=lambda d: d["device"] != "MOBILE")
manifest["status"] = "awaiting-theme-alignment"
(STITCH / "manifest.json").write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n")
(STITCH / "copy-flags.json").write_text(json.dumps(flags, indent=2, ensure_ascii=False) + "\n")
print(json.dumps({"design_views": len(records), "screens_with_designs": sum(bool(s["designs"]) for s in by_id.values()), "copy_flags": flags, "unmatched": unmatched}, indent=2))
