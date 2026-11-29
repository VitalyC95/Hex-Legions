"""
Пайплайн подготовки юнита в стиле HoMM3:
1. Вырезание однотонного фона (прозрачность)
2. Обрезка подписей/маржиналов
3. Удаление мелких артефактов фона
4. Стилизация: контраст, насыщенность, светотень, резкость
5. Перекраска фракции (синий <-> красный) через HSV
6. Масштабирование под игровые размеры (sprite / icon / portrait)

Использование:
    python process_unit.py <input.png> <output_dir> [--base blue|red]
"""
import sys
import os
import colorsys
from PIL import Image, ImageEnhance, ImageFilter, ImageDraw

# === Параметры стиля HoMM3 ===
CONTRAST = 1.18
SATURATION = 1.30
BRIGHTNESS = 1.06
SHADOW_STRENGTH = 0.20   # насколько затемнять нижнюю часть (объём)
HIGHLIGHT_STRENGTH = 0.10  # насколько высветлять верх (свет сверху)
SHARPNESS = 1.6

# === Целевые размеры ===
SIZE_SPRITE = 128   # юнит на карте
SIZE_ICON = 64      # иконка в панели/UI
SIZE_PORTRAIT = 192 # крупный портрет

# Диапазон оттенка (0..360), который считаем «цветом фракции»
HUE_RANGE_BLUE = (195, 265)
HUE_RANGE_RED = (330, 380)  # с переходом через 0
TARGET_HUE_RED = (0, 12)


def remove_background(img, tolerance=28, edge_softness=12):
    """Удаляет однотонный фон, определённый по углам изображения."""
    img = img.convert('RGBA')
    w, h = img.size
    px = img.load()

    # Берём фон из четырёх углов и середины верхней кромки
    samples = [px[0, 0], px[w - 1, 0], px[0, h - 1], px[w - 1, h - 1], px[w // 2, 0]]
    bg = [
        sum(s[0] for s in samples) / len(samples),
        sum(s[1] for s in samples) / len(samples),
        sum(s[2] for s in samples) / len(samples),
    ]

    def dist(r, g, b):
        return ((r - bg[0]) ** 2 + (g - bg[1]) ** 2 + (b - bg[2]) ** 2) ** 0.5

    for y in range(h):
        for x in range(w):
            r, g, b, a = px[x, y]
            d = dist(r, g, b)
            if d <= tolerance:
                px[x, y] = (r, g, b, 0)
            elif d <= tolerance + edge_softness:
                alpha = int(255 * (d - tolerance) / edge_softness)
                px[x, y] = (r, g, b, alpha)
    return img


def auto_crop(img, margin=4, keep_bottom_frac=1.0):
    """Обрезка по содержимому (не пустым пикселям)."""
    bbox = img.getbbox()
    if not bbox:
        return img
    left, top, right, bottom = bbox
    # Отрезаем нижнюю подпись, если задано
    height = bottom - top
    bottom = int(top + height * keep_bottom_frac)
    left = max(0, left - margin)
    top = max(0, top - margin)
    right = min(img.width, right + margin)
    bottom = min(img.height, bottom + margin)
    return img.crop((left, top, right, bottom))


def clean_alpha(img, min_cluster=6):
    """Убирает изолированные полупрозрачные «шумовые» пятна."""
    img = img.convert('RGBA')
    px = img.load()
    w, h = img.size
    visited = [[False] * w for _ in range(h)]

    def flood(x0, y0):
        stack = [(x0, y0)]
        cluster = []
        while stack:
            x, y = stack.pop()
            if x < 0 or y < 0 or x >= w or y >= h:
                continue
            if visited[y][x]:
                continue
            if px[x, y][3] < 40:
                visited[y][x] = True
                continue
            visited[y][x] = True
            cluster.append((x, y))
            stack.extend([(x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)])
        return cluster

    for y in range(h):
        for x in range(w):
            if not visited[y][x] and px[x, y][3] >= 40:
                cluster = flood(x, y)
                if len(cluster) < min_cluster:
                    for cx, cy in cluster:
                        px[cx, cy] = (0, 0, 0, 0)
    return img


def homm3_stylize(img):
    """Стилизация в духе HoMM3: объёмный свет, плотный цвет."""
    base = img.convert('RGBA')

    # Контраст / насыщенность / яркость
    rgb = base.convert('RGB')
    rgb = ImageEnhance.Contrast(rgb).enhance(CONTRAST)
    rgb = ImageEnhance.Color(rgb).enhance(SATURATION)
    rgb = ImageEnhance.Brightness(rgb).enhance(BRIGHTNESS)
    rgb = rgb.filter(ImageFilter.UnsharpMask(radius=2.2, percent=170, threshold=2))
    out = rgb.convert('RGBA')
    out.putalpha(base.split()[-1])

    # Объём: градиент света сверху вниз поверх фигуры
    w, h = out.size
    grad = Image.new('RGBA', (w, h), (0, 0, 0, 0))
    gd = ImageDraw.Draw(grad)
    steps = 16
    for i in range(steps):
        frac = i / (steps - 1)
        y0 = int(h * frac)
        y1 = int(h * (i + 1) / steps)
        if frac < 0.5:
            a = int(255 * HIGHLIGHT_STRENGTH * (0.5 - frac) / 0.5)
            gd.rectangle([0, y0, w, y1], fill=(255, 245, 220, a))
        else:
            a = int(255 * SHADOW_STRENGTH * (frac - 0.5) / 0.5)
            gd.rectangle([0, y0, w, y1], fill=(20, 14, 8, a))

    mask = base.split()[-1]
    grad.putalpha(Image.composite(grad.split()[-1], Image.new('L', (w, h), 0), mask))
    return Image.alpha_composite(out, grad)


def recolor_faction(img, from_hue, to_hue, sat_min=0.30, val_min=0.20):
    """
    Перекраска «цвета фракции»: пиксели с оттенком в диапазоне from_hue
    получают оттенок to_hue. Насыщенность и яркость сохраняются.
    """
    img = img.convert('RGBA')
    px = img.load()
    w, h = img.size
    lo, hi = from_hue
    tlo, thi = to_hue
    tmid = (tlo + thi) / 2 % 360

    for y in range(h):
        for x in range(w):
            r, g, b, a = px[x, y]
            if a < 30:
                continue
            hr, hg, hb = r / 255, g / 255, b / 255
            hue, sat, val = colorsys.rgb_to_hsv(hr, hg, hb)
            hue_deg = hue * 360

            in_range = (lo <= hue_deg <= hi) if lo <= hi else (hue_deg >= lo or hue_deg <= hi % 360)
            if not in_range or sat < sat_min or val < val_min:
                continue

            shift = (hue_deg - (lo + hi) / 2) / max(1, (hi - lo))
            new_hue = (tmid + shift * (thi - tlo) / 2) % 360
            nr, ng, nb = colorsys.hsv_to_rgb(new_hue / 360, min(1.0, sat * 1.05), val)
            px[x, y] = (int(nr * 255), int(ng * 255), int(nb * 255), a)
    return img


def scale_to(img, size):
    out = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    thumb = img.copy()
    thumb.thumbnail((size, size), Image.LANCZOS)
    ox = (size - thumb.width) // 2
    oy = size - thumb.height
    out.paste(thumb, (ox, oy), thumb)
    return out


def process(input_path, output_dir, base='blue', keep_bottom=0.76):
    os.makedirs(output_dir, exist_ok=True)
    name = os.path.splitext(os.path.basename(input_path))[0]

    print(f"Input: {input_path}")
    img = Image.open(input_path)
    print(f"  original: {img.size[0]}x{img.size[1]}")

    img = remove_background(img)
    img = auto_crop(img, keep_bottom_frac=keep_bottom)
    img = clean_alpha(img)
    print(f"  cropped:  {img.size[0]}x{img.size[1]}")

    img = homm3_stylize(img)

    # Базовая фракция
    if base == 'red':
        img = recolor_faction(img, HUE_RANGE_RED, HUE_RANGE_BLUE)
    unit_blue = img
    unit_red = recolor_faction(img, HUE_RANGE_BLUE, TARGET_HUE_RED)

    variants = {
        f'{name}_blue': unit_blue,
        f'{name}_red': unit_red,
        'legionary_blue': unit_blue,
        'legionary_red': unit_red,
    }

    saved = []
    for prefix, v in variants.items():
        for tag, size in (('sprite', SIZE_SPRITE), ('icon', SIZE_ICON), ('portrait', SIZE_PORTRAIT)):
            path = os.path.join(output_dir, f'{prefix}_{tag}.png')
            scale_to(v, size).save(path, 'PNG', optimize=True)
            saved.append(path)

    # Contact sheet для визуальной проверки
    sheet_w = SIZE_PORTRAIT * 2 + 60
    sheet_h = SIZE_SPRITE + 40
    sheet = Image.new('RGBA', (sheet_w, sheet_h), (38, 34, 30, 255))
    sheet.paste(scale_to(unit_blue, SIZE_SPRITE), (10, 20), scale_to(unit_blue, SIZE_SPRITE))
    sheet.paste(scale_to(unit_red, SIZE_SPRITE), (10 + SIZE_SPRITE + 20, 20), scale_to(unit_red, SIZE_SPRITE))
    sheet_path = os.path.join(output_dir, 'contact_sheet.png')
    sheet.save(sheet_path, 'PNG')

    print(f"  saved {len(saved)} files + contact_sheet.png")
    return saved


if __name__ == '__main__':
    args = sys.argv[1:]
    if len(args) < 2:
        print(__doc__)
        sys.exit(1)
    base = 'blue'
    if '--base' in args:
        base = args[args.index('--base') + 1]
    process(args[0], args[1], base=base)
