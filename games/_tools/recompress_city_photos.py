#!/usr/bin/env python3
"""Re-encode the 247 city photos from the cached ORIGINAL downloads (no network).

Maps every entry of games/_content/capitals/city_media.json to its cached source
(credit.title -> Commons imageinfo cache -> download URL -> hash-named file in
CACHE_DIR/img), then writes city_<slug>.avif and city_<slug>.webp with the same
crop/size/quality ladder fetch_city_media.py uses, and adds "imageAvif" to each
entry.  Only image fields are touched; stats, credit, alt and photo choice stay as is.

    python3 recompress_city_photos.py
"""
import hashlib
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import fetch_city_media as F  # noqa: E402
from PIL import Image  # noqa: E402


def source_path(title, store):
    rec = store.get(title[5:] if title.startswith("File:") else title)
    if not rec:
        return None
    ii = rec[1]
    url = ii.get("thumburl") if ii.get("width", 0) > F.MAX_SIDE and ii.get("thumburl") else ii["url"]
    p = os.path.join(F.CACHE_DIR, "img", hashlib.md5(url.encode()).hexdigest())
    return p if os.path.exists(p) else None


def main():
    store = json.load(open(F._II_CACHE, encoding="utf-8"))
    data = json.load(open(F.OUT_JSON, encoding="utf-8"))
    out, ta, tw = {}, 0, 0
    only = set(sys.argv[1:])  # optional: re-encode just these keys (e.g. "world:Azerbaijan"); others keep their files
    for key, m in data.items():
        if only and key not in only:
            out[key] = m
            continue
        src = source_path(m["credit"]["title"], store)
        if not src:
            sys.exit(f"{key}: source not in cache ({m['credit']['title']})")
        im = Image.open(src)
        im.load()
        avif, webp, qa, qw = F.encode_city_photo(im, F.CROP_VBIAS.get(key, 0.5), F.CROP_HBIAS.get(key, 0.5))
        slug = os.path.basename(m["image"])[len("city_"):-len(".webp")]
        with open(os.path.join(F.GAMES, m["image"]), "wb") as fh:
            fh.write(webp)
        rel_avif = f"assets/images/city_{slug}.avif"
        with open(os.path.join(F.GAMES, rel_avif), "wb") as fh:
            fh.write(avif)
        ta += len(avif)
        tw += len(webp)
        n = {}
        for k, v in m.items():
            n[k] = v
            if k == "image":
                n["imageAvif"] = rel_avif
        out[key] = n
        print(f"{key}: avif {len(avif)//1024} KB q{qa}, webp {len(webp)//1024} KB q{qw}")
    with open(F.OUT_JSON, "w", encoding="utf-8") as fh:
        json.dump(out, fh, ensure_ascii=False, indent=1)
        fh.write("\n")
    print(f"{len(out)} entries, avif {ta/1048576:.1f} MB, webp {tw/1048576:.1f} MB")


if __name__ == "__main__":
    main()
