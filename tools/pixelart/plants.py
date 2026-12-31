"""Draws the potted plants, each with a pot of its own.

Every plant has the same size and the same pot at its foot, so any of them fits in any corner. Each one is drawn at rest
and moved, which is its `sway` of 1.
"""

from __future__ import annotations

from PIL import Image

from canvas import BLUE, GREEN, METAL, ORANGE, PINK, TEAL, WHITE, WOOD, YELLOW, Canvas, grid


def pot(c: Canvas, ramp: tuple[str, str, str]) -> None:
    """The pot and its soil. The ramp is shade, half shade and base."""
    shade, half, base = ramp
    c.rect(12, 46, 20, 18, base)
    c.rect(26, 46, 6, 18, half)
    c.rect(30, 46, 2, 18, shade)
    c.rect(13, 63, 18, 1, shade)
    c.rect(10, 43, 24, 5, base)
    c.rect(10, 47, 24, 1, shade)
    c.rect(29, 43, 5, 5, half)
    c.rect(13, 43, 18, 2, WOOD[0])


def stem(c: Canvas, x0: int, y0: int, x1: int, y1: int, colour: str) -> None:
    """A stem that rises from a point and bends out towards its end."""
    for step in range(40):
        t = step / 39
        c.px(round(x0 + (x1 - x0) * t * t), round(y0 + (y1 - y0) * t), colour)


def leaf(c: Canvas, x: int, y: int, rx: float, ry: float, ramp: list[str], vein: str) -> None:
    """A round leaf with its midrib."""
    c.ball(x, y, rx, ry, ramp)
    for step in range(int(rx)):
        c.px(round(x - rx / 2 + step), round(y + 1 - step / 3), vein)


def leafy_plant(sway: int = 0) -> Canvas:
    """A bushy plant with round leaves, in a white pot."""
    c = Canvas(44, 66)
    for x, y in ((10, 22), (33, 20), (21, 12), (6, 34), (37, 33), (14, 10), (30, 9)):
        stem(c, 21, 46, x, y, GREEN[1])
    # Left, top, radii, and how the leaf moves.
    leaves = (
        (6, 33, 5, 4, 0, 1),
        (37, 32, 5.5, 4, 0, 1),
        (10, 21, 6.5, 5, -1, 0),
        (33, 19, 6.5, 5, 0, 0),
        (14, 10, 6, 5, 0, 0),
        (30, 8, 6, 5, 1, 0),
        (21, 27, 7, 6, 0, 0),
        (22, 15, 6.5, 7, 0, 0),
        (15, 36, 5.5, 4, 0, 0),
        (28, 36, 5.5, 4, 0, 0),
    )
    for x, y, rx, ry, dx, dy in leaves:
        leaf(c, x + dx * sway, y + dy * sway, rx, ry, GREEN, GREEN[1])
    pot(c, (METAL[3], METAL[4], WHITE))
    c.outline()
    return c


def cactus_limb(c: Canvas, x: int, top: int, width: int, height: int) -> None:
    """An upright piece of a cactus, rounded at its top, with ribs and spines."""
    c.rect(x, top, width, height, GREEN[2])
    c.rect(x, top, 2, height, GREEN[3])
    c.rect(x + width - 2, top, 2, height, GREEN[1])
    for column in (x, x + width - 1):
        c.px(column, top, None)
    c.rect(x + width // 2, top + 2, 1, height - 2, GREEN[1])
    for y in range(top + 3, top + height - 1, 5):
        c.px(x + 1, y, YELLOW[4])
        c.px(x + width - 2, y + 2, YELLOW[4])


def cactus(sway: int = 0) -> Canvas:
    """A cactus with two arms and a flower that nods, in a clay pot."""
    c = Canvas(44, 66)
    cactus_limb(c, 17, 11, 10, 34)
    c.rect(11, 31, 7, 6, GREEN[2])
    c.rect(11, 35, 7, 2, GREEN[1])
    cactus_limb(c, 8, 21, 7, 16)
    c.rect(26, 27, 7, 6, GREEN[2])
    c.rect(26, 31, 7, 2, GREEN[1])
    cactus_limb(c, 30, 16, 7, 17)
    c.ball(22 + sway, 9, 3.5, 3, [PINK[0], PINK[1]])
    c.rect(21 + sway, 9, 2, 1, YELLOW[4])
    pot(c, (ORANGE[0], ORANGE[1], ORANGE[2]))
    c.rect(10, 43, 19, 1, YELLOW[2])
    c.outline()
    return c


def blade(c: Canvas, bend: tuple[int, int], tip: tuple[int, int], ramp: tuple[str, str]) -> None:
    """A long leaf that leaves the soil, arches through a bend and ends in a point. The ramp is edge and face."""
    edge, face = ramp
    (bx, by), (tx, ty) = bend, tip
    cells = []
    for step in range(60):
        t = step / 59
        x = (1 - t) ** 2 * 21 + 2 * t * (1 - t) * bx + t * t * tx
        y = (1 - t) ** 2 * 45 + 2 * t * (1 - t) * by + t * t * ty
        # Three pixels wide from the soil, and one fewer past each of these shares of its length.
        cells.append((round(x), round(y), 1 + (t < 0.55) + (t < 0.85)))
    for x, y, width in cells:
        c.rect(x, y, width, 2, face)
    for x, y, width in cells:
        c.px(x + width - 1, y + 1, edge)


def long_leaf_plant(sway: int = 0) -> Canvas:
    """A plant of long arching leaves, in a blue pot with a pale band."""
    c = Canvas(44, 66)
    dark, middle, light = (GREEN[0], GREEN[1]), (GREEN[1], GREEN[2]), (GREEN[2], GREEN[3])
    blade(c, (14, 12), (3, 30 + sway), dark)
    blade(c, (30, 8), (39, 27 + sway), dark)
    blade(c, (20, 14), (17 - sway, 3), middle)
    blade(c, (9, 22), (2, 47 - sway), middle)
    blade(c, (35, 20), (39, 48 - sway), middle)
    blade(c, (27, 18), (31 + sway, 6), light)
    blade(c, (11, 7), (6, 14 + sway), light)
    blade(c, (33, 28), (38, 37), light)
    blade(c, (16, 27), (8, 39), (GREEN[3], GREEN[4]))
    blade(c, (21, 24), (24, 14), (GREEN[3], GREEN[4]))
    pot(c, (BLUE[0], BLUE[1], BLUE[2]))
    c.rect(12, 53, 14, 3, BLUE[4])
    c.rect(26, 53, 6, 3, BLUE[3])
    c.outline()
    return c


def hanging_leaf(c: Canvas, x: int, y: int, side: int, ramp: tuple[str, str]) -> None:
    """A limp leaf that hangs from the end of a stem, towards one side. The ramp is shade and face."""
    shade, face = ramp
    for row, (offset, width) in enumerate(((0, 3), (0, 5), (1, 5), (2, 5), (3, 5), (4, 4), (6, 2), (7, 1))):
        left = x + offset if side > 0 else x - offset - width + 1
        c.rect(left, y + row, width, 1, face)
        c.px(left + width - 1, y + row, shade)


def dry_plant(sway: int = 0) -> Canvas:
    """A thirsty plant: green still at the top, limp and yellow or brown lower down, in a cracked teal pot."""
    c = Canvas(44, 66)
    for x, y in ((12, 17), (30, 14), (21, 8), (10, 29), (33, 28)):
        stem(c, 21, 46, x, y, WOOD[1])
    leaf(c, 13, 17, 6, 4.5, GREEN, GREEN[1])
    leaf(c, 21, 9, 6, 5, GREEN, GREEN[1])
    leaf(c, 29, 15, 5.5, 4, GREEN, GREEN[1])
    hanging_leaf(c, 10 + sway, 29, -1, (YELLOW[1], YELLOW[2]))
    hanging_leaf(c, 33 - sway, 28, 1, (WOOD[1], WOOD[3]))
    stem(c, 21, 46, 15, 36, WOOD[1])
    hanging_leaf(c, 15 + sway, 36, -1, (WOOD[0], WOOD[2]))
    stem(c, 21, 46, 26, 27, WOOD[1])
    hanging_leaf(c, 26, 27, 1, (YELLOW[0], YELLOW[1]))
    pot(c, (TEAL[1], TEAL[2], TEAL[3]))
    c.rect(10, 43, 19, 1, TEAL[4])
    for x, y in ((24, 48), (24, 49), (23, 50), (23, 51), (24, 52), (25, 53), (25, 54)):
        c.px(x, y, TEAL[0])
    c.rect(11, 45, 7, 2, WOOD[3])
    c.rect(12, 47, 4, 1, WOOD[2])
    c.outline()
    return c


# In the order of their frames, which PLANT in shared/src/layout.ts names.
PLANTS = {"leafy": leafy_plant, "cactus": cactus, "longLeaves": long_leaf_plant, "dry": dry_plant}


def plants() -> Image.Image:
    """The plants side by side: at rest in the first row, so that each keeps its number, and moved in the second."""
    return grid([[draw(sway).image() for draw in PLANTS.values()] for sway in (0, 1)])


SPRITES = {"plants": plants}
