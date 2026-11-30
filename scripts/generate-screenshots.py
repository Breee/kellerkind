#!/usr/bin/env python3
"""Generate mock screenshots for the repository README.

Requires Pillow (`python3 -m pip install pillow`).
"""

from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'docs' / 'screenshots'
OUT.mkdir(parents=True, exist_ok=True)


def default_font(size: int) -> ImageFont.FreeTypeFont:
    return ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf', size)


def card(draw: ImageDraw.ImageDraw, x1: int, y1: int, x2: int, y2: int, color, title: str, subtitle: str):
    draw.rounded_rectangle((x1, y1, x2, y2), radius=22, fill=color)
    draw.text((x1 + 22, y1 + 22), title, fill=(244, 244, 245), font=default_font(30))
    draw.text((x1 + 22, y1 + 62), subtitle, fill=(200, 210, 220), font=default_font(20))


# Phone mockup: box overview / app shell
phone = Image.new('RGB', (390, 844), '#0d1117')
draw = ImageDraw.Draw(phone)
for y in range(0, phone.height, 12):
    shade = 13 + int((y / phone.height) * 18)
    draw.rectangle((0, y, phone.width, y + 12), fill=(shade, 16 + shade, 21 + shade))
draw.rounded_rectangle((20, 20, phone.width - 20, 120), radius=24, fill=(18, 24, 34))
draw.rounded_rectangle((40, 40, phone.width - 180, 90), radius=12, fill=(28, 36, 48))
draw.text((60, 54), 'Kellerkind', fill=(240, 240, 242), font=default_font(28))
draw.text((phone.width - 160, 54), 'demo', fill=(160, 180, 200), font=default_font(20))
card(draw, 40, 150, 260, 300, '#1e293b', 'Konserven', '12 Gegenstände')
card(draw, 300, 150, phone.width - 40, 300, '#1a2d1f', 'Winterjacken', '8 Gegenstände')
card(draw, 40, 332, 260, 520, '#2b1d17', 'Camping', '6 Gegenstände')
card(draw, 300, 332, phone.width - 40, 520, '#20262d', 'Babykleidung', '21 Gegenstände')
card(draw, 40, 550, 260, 760, '#1b2430', 'Werkzeug', '4 Gegenstände')
card(draw, 300, 550, phone.width - 40, 760, '#1d2b2a', 'Garage', '9 Gegenstände')
draw.rounded_rectangle((18, 720, phone.width - 18, phone.height - 18), radius=28, fill=(13, 17, 25))
draw.text((36, 748), 'Boxen', fill=(240, 240, 242), font=default_font(26))
draw.rounded_rectangle((36, 790, phone.width - 36, 820), radius=12, fill=(35, 46, 60))
draw.text((52, 802), 'Kichererbsen  •  3 Stück', fill=(220, 220, 220), font=default_font(18))
phone.save(OUT / 'phone-boxes.png')

# Desktop overview
desktop = Image.new('RGB', (1440, 900), '#0d1117')
draw = ImageDraw.Draw(desktop)
for y in range(0, desktop.height, 12):
    shade = int(10 + (y / desktop.height) * 20)
    draw.rectangle((0, y, desktop.width, y + 12), fill=(shade, 16 + shade, 21 + shade))
draw.rounded_rectangle((20, 20, desktop.width - 20, 120), radius=24, fill=(18, 24, 34))
draw.rounded_rectangle((50, 40, desktop.width - 200, 90), radius=12, fill=(28, 36, 48))
draw.text((70, 54), 'Kellerkind', fill=(240, 240, 242), font=default_font(28))
draw.text((desktop.width - 180, 54), 'demo', fill=(160, 180, 200), font=default_font(20))
card(draw, 64, 150, 450, 330, '#1e293b', 'Konserven', '12 Gegenstände')
card(draw, 500, 150, 890, 330, '#1a2d1f', 'Winterjacken', '8 Gegenstände')
card(draw, 940, 150, 1300, 330, '#2b1d17', 'Camping', '6 Gegenstände')
card(draw, 64, 370, 450, 550, '#1a2331', 'Babykleidung', '21 Gegenstände')
card(draw, 500, 370, 890, 550, '#22323d', 'Werkzeug', '4 Gegenstände')
card(draw, 940, 370, 1300, 550, '#1d2b2a', 'Garage', '9 Gegenstände')
draw.rounded_rectangle((64, 600, 1300, 820), radius=28, fill=(14, 20, 28))
draw.text((110, 645), 'Boxen', fill=(240, 240, 242), font=default_font(34))
draw.rounded_rectangle((110, 700, 1260, 780), radius=18, fill=(35, 46, 60))
draw.text((150, 723), 'Kichererbsen  •  3 Stück  •  Regal A', fill=(220, 220, 220), font=default_font(24))
desktop.save(OUT / 'desktop-boxes.png')

# Box detail / item list
boxdetail = Image.new('RGB', (1440, 900), '#0d1117')
draw = ImageDraw.Draw(boxdetail)
for y in range(0, boxdetail.height, 18):
    draw.rectangle((0, y, boxdetail.width, y + 18), fill=(15 + (y // 18) % 10, 21 + (y // 18) % 8, 27 + (y // 18) % 8))
draw.rounded_rectangle((120, 90, 1320, 820), radius=28, fill=(14, 20, 28))
draw.rounded_rectangle((160, 150, 1280, 180), radius=16, fill=(26, 34, 47))
draw.text((190, 160), 'Babykleidung 62–74', fill=(241, 245, 249), font=default_font(30))
draw.text((170, 210), '4 Boxen • 1 Ort', fill=(180, 192, 202), font=default_font(18))
for x, y, text in [(190, 270, 'Kichererbsen'), (560, 270, 'Bodys'), (930, 270, 'Schlafsack'), (190, 420, 'Strampler')]:
    draw.rounded_rectangle((x, y, x + 280, y + 120), radius=18, fill=(27, 37, 51))
    draw.text((x + 24, y + 42), text, fill=(236, 245, 250), font=default_font(26))
boxdetail.save(OUT / 'desktop-box-detail.png')

# Add item sheet
action = Image.new('RGB', (1440, 900), '#0d1117')
draw = ImageDraw.Draw(action)
for y in range(0, action.height, 18):
    draw.rectangle((0, y, action.width, y + 18), fill=(15 + (y // 18) % 10, 21 + (y // 18) % 8, 27 + (y // 18) % 8))
draw.rounded_rectangle((190, 160, 1250, 760), radius=28, fill=(18, 23, 31))
draw.text((250, 210), 'Artikel hinzufügen', fill=(241, 245, 249), font=default_font(30))
draw.rounded_rectangle((250, 280, 1180, 350), radius=16, fill=(28, 38, 49))
draw.text((270, 305), 'Name', fill=(185, 211, 222), font=default_font(20))
draw.text((270, 392), 'Kichererbsen', fill=(240, 240, 242), font=default_font(32))
draw.rounded_rectangle((250, 470, 690, 610), radius=18, fill=(27, 38, 45))
draw.text((288, 514), 'Menge', fill=(185, 211, 222), font=default_font(18))
draw.text((606, 514), '1', fill=(240, 240, 242), font=default_font(28))
draw.rounded_rectangle((900, 470, 1180, 610), radius=18, fill=(134, 239, 172))
draw.text((980, 514), 'Speichern', fill=(14, 20, 28), font=default_font(22))
action.save(OUT / 'desktop-add-item.png')

# Scan / code page
scan = Image.new('RGB', (1440, 900), '#0d1117')
draw = ImageDraw.Draw(scan)
for y in range(0, scan.height, 18):
    draw.rectangle((0, y, scan.width, y + 18), fill=(15 + (y // 18) % 10, 21 + (y // 18) % 8, 27 + (y // 18) % 8))
draw.rounded_rectangle((160, 150, 1280, 760), radius=28, fill=(18, 23, 31))
draw.rounded_rectangle((520, 220, 920, 620), radius=24, fill=(30, 41, 59))
# fake QR-like matrix
for y in range(270, 560, 22):
    for x in range(520, 920, 22):
        if (x + y) % 60 < 30:
            draw.rectangle((x, y, x + 14, y + 14), fill=(230, 250, 255))
draw.text((560, 660), 'Code 167Q6YVKB2', fill=(241, 245, 249), font=default_font(28))
scan.save(OUT / 'desktop-scan.png')

# Print layout
printpage = Image.new('RGB', (1200, 900), '#f7f3ee')
draw = ImageDraw.Draw(printpage)
draw.rounded_rectangle((80, 60, 1120, 840), radius=28, fill='#ffffff')
draw.text((120, 120), 'Konserven & Vorräte', fill='#1f2937', font=default_font(32))
draw.text((120, 180), 'Code: 167Q6YVKB2', fill='#475569', font=default_font(22))
for i, line in enumerate(['Kichererbsen • 3 Stück', 'Passierte Tomaten • 6 Stück', 'Nutella • 2 Stück'], start=1):
    y = 240 + i * 110
    draw.rounded_rectangle((120, y, 1080, y + 80), radius=16, fill='#eef2ff')
    draw.text((160, y + 24), line, fill='#111827', font=default_font(24))
printpage.save(OUT / 'print-label.png')

print(f'Wrote {len(list(OUT.iterdir()))} images to {OUT}')
