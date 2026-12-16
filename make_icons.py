from pathlib import Path
from PIL import Image

ICONS = Path(__file__).resolve().parent.parent / "icons"

jobs = [
    ("icon-1024.png", "icon-512.png", 512),
    ("icon-1024.png", "icon-192.png", 192),
    ("icon-1024.png", "apple-touch-icon.png", 180),
    ("icon-maskable-1024.png", "icon-maskable-512.png", 512),
]

for src, dest, size in jobs:
    image = Image.open(ICONS / src).convert("RGB").resize((size, size), Image.Resampling.LANCZOS)
    image.save(ICONS / dest, optimize=True)
    print(f"{dest}: {image.size[0]}x{image.size[1]}")
