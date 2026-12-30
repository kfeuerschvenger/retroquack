"""Draws the furniture that comes in variants or with much detail: the desks and the sofa.

The desks share their legs, their drawer unit and their size, so any desk takes the place of another
without moving what rests on it or what it takes of the floor.
"""

from __future__ import annotations

from PIL import Image

from canvas import BLUE, INK, METAL, ORANGE, PINK, TEAL, WHITE, WOOD, YELLOW, Canvas, strip


def desk_frame(top: str, lip: str) -> Canvas:
    """A wide desk with a drawer unit, 112x58, with a bare top and its front lip in the given colours."""
    c = Canvas(112, 58)
    c.rect(6, 30, 5, 27, METAL[2])
    c.rect(6, 30, 1, 27, METAL[4])
    c.rect(11, 31, 64, 14, METAL[0])
    c.rect(11, 31, 64, 3, INK)
    c.panel(74, 29, 32, 28, [METAL[3], METAL[4], METAL[5]])
    for y in (33, 41, 49):
        c.rect(75, y + 6, 30, 1, METAL[2])
        c.rect(85, y + 1, 10, 2, METAL[1])
    c.rect(74, 29, 32, 2, METAL[2])
    c.rect(1, 1, 110, 24, top)
    c.rect(1, 1, 110, 1, WOOD[5])
    c.rect(1, 25, 110, 5, lip)
    c.rect(1, 25, 110, 1, WOOD[3])
    c.rect(1, 29, 110, 1, WOOD[1])
    return c


def grain(c: Canvas, strokes: tuple[tuple[int, int, int], ...], colour: str) -> None:
    """Streaks of grain on a desk top, as left, top and width of each one."""
    for x, y, width in strokes:
        c.rect(x, y, width, 1, colour)


def tidy_desk() -> Canvas:
    """A desk that somebody keeps in order: hardly any grain, a closed notebook and a pen lined up beside it."""
    c = desk_frame(WOOD[4], WOOD[2])
    grain(c, ((50, 3, 34), (70, 22, 28)), WOOD[3])
    c.rect(8, 8, 15, 14, WOOD[2])
    c.panel(7, 6, 15, 14, [TEAL[1], TEAL[3], TEAL[4]])
    c.rect(10, 7, 1, 12, TEAL[1])
    c.rect(13, 9, 6, 3, WHITE)
    c.rect(25, 7, 2, 13, BLUE[2])
    c.rect(25, 7, 1, 13, BLUE[3])
    c.rect(25, 5, 2, 2, METAL[4])
    c.px(25, 20, INK)
    c.outline()
    return c


def mug_ring(c: Canvas, x: int, y: int) -> None:
    """The broken circle that a wet mug leaves."""
    c.pattern(x, y, ["..rrrr..", ".r....r.", "r......r", "r......r", ".r....r.", "..rr.r.."], {"r": WOOD[2]})


def sticky_note(c: Canvas, x: int, y: int, ramp: tuple[str, str]) -> None:
    """A square note with two lines of writing, lifted at its lower edge."""
    shade, base = ramp
    c.rect(x + 1, y + 1, 8, 8, WOOD[2])
    c.rect(x, y, 8, 8, base)
    c.rect(x, y + 7, 8, 1, shade)
    c.rect(x + 1, y + 2, 6, 1, WOOD[1])
    c.rect(x + 1, y + 4, 4, 1, WOOD[1])


def ringed_desk() -> Canvas:
    """A desk in use: rings from mugs and sticky notes."""
    c = desk_frame(WOOD[4], WOOD[2])
    grain(c, ((8, 6, 26), (50, 3, 26), (20, 16, 8), (6, 21, 18)), WOOD[3])
    mug_ring(c, 74, 15)
    mug_ring(c, 99, 15)
    sticky_note(c, 100, 3, (YELLOW[2], YELLOW[3]))
    sticky_note(c, 75, 3, (PINK[0], PINK[1]))
    c.outline()
    return c


def scratch_mark(c: Canvas, x: int, y: int, length: int) -> None:
    """A thin slanted scratch, one tone lighter than the wood, since a paler one reads as chalk."""
    for step in range(length):
        c.px(x + step, y - step // 3, WOOD[4])


def open_drawer(c: Canvas) -> None:
    """Pulls the top drawer half out: a dark gap with papers in it, and the front forward of the unit."""
    c.rect(75, 31, 30, 6, INK)
    c.rect(79, 32, 12, 4, WHITE)
    c.rect(79, 34, 12, 1, METAL[3])
    c.rect(94, 33, 9, 2, YELLOW[2])
    c.rect(73, 36, 34, 11, METAL[0])
    c.panel(73, 36, 34, 9, [METAL[3], METAL[4], WHITE])
    c.rect(85, 39, 10, 2, METAL[1])
    c.rect(75, 47, 30, 2, METAL[2])


def old_desk() -> Canvas:
    """A desk that has served for years: darker wood, scratches, a chipped lip and a drawer that does not shut."""
    c = desk_frame(WOOD[3], WOOD[2])
    grain(c, ((8, 4, 30), (52, 11, 40), (20, 17, 36), (66, 21, 34), (4, 22, 20)), WOOD[2])
    scratch_mark(c, 4, 13, 13)
    scratch_mark(c, 8, 18, 8)
    scratch_mark(c, 95, 12, 12)
    scratch_mark(c, 52, 22, 11)
    for x, width in ((18, 3), (58, 2)):
        c.rect(x, 29, width, 1, WOOD[4])
        c.rect(x, 28, width, 1, WOOD[1])
    open_drawer(c)
    c.outline()
    return c


# In the order of their frames, which DESK in shared/src/layout.ts names.
DESKS = {"tidy": tidy_desk, "ringed": ringed_desk, "old": old_desk}


def desks() -> Image.Image:
    """The desks side by side."""
    return strip([draw().image() for draw in DESKS.values()])


SOFA_RAMP = [ORANGE[0], ORANGE[1], ORANGE[2]]


def rounded(c: Canvas, box: tuple[int, int, int, int], ramp: list[str]) -> None:
    """A stuffed shape: a panel with its corners taken off."""
    x, y, width, height = box
    c.panel(x, y, width, height, ramp)
    for column, side in ((x, 1), (x + width - 1, -1)):
        c.px(column, y, ramp[0])
        c.px(column + side, y + 1, ramp[2])
        c.px(column, y + height - 1, ramp[0])


def top_light(c: Canvas, x: int, y: int, width: int) -> None:
    """The light that a soft top edge catches."""
    c.rect(x + 2, y, width - 4, 1, YELLOW[3])
    c.rect(x + 1, y + 1, width - 2, 1, YELLOW[2])


def sofa_body(c: Canvas) -> None:
    """The frame, the two back and two seat cushions, and the arms."""
    for x in (10, 96):
        c.rect(x, 48, 5, 5, WOOD[1])
    c.panel(8, 1, 96, 30, [ORANGE[0], ORANGE[0], ORANGE[1]])
    for x in (13, 56):
        rounded(c, (x, 2, 43, 25), SOFA_RAMP)
        top_light(c, x, 2, 43)
    c.rect(13, 26, 86, 2, ORANGE[0])
    for x in (12, 56):
        c.panel(x, 27, 44, 13, SOFA_RAMP)
        c.rect(x + 1, 28, 42, 4, ORANGE[2])
        c.rect(x + 1, 28, 42, 1, YELLOW[2])
        c.rect(x + 1, 32, 42, 1, ORANGE[0])
    c.rect(12, 40, 88, 2, ORANGE[0])
    c.rect(12, 42, 88, 7, ORANGE[1])
    c.rect(12, 47, 88, 2, ORANGE[0])
    for x in (1, 99):
        rounded(c, (x, 14, 12, 35), SOFA_RAMP)
        top_light(c, x, 14, 12)
        c.rect(x + 1, 16, 10, 3, ORANGE[2])
        c.rect(x + 2, 19, 8, 1, ORANGE[0])


def sofa_creases(c: Canvas) -> None:
    """Short folds where the back cushions are pressed into the seat, not alike on both sides."""
    for x, side in ((14, 1), (53, -1), (97, -1)):
        for step in range(4):
            c.px(x + step * side, 25 - step, ORANGE[0])
    c.rect(58, 25, 1, 1, ORANGE[0])
    c.rect(59, 23, 1, 2, ORANGE[0])


# A square cushion that leans, row by row: k outline, h highlight, a lit face, c face, d shaded face, b button.
CUSHION = (
    ".kk...................",
    ".khkkkkk..............",
    "..khhhaakkkkkkkk......",
    "..khhaaaaaaaaaaakkkkk.",
    "..khaaaaaaaaaaaaaaahk.",
    "..kaaaaaaaaaaaaaaaak..",
    "..kaaaaaaaaaaaaaaack..",
    "..kaaaaaaaaaaaaaacck..",
    ".kaaaaaaaaabaaaaacck..",
    ".kaaaaaaaabbbaaaccck..",
    ".kaaaaaaaaabaaaccck...",
    ".kaaaaaaaaaaaccccck...",
    ".kaaaaaaaacccccccdk...",
    "kaaaacccccccccccddk...",
    "kaccccccccccccdddddk..",
    "kdkkkkccccccddddddkk..",
    "kk....kkkkkkddddddk...",
    "............kkkkkkdk..",
    "..................kk..",
)


def cushion(c: Canvas) -> None:
    """A cushion that leans against the back, puffed in the middle, with its shadow behind it."""
    left, top = 18, 12
    for row, cells in enumerate(CUSHION):
        for column, key in enumerate(cells):
            if key != ".":
                c.px(left + column + 3, top + row + 1, ORANGE[0])
    colours = {"k": INK, "h": BLUE[3], "a": TEAL[4], "c": TEAL[3], "d": TEAL[2], "b": TEAL[1]}
    c.pattern(left, top, list(CUSHION), colours)


def blanket(c: Canvas) -> None:
    """A checked blanket folded over the right arm and spilling onto the seat, with a fringe along its lower end."""
    # The first and last row of the cloth in each column: a corner lies on the seat and the rest hangs over the arm.
    seat = {column: (28, 33 + (column - 89) // 3) for column in range(89, 95)}
    arm = {column: (12, 38 - (column - 95) // 5) for column in range(95, 111)}
    for x, (first, last) in {**seat, **arm}.items():
        for y in range(first, last + 1):
            # The number of stripes that cross here: none, one or two.
            stripes = (x % 6 < 2) + (y % 8 < 2)
            c.px(x, y, (WOOD[5], TEAL[4], TEAL[2])[stripes])
        c.px(x, first - 1, INK)
        c.px(x, last + 1, INK)
        if x % 2:
            c.rect(x, last + 2, 1, 2, WOOD[5])
    c.rect(88, 28, 1, 6, INK)
    c.rect(94, 11, 1, 17, INK)
    # The top lies flat on the arm and catches the light, and the cloth bends down from there.
    c.rect(95, 12, 16, 2, WHITE)
    c.rect(95, 16, 16, 1, WOOD[3])
    c.rect(109, 17, 2, 18, WOOD[4])
    # Where the cloth gathers it falls into a fold.
    c.rect(101, 17, 1, 20, WOOD[4])
    c.rect(102, 17, 1, 20, WHITE)
    for x in (95, 110):
        c.px(x, 12, INK)


def sofa() -> Image.Image:
    """A two seat sofa seen from the front, 112x54."""
    c = Canvas(112, 54)
    sofa_body(c)
    sofa_creases(c)
    cushion(c)
    blanket(c)
    c.outline()
    return c.image()


SPRITES = {"desks": desks, "sofa": sofa}
