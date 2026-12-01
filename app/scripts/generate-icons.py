"""AeroClass uygulama ikonlarını üretir (Pillow gerekir).

    python3 scripts/generate-icons.py

Simge: bir oda planı ve duvarlarındaki açıklıklardan geçen nabız çizgisi; kara tahta zemin üzerinde tebeşir rengi.
"""
from pathlib import Path

from PIL import Image, ImageDraw

BOARD = (24, 35, 31, 255)
CHALK = (238, 241, 234, 255)
ACCENT = (142, 197, 232, 255)
WHITE = (255, 255, 255, 255)
OUT = Path(__file__).resolve().parent.parent / "assets"
SS = 4  # süper örnekleme


def glyph(size: int, scale: float, room=CHALK, pulse=ACCENT, bg=None) -> Image.Image:
    S = size * SS
    img = Image.new("RGBA", (S, S), bg or (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    g = S * scale  # simge kutusu
    o = (S - g) / 2
    w = g * 0.085  # çizgi kalınlığı
    r = g * 0.14
    x0, y0, x1, y1 = o + w / 2, o + w / 2, o + g - w / 2, o + g - w / 2
    # Oda duvarları; nabız çizgisinin geçtiği yerlerde duvarda açıklık bırakılır
    d.rounded_rectangle([x0, y0, x1, y1], radius=r, outline=room, width=int(w))
    cy = o + g * 0.50
    clear = bg or (0, 0, 0, 0)
    for xc in (x0, x1):
        d.rectangle([xc - w, cy - w * 1.35, xc + w, cy + w * 1.35], fill=clear)
    # Nabız çizgisi
    pts = [
        (x0 - w * 0.6, cy),
        (o + g * 0.30, cy),
        (o + g * 0.38, cy - g * 0.20),
        (o + g * 0.50, cy + g * 0.22),
        (o + g * 0.60, cy - g * 0.10),
        (o + g * 0.66, cy),
        (x1 + w * 0.6, cy),
    ]
    d.line(pts, fill=pulse, width=int(w * 0.9), joint="curve")
    for p in (pts[0], pts[-1]):
        d.ellipse([p[0] - w * 0.45, p[1] - w * 0.45, p[0] + w * 0.45, p[1] + w * 0.45], fill=pulse)
    return img.resize((size, size), Image.LANCZOS)


def main() -> None:
    OUT.mkdir(exist_ok=True)
    full = Image.new("RGBA", (1024, 1024), BOARD)
    full.alpha_composite(glyph(1024, 0.56))
    full.convert("RGB").save(OUT / "icon.png")
    glyph(1024, 0.50).save(OUT / "android-icon-foreground.png")
    glyph(1024, 0.50, room=WHITE, pulse=WHITE).save(OUT / "android-icon-monochrome.png")
    glyph(512, 0.80).save(OUT / "splash-icon.png")
    fav = Image.new("RGBA", (48, 48), BOARD)
    fav.alpha_composite(glyph(48, 0.70))
    fav.save(OUT / "favicon.png")
    glyph(96, 0.80, room=WHITE, pulse=WHITE).save(OUT / "notification-icon.png")
    print("İkonlar üretildi:", OUT)


if __name__ == "__main__":
    main()
