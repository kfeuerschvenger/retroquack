"""What answers when an object is used: the ring of the red button, the steam of the coffee and the duck crate."""

from __future__ import annotations

from PIL import Image

from canvas import INK, METAL, ORANGE, RED, WHITE, WOOD, YELLOW, Canvas, strip

RING_SIZE = (80, 32)
# Per frame: horizontal and vertical radius, thickness, colour, and how many of every eight pixels are left out.
RINGS = ((23, 8, 2, WHITE, 0), (30, 11, 1, WHITE, 0), (38, 14, 1, WOOD[5], 4))


def ring(step: int) -> Image.Image:
    """One frame of the wave that runs over the floor from the foot of the button."""
    rx, ry, thick, colour, gap = RINGS[step]
    c = Canvas(*RING_SIZE)
    cx, cy = RING_SIZE[0] / 2 - 0.5, RING_SIZE[1] / 2 - 0.5
    for y in range(RING_SIZE[1]):
        for x in range(RING_SIZE[0]):
            outer = ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2
            inner = ((x - cx) / (rx - thick)) ** 2 + ((y - cy) / (ry - thick)) ** 2
            if outer <= 1 < inner and (x // 2 + y) % 8 >= gap:
                c.px(x, y, colour)
    return c.image()


STEAM_SIZE = (48, 48)
STEAM_FRAMES = 10
STEAM_ALPHA = 240
# Each puff: the frame in which it leaves the machine and how far it drifts aside at each frame.
PUFFS = ((0, -2), (1, 2), (2, 0), (3, -2), (4, 2), (5, 0))
# The life of a puff, frame by frame: the radius of its middle and how much of its opacity is left.
PUFF_LIFE = ((4, 100), (5, 100), (6, 95), (6, 75), (5, 45))
PUFF_RISE = 6
# The three balls of a puff, from its middle, as shares of its radius.
LOBES = ((0.0, 0.0, 1.0), (-0.9, 0.35, 0.7), (0.9, 0.3, 0.75))


def cloud_cells(cx: int, cy: int, radius: int) -> set[tuple[int, int]]:
    """The pixels that a puff covers."""
    return {
        (x, y)
        for y in range(cy - radius - 1, cy + radius + 2)
        for x in range(cx - radius * 2, cx + radius * 2 + 1)
        if any((x - cx - dx * radius) ** 2 + (y - cy - dy * radius) ** 2 <= (size * radius) ** 2
               for dx, dy, size in LOBES)
    }


def puff(cx: int, cy: int, radius: int) -> Image.Image:
    """A puff drawn as the clouds are: white, shaded below, inside a grey edge that reads against the sky."""
    cells = cloud_cells(cx, cy, radius)
    c = Canvas(*STEAM_SIZE)
    for x, y in cells:
        inside = {(x - 1, y), (x + 1, y), (x, y - 1), (x, y + 1)} <= cells
        fill = METAL[5] if y > cy + 1 else WHITE
        c.px(x, y, fill if inside else METAL[3])
    return c.image()


def steam(step: int) -> Image.Image:
    """One frame of the steam of the coffee machine: puffs that leave it one after another, grow and fade.

    No pixel is opaque, so that it stays soft against the window behind the machine.
    """
    image = Image.new("RGBA", STEAM_SIZE)
    for born, drift in PUFFS:
        age = step - born
        if not 0 <= age < len(PUFF_LIFE):
            continue
        radius, share = PUFF_LIFE[age]
        picture = puff(STEAM_SIZE[0] // 2 + drift * age, STEAM_SIZE[1] - 8 - age * PUFF_RISE, radius)
        alpha = STEAM_ALPHA * share // 100
        picture.putalpha(picture.getchannel("A").point(lambda a, alpha=alpha: a * alpha // 255))
        image.alpha_composite(picture)
    return image


# The crate grows upwards to make room for the duck. Its own picture keeps its place at the bottom.
CRATE_SIZE = (40, 50)
CRATE_TOP = 10


def crate_front(c: Canvas, dx: int) -> None:
    """The box, lowered by CRATE_TOP and shaken by dx, with a small duck stencilled on it that says what is inside."""
    top = CRATE_TOP
    c.rect(3 + dx, 15 + top, 34, 3, WOOD[0])
    c.panel(2 + dx, 18 + top, 36, 21, [WOOD[0], WOOD[2], WOOD[3]])
    for y in (25 + top, 32 + top):
        c.rect(3 + dx, y, 34, 1, WOOD[0])
        c.rect(3 + dx, y + 1, 34, 1, WOOD[4])
    for x in (4, 32):
        c.panel(x + dx, 16 + top, 4, 23, [WOOD[0], WOOD[1], WOOD[3]])
    c.ball(20 + dx, 30 + top, 5, 3, YELLOW[1:4])
    c.ball(23 + dx, 26 + top, 2.5, 2.5, YELLOW[1:4])
    c.rect(25 + dx, 26 + top, 2, 1, ORANGE[2])


def peeking_duck(c: Canvas, dx: int, rise: int, quack: bool) -> None:
    """The duck that peeks over the rim, `rise` pixels over its usual place, on a neck when it is out further."""
    top = CRATE_TOP - rise
    if rise > 0:
        c.ball(20 + dx, 18 + top, 7, 6, YELLOW[1:])
    c.ball(20 + dx, 11 + top, 6, 6, YELLOW[1:])
    for x in (17, 22):
        c.rect(x + dx, 8 + top, 2, 3, INK)
        c.px(x + dx, 8 + top, WHITE)
    c.rect(18 + dx, 12 + top, 5, 2, ORANGE[2])
    if quack:
        c.rect(18 + dx, 14 + top, 5, 2, RED[1])
        c.rect(18 + dx, 16 + top, 5, 1, ORANGE[1])
    else:
        c.rect(18 + dx, 14 + top, 5, 1, ORANGE[1])


def squashed_duck(c: Canvas, dx: int) -> None:
    """All that shows of a duck that is pushed down into the crate: the flat crown of its head and its crest."""
    c.ball(20 + dx, CRATE_TOP + 16, 7, 3, YELLOW[1:])
    c.pattern(18 + dx, CRATE_TOP + 11, ["..aa.", ".aa.."], {"a": YELLOW[3]})


# Per frame: how far the crate is shaken, how far the duck is out (None while it is down) and whether it quacks.
CRATE_FRAMES = ((0, 0, False), (-1, None, False), (1, 9, True), (-1, 3, True), (0, 0, False))


def crate(step: int) -> Image.Image:
    """One frame of a release. The first and the last are the crate at rest."""
    dx, rise, quack = CRATE_FRAMES[step]
    c = Canvas(*CRATE_SIZE)
    if rise is None:
        squashed_duck(c, dx)
    else:
        peeking_duck(c, dx, rise, quack)
    crate_front(c, dx)
    c.outline()
    return c.image()


def duck_crate() -> Image.Image:
    """The crate that ducks come out of, 40x40: slats of wood with a duck that peeks over the rim."""
    return crate(0).crop((0, CRATE_TOP, *CRATE_SIZE))


SHEETS = {
    "duck-crate": duck_crate,
    "duck-crate-pop": lambda: strip([crate(step) for step in range(len(CRATE_FRAMES))]),
    "impact-ring": lambda: strip([ring(step) for step in range(len(RINGS))]),
    "coffee-steam": lambda: strip([steam(step) for step in range(STEAM_FRAMES)]),
}
