"""The icons of the interface, drawn on a grid and written as SVG paths into the client.

usage: python -I tools/pixelart/icons.py
"""

from __future__ import annotations

from pathlib import Path

MODULE = Path(__file__).resolve().parents[2] / "client" / "src" / "ui" / "pixelIcons.ts"

COG = """
....xx....
.x.xxxx.x.
.xxxxxxxx.
..xx..xx..
xxx....xxx
xxx....xxx
..xx..xx..
.xxxxxxxx.
.x.xxxx.x.
....xx....
""".split()
CROSS = """
.x.x
..x.
.x.x
""".split()
# The cog stays whole. The cross that says that the sound is off stands beside it, so the grid is 14 wide.
COG_MUTED = [row + tail for row, tail in zip(COG, ["...."] * 7 + CROSS)]
INFO = """
..xxxxxx..
.x......x.
x...xx...x
x........x
x...xx...x
x...xx...x
x...xx...x
x...xx...x
.x......x.
..xxxxxx..
""".split()
SOUND_ON = """
....x.....
...xx..x..
..xxx...x.
xxxxx.x.x.
xxxxx.x..x
xxxxx.x..x
xxxxx.x.x.
..xxx...x.
...xx..x..
....x.....
""".split()
SOUND_OFF = """
....x.....
...xx.....
..xxx.....
xxxxx.x..x
xxxxx..xx.
xxxxx..xx.
xxxxx.x..x
..xxx.....
...xx.....
....x.....
""".split()
EXTERNAL = """
....xxxxxx
......xxxx
xxx...xxxx
x....xxx.x
x...xxx..x
x..xxx....
x...x...x.
x.......x.
x.......x.
xxxxxxxxx.
""".split()
# The marks of the links of the info panel, on 16x16 and shown at that size, beside their text.
GITHUB = """
.....xxxxxx.....
...xxxxxxxxxx...
..xxxxxxxxxxxx..
.xx..xxxxxx..xx.
.xx...xxxx...xx.
xxx..........xxx
xx............xx
xx............xx
xx............xx
xxx..........xxx
xxxx........xxxx
xx.xxx....xxxxxx
.xx.xx....xxxxx.
..xx......xxxx..
...xxx....xxx...
.....x....x.....
""".split()
GLOBE = """
.....xxxxxx.....
...xx.x..x.xx...
..x..x....x..x..
.x...x....x...x.
.x..x......x..x.
x...x......x...x
x...x......x...x
xxxxxxxxxxxxxxxx
x...x......x...x
x...x......x...x
x...x......x...x
.x..x......x..x.
.x...x....x...x.
..x..x....x..x..
...xx.x..x.xx...
.....xxxxxx.....
""".split()
# The icons of the buttons of the bar, shown at twice their size, and those of the panel, shown at their own.
BAR_ICONS = {"cog": COG, "cogMuted": COG_MUTED, "info": INFO, "soundOn": SOUND_ON, "soundOff": SOUND_OFF}
PANEL_ICONS = {"github": GITHUB, "globe": GLOBE, "external": EXTERNAL}
ICONS = {**BAR_ICONS, **PANEL_ICONS}


def path(name: str) -> str:
    """The icon as the `d` of an SVG path: one rectangle for each run of pixels of a row."""
    parts = []
    for y, row in enumerate(ICONS[name]):
        x = 0
        while x < len(row):
            end = x
            while end < len(row) and row[end] == "x":
                end += 1
            if end > x:
                parts.append(f"M{x} {y}h{end - x}v1h-{end - x}z")
            x = max(end, x + 1)
    return "".join(parts)


def block(name: str, scale: int, icons: dict[str, list[str]]) -> str:
    """One constant of the module, with the box of each icon and the pixels of the screen for each of its own."""
    lines = [f"  {key}: {{ width: {len(rows[0])}, height: {len(rows)}, path: '{path(key)}' }},"
             for key, rows in icons.items()]
    note = f"/** Shown at {scale}x, with shapeRendering crispEdges and fill currentColor. */\n"
    return note + f"export const {name} = {{\n" + "\n".join(lines) + "\n} as const;\n"


def typescript() -> str:
    """The paths as a module of the client."""
    return block("BAR_ICONS", 2, BAR_ICONS) + "\n" + block("PANEL_ICONS", 1, PANEL_ICONS)


def write(target: Path = MODULE) -> None:
    """Writes the module of the client."""
    target.write_text(typescript(), encoding="utf-8", newline="\n")


if __name__ == "__main__":
    write()
