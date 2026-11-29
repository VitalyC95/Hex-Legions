"""
Обработка референсов в стиле Heroes of Might and Magic III.
Цель: чёткие, детализированные спрайты с плавным освещением.

Использование: python process_asset.py input.png output_dir
"""
import sys
import os
from PIL import Image, ImageEnhance, ImageFilter

def upscale_hq(img, scale=2):
    w, h = img.size
    return img.resize((w * scale, h * scale), Image.LANCZOS)

def enhance_hom3_style(img):
    img = ImageEnhance.Contrast(img).enhance(1.15)
    img = ImageEnhance.Color(img).enhance(1.2)
    img = ImageEnhance.Brightness(img).enhance(1.05)
    img = img.filter(ImageFilter.UnsharpMask(radius=2, percent=150, threshold=3))
    return img

def create_sprite(img, target_size=96):
    upscaled = upscale_hq(img, scale=2)
    styled = enhance_hom3_style(upscaled)
    styled.thumbnail((target_size, target_size), Image.LANCZOS)
    return styled

def extract_palette(img, colors=32):
    return img.quantize(colors=colors, method=Image.Quantize.MEDIANCUT)

def save_variant(img, path):
    img.save(path, 'PNG', optimize=True)
    print(f"  OK: {path} ({img.size[0]}x{img.size[1]})")

def main():
    if len(sys.argv) < 3:
        print("Usage: python process_asset.py input.png output_dir")
        sys.exit(1)

    input_path = sys.argv[1]
    output_dir = sys.argv[2]

    if not os.path.exists(input_path):
        print(f"File not found: {input_path}")
        sys.exit(1)

    os.makedirs(output_dir, exist_ok=True)
    base_name = os.path.splitext(os.path.basename(input_path))[0]

    print(f"Processing: {input_path}")
    print(f"Output dir: {output_dir}")
    print()

    original = Image.open(input_path).convert('RGBA')
    print(f"Original: {original.size[0]}x{original.size[1]}")

    sprite_hq = create_sprite(original, target_size=96)
    save_variant(sprite_hq, os.path.join(output_dir, f"{base_name}_96.png"))

    sprite_palette = extract_palette(sprite_hq.convert('RGB'), colors=32)
    save_variant(sprite_palette.convert('RGBA'),
                 os.path.join(output_dir, f"{base_name}_96_palette.png"))

    icon = sprite_hq.copy()
    icon.thumbnail((48, 48), Image.LANCZOS)
    save_variant(icon, os.path.join(output_dir, f"{base_name}_icon.png"))

    large = enhance_hom3_style(upscale_hq(original, scale=3))
    save_variant(large, os.path.join(output_dir, f"{base_name}_large.png"))

    print("\nDone!")

if __name__ == "__main__":
    main()
