"""Draw the Klokkylen beer glass on a flat blue tile.

The mouth in the beer comes from the choir's logo in CSK Hub. The browser tab gets the plain glass, because the
mouth can't be made out there. White in mouth.png is what gets drawn.

Run with Pillow: python3 scripts/make-icons.py apps/web/public
"""
from pathlib import Path
import sys

from PIL import Image, ImageDraw

BLUE = "#1d567a"
FOAM = "#fff3da"
BEER = "#fab84b"
MOUTH = Image.open(Path(__file__).with_name("mouth.png")).convert("L")


def tile(size, scale=1.16, rounded=True, mouth=True):
    """Draw at high resolution so the same shapes read cleanly on a 16 px tab."""
    canvas = 1024
    image = Image.new("RGBA", (canvas, canvas))
    draw = ImageDraw.Draw(image)
    if rounded:
        draw.rounded_rectangle((0, 0, canvas - 1, canvas - 1), radius=224, fill=BLUE)
    else:
        draw.rectangle((0, 0, canvas - 1, canvas - 1), fill=BLUE)

    def point(x, y):
        return (round((50 + (x - 50) * scale) * canvas / 100),
                round((50 + (y - 50) * scale) * canvas / 100))

    def box(left, top, right, bottom):
        return (*point(left, top), *point(right, bottom))

    # A tapered pint, with a broad base and three overlapping scallops of foam.
    draw.polygon([point(x, y) for x, y in [(24, 34), (76, 34), (68, 77),
                                          (64, 81), (36, 81), (32, 77)]], fill=FOAM)
    draw.polygon([point(x, y) for x, y in [(30, 43), (70, 43), (64, 74), (36, 74)]], fill=BEER)
    draw.ellipse(box(24, 23, 47, 42), fill=FOAM)
    draw.ellipse(box(36, 18, 62, 43), fill=FOAM)
    draw.ellipse(box(54, 24, 76, 42), fill=FOAM)
    if mouth:
        left, top, right, bottom = box(40, 45.8, 60, 71.8)
        height = bottom - top
        shape = MOUTH.resize((round(height * MOUTH.width / MOUTH.height), height), Image.Resampling.LANCZOS)
        image.paste(BLUE, ((left + right - shape.width) // 2, top), shape)
    else:
        draw.rounded_rectangle(box(39, 50, 44, 65), radius=round(2.5 * scale * canvas / 100), fill=FOAM)
    return image.resize((size, size), Image.Resampling.LANCZOS)


out = Path(sys.argv[1])
tile(512).save(out / "icon-512.png", optimize=True)
tile(192).save(out / "icon-192.png", optimize=True)
# Keep the mark inside the circular maskable safe zone. iOS applies its own rounding.
tile(512, rounded=False).convert("RGB").save(out / "icon-maskable-512.png", optimize=True)
tile(180, rounded=False).convert("RGB").save(out / "apple-touch-icon.png", optimize=True)
tile(32, scale=1.17, mouth=False).save(out / "favicon-32.png", optimize=True)
tile(64, scale=1.17, mouth=False).save(out / "favicon.ico", sizes=[(16, 16), (32, 32), (48, 48)])
