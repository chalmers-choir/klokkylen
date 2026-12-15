"""Draws the Klokkylen app icons: the CSK monogram in frost white on fridge blue.

Run with Pillow, from the CSK Hub web-app icon:
  python3 scripts/make-icons.py ../csk-hub/apps/web/public/web-app-manifest-512x512.png apps/web/public
"""
import sys
from PIL import Image, ImageDraw, ImageFilter, ImageChops
src, out = sys.argv[1], sys.argv[2]
logo = Image.open(src).convert("RGBA")
# The mark is black on white or transparent: take darkness times opacity as coverage.
gray = logo.convert("L")
alpha = logo.getchannel("A")
coverage = ImageChops.multiply(ImageChops.invert(gray), alpha)
bbox = coverage.point(lambda v: 255 if v > 40 else 0).getbbox()
mark = coverage.crop(bbox)
BLUE_TOP, BLUE_BOTTOM = (36, 104, 145), (21, 66, 95)   # around --primary #1d567a
FROST = (234, 244, 249)

def tile(size, mark_fraction, rounded):
    s = size * 4  # draw large, then downsample for smooth edges
    grad = Image.new("RGB", (1, 2))
    grad.putpixel((0, 0), BLUE_TOP); grad.putpixel((0, 1), BLUE_BOTTOM)
    bg = grad.resize((s, s), Image.BILINEAR).convert("RGBA")
    # A frosted fridge-door highlight along the top.
    sheen = Image.new("L", (s, s), 0)
    ImageDraw.Draw(sheen).ellipse((-s * 0.3, -s * 0.95, s * 1.3, s * 0.38), fill=38)
    sheen = sheen.filter(ImageFilter.GaussianBlur(s * 0.04))
    bg = Image.composite(Image.new("RGBA", (s, s), (255, 255, 255, 255)), bg, sheen)
    w, h = mark.size
    scale = mark_fraction * s / max(w, h)
    m = mark.resize((max(1, round(w * scale)), max(1, round(h * scale))), Image.LANCZOS)
    ox, oy = (s - m.width) // 2, (s - m.height) // 2
    shadow = Image.new("L", (s, s), 0); shadow.paste(m, (ox, oy + round(s * 0.012)))
    shadow = shadow.filter(ImageFilter.GaussianBlur(s * 0.012)).point(lambda v: v * 0.35)
    bg = Image.composite(Image.new("RGBA", (s, s), (8, 30, 45, 255)), bg, shadow)
    layer = Image.new("L", (s, s), 0); layer.paste(m, (ox, oy))
    bg = Image.composite(Image.new("RGBA", (s, s), FROST + (255,)), bg, layer)
    if rounded:
        mask = Image.new("L", (s, s), 0)
        ImageDraw.Draw(mask).rounded_rectangle((0, 0, s - 1, s - 1), radius=s * 0.22, fill=255)
        bg.putalpha(mask)
    return bg.resize((size, size), Image.LANCZOS)

tile(512, 0.70, True).save(f"{out}/icon-512.png", optimize=True)
tile(192, 0.70, True).save(f"{out}/icon-192.png", optimize=True)
# Maskable icons may be cut to a circle: keep the mark inside the 80% safe zone, full bleed.
tile(512, 0.56, False).save(f"{out}/icon-maskable-512.png", optimize=True)
# iOS rounds the corners itself and wants an opaque square.
tile(180, 0.66, False).convert("RGB").save(f"{out}/apple-touch-icon.png", optimize=True)
# Tiny sizes: let the mark fill the tile so it reads in a browser tab.
tile(32, 0.86, True).save(f"{out}/favicon-32.png", optimize=True)
tile(64, 0.86, True).save(f"{out}/favicon.ico", sizes=[(16, 16), (32, 32), (48, 48)])
