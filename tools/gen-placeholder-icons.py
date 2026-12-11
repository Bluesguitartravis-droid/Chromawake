#!/usr/bin/env python3
"""v0.3.4 PLACEHOLDER item icons (128x128 RGBA, same rim language as Tim's set: silver = common, green = uncommon,
red/gold = legendary; badge zone x>=86,y>=100 kept empty). Replace with Tim's art when it exists.
Usage: python3 tools/gen-placeholder-icons.py  (writes assets/ui/icons/<id>_<rarity>.png)"""
import math, random, os
from PIL import Image, ImageDraw, ImageFilter, ImageChops

S = 4  # supersample
N = 128 * S
OUT = os.path.join(os.path.dirname(__file__), '..', 'assets', 'ui', 'icons')
rnd = random.Random(34)

def P(*xy):  # scale helper
    return [v * S for v in xy]

def rimmask(kind):
    m = Image.new('L', (N, N), 0)
    d = ImageDraw.Draw(m)
    if kind == 'common':
        d.rounded_rectangle([2 * S, 2 * S, 126 * S, 126 * S], radius=11 * S, fill=255)
    elif kind == 'uncommon':
        c = 22
        d.polygon(P(c, 1, 128 - c, 1, 127, c, 127, 128 - c, 128 - c, 127, c, 127, 1, 128 - c, 1, c), fill=255)
    else:
        d.rounded_rectangle([2 * S, 2 * S, 126 * S, 126 * S], radius=6 * S, fill=255)
    return m

def base(kind):
    m = rimmask(kind)
    rim = {'common': (240, 236, 226), 'uncommon': (96, 200, 104), 'legendary': (232, 44, 62)}[kind]
    img = Image.new('RGBA', (N, N), (0, 0, 0, 0))
    full = Image.new('RGBA', (N, N), rim + (255,))
    img.paste(full, (0, 0), m)
    # inner dark panel
    inner = m.filter(ImageFilter.MinFilter(9 * S + 1 if (9 * S) % 2 == 0 else 9 * S))
    bg = Image.new('RGBA', (N, N), (26, 24, 22, 255))
    # chalky noise
    px = bg.load()
    for _ in range(9000):
        x, y = rnd.randrange(N), rnd.randrange(N)
        v = rnd.randrange(-9, 10)
        r, g, b, a = px[x, y]
        d = S * rnd.choice((1, 2))
        for yy in range(y, min(N, y + d)):
            for xx in range(x, min(N, x + d * 3)):
                px[xx, yy] = (max(0, r + v), max(0, g + v), max(0, b + v), 255)
    img.paste(bg, (0, 0), inner)
    if kind == 'legendary':
        d = ImageDraw.Draw(img)
        for (x, y) in ((64, 4), (4, 4), (124, 4), (4, 124), (124, 124)):
            d.ellipse(P(x - 3, y - 3, x + 3, y + 3), fill=(255, 214, 90, 255))
    return img, inner

def jitter(flat, a=1.2):
    return [v + rnd.uniform(-a, a) * S for v in flat]

def stroke(d, pts, col, w):
    pts = [(x * S, y * S) for x, y in pts]
    d.line(pts, fill=col, width=int(w * S), joint='curve')
    for x, y in (pts[0], pts[-1]):
        d.ellipse([x - w * S / 2, y - w * S / 2, x + w * S / 2, y + w * S / 2], fill=col)

def crayon(layer):
    """Hatch texture: knock out thin streaks so flat shapes read as crayon / dry brush."""
    a = layer.split()[3]
    streak = Image.new('L', (N, N), 255)
    d = ImageDraw.Draw(streak)
    for _ in range(260):
        x, y = rnd.randrange(N), rnd.randrange(N)
        ln = rnd.randrange(6, 26) * S
        d.line([x, y, x + ln * 0.7, y + ln * 0.7], fill=rnd.randrange(150, 235), width=max(1, S // 2))
    a = ImageChops.multiply(a, streak)
    layer.putalpha(a)
    return layer

def finish(img, layer, inner, name):
    layer = crayon(layer)
    # clip glyph to the inner panel, keep the badge corner (x>=86, y>=100) clear
    clip = inner.copy()
    ImageDraw.Draw(clip).rectangle([86 * S, 100 * S, N, N], fill=0)
    la = ImageChops.multiply(layer.split()[3], clip)
    layer.putalpha(la)
    img.alpha_composite(layer)
    img = img.resize((128, 128), Image.LANCZOS)
    img.save(os.path.join(OUT, name + '.png'))

def glyph_rigger(d):
    # long rigger brush on the diagonal, fine bristle tip, three speed lines
    stroke(d, [(30, 92), (86, 36)], (150, 98, 52, 255), 7)
    stroke(d, [(30, 92), (86, 36)], (190, 130, 72, 255), 2.5)
    stroke(d, [(80, 42), (92, 30)], (196, 196, 204, 255), 7.5)  # ferrule
    d.polygon(P(92, 30, 104, 14, 98, 36, 88, 30), fill=(35, 30, 36, 255))  # fine bristles
    stroke(d, [(100, 16), (106, 11)], (30, 26, 32, 255), 1.4)
    for y, x0 in ((70, 18), (82, 12), (94, 20)):
        stroke(d, [(x0, y), (x0 + 22, y)], (255, 211, 107, 255), 3)

def glyph_turps(d):
    # round flask with pale turpentine and a pair of speed chevrons
    d.polygon(P(52, 22, 76, 22, 74, 46, 96, 82, 90, 94, 38, 94, 32, 82, 54, 46), fill=(214, 230, 224, 255))
    d.polygon(P(44, 66, 84, 66, 96, 82, 90, 94, 38, 94, 32, 82), fill=(110, 200, 190, 255))
    stroke(d, [(48, 20), (80, 20)], (150, 98, 52, 255), 7)  # cork / lip
    for x in (52, 68):
        stroke(d, [(x, 70), (x + 10, 80), (x, 90)], (255, 255, 255, 255), 3.2)
    stroke(d, [(54, 30), (54, 44)], (255, 255, 255, 160), 2)

def glyph_gesso(d):
    # white primed panel with brush strokes + a shield-shaped notch
    d.polygon(P(30, 22, 98, 22, 98, 62, 64, 98, 30, 62), fill=(244, 241, 234, 255))
    for y in (32, 44, 56, 68):
        stroke(d, [(36, y), (92 if y < 60 else 80, y + rnd.uniform(-1, 1))], (214, 210, 200, 255), 4)
    stroke(d, [(64, 34), (64, 78)], (110, 200, 190, 255), 4)
    stroke(d, [(46, 52), (82, 52)], (110, 200, 190, 255), 4)

def glyph_madder(d):
    # crimson blot, spatter, three drips
    d.polygon(jitter(P(30, 48, 48, 28, 74, 30, 98, 44, 96, 64, 78, 76, 52, 78, 34, 68), 2), fill=(176, 28, 52, 255))
    d.polygon(jitter(P(44, 42, 64, 36, 82, 44, 76, 58, 54, 60), 1.5), fill=(214, 52, 76, 255))
    for x, y2, w in ((46, 98, 5), (62, 90, 5), (80, 100, 5)):
        stroke(d, [(x, 68), (x, y2)], (176, 28, 52, 255), w)
        d.ellipse(P(x - 3.5, y2 - 3, x + 3.5, y2 + 5), fill=(176, 28, 52, 255))
    for x, y in ((22, 30), (104, 26), (108, 52), (18, 74)):
        d.ellipse(P(x - 3, y - 3, x + 3, y + 3), fill=(214, 52, 76, 255))

def glyph_flurry(d):
    # fan-shaped dry brush sweeping right, streak lines trailing left
    d.polygon(P(70, 56, 100, 34, 106, 50, 106, 66, 100, 80, 70, 64), fill=(98, 224, 106, 255))
    for k in range(5):
        y = 38 + k * 10
        stroke(d, [(76, 60), (104, y)], (30, 90, 40, 255), 1.4)
    stroke(d, [(40, 60), (74, 60)], (150, 98, 52, 255), 7)
    stroke(d, [(70, 60), (78, 60)], (196, 196, 204, 255), 9)
    for y, x0, ln in ((36, 14, 26), (52, 8, 32), (68, 12, 30), (84, 20, 22)):
        stroke(d, [(x0, y), (x0 + ln, y)], (220, 255, 224, 210), 2.6)

def glyph_master(d):
    # one gold calligraphic S-stroke with a thick-thin swell and a four-point star
    pts = []
    for i in range(0, 61):
        t = i / 60
        x = 64 + 34 * math.sin(t * 2 * math.pi) * (1 - 0.1 * t)
        y = 18 + 70 * t
        pts.append((x, y))
    for i in range(len(pts) - 1):
        t = i / len(pts)
        w = 3 + 9 * math.sin(math.pi * t)
        stroke(d, [pts[i], pts[i + 1]], (255, 200, 60, 255), w)
        stroke(d, [(pts[i][0] - 1, pts[i][1] - 1), (pts[i + 1][0] - 1, pts[i + 1][1] - 1)], (255, 236, 150, 255), w * 0.35)
    d.polygon(P(100, 14, 104, 24, 114, 28, 104, 32, 100, 42, 96, 32, 86, 28, 96, 24), fill=(255, 245, 190, 255))

# ---- v0.3.6 placeholders ----
def glyph_glaze(d):
    d.ellipse(P(30, 26, 98, 94), outline=(150, 220, 255, 255), width=6 * S)
    d.arc(P(40, 36, 88, 84), 200, 300, fill=(255, 255, 255, 230), width=4 * S)
def glyph_underpaint(d):
    d.rectangle(P(30, 30, 98, 92), fill=(176, 120, 70, 255))
    stroke(d, [(64, 40), (64, 82)], (255, 80, 90, 255), 8)
    stroke(d, [(43, 61), (85, 61)], (255, 80, 90, 255), 8)
def glyph_turncoat(d):
    d.ellipse(P(30, 30, 64, 64), fill=(255, 70, 80, 255))
    d.ellipse(P(64, 54, 98, 88), fill=(60, 220, 200, 255))
    stroke(d, [(50, 72), (66, 90)], (255, 255, 255, 255), 3)
    stroke(d, [(78, 42), (62, 26)], (255, 255, 255, 255), 3)
def glyph_quill(d):
    stroke(d, [(34, 96), (92, 26)], (235, 235, 245, 255), 6)
    for k in range(5):
        stroke(d, [(48 + k * 9, 80 - k * 11), (40 + k * 9, 66 - k * 11)], (200, 220, 255, 255), 3)
    for y in (100, 90):
        stroke(d, [(60, y), (70, y - 8), (80, y)], (159, 232, 255, 255), 3)
def glyph_still(d):
    d.ellipse(P(38, 50, 90, 96), fill=(240, 150, 60, 255))
    stroke(d, [(64, 50), (64, 34)], (90, 160, 70, 255), 4)
    stroke(d, [(28, 30), (40, 30)], (255, 157, 184, 255), 4)
    stroke(d, [(34, 24), (34, 36)], (255, 157, 184, 255), 4)
def glyph_familiar(d):
    d.ellipse(P(36, 30, 80, 74), fill=(255, 210, 90, 255))
    d.ellipse(P(48, 44, 56, 52), fill=(30, 26, 32, 255))
    d.ellipse(P(62, 44, 70, 52), fill=(30, 26, 32, 255))
    stroke(d, [(78, 60), (110, 90)], (255, 90, 220, 255), 4)
def glyph_storm(d):
    d.polygon(P(70, 14, 40, 64, 62, 64, 48, 112, 92, 52, 68, 52, 84, 14), fill=(159, 232, 255, 255))
def glyph_impasto(d):
    d.ellipse(P(26, 50, 102, 96), fill=(255, 120, 40, 255))
    for x, y in ((30, 34), (60, 22), (94, 34), (20, 60)):
        d.ellipse(P(x - 6, y - 6, x + 6, y + 6), fill=(255, 160, 80, 255))
def glyph_cross(d):
    for k in range(4):
        stroke(d, [(28 + k * 14, 30), (60 + k * 14, 96)], (240, 236, 226, 255), 3)
        stroke(d, [(100 - k * 14, 30), (68 - k * 14, 96)], (255, 60, 70, 255), 3)
def glyph_sweep(d):
    d.arc(P(22, 22, 106, 106), 20, 340, fill=(255, 220, 120, 255), width=8 * S)
    stroke(d, [(64, 30), (64, 98)], (196, 196, 204, 255), 5)
def glyph_vortex(d):
    pts = []
    for i in range(80):
        t = i / 79 * 4 * math.pi
        r = 4 + t * 3.0
        pts.append((64 + r * math.cos(t), 62 + r * math.sin(t)))
    for i in range(len(pts) - 1):
        stroke(d, [pts[i], pts[i + 1]], (190, 110, 255, 255), 3 + i * 0.06)

ICONS = [
    ('rigger_bristle_common', 'common', glyph_rigger),
    ('turpentine_flask_common', 'common', glyph_turps),
    ('gesso_coat_common', 'common', glyph_gesso),
    ('madder_stain_uncommon', 'uncommon', glyph_madder),
    ('drybrush_flurry_uncommon', 'uncommon', glyph_flurry),
    ('masterstroke_legendary', 'legendary', glyph_master),
    ('topcoat_glaze_uncommon', 'uncommon', glyph_glaze),
    ('underpainting_common', 'common', glyph_underpaint),
    ('turncoat_pigment_uncommon', 'uncommon', glyph_turncoat),
    ('updraft_quill_uncommon', 'uncommon', glyph_quill),
    ('still_life_common', 'common', glyph_still),
    ('muse_familiar_legendary', 'legendary', glyph_familiar),
    ('stormstroke_uncommon', 'uncommon', glyph_storm),
    ('impasto_slam_uncommon', 'uncommon', glyph_impasto),
    ('crosshatch_uncommon', 'uncommon', glyph_cross),
    ('sweeping_stroke_uncommon', 'uncommon', glyph_sweep),
    ('paint_vortex_legendary', 'legendary', glyph_vortex),
]

if __name__ == '__main__':
    import sys
    only = sys.argv[1:]
    for name, kind, fn in ICONS:
        if only and not any(name.startswith(o) for o in only): continue
        rnd.seed(sum(ord(c) * (i + 1) for i, c in enumerate(name)))
        img, inner = base(kind)
        layer = Image.new('RGBA', (N, N), (0, 0, 0, 0))
        fn(ImageDraw.Draw(layer))
        finish(img, layer, inner, name)
        print('wrote', name)
