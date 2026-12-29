# assets/team (the gold reindeer and sleigh that run off the card)

## elk-1..8.png, elk-h-1..8.png — the reindeer's gallop
- Source: Eadweard Muybridge, *Animal Locomotion* (1887), plate 695 "Elk ; galloping", the eight lateral frames (one stride).
- Wellcome Collection https://wellcomecollection.org/works/z2gachfv — Public Domain Mark.
- Changes: each frame's animal lifted as a silhouette (Apple Vision, scripts/lift-frames.swift), registered and cleaned
  (scripts/prep-elk.py; frame 8's head taken from frame 7, where a fence post touched it). elk-h-*.png are relief
  heights computed from the silhouettes (scripts/relief.py). The animal is an elk (wapiti), drawn as the card's reindeer.

## sleigh.png, sleigh-h.png — the sleigh with Santa
- Source: Chrisdesign, "Santa travelling at night Christmas greeting card vector drawing", OpenClipart
  (https://freesvg.org/santa-travelling-at-night-christmas-greeting-card-vector-drawing), Public Domain / CC0.
- Changes: the sleigh-and-Santa part of the silhouette only, reins removed, rasterized (scripts/raster-sleigh.mjs,
  scripts/prep-sleigh.py); sleigh-h.png = relief heights (scripts/relief.py).

Downloaded 2026-12-24.
