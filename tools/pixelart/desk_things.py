"""Draws what rests on the furniture: the computers, the mugs and the piles of paper."""

from __future__ import annotations

from PIL import Image

from canvas import BLUE, GREEN, INK, METAL, ORANGE, PINK, PURPLE, RED, WHITE, WOOD, YELLOW, Canvas, strip


def code_lines(c: Canvas, left: int, top: int, lines: tuple[tuple[int, int, str], ...]) -> None:
    """Lines of code on a screen, as indent, length and colour of each one, three pixels apart."""
    for row, (indent, length, colour) in enumerate(lines):
        c.rect(left + indent, top + row * 3, length, 1, colour)


def monitor() -> Canvas:
    """A monitor showing code, with its keyboard and mouse, 44x42."""
    c = Canvas(44, 42)
    c.rect(18, 25, 8, 5, METAL[1])
    c.panel(12, 29, 20, 3, [METAL[1], METAL[2], METAL[3]])
    c.panel(1, 1, 42, 25, [METAL[0], METAL[1], METAL[2]])
    c.rect(3, 3, 38, 20, BLUE[0])
    code = (
        (0, 9, PURPLE[2]),
        (3, 14, BLUE[3]),
        (3, 8, GREEN[4]),
        (6, 17, YELLOW[3]),
        (6, 10, BLUE[3]),
        (3, 5, PINK[1]),
    )
    code_lines(c, 5, 5, code)
    c.rect(24, 8, 5, 1, WHITE)
    c.rect(30, 14, 5, 1, WHITE)
    c.px(41, 24, GREEN[4])
    c.panel(7, 35, 24, 6, [METAL[2], METAL[4], METAL[5]])
    for y in (36, 38):
        for x in range(9, 29, 2):
            c.px(x, y, METAL[2])
    c.ball(36, 38, 2.6, 3, [METAL[3], METAL[4], METAL[5]])
    c.outline()
    return c


def laptop() -> Canvas:
    """An open laptop, in the cell of the monitor: a silver lid over a deck that widens towards whoever sits."""
    c = Canvas(44, 42)
    c.panel(9, 11, 26, 20, [METAL[2], METAL[3], METAL[5]])
    c.rect(11, 13, 22, 15, BLUE[0])
    code_lines(c, 13, 15, ((0, 8, GREEN[4]), (3, 12, BLUE[3]), (3, 7, YELLOW[3]), (0, 5, PINK[1])))
    c.rect(9, 31, 26, 1, METAL[0])
    for row in range(8):
        inset = 2 - row // 3
        c.rect(7 + inset, 32 + row, 30 - inset * 2, 1, METAL[4])
    for y in (33, 35):
        for x in range(11, 33, 2):
            c.px(x, y, METAL[1])
    c.rect(18, 37, 8, 2, METAL[3])
    c.rect(7, 40, 30, 1, METAL[2])
    c.outline()
    return c


def mug(ramp: tuple[str, str, str]) -> Canvas:
    """A coffee mug, 12x13. The ramp is shade, base and light."""
    shade, base, light = ramp
    c = Canvas(12, 13)
    c.rect(1, 3, 7, 8, base)
    c.rect(1, 3, 2, 8, light)
    c.rect(6, 3, 2, 8, shade)
    c.rect(2, 2, 5, 1, light)
    c.rect(2, 3, 5, 1, WOOD[0])
    for x, y in ((8, 5), (9, 5), (9, 6), (9, 7), (8, 8)):
        c.px(x, y, shade)
    c.outline()
    return c


def red_mug() -> Canvas:
    """The red mug, which is also the one that people carry."""
    return mug((RED[1], RED[2], RED[3]))


def duck_mug() -> Canvas:
    """A blue mug with a duck on it."""
    c = mug((BLUE[1], BLUE[2], BLUE[3]))
    c.pattern(2, 5, ["..yy.", "..yko", "yyyy.", ".yy.."], {"y": YELLOW[3], "k": INK, "o": ORANGE[2]})
    return c


def green_mug() -> Canvas:
    """A green mug."""
    return mug((GREEN[1], GREEN[2], GREEN[3]))


def purple_mug() -> Canvas:
    """A purple mug."""
    return mug((PURPLE[0], PURPLE[1], PURPLE[2]))


def text_lines(c: Canvas, x: int, rows: tuple[int, ...]) -> None:
    """The writing of a sheet of paper, as short lines of uneven length."""
    for y in rows:
        c.rect(x, y, 10 - y % 3, 1, METAL[2])


def folder() -> Canvas:
    """A folder with loose sheets, 22x16."""
    c = Canvas(22, 16)
    c.rect(2, 4, 16, 10, YELLOW[2])
    c.rect(2, 4, 6, 1, YELLOW[3])
    c.rect(5, 2, 14, 10, METAL[5])
    c.rect(5, 11, 14, 1, METAL[3])
    text_lines(c, 7, (4, 6, 8))
    c.outline()
    return c


def stack() -> Canvas:
    """A squared off stack of sheets held by a clip."""
    c = Canvas(22, 16)
    c.rect(2, 3, 16, 11, METAL[5])
    for y in (10, 12):
        c.rect(2, y, 16, 1, METAL[3])
    c.rect(17, 3, 1, 11, METAL[3])
    c.rect(2, 3, 15, 1, WHITE)
    text_lines(c, 5, (5, 7))
    c.rect(12, 2, 3, 4, RED[2])
    c.rect(13, 3, 1, 2, METAL[4])
    c.outline()
    return c


# A leaning heap whose sheets stick out on either side: k edge, w paper, t writing, y and b coloured sheets.
MESS = (
    ".....kkkkkkkkk......",
    ".....kwwwwwwwwkk....",
    "....kwttttttwwwwk...",
    "....kwwwwwwwwwwk....",
    "...kwttttwwwwwwk....",
    "...kwwwwwwwwwwk.....",
    "kkkkkkkkkkkkkkkk....",
    "kyyyyyyyyyyyyyyk....",
    ".kkkkkkkkkkkkkkkkkk.",
    "...kwwwwwwwwwwwwwwk.",
    ".kkkkkkkkkkkkkkkkk..",
    ".kbbbbbbbbbbbbbbk...",
    ".wwwwwwwwwwwwwwww...",
)


def messy_pile() -> Canvas:
    """A heap of loose sheets that nobody squares up."""
    c = Canvas(22, 16)
    colours = {"k": METAL[2], "w": WHITE, "t": METAL[1], "y": YELLOW[3], "b": BLUE[3]}
    c.pattern(1, 1, list(MESS), colours)
    c.outline()
    return c


# In the order of their frames, which COMPUTER, MUG and PAPER in shared/src/layout.ts name.
COMPUTERS = {"monitor": monitor, "laptop": laptop}
MUGS = {"red": red_mug, "duck": duck_mug, "green": green_mug, "purple": purple_mug}
PAPERS = {"folder": folder, "stack": stack, "messy": messy_pile}


def computers() -> Image.Image:
    """The monitor and the laptop side by side."""
    return strip([draw().image() for draw in COMPUTERS.values()])


def mugs() -> Image.Image:
    """The mugs side by side."""
    return strip([draw().image() for draw in MUGS.values()])


def papers() -> Image.Image:
    """The piles of paper side by side."""
    return strip([draw().image() for draw in PAPERS.values()])


SPRITES = {"computers": computers, "mugs": mugs, "papers": papers}
