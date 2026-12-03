# Draws the app icon (teal tile with a white box) and saves a multi-size .ico.
import sys
from PIL import Image, ImageDraw

def tile(n):
    s = 4  # draw big, then shrink for smooth edges
    N = n * s
    im = Image.new("RGBA", (N, N), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    d.rounded_rectangle([0, 0, N - 1, N - 1], radius=int(N * 0.22), fill=(11, 125, 119, 255))
    # isometric box, same shape as the app's device icon
    P = lambda x, y: (N * (0.5 + (x - 12) / 24 * 0.62), N * (0.52 + (y - 12) / 24 * 0.62))
    w = max(s * 2, int(N * 0.075))
    lines = [[(4, 7), (12, 3), (20, 7), (20, 17), (12, 21), (4, 17), (4, 7)], [(4, 7), (12, 11), (20, 7)], [(12, 11), (12, 21)]]
    for ln in lines:
        pts = [P(*p) for p in ln]
        d.line(pts, fill="white", width=w, joint="curve")
        for p in pts:
            d.ellipse([p[0] - w / 2, p[1] - w / 2, p[0] + w / 2, p[1] + w / 2], fill="white")
    return im.resize((n, n), Image.LANCZOS)

out = sys.argv[1]
big = tile(256)
big.save(out, sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])
if len(sys.argv) > 2:
    big.save(sys.argv[2])
