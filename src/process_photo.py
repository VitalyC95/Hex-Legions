"""
Обработка фото-референса в игровой спрайт для Hex Legions.
Без rembg: вырезание фона по цвету от краёв + постеризация + перекраска.

Использование:
    python process_photo.py <input.png> <output_dir> <name> [--base-color green|red|blue]
"""
import sys
import os
from collections import deque
from PIL import Image, ImageEnhance, ImageFilter

SIZE_SPRITE = 128
SIZE_ICON = 64
SIZE_PORTRAIT = 192

# Параметры стилизации под HoMM3
POSTERIZE_COLORS = 32    # палитра после постеризации
CONTRAST = 1.15
SATURATION = 1.20
SHARPNESS = 1.4


def remove_bg_floodfill(img, bg_tolerance=40):
    """Flood-fill от краёв: пиксели близкие к цвету угла становятся прозрачными."""
    img = img.convert('RGBA')
    w, h = img.size
    px = img.load()

    # Цвет фона = среднее 4 углов
    corners = [px[0, 0], px[w - 1, 0], px[0, h - 1], px[w - 1, h - 1]]
    bg = tuple(sum(c[i] for c in corners) // 4 for i in range(3))

    def is_bg(p):
        if p[3] == 0:
            return True
        return ((p[0] - bg[0]) ** 2 + (p[1] - bg[1]) ** 2 + (p[2] - bg[2]) ** 2) ** 0.5 < bg_tolerance

    # BFS от всех граничных пикселей
    visited = [[False] * w for _ in range(h)]
    queue = deque()
    for x in range(w):
        for y in (0, h - 1):
            if is_bg(px[x, y]) and not visited[y][x]:
                visited[y][x] = True
                queue.append((x, y))
    for y in range(h):
        for x in (0, w - 1):
            if is_bg(px[x, y]) and not visited[y][x]:
                visited[y][x] = True
                queue.append((x, y))

    while queue:
        x, y = queue.popleft()
        px[x, y] = (px[x, y][0], px[x, y][1], px[x, y][2], 0)
        for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            nx, ny = x + dx, y + dy
            if 0 <= nx < w and 0 <= ny < h and not visited[ny][nx] and is_bg(px[nx, ny]):
                visited[ny][nx] = True
                queue.append((nx, ny))

    return img


def remove_ground(img, ground_hue_range=(30, 90), bottom_frac=0.25):
    """Удалить 'травяную подставку' в нижней трети: жёлто-зелёные пиксели, не часть фигуры."""
    img = img.convert('RGBA')
    px = img.load()
    w, h = img.size
    y_start = int(h * (1 - bottom_frac))
    lo, hi = ground_hue_range
    import colorsys
    for y in range(y_start, h):
        for x in range(w):
            r, g, b, a = px[x, y]
            if a < 10:
                continue
            hh, s, v = colorsys.rgb_to_hsv(r / 255, g / 255, b / 255)
            hue = hh * 360
            if lo <= hue <= hi and s > 0.25 and v > 0.35:
                px[x, y] = (r, g, b, 0)
    return img


def auto_crop(img, margin=6):
    """Обрезать по непрозрачному содержимому."""
    bbox = img.getbbox()
    if not bbox:
        return img
    left, top, right, bottom = bbox
    return img.crop((max(0, left - margin), max(0, top - margin),
                     min(img.width, right + margin), min(img.height, bottom + margin)))


def stylize(img):
    """Стилизация под HoMM3: постеризация, контраст, насыщенность."""
    rgb = img.convert('RGB')
    rgb = rgb.filter(ImageFilter.MedianFilter(3))  # убрать фотошум
    rgb = ImageEnhance.Contrast(rgb).enhance(CONTRAST)
    rgb = ImageEnhance.Color(rgb).enhance(SATURATION)
    rgb = ImageEnhance.Sharpness(rgb).enhance(SHARPNESS)
    rgb = rgb.quantize(colors=POSTERIZE_COLORS, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE).convert('RGB')
    # Возвращаем альфу
    result = rgb.convert('RGBA')
    result.putalpha(img.getchannel('A'))
    return result


def recolor_faction(img, base_color, target='blue'):
    """Перекрасить пиксели base_color (green/red/blue) в целевой цвет фракции."""
    img = img.convert('RGBA')
    px = img.load()
    w, h = img.size

    # Диапазоны HSV (H в градусах)
    ranges = {
        'green': (60, 175),
        'red': (330, 30),  # с переходом через 0
        'blue': (190, 260),
    }
    target_hue = {'blue': 220, 'red': 0}
    lo, hi = ranges[base_color]

    for y in range(h):
        for x in range(w):
            r, g, b, a = px[x, y]
            if a < 10:
                continue
            # RGB -> HSV
            import colorsys
            hh, s, v = colorsys.rgb_to_hsv(r / 255, g / 255, b / 255)
            hue = hh * 360
            in_range = (lo <= hue <= hi) if lo <= hi else (hue >= lo or hue <= hi)
            if in_range and s > 0.15 and v > 0.10:
                # Новый оттенок, сохраняем s и v
                new_h = target_hue[target] / 360
                nr, ng, nb = colorsys.hsv_to_rgb(new_h, min(1.0, s * 1.05), v)
                px[x, y] = (int(nr * 255), int(ng * 255), int(nb * 255), a)
    return img


def scale_to(img, size):
    """Вписать в квадрат size x size с сохранением пропорций."""
    ratio = min(size / img.width, size / img.height)
    new_size = (max(1, int(img.width * ratio)), max(1, int(img.height * ratio)))
    return img.resize(new_size, Image.LANCZOS)


def process(input_path, output_dir, name, base_color='green'):
    os.makedirs(output_dir, exist_ok=True)
    img = Image.open(input_path)
    print(f"  input: {img.size}")

    img = remove_bg_floodfill(img)
    img = remove_ground(img)
    img = auto_crop(img)
    print(f"  cropped: {img.size}")

    # Сначала перекраска, потом стилизация (quantize ломает hue)
    blue = recolor_faction(img, base_color, 'blue')
    red = recolor_faction(img, base_color, 'red')
    blue = stylize(blue)
    red = stylize(red)

    saved = []
    for faction, v in (('blue', blue), ('red', red)):
        for tag, size in (('sprite', SIZE_SPRITE), ('icon', SIZE_ICON), ('portrait', SIZE_PORTRAIT)):
            path = os.path.join(output_dir, f'{name}_{faction}_{tag}.png')
            scale_to(v, size).save(path, 'PNG', optimize=True)
            saved.append(path)

    # Contact sheet
    sw = SIZE_SPRITE * 2 + 30
    sh = SIZE_SPRITE + 20
    sheet = Image.new('RGBA', (sw, sh), (38, 34, 30, 255))
    b = scale_to(blue, SIZE_SPRITE)
    r = scale_to(red, SIZE_SPRITE)
    sheet.paste(b, (10, 10), b)
    sheet.paste(r, (10 + SIZE_SPRITE + 10, 10), r)
    sp = os.path.join(output_dir, 'contact_sheet.png')
    sheet.save(sp, 'PNG')
    saved.append(sp)
    print(f"  saved {len(saved)} files")
    return saved


if __name__ == '__main__':
    args = sys.argv[1:]
    if len(args) < 3:
        print(__doc__)
        sys.exit(1)
    base = 'green'
    if '--base-color' in args:
        base = args[args.index('--base-color') + 1]
        args = args[:args.index('--base-color')]
    process(args[0], args[1], args[2], base_color=base)
