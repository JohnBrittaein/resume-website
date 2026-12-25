"""
Convert Additive-Instrument presets (instruments/*.npz) into the compact files the
browser synth on /music/additive-resynthesis/ loads (public/synth/presets/).

    <Additive-Instrument>/.venv/bin/python scripts/convert-additive-presets.py <Additive-Instrument>/instruments

Then add the noise layer and spectrogram from the original samples:

    node scripts/add-preset-noise.mjs public/synth/presets/<name>.bin <original sample>.wav

File layout (little-endian), one zone per file (the first zone of each instrument):
    "ADD1"  uint32 header length  JSON header  (padded to 4 bytes)
    uint8  amps[rows * partials]       amp = (q / 255) ** 3, loudest value = 1
    (padded to 2 bytes)
    int16  ratio[rows * partials]      ratio = k + q / 1000   (k = partial number, 1-based)
"""

import glob
import json
import os
import re
import struct
import sys

import numpy as np

OUT = os.path.join(os.path.dirname(__file__), "..", "public", "synth", "presets")


def slug(name):
    return re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")


def encode(name, zone_meta, amps, ratios, row_ms):
    rows, partials = amps.shape
    head = {
        "name": name, "f0": zone_meta["f0"], "root": zone_meta["root"], "gain": zone_meta["gain"],
        "loop": zone_meta["loop"], "rows": rows, "partials": partials, "rowMs": row_ms,
    }
    hb = json.dumps(head).encode()
    hb += b" " * (-(8 + len(hb)) % 4)
    q_amp = np.round(np.cbrt(np.clip(amps, 0, 1)) * 255).astype(np.uint8)
    k = np.arange(1, partials + 1)[None, :]
    q_ratio = np.clip(np.round((ratios - k) * 1000), -32768, 32767).astype("<i2")
    body = q_amp.tobytes()
    body += b"\0" * (len(body) % 2)
    return b"ADD1" + struct.pack("<I", len(hb)) + hb + body + q_ratio.tobytes()


def main(src):
    os.makedirs(OUT, exist_ok=True)
    index = []
    for path in sorted(glob.glob(os.path.join(src, "*.npz"))):
        with np.load(path, allow_pickle=False) as f:
            meta = json.loads(str(f["meta"]))
            z = meta["zones"][0]
            data = encode(meta["name"], z, f["amps0"], f["ratios0"], meta["row_ms"])
        name = slug(meta["name"])
        with open(os.path.join(OUT, name + ".bin"), "wb") as fh:
            fh.write(data)
        index.append({"id": name, "name": meta["name"]})
        print(f"{meta['name']}: {len(data) / 1024:.0f} KB")
    with open(os.path.join(OUT, "index.json"), "w") as fh:
        json.dump(index, fh, indent=1)


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "instruments")
