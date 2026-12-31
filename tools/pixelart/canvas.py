"""Small pixel canvas shared by the drawing scripts.

Light comes from the upper left, as in the LPC characters, and every sprite is wrapped in a one pixel dark outline.

Colours are written as hex strings and must belong to palette.hex.
"""

from __future__ import annotations

import math
from pathlib import Path

from PIL import Image

PALETTE = {
    line.strip() for line in (Path(__file__).resolve().parent / "palette.hex").read_text().split() if line.strip()
}

INK = "271920"
WOOD = ["4b2b1a", "744b30", "a06a3c", "c8935a", "e6bd84", "f6dcae"]
TEAL = ["163540", "1f4a55", "2c6470", "3d8088", "5aa09f"]
METAL = ["2e3446", "4b556b", "717d95", "9fabbf", "cdd6e2", "f2f5f8"]
GREEN = ["1c3b2a", "2c5e3a", "468a47", "74b356", "b0d66e"]
YELLOW = ["8a4a12", "c9781a", "f0a826", "fcd24a", "fff09a"]
ORANGE = ["8c2f12", "c8501a", "ee7b2b"]
RED = ["5e1626", "9c2a35", "d24b47", "f0826c"]
BLUE = ["1d2b52", "2f4f8f", "4a86cc", "86c0ee", "c8e8fa"]
PURPLE = ["3b2358", "6b3f96", "a574cf"]
PINK = ["c0507e", "f092b0"]
WHITE = "fdf8ee"
BLACK = "141018"


class Canvas:
    """A transparent grid that only accepts palette colours."""

    def __init__(self, width: int, height: int) -> None:
        self.width = width
        self.height = height
        self.cells: dict[tuple[int, int], str] = {}

    def px(self, x: int, y: int, colour: str | None) -> None:
        """Paints one pixel, or clears it when the colour is None. Coordinates outside the canvas are ignored."""
        if not (0 <= x < self.width and 0 <= y < self.height):
            return
        if colour is None:
            self.cells.pop((x, y), None)
            return
        if colour not in PALETTE:
            raise ValueError(f"{colour} is not in palette.hex")
        self.cells[x, y] = colour

    def rect(self, x: int, y: int, width: int, height: int, colour: str | None) -> None:
        """Fills a rectangle given its corner and size."""
        for row in range(y, y + height):
            for column in range(x, x + width):
                self.px(column, row, colour)

    def panel(self, x: int, y: int, width: int, height: int, ramp: list[str]) -> None:
        """Fills a flat surface with a lit top and left edge and a shaded bottom and right edge.

        The ramp is shade, base, light.
        """
        shade, base, light = ramp
        self.rect(x, y, width, height, base)
        self.rect(x, y + height - 1, width, 1, shade)
        self.rect(x + width - 1, y, 1, height, shade)
        self.rect(x, y, width - 1, 1, light)
        self.rect(x, y, 1, height - 1, light)

    def ball(self, cx: float, cy: float, rx: float, ry: float, ramp: list[str]) -> None:
        """Fills an ellipse shaded as a solid, from dark to light along the ramp."""
        for y in range(math.floor(cy - ry), math.ceil(cy + ry) + 1):
            for x in range(math.floor(cx - rx), math.ceil(cx + rx) + 1):
                u, v = (x - cx) / rx, (y - cy) / ry
                distance = u * u + v * v
                if distance > 1:
                    continue
                depth = math.sqrt(1 - distance)
                lit = -0.45 * u - 0.65 * v + 0.6 * depth
                step = int((lit + 0.55) / 1.5 * len(ramp))
                self.px(x, y, ramp[max(0, min(len(ramp) - 1, step))])

    def pattern(self, x: int, y: int, rows: list[str], colours: dict[str, str]) -> None:
        """Paints a drawing written as text, where each character names a colour and a dot leaves the pixel alone."""
        for dy, row in enumerate(rows):
            for dx, key in enumerate(row):
                if key != ".":
                    self.px(x + dx, y + dy, colours[key])

    def outline(self, colour: str = INK) -> None:
        """Wraps the drawing in a one pixel outline, outside its shape."""
        edge = set()
        for x, y in self.cells:
            for near in ((x - 1, y), (x + 1, y), (x, y - 1), (x, y + 1)):
                if near not in self.cells:
                    edge.add(near)
        for x, y in edge:
            self.px(x, y, colour)

    def image(self) -> Image.Image:
        """Returns the drawing as an RGBA image."""
        result = Image.new("RGBA", (self.width, self.height))
        for (x, y), colour in self.cells.items():
            result.putpixel((x, y), (int(colour[0:2], 16), int(colour[2:4], 16), int(colour[4:6], 16), 255))
        return result


def strip(frames: list[Image.Image]) -> Image.Image:
    """Lays frames of one size side by side, as the game loads a sheet."""
    width, height = frames[0].size
    result = Image.new("RGBA", (width * len(frames), height))
    for index, frame in enumerate(frames):
        result.paste(frame, (index * width, 0))
    return result


def grid(rows: list[list[Image.Image]]) -> Image.Image:
    """Rows of frames of one size. A short row leaves its last cells empty, so frame numbers stay regular."""
    width, height = rows[0][0].size
    sheet = Image.new("RGBA", (width * max(map(len, rows)), height * len(rows)))
    for top, row in enumerate(rows):
        for left, frame in enumerate(row):
            sheet.paste(frame, (left * width, top * height))
    return sheet
