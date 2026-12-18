#!/usr/bin/env python3
# Regenerates the app icons and splash images from wms/app/logo.png (needs Pillow).
#   python3 wms/mobile/scripts/make-icons.py
# Writes: Android launcher icons (legacy and adaptive), Android splash images, the iOS app icon (1024 px, no
# transparency, as the App Store requires), the iOS splash images, and wms/app/apple-touch-icon.png for Safari.
import glob
import os

from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
MOBILE = os.path.dirname(HERE)
WEB = os.path.join(MOBILE, '..', 'app')
LOGO = os.path.join(WEB, 'logo.png')
ANDROID_RES = os.path.join(MOBILE, 'android', 'app', 'src', 'main', 'res')
IOS_ASSETS = os.path.join(MOBILE, 'ios', 'App', 'App', 'Assets.xcassets')

CREAM = (255, 240, 211, 255)  # the logo's own background colour, #FFF0D3
logo = Image.open(LOGO).convert('RGBA')


def square(size, scale=1.0, opaque=False):
    """The logo centred on a square canvas. scale < 1 leaves a margin (adaptive icon safe zone)."""
    base = Image.new('RGBA', (size, size), CREAM if opaque else (0, 0, 0, 0))
    side = round(size * scale)
    mark = logo.resize((side, side), Image.LANCZOS)
    base.alpha_composite(mark, ((size - side) // 2, (size - side) // 2))
    return base


def splash(width, height, scale=0.36):
    """Cream screen with the logo in the middle."""
    base = Image.new('RGBA', (width, height), CREAM)
    side = round(min(width, height) * scale)
    mark = logo.resize((side, side), Image.LANCZOS)
    base.alpha_composite(mark, ((width - side) // 2, (height - side) // 2))
    return base.convert('RGB')


# Android launcher icons. Legacy icons (Android 7) use the logo as it is; adaptive icons (Android 8+) put the
# logo on a solid cream background, with the mark inside the 72/108 dp safe zone.
LEGACY = {'mdpi': 48, 'hdpi': 72, 'xhdpi': 96, 'xxhdpi': 144, 'xxxhdpi': 192}
ADAPTIVE = {'mdpi': 108, 'hdpi': 162, 'xhdpi': 216, 'xxhdpi': 324, 'xxxhdpi': 432}
for density, px in LEGACY.items():
    folder = os.path.join(ANDROID_RES, f'mipmap-{density}')
    os.makedirs(folder, exist_ok=True)
    square(px).save(os.path.join(folder, 'ic_launcher.png'), optimize=True)
    square(px).save(os.path.join(folder, 'ic_launcher_round.png'), optimize=True)
for density, px in ADAPTIVE.items():
    folder = os.path.join(ANDROID_RES, f'mipmap-{density}')
    square(px, scale=0.68).save(os.path.join(folder, 'ic_launcher_foreground.png'), optimize=True)

with open(os.path.join(ANDROID_RES, 'values', 'ic_launcher_background.xml'), 'w', encoding='utf-8') as f:
    f.write('<?xml version="1.0" encoding="utf-8"?>\n<resources>\n'
            '    <color name="ic_launcher_background">#FFF0D3</color>\n</resources>\n')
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
square(1024, opaque=True).convert('RGB').save(
    os.path.join(IOS_ASSETS, 'AppIcon.appiconset', 'AppIcon-512@2x.png'), optimize=True)

# iOS splash screens: keep each file's size.
for path in glob.glob(os.path.join(IOS_ASSETS, 'Splash.imageset', '*.png')):
    w, h = Image.open(path).size
    splash(w, h).save(path, optimize=True)

# Web app icon for "Add to Home Screen" in Safari (no transparency).
square(180, opaque=True).convert('RGB').save(os.path.join(WEB, 'apple-touch-icon.png'), optimize=True)

print('icons and splash images written')
