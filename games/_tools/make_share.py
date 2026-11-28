#!/usr/bin/env python3
"""Draws games/share-card.png, the 1200x630 picture shown when a link to the games is shared.
Needs Pillow. Run from anywhere: python3 make_share.py
All four pictures are public domain or CC0, so the card needs no credit line."""
import os
from PIL import Image, ImageDraw, ImageFont

GAMES = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
W, H = 1200, 630
BG, INK, MUTED, PRIMARY, LINE = '#fff6e9', '#1c1b3a', '#4a4868', '#4f3ff0', '#1c1b3a'
TILES = [('assets/images/flag_002.webp', 'Which state?'),
         ('assets/images/country_026.webp', 'Which country?'),
         ('assets/images/city_world_spain.webp', 'Which capital?'),
         ('assets/images/food_012.webp', 'Which food?')]


def font(size, bold=False):
    return ImageFont.truetype('/System/Library/Fonts/HelveticaNeue.ttc', size, index=1 if bold else 0)


def cover(im, w, h):
    s = max(w / im.width, h / im.height)
    im = im.resize((round(im.width * s), round(im.height * s)), Image.LANCZOS)
    x, y = (im.width - w) // 2, (im.height - h) // 2
    return im.crop((x, y, x + w, y + h))


card = Image.new('RGB', (W, H), BG)
d = ImageDraw.Draw(card)
d.rectangle((0, 0, W, 14), fill=PRIMARY)
d.text((60, 52), 'Can your family name it?', font=font(80, True), fill=INK)
d.text((62, 156), 'Guessing games with clues. Play together on one phone.', font=font(36), fill=MUTED)

gap, tw, th, top = 24, 252, 190, 238
for i, (path, label) in enumerate(TILES):
    x = 60 + i * (tw + gap)
    pic = cover(Image.open(os.path.join(GAMES, path)).convert('RGB'), tw, th)
    mask = Image.new('L', (tw, th), 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, tw - 1, th - 1), 16, fill=255)
    card.paste(pic, (x, top), mask)
    d.rounded_rectangle((x - 2, top - 2, x + tw + 1, top + th + 1), 18, outline=LINE, width=4)
    f = font(32, True)
    d.text((x + (tw - d.textlength(label, font=f)) / 2, top + th + 18), label, font=f, fill=INK)

d.text((60, 548), 'tsachev.us/games', font=font(32, True), fill=PRIMARY)
d.text((60 + d.textlength('tsachev.us/games', font=font(32, True)), 548),
       '   Free, no sign-up, no ads', font=font(32), fill=MUTED)
out = os.path.join(GAMES, 'share-card-2.png')
card.save(out, optimize=True)
print(out, os.path.getsize(out))
