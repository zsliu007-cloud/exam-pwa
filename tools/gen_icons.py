# -*- coding: utf-8 -*-
"""生成 PWA 图标（192/512/180/遮罩版 512）与 icon.svg。"""
import os

from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "icons")

BLUE_TOP = (37, 99, 235)
BLUE_BOTTOM = (11, 47, 143)
WHITE = (255, 255, 255, 255)

FONT_CANDIDATES = [
    r"C:\Windows\Fonts\msyhbd.ttc",
    r"C:\Windows\Fonts\msyh.ttc",
    r"C:\Windows\Fonts\simhei.ttf",
    r"C:\Windows\Fonts\Deng.ttf",
]


def pick_font(size):
    for path in FONT_CANDIDATES:
        if os.path.exists(path):
            try:
                return ImageFont.truetype(path, size)
            except OSError:
                continue
    return ImageFont.load_default()


def gradient(size):
    img = Image.new("RGB", (size, size), BLUE_BOTTOM)
    px = img.load()
    for y in range(size):
        t = y / max(1, size - 1)
        r = int(BLUE_TOP[0] + (BLUE_BOTTOM[0] - BLUE_TOP[0]) * t)
        g = int(BLUE_TOP[1] + (BLUE_BOTTOM[1] - BLUE_TOP[1]) * t)
        b = int(BLUE_TOP[2] + (BLUE_BOTTOM[2] - BLUE_TOP[2]) * t)
        for x in range(size):
            px[x, y] = (r, g, b)
    return img


def rounded_mask(size, radius):
    mask = Image.new("L", (size, size), 0)
    d = ImageDraw.Draw(mask)
    d.rounded_rectangle([0, 0, size - 1, size - 1], radius=radius, fill=255)
    return mask


def draw_icon(size, glyph_ratio=0.54, rounding=0.22, transparent_bg=False):
    base = gradient(size).convert("RGBA")
    draw = ImageDraw.Draw(base)

    # 纸张感：右下角一抹浅色
    overlay = Image.new("RGBA", (size, size), (255, 255, 255, 0))
    od = ImageDraw.Draw(overlay)
    od.polygon([(size * 0.62, size), (size, size), (size, size * 0.62)], fill=(255, 255, 255, 26))
    base = Image.alpha_composite(base, overlay)
    draw = ImageDraw.Draw(base)

    # 主字「卷」
    font = pick_font(int(size * glyph_ratio))
    text = "卷"
    bbox = draw.textbbox((0, 0), text, font=font)
    tw, th = bbox[2] - bbox[0], bbox[3] - bbox[1]
    draw.text(((size - tw) / 2 - bbox[0], (size - th) / 2 - bbox[1] - size * 0.02), text, font=font, fill=WHITE)

    # 底部三条横线（表格/词表意象）
    line_w = size * 0.34
    lx = (size - line_w) / 2
    for i, alpha in enumerate((150, 110, 70)):
        y = size * 0.775 + i * size * 0.045
        draw.rounded_rectangle([lx, y, lx + line_w, y + max(2, size * 0.014)],
                               radius=size * 0.007, fill=(255, 255, 255, alpha))

    if transparent_bg:
        mask = rounded_mask(size, int(size * rounding))
        base.putalpha(mask)
    return base


def main():
    os.makedirs(OUT, exist_ok=True)

    icon_192 = draw_icon(192)
    icon_192.save(os.path.join(OUT, "icon-192.png"))

    icon_512 = draw_icon(512)
    icon_512.save(os.path.join(OUT, "icon-512.png"))

    icon_180 = draw_icon(180)
    icon_180.save(os.path.join(OUT, "icon-180.png"))

    # maskable：内容缩小到安全区（80%），背景满幅
    safe = 512
    canvas = gradient(safe).convert("RGBA")
    inner = draw_icon(int(safe * 0.78), glyph_ratio=0.5, rounding=0.2)
    offset = (safe - inner.width) // 2
    canvas.alpha_composite(inner, (offset, offset))
    canvas.save(os.path.join(OUT, "icon-maskable-512.png"))

    svg = """<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" role="img" aria-label="英语试卷高频词分析">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#2563eb"/>
      <stop offset="1" stop-color="#0b2f8f"/>
    </linearGradient>
  </defs>
  <rect width="512" height="512" rx="112" fill="url(#g)"/>
  <text x="256" y="300" text-anchor="middle" font-family="PingFang SC, Microsoft YaHei, sans-serif"
        font-size="268" font-weight="700" fill="#ffffff">卷</text>
  <g fill="#ffffff" opacity="0.55">
    <rect x="169" y="392" width="174" height="8" rx="4"/>
    <rect x="169" y="416" width="174" height="8" rx="4" opacity="0.6"/>
  </g>
</svg>
"""
    with open(os.path.join(OUT, "icon.svg"), "w", encoding="utf-8", newline="\n") as f:
        f.write(svg)

    # favicon
    draw_icon(64).save(os.path.join(OUT, "favicon.png"))
    print("图标已生成：" + ", ".join(sorted(os.listdir(OUT))))


if __name__ == "__main__":
    main()
