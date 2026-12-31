"""Draws the particles of the office: puffs of dust and loose feathers.

Both sheets have even frame sizes, so that a particle that is centred on a whole pixel is drawn on whole pixels.
"""

from __future__ import annotations

from PIL import Image

from canvas import METAL, WHITE, WOOD, YELLOW, Canvas, strip

PUFF_WIDTH, PUFF_HEIGHT = 24, 16
# The rows left under a puff, so that the middle of its frame stays just over the floor it lies on.
PUFF_GAP = 3
FEATHER_WIDTH, FEATHER_HEIGHT = 16, 12

# Cream with a lit crown over a tan underside: lighter than the boards, so it reads as dust. The white stays on a few
# pixels of the crown, or it would read as steam, and no tone is as dark as dirt.
DUST = {"w": WHITE, "o": WOOD[5], "-": WOOD[3]}

# Each size is born dense, spreads, breaks up and thins out to specks. Every frame stands on the same bottom row.
PUFFS = {
    "small": [
        ["    ww    ", "  wwooo   ", " woooooww ", "-oooooooo-", "-oooooooo-", " -------- "],
        ["  ww    w   ", " wooo wwoo  ", "-ooooooooo- ", "-oooo-oooo- ", " ----  ----  "],
        ["  ww     ww ", " wooo-  wooo", " -oo-   -oo-", "  --  oo -- ", "      --    "],
        [" o       oo ", "-o    o  -- ", "   o   -    "],
    ],
    "large": [
        [
            "     www      ", "    wooooww   ", "  wwoooooooo  ", " wooooooooooww ",
            "-oooooooooooooo-", "-oooooooooooooo-", " -oooooooooooo- ", "  ------------  ",
        ],
        [
            "   www    ww  ", "  woooo  wooo ", " woooooowwoooo- ", "-oooooooooooooo-",
            "-ooooo-oooooooo-", " -ooo-  -ooooo- ", "  ---    -----  ",
        ],
        [
            "  www     www ", " wooow   woooo- ", "-ooooo- -ooooo- ", " -ooo- ww -oo-  ",
            "  ---  oo  --   ", "       --       ",
        ],
        [" ww       ww  ", "-oo-  w  -oo- ", " --  -o-  --  ", "  o   -    o  "],
    ],
    "cloud": [
        [
            "        wwww          ", "   www wooooww        ", "  woooooooooooo www   ", " wooooooooooooowooow  ",
            " oooooooooooooooooooww ", "wooooooooooooooooooooo-", "-ooooooooooooooooooooo-", "-oooooooooooooooooooo- ",
            " -oooooo--oooooooooo-  ", "  ------  ----------   ",
        ],
        [
            "   www      wwww      ", "  woooow   wooooow www ", " woooooooowoooooooooooo-", "-ooooooooooooooooooooo-",
            "-ooooo-ooooooooo-ooooo-", "-oooo- -ooooooo- -oooo-", " ----   -ooooo-   ---- ", "         -----         ",
        ],
        [
            "  www       www    ww ", " wooow  ww wooow  woo-", "-ooooo-woo-ooooo- -oo- ", "-oooo- -oo- -ooo-  --  ",
            " ----   --   ---       ",
        ],
        [" ww    w      ww   w  ", "-oo-  -o-  w -oo- -o- ", " --    -  -o- --   -  ", "           -          "],
    ],
}

# A feather seen tipped to one side, flat and tipped to the other, as it sways on its way down. A shaft runs along it.
_TIPPED = [
    "eeee          ",
    "eaaaee        ",
    " easaaaee     ",
    "  eaassaaae   ",
    "   eeaaassqq  ",
    "     eeeee  qq",
]
FEATHER_POSES = {
    "left": _TIPPED,
    "level": [
        "     eeee eee   ",
        "  eeeaaaaeaaee  ",
        " eaaaaaaaaaaaee ",
        "eassssssssssssqq",
        " eeaaaaeaaaaee  ",
        "    eeeee eee   ",
    ],
    "right": [row[::-1] for row in _TIPPED],
}

# The edge is dark enough to hold the shape on the floor, without the ink that would turn a feather into an object.
FEATHERS = {
    "yellow": {"a": YELLOW[3], "s": YELLOW[1], "e": YELLOW[0], "q": WOOD[0]},
    "white": {"a": WHITE, "s": METAL[3], "e": METAL[2], "q": METAL[1]},
}


def centred(width: int, height: int, rows: list[str], colours: dict[str, str | None], gap: int = 1) -> Canvas:
    """A frame with a drawing in its middle columns, standing `gap` rows over its bottom."""
    c = Canvas(width, height)
    left, top = (width - max(map(len, rows))) // 2, height - gap - len(rows)
    for dy, row in enumerate(rows):
        for dx, key in enumerate(row):
            if key != " ":
                c.px(left + dx, top + dy, colours[key])
    return c


def puff(size: str, step: int) -> Canvas:
    """One frame of the life of a puff."""
    return centred(PUFF_WIDTH, PUFF_HEIGHT, PUFFS[size][step], DUST, PUFF_GAP)


def feather(colour: str, pose: str) -> Canvas:
    """One feather of a colour, tipped one way."""
    return centred(FEATHER_WIDTH, FEATHER_HEIGHT, FEATHER_POSES[pose], FEATHERS[colour])


def stacked(rows: list[list[Image.Image]]) -> Image.Image:
    """Lays rows of frames under each other, as the game numbers the frames of a sheet."""
    strips = [strip(row) for row in rows]
    height = strips[0].height
    sheet = Image.new("RGBA", (strips[0].width, height * len(strips)))
    for index, line in enumerate(strips):
        sheet.paste(line, (0, index * height))
    return sheet


def puff_sheet() -> Image.Image:
    """One row for each size, and one column for each step of its life."""
    return stacked([[puff(size, step).image() for step in range(len(steps))] for size, steps in PUFFS.items()])


def feather_sheet() -> Image.Image:
    """One row for each colour, and one column for each way it tips."""
    return stacked([[feather(colour, pose).image() for pose in FEATHER_POSES] for colour in FEATHERS])


# The column of each row of a wisp, from the top, in an 8x14 frame. The wave climbs one place on each frame.
MUG_WAVE = (3, 4, 4, 3, 2, 2, 3, 4, 4, 3, 2, 2)
MUG_STEAM_FRAMES = 4


def mug_steam(step: int) -> Image.Image:
    """A thin wisp over the mug, broken at its top. The game draws it faint."""
    c = Canvas(8, 14)
    for row in range(2, 13):
        if row < 6 and (row + step) % 3 == 0:
            continue
        c.px(MUG_WAVE[(row + step * 3) % len(MUG_WAVE)], row, WHITE)
    return c.image()


def mug_steam_sheet() -> Image.Image:
    """The frames of the wisp side by side."""
    return strip([mug_steam(step) for step in range(MUG_STEAM_FRAMES)])
