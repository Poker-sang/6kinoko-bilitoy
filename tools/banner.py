"""Arrange six local 32px transparent sprites into the credits banner strip."""
from pathlib import Path
import argparse
from PIL import Image

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("sprites", type=Path, nargs=6, metavar="PNG",
                    help="Orange, yellow, green, blue, purple and white, in display order")
args = parser.parse_args()
strip = Image.new("RGBA", (252, 40))
for i, (path, y) in enumerate(zip(args.sprites, [8, 3, 0, 0, 3, 8])):
    with Image.open(path) as sprite:
        if sprite.size != (32, 32):
            raise ValueError(f"Expected a 32px square sprite at {path}")
        strip.alpha_composite(sprite.convert("RGBA"), (44*i, y))
strip.save(Path(__file__).resolve().parents[1]/"web/mushrooms.png", optimize=True)
