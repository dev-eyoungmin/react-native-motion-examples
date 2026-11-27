"""The jelly button's labels as alpha bitmaps (one byte a pixel, 3 px a point), for the shader to bend.
Output: ../assets/label-send.bin, ../assets/label-sent.bin. Needs Pillow. Set in Inter (SIL OFL)."""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont
HERE = Path(__file__).resolve().parent
OUT = HERE.parent / "assets"
INTER = HERE.parent.parent.parent.parent / "tools/fonts/Inter.ttf"
W, H, S = 362, 96, 3
f = ImageFont.truetype(str(INTER), 20 * S); f.set_variation_by_axes([20, 600])
for name, text in (("send", "Send $1,280"), ("sent", "Sent")):
    im = Image.new("L", (W * S, H * S), 0)
    ImageDraw.Draw(im).text((W * S / 2, H * S / 2 + 7 * S), text, font=f, fill=255, anchor="ms")
    (OUT / f"label-{name}.bin").write_bytes(im.tobytes()); print(name, im.size)
