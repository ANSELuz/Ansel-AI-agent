#!/usr/bin/env python3
# Regenerates the app icons and splash images (needs Pillow).
#   python3 wms/mobile/scripts/make-icons.py
# The app icon has a New Year design (festive_art): a navy sky, a gold ring with baubles, snowflakes and sparkles
# around the ANSEL mark from logo.png. The splash screens keep the plain cream design.
# Writes: Android launcher icons (legacy and adaptive), Android splash images, the iOS app icon (1024 px, no
# transparency, as the App Store requires), the iOS splash images, and the web icons in wms/app: apple-touch-icon.png
# for Safari (180 px) and icon-192.png and icon-512.png for the web app manifest.
import functools
import glob
import math
import os
import random

from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageOps

HERE = os.path.dirname(os.path.abspath(__file__))
MOBILE = os.path.dirname(HERE)
WEB = os.path.join(MOBILE, '..', 'app')
LOGO = os.path.join(WEB, 'logo.png')
ANDROID_RES = os.path.join(MOBILE, 'android', 'app', 'src', 'main', 'res')
IOS_ASSETS = os.path.join(MOBILE, 'ios', 'App', 'App', 'Assets.xcassets')

CREAM = (255, 240, 211, 255)  # the logo's own background colour, #FFF0D3, used by the splash screens
SKY_TOP = (46, 109, 192)      # the New Year icon's navy sky, lighter at the top
SKY_BOTTOM = (12, 39, 83)
SKY_MID = '#1D4A89'           # solid colour behind the Android adaptive icon, close to the sky's middle tone
GOLD = (255, 209, 102)
RED = (226, 72, 77)
WHITE = (255, 248, 235)

logo = Image.open(LOGO).convert('RGBA')

SS = 2048     # the art is drawn at twice 1024 px and then shrunk, so the edges come out smooth
K = SS / 1024  # the layout below is written in 1024-px units


def _p(v):
    return v * K


def _sky():
    gradient = Image.linear_gradient('L').resize((SS, SS), Image.BILINEAR)  # black at the top, white at the bottom
    sky = ImageOps.colorize(gradient, black=SKY_TOP, white=SKY_BOTTOM).convert('RGBA')
    glow = Image.new('RGBA', (SS, SS), (160, 200, 255, 0))  # a soft light behind the badge
    glow.putalpha(ImageOps.invert(Image.radial_gradient('L')).resize((SS, SS), Image.BILINEAR)
                  .point(lambda v: v * 90 // 255))
    sky.alpha_composite(glow)
    return sky


def _sunburst():
    rays = Image.new('RGBA', (SS, SS), (0, 0, 0, 0))
    d = ImageDraw.Draw(rays)
    c, reach = SS / 2, SS * 1.2
    for i in range(16):
        a0 = 2 * math.pi * i / 16
        a1 = a0 + math.pi / 16
        d.polygon([(c, c), (c + reach * math.cos(a0), c + reach * math.sin(a0)),
                   (c + reach * math.cos(a1), c + reach * math.sin(a1))], fill=GOLD + (255,))
    fade = ImageOps.invert(Image.radial_gradient('L')).resize((SS, SS), Image.BILINEAR)  # strongest at the centre
    rays.putalpha(ImageChops.multiply(rays.getchannel('A'), fade.point(lambda v: v * 70 // 255)))
    return rays


def _snowflake(d, cx, cy, r, fill, width):
    width = max(1, round(width))  # PIL draws lines only with whole-pixel widths
    for i in range(6):
        a = math.pi / 3 * i
        tip = (cx + r * math.cos(a), cy + r * math.sin(a))
        d.line([(cx, cy), tip], fill=fill, width=width)
        bx, by = cx + r * 0.55 * math.cos(a), cy + r * 0.55 * math.sin(a)
        for side in (-1, 1):
            b = a + side * math.pi / 3
            end = (bx + r * 0.38 * math.cos(b), by + r * 0.38 * math.sin(b))
            d.line([(bx, by), end], fill=fill, width=width)
            d.ellipse([end[0] - width / 2, end[1] - width / 2, end[0] + width / 2, end[1] + width / 2], fill=fill)
        d.ellipse([tip[0] - width / 2, tip[1] - width / 2, tip[0] + width / 2, tip[1] + width / 2], fill=fill)


def _sparkle(d, cx, cy, r, fill):
    points = []
    for i in range(8):
        a = math.pi / 4 * i - math.pi / 2
        rad = r if i % 2 == 0 else r * 0.22
        points.append((cx + rad * math.cos(a), cy + rad * math.sin(a)))
    d.polygon(points, fill=fill)


def _scatter(rng, count, keep_out, lo, hi):
    """Random (x, y, size) spots in 1024-px units, away from the centre and from each other."""
    spots = []
    while len(spots) < count:
        x, y = rng.uniform(30, 994), rng.uniform(30, 994)
        if math.hypot(x - 512, y - 512) < keep_out:
            continue
        if any(math.hypot(x - sx, y - sy) < 95 for sx, sy, _ in spots):
            continue
        spots.append((x, y, rng.uniform(lo, hi)))
    return spots


@functools.lru_cache(maxsize=2)
def _art(opaque):
    img = _sky() if opaque else Image.new('RGBA', (SS, SS), (0, 0, 0, 0))
    img.alpha_composite(_sunburst())

    rng = random.Random(2027)  # fixed seed: the same picture every time the script runs
    flakes = Image.new('RGBA', (SS, SS), (0, 0, 0, 0))
    fd = ImageDraw.Draw(flakes)
    for x, y, r in _scatter(rng, 22, keep_out=400, lo=26, hi=56):
        _snowflake(fd, _p(x), _p(y), _p(r), (255, 255, 255, rng.randint(170, 240)), _p(max(4, r / 7)))
    for x, y, r in _scatter(rng, 9, keep_out=380, lo=16, hi=30):
        _sparkle(fd, _p(x), _p(y), _p(r), GOLD + (255,))
    img.alpha_composite(flakes)

    # the gold ring with twelve baubles, red and white in turn
    ring = Image.new('RGBA', (SS, SS), (0, 0, 0, 0))
    rd = ImageDraw.Draw(ring)
    c = SS / 2
    mid, stroke = _p(352), _p(26)
    rd.ellipse([c - mid - stroke / 2, c - mid - stroke / 2, c + mid + stroke / 2, c + mid + stroke / 2],
               outline=GOLD + (255,), width=round(stroke))
    for i in range(12):
        a = 2 * math.pi * i / 12 - math.pi / 2
        bx, by = c + mid * math.cos(a), c + mid * math.sin(a)
        br = _p(24)
        rd.ellipse([bx - br, by - br, bx + br, by + br], fill=(RED if i % 2 == 0 else WHITE) + (255,))
        hr = br * 0.3
        hx, hy = bx - br * 0.45, by - br * 0.45
        rd.ellipse([hx - hr, hy - hr, hx + hr, hy + hr], fill=(255, 255, 255, 190))
    img.alpha_composite(ring)

    # the ANSEL mark, with a soft shadow
    side = round(_p(540))
    mark = logo.resize((side, side), Image.LANCZOS)
    x = (SS - side) // 2
    y = (SS - side) // 2
    shade = Image.new('L', (SS, SS), 0)
    shade.paste(mark.getchannel('A'), (x, y + round(_p(12))))
    shadow = Image.new('RGBA', (SS, SS), (4, 22, 52, 0))
    shadow.putalpha(shade.filter(ImageFilter.GaussianBlur(_p(14))).point(lambda v: v * 150 // 255))
    img.alpha_composite(shadow)
    mark_layer = Image.new('RGBA', (SS, SS), (0, 0, 0, 0))
    mark_layer.paste(mark, (x, y))
    img.alpha_composite(mark_layer)
    return img


def festive_art(size, opaque=True):
    """The New Year app icon at size px. opaque=False leaves the sky out."""
    return _art(opaque).resize((size, size), Image.LANCZOS)


def adaptive_foreground(size):
    """The Android adaptive icon's foreground: the picture without the sky, at 82 % so the mark stays inside the round mask."""
    art = festive_art(round(size * 0.82), opaque=False)
    layer = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    offset = (size - art.width) // 2
    layer.alpha_composite(art, (offset, offset))
    return layer


def splash(width, height, scale=0.36):
    """Cream screen with the logo in the middle."""
    base = Image.new('RGBA', (width, height), CREAM)
    side = round(min(width, height) * scale)
    mark = logo.resize((side, side), Image.LANCZOS)
    base.alpha_composite(mark, ((width - side) // 2, (height - side) // 2))
    return base.convert('RGB')


# Android launcher icons. Legacy icons (Android 7) are the whole picture; adaptive icons (Android 8+) take the sky
# colour as their background and the picture without the sky as their foreground.
LEGACY = {'mdpi': 48, 'hdpi': 72, 'xhdpi': 96, 'xxhdpi': 144, 'xxxhdpi': 192}
ADAPTIVE = {'mdpi': 108, 'hdpi': 162, 'xhdpi': 216, 'xxhdpi': 324, 'xxxhdpi': 432}
for density, px in LEGACY.items():
    folder = os.path.join(ANDROID_RES, f'mipmap-{density}')
    os.makedirs(folder, exist_ok=True)
    festive_art(px).convert('RGB').save(os.path.join(folder, 'ic_launcher.png'), optimize=True)
    festive_art(px).convert('RGB').save(os.path.join(folder, 'ic_launcher_round.png'), optimize=True)
for density, px in ADAPTIVE.items():
    folder = os.path.join(ANDROID_RES, f'mipmap-{density}')
    adaptive_foreground(px).save(os.path.join(folder, 'ic_launcher_foreground.png'), optimize=True)

with open(os.path.join(ANDROID_RES, 'values', 'ic_launcher_background.xml'), 'w', encoding='utf-8') as f:
    f.write('<?xml version="1.0" encoding="utf-8"?>\n<resources>\n'
            f'    <color name="ic_launcher_background">{SKY_MID}</color>\n</resources>\n')
for stale in [os.path.join(ANDROID_RES, 'drawable', 'ic_launcher_background.xml'),
              os.path.join(ANDROID_RES, 'drawable-v24', 'ic_launcher_foreground.xml')]:
    if os.path.exists(stale):
        os.remove(stale)

# Android splash screens: keep each file's size, replace the picture.
for path in glob.glob(os.path.join(ANDROID_RES, '**', 'splash.png'), recursive=True):
    w, h = Image.open(path).size
    splash(w, h).save(path, optimize=True)

# iOS app icon: one 1024 px image, opaque.
os.makedirs(os.path.join(IOS_ASSETS, 'AppIcon.appiconset'), exist_ok=True)
festive_art(1024).convert('RGB').save(
    os.path.join(IOS_ASSETS, 'AppIcon.appiconset', 'AppIcon-512@2x.png'), optimize=True)

# iOS splash screens: keep each file's size.
for path in glob.glob(os.path.join(IOS_ASSETS, 'Splash.imageset', '*.png')):
    w, h = Image.open(path).size
    splash(w, h).save(path, optimize=True)

# Web app icons (no transparency): Safari's "Add to Home Screen" icon and the manifest's icons.
festive_art(180).convert('RGB').save(os.path.join(WEB, 'apple-touch-icon.png'), optimize=True)
festive_art(192).convert('RGB').save(os.path.join(WEB, 'icon-192.png'), optimize=True)
festive_art(512).convert('RGB').save(os.path.join(WEB, 'icon-512.png'), optimize=True)

print('icons and splash images written')
