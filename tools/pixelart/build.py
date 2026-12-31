"""Writes every drawn sprite, and a contact sheet to compare them with the LPC characters.

usage: python -I tools/pixelart/build.py [--out <folder>] [--preview <file.png>]
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

from PIL import Image

HERE = Path(__file__).resolve().parent
ASSETS = HERE.parent.parent / "client" / "public" / "assets"
BACKDROP = (150, 150, 160, 255)


def drawings() -> dict[str, Image.Image]:
    """Every drawn sprite by file name."""
    # Isolated mode leaves the script folder off the import path, so it is added before the drawing modules load.
    if str(HERE) not in sys.path:
        sys.path.insert(0, str(HERE))
    from duck import SHEETS as DUCK_SHEETS
    from duck import duck_sheet, incognito
    from effects import feather_sheet, mug_steam_sheet, puff_sheet
    from goose import goose_sheet
    from light import SHEETS as LIGHT_SHEETS
    from objects import SHEETS as OBJECT_SHEETS
    from office import SPRITES
    from screens import SHEETS as SCREEN_SHEETS
    from throws import SHEETS as THROW_SHEETS

    sprites = {name: draw() for name, draw in SPRITES.items()}
    birds = {"duck": duck_sheet(), "goose": goose_sheet(), "incognito-duck": incognito()}
    drawn = {**THROW_SHEETS, **OBJECT_SHEETS, **DUCK_SHEETS, **SCREEN_SHEETS, **LIGHT_SHEETS}
    sheets = {name: draw() for name, draw in drawn.items()}
    effects = {"puffs": puff_sheet(), "feathers": feather_sheet(), "mug-steam": mug_steam_sheet()}
    return {**sprites, **birds, **sheets, **effects}


def contact_sheet(sprites: dict[str, Image.Image]) -> Image.Image:
    """Lays the sprites out in rows beside an LPC body, at twice their size."""
    images = list(sprites.values())
    body = ASSETS / "lpc" / "body-slim.png"
    if body.is_file():
        images.append(Image.open(body).convert("RGBA").crop((0, 128, 64, 192)))
    sheet = Image.new("RGBA", (560, 2000), BACKDROP)
    x = y = 4
    row = 0
    for image in images:
        if x + image.width > sheet.width:
            x, y, row = 4, y + row + 4, 0
        sheet.alpha_composite(image, (x, y))
        x += image.width + 6
        row = max(row, image.height)
    sheet = sheet.crop((0, 0, sheet.width, y + row + 4))
    return sheet.resize((sheet.width * 2, sheet.height * 2), Image.Resampling.NEAREST)


def main() -> None:
    """Writes the files."""
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--out", type=Path, default=ASSETS / "office")
    parser.add_argument("--preview", type=Path)
    options = parser.parse_args()
    options.out.mkdir(parents=True, exist_ok=True)
    sprites = drawings()
    for name, image in sprites.items():
        image.save(options.out / f"{name}.png", optimize=True)
    if options.preview:
        contact_sheet(sprites).save(options.preview)
    print(f"{len(sprites)} sprites")


if __name__ == "__main__":
    main()
