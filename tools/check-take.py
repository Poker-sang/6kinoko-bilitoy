"""Prevent OS-dependent font fallback when regenerating game labels."""
import sys
from fontTools.ttLib import TTFont

with TTFont(sys.argv[1]) as f:
    used = set(sys.stdin.buffer.read().decode('utf8'))
    cmap = f.getBestCmap()
    missing = sorted(c for c in used if ord(c) not in cmap)
    if missing:
        raise SystemExit("Missing characters: " + "".join(missing))
    if f['head'].unitsPerEm != 1000 or f['hhea'].ascent != 880:
        raise SystemExit("Unexpected font metrics. Use the supplemented Take B copy.")
    print(f['name'].getDebugName(6),len(used),"characters covered, no fallback")
