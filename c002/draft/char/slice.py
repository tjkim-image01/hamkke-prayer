"""Cut the 2x3 mouth sheet into six aligned, transparent frames (m0..m5.webp).
m0 closed, m1 slightly open, m2 'ah', m3 big 'AH', m4 'O', m5 'ee'."""
import sys
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

src, out = sys.argv[1], sys.argv[2]
sheet = Image.open(src).convert("RGB")
W, H = sheet.size
cw, ch = W // 2, H // 3
cells = [sheet.crop((c * cw, r * ch, (c + 1) * cw, (r + 1) * ch)) for r in range(3) for c in range(2)]

def gray(im):
    return np.asarray(im.convert("L"), dtype=np.float32)

# align every frame to frame 0 using the hair/eyes band (the mouth is excluded on purpose)
ref = gray(cells[0])
band = (slice(40, 250), slice(90, 420))
shifts = [(0, 0)]
for im in cells[1:]:
    g = gray(im)
    best, arg = None, (0, 0)
    for dy in range(-10, 11):
        for dx in range(-10, 11):
            sh = np.roll(np.roll(g, dy, axis=0), dx, axis=1)
            err = float(np.mean((sh[band] - ref[band]) ** 2))
            if best is None or err < best:
                best, arg = err, (dx, dy)
    shifts.append(arg)
print("shifts", shifts)

for i, (im, (dx, dy)) in enumerate(zip(cells, shifts)):
    canvas = Image.new("RGB", (cw, ch), (255, 255, 255))
    canvas.paste(im, (dx, dy))
    work = canvas.copy()
    key = (255, 0, 255)
    # flood the white background from the edges above the shoulders
    seeds = [(1, 1), (cw - 2, 1), (cw // 2, 1), (1, 150), (cw - 2, 150), (1, 300), (cw - 2, 300), (30, 1), (cw - 30, 1)]
    for s in seeds:
        if min(work.getpixel(s)) > 236:
            ImageDraw.floodfill(work, s, key, thresh=22)
    w = np.asarray(work)
    bg = (w[..., 0] == 255) & (w[..., 1] == 0) & (w[..., 2] == 255)
    alpha = Image.fromarray(np.where(bg, 0, 255).astype(np.uint8), "L")
    alpha = alpha.filter(ImageFilter.MinFilter(3)).filter(ImageFilter.GaussianBlur(0.7))
    rgba = canvas.convert("RGBA")
    rgba.putalpha(alpha)
    rgba.save(f"{out}/m{i}.webp", "WEBP", quality=92, method=6)
    print(i, rgba.size, "transparent %.1f%%" % (100 * bg.mean()))
