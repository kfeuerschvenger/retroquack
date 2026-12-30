"""Draws the room itself: the floor, the wall with its marks, and the rug, on the 32 px grid."""

from __future__ import annotations

from PIL import Image

from canvas import INK, METAL, TEAL, WHITE, WOOD, Canvas, strip

# The top and height of each plank of a floor tile. Every tile has the same ones, so any two join without a seam.
PLANKS = ((0, 11), (11, 11), (22, 10))


def planks(joint: tuple[int, int] | None = None, grain: tuple[int, int, int, str] | None = None) -> Canvas:
    """A tile of long wooden planks, with at most one end of a board and one short streak of grain.

    A joint is its plank and its column, never on an edge of the tile. Grain is left, top, width and colour.
    """
    c = Canvas(32, 32)
    c.rect(0, 0, 32, 32, WOOD[4])
    for top, height in PLANKS:
        c.rect(0, top + height - 1, 32, 1, WOOD[3])
    if joint:
        plank, x = joint
        top, height = PLANKS[plank]
        c.rect(x, top, 1, height - 1, WOOD[3])
    if grain:
        x, y, width, colour = grain
        c.rect(x, y, width, 1, colour)
    return c


def knot() -> Canvas:
    """A plank with a knot, and the grain that bends around it."""
    c = planks()
    c.rect(8, 16, 4, 1, WOOD[3])
    c.rect(19, 16, 5, 1, WOOD[3])
    for y in (13, 19):
        c.rect(12, y, 7, 1, WOOD[3])
    c.ball(15, 16, 3, 2.4, [WOOD[2]])
    c.rect(15, 16, 2, 1, WOOD[1])
    return c


def scratch() -> Canvas:
    """A plank with a shallow scratch: pale where the wood shows, with its shadow along the upper side."""
    c = planks()
    for step, x in enumerate(range(7, 25, 3)):
        c.rect(x, 7 - step // 2, 3, 1, WOOD[3])
        c.rect(x, 8 - step // 2, 3, 1, WOOD[5])
    return c


def nailed_plank() -> Canvas:
    """The joint of two boards, each held down by a pair of nails, one near either side of the plank."""
    c = planks(joint=(1, 16))
    top, height = PLANKS[1]
    # Small heads, close to the joint and far apart, so that they belong to the seam and do not form a square of dots.
    for x in (14, 18):
        for y in (top + 1, top + height - 3):
            c.px(x, y, WOOD[1])
    return c


def dark_board() -> tuple[Canvas, Canvas, Canvas]:
    """A board of a darker cut: its start, its middle and its end. A shorter board goes without the middle.

    Only its grain tells it apart, because a face of another colour reads as something lying on the floor.
    The grain stays off the sides of each tile, so the three also join any other tile.
    """
    top, _ = PLANKS[1]
    pieces = (
        planks(joint=(1, 6)),
        planks(),
        planks(joint=(1, 25)),
    )
    grain = (
        ((9, 3, 22), (17, 6, 14)),
        ((1, 3, 12), (7, 6, 24), (18, 1, 13)),
        ((1, 6, 18), (3, 2, 19)),
    )
    for c, strokes in zip(pieces, grain):
        for x, y, width in strokes:
            c.rect(x, top + y, width, 1, WOOD[3])
    return pieces


def floor_tile() -> Image.Image:
    """The plain tile of planks, which the pages repeat behind the entry screen and the character preview."""
    return planks(joint=(0, 21)).image()


def floor_tiles() -> Image.Image:
    """The floor tiles side by side, in the order by which the client names them.

    Six common ones, then a knot, a scratch, a nailed plank and the three of a darker board.
    """
    common = (
        planks(joint=(0, 21)),
        planks(joint=(1, 9), grain=(18, 27, 4, WOOD[3])),
        planks(joint=(2, 26), grain=(5, 5, 4, WOOD[5])),
        planks(grain=(13, 16, 5, WOOD[3])),
        planks(grain=(21, 4, 4, WOOD[5])),
        planks(),
    )
    special = (knot(), scratch(), nailed_plank(), *dark_board())
    return strip([tile.image() for tile in (*common, *special)])


def wall() -> Image.Image:
    """A wall section, 32x96: cap, painted surface and skirting board."""
    c = Canvas(32, 96)
    c.rect(0, 0, 32, 10, TEAL[0])
    c.rect(0, 9, 32, 1, INK)
    c.rect(0, 10, 32, 76, TEAL[3])
    c.rect(0, 10, 32, 3, TEAL[1])
    c.rect(0, 13, 32, 2, TEAL[2])
    c.rect(0, 62, 32, 24, TEAL[2])
    c.rect(0, 61, 32, 1, TEAL[4])
    c.rect(0, 62, 32, 1, TEAL[1])
    c.rect(31, 63, 1, 23, TEAL[1])
    c.rect(0, 63, 1, 23, TEAL[3])
    c.rect(0, 86, 32, 9, METAL[4])
    c.rect(0, 86, 32, 2, METAL[5])
    c.rect(0, 93, 32, 2, METAL[3])
    c.rect(0, 95, 32, 1, INK)
    return c.image()


# The cell of each mark of a lived-in wall. The game anchors it by its bottom centre, so a mark is placed inside it.
MARK_SIZE = 24


def crack() -> Canvas:
    """A thin crack that runs down from the cap, with a lit lip on the side away from the light."""
    c = Canvas(MARK_SIZE, MARK_SIZE)
    path = (
        (11, 0), (11, 1), (11, 2), (12, 3), (12, 4), (12, 5), (11, 6), (10, 7), (10, 8), (11, 9),
        (11, 10), (12, 11), (13, 12), (13, 13), (13, 14), (12, 15), (12, 16), (13, 17), (13, 18),
    )
    for x, y in path[:-4]:
        c.px(x + 1, y, TEAL[4])
    for x, y in path:
        c.px(x, y, TEAL[1])
    for x, y in ((9, 8), (8, 9), (7, 10), (7, 11)):
        c.px(x, y, TEAL[1])
    return c


def picture_trace() -> Canvas:
    """Where a picture hung: the paint that the light did not fade, with a soft edge, and the nail over it."""
    c = Canvas(MARK_SIZE, MARK_SIZE)
    left, top, right, bottom = 1, 8, 22, 22
    for y in range(top, bottom + 1):
        for x in range(left, right + 1):
            edge = x in (left, right) or y in (top, bottom)
            if not edge or (x + y) % 2 == 0:
                c.px(x, y, TEAL[2])
    c.rect(11, 4, 2, 2, METAL[1])
    c.px(11, 4, METAL[4])
    return c


def socket() -> Canvas:
    """A wall socket with its two holes."""
    c = Canvas(MARK_SIZE, MARK_SIZE)
    c.panel(8, 13, 9, 10, [METAL[3], METAL[4], WHITE])
    for x in (10, 13):
        c.rect(x, 17, 2, 2, METAL[0])
    c.outline(TEAL[0])
    return c


def scuff(strokes: tuple[tuple[int, int, int], ...]) -> Canvas:
    """Shoe and chair marks on the skirting board, as left, top and width of each stroke."""
    c = Canvas(MARK_SIZE, MARK_SIZE)
    for x, y, width in strokes:
        c.rect(x, y, width, 1, METAL[2])
        c.rect(x + 2, y + 1, width - 2, 1, METAL[3])
    return c


def wall_marks() -> Image.Image:
    """The marks side by side: a crack, the trace of a picture, a socket and two scuffs.

    The layout names them by this order.
    """
    marks = (
        crack(),
        picture_trace(),
        socket(),
        scuff(((3, 17, 6), (8, 20, 5), (15, 18, 4))),
        scuff(((2, 20, 8), (12, 16, 4), (16, 21, 5))),
    )
    return strip([mark.image() for mark in marks])


def rug() -> Image.Image:
    """A soft rug with a border, 160x96: fringed at both ends, with one corner folded over."""
    c = Canvas(160, 96)
    c.rect(5, 1, 150, 94, TEAL[2])
    for x, y in ((5, 1), (154, 1), (5, 94)):
        c.px(x, y, None)
    c.rect(9, 5, 142, 86, TEAL[4])
    c.rect(11, 7, 138, 82, TEAL[3])
    for y in range(12, 86, 12):
        for x in range(17 + (y // 12 % 2) * 8, 144, 16):
            c.pattern(x, y, [".a.", "aaa", ".a."], {"a": TEAL[4]})
    c.outline(TEAL[1])
    for x in (1, 155):
        for y in range(4, 91, 4):
            c.rect(x, y, 4, 1, TEAL[4])
            c.rect(x, y + 1, 4, 1, TEAL[1])
    fold_corner(c, 155, 95, 15)
    return c.image()


def fold_corner(c: Canvas, right: int, bottom: int, size: int) -> None:
    """Folds the lower right corner over: the floor shows where it was, and its pale underside lies on the rug."""
    for row in range(size):
        y = bottom - row
        cut = size - row
        c.rect(right - cut, y, cut + 5, 1, None)
    for row in range(size):
        y = bottom - size + 1 + row
        left = right - size
        width = size - row
        c.rect(left, y, width, 1, TEAL[4])
        c.px(left, y, TEAL[1])
        c.px(left + width - 1, y, TEAL[1])
        c.px(left + width, y, TEAL[1])
    c.rect(right - size, bottom - size, size, 1, TEAL[1])


SURFACES = {
    "floor": floor_tile,
    "floor-tiles": floor_tiles,
    "wall": wall,
    "wall-marks": wall_marks,
    "rug": rug,
}
