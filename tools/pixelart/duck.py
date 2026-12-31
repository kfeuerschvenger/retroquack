"""Draws the duck sheet and the incognito duck icon.

The sheet has 32x32 frames: eight columns (two idle, four walk, two quack) and four rows in the LPC order.
"""

from __future__ import annotations

from PIL import Image

from canvas import BLACK, INK, METAL, ORANGE, RED, WHITE, YELLOW, Canvas, strip

FRAME = 32
# Per frame: body rise in pixels, left foot lift, right foot lift, beak open.
FRAMES = [
    (0, 0, 0, False),
    (-1, 0, 0, False),
    (1, 2, 0, False),
    (0, 0, 0, False),
    (1, 0, 2, False),
    (0, 0, 0, False),
    (0, 0, 0, True),
    (1, 0, 0, True),
]
BODY = YELLOW[1:]


def foot(c: Canvas, x: int, y: int, width: int) -> None:
    """A leg with a flat webbed foot."""
    c.rect(x + width // 2, y - 3, 1, 3, ORANGE[1])
    c.rect(x, y, width, 2, ORANGE[2])
    c.rect(x, y + 1, width, 1, ORANGE[1])


def side(frame: tuple[int, int, int, bool]) -> Image.Image:
    """The duck facing right."""
    rise, left, right, quack = frame
    c = Canvas(FRAME, FRAME)
    foot(c, 10 + left, 28 - left, 5)
    foot(c, 14 - right, 29 - right, 5)
    y = -rise
    c.ball(13, 21 + y, 9, 6, BODY)
    for step in range(4):
        c.rect(3 - step // 2, 18 + y - step, 4 - step, 1, YELLOW[3])
    c.ball(19.5, 11 + y, 5.5, 5.5, BODY)
    c.rect(16, 15 + y, 6, 3, YELLOW[3])
    c.ball(11.5, 21 + y, 5.5, 3.4, [YELLOW[1], YELLOW[2], YELLOW[3]])
    c.rect(8, 24 + y, 7, 1, YELLOW[1])
    if quack:
        c.rect(24, 9 + y, 5, 2, ORANGE[2])
        c.rect(24, 11 + y, 3, 2, RED[1])
        c.rect(24, 13 + y, 4, 2, ORANGE[1])
    else:
        c.rect(24, 11 + y, 5, 2, ORANGE[2])
        c.rect(24, 13 + y, 4, 1, ORANGE[1])
    c.rect(21, 9 + y, 2, 3, INK)
    c.px(21, 9 + y, WHITE)
    c.outline()
    return c.image()


def front(frame: tuple[int, int, int, bool], back: bool) -> Image.Image:
    """The duck facing the viewer, or away from it."""
    rise, left, right, quack = frame
    c = Canvas(FRAME, FRAME)
    foot(c, 9, 29 - left, 5)
    foot(c, 18, 29 - right, 5)
    y = -rise
    c.ball(15.5, 21 + y, 8, 6.5, BODY)
    c.ball(8.5, 21 + y, 2.2, 4, YELLOW[1:4])
    c.ball(22.5, 21 + y, 2.2, 4, YELLOW[1:4])
    if back:
        c.ball(15.5, 11 + y, 6, 5.8, BODY)
        c.ball(15.5, 22 + y, 3, 3, [YELLOW[2], YELLOW[3], YELLOW[4]])
        c.px(15, 4 + y, YELLOW[3])
    else:
        c.ball(15.5, 11 + y, 6, 5.8, BODY)
        for x in (11, 18):
            c.rect(x, 9 + y, 2, 3, INK)
            c.px(x, 9 + y, WHITE)
        c.rect(13, 12 + y, 5, 2, ORANGE[2])
        c.rect(13, 14 + y, 5, 1, ORANGE[1])
        if quack:
            c.rect(13, 14 + y, 5, 2, RED[1])
            c.rect(13, 16 + y, 5, 1, ORANGE[1])
    c.outline()
    return c.image()


def duck_sheet() -> Image.Image:
    """All frames in all directions."""
    sheet = Image.new("RGBA", (len(FRAMES) * FRAME, 4 * FRAME))
    for column, frame in enumerate(FRAMES):
        right = side(frame)
        views = [front(frame, True), right.transpose(Image.Transpose.FLIP_LEFT_RIGHT), front(frame, False), right]
        for row, view in enumerate(views):
            sheet.paste(view, (column * FRAME, row * FRAME))
    return sheet


def incognito() -> Image.Image:
    """The black and white duck with a mask that covers a private note, 48x48."""
    c = Canvas(48, 48)
    grey = [METAL[3], METAL[4], WHITE, WHITE]
    c.ball(23.5, 43, 17, 10, grey)
    c.ball(23.5, 22, 14, 15, grey)
    c.pattern(20, 3, ["..aa....", ".aa..aa.", ".aaaaa..", "..aaa..."], {"a": WHITE})
    c.ball(16, 20, 8, 5.5, [BLACK])
    c.ball(31, 20, 8, 5.5, [BLACK])
    c.rect(9, 17, 29, 4, BLACK)
    c.pattern(4, 15, ["aa..", "aaaa", ".aaa", "..aa"], {"a": BLACK})
    c.pattern(40, 15, ["..aa", "aaaa", "aaa.", "aa.."], {"a": BLACK})
    for x in (13, 28):
        c.rect(x, 18, 6, 4, WHITE)
        c.rect(x, 17, 6, 1, BLACK)
        c.rect(x + 3, 19, 2, 3, BLACK)
    c.ball(23.5, 29, 7.5, 3.6, [METAL[1], METAL[2], METAL[3]])
    c.rect(17, 29, 14, 1, METAL[0])
    c.outline(BLACK)
    return c.image()


SHUT_EYE = """
k..k
.kk.
"""


def sleeping_duck(breath: int) -> Image.Image:
    """The duck settled on its belly, its head turned back and its bill buried in its wing. A breath lifts it."""
    c = Canvas(FRAME, FRAME)
    c.ball(15, 23.5 - breath / 2, 11, 5.5 + breath / 2, BODY)
    for step in range(3):
        c.rect(26 + step // 2, 22 - step - breath, 4 - step, 1, YELLOW[3])
    c.ball(12, 17.5 - breath, 6, 5.5, BODY)
    c.ball(18, 23.5 - breath, 7, 3.2, [YELLOW[1], YELLOW[2], YELLOW[3]])
    c.rect(14, 26 - breath, 10, 1, YELLOW[1])
    # The head looks back at the tail: the shut eye and the bill are on that side, and feathers close over the tip.
    c.rect(9, 22 - breath, 7, 1, YELLOW[1])
    c.rect(16, 17 - breath, 5, 2, ORANGE[2])
    c.rect(16, 19 - breath, 6, 1, ORANGE[1])
    c.rect(17, 20 - breath, 5, 1, YELLOW[0])
    c.rect(21, 18 - breath, 2, 3, YELLOW[2])
    c.pattern(12, 15 - breath, SHUT_EYE.split(), {"k": INK})
    c.outline()
    return c.image()


SMALL_Z = """
zzzzz
...z.
..z..
.z...
zzzzz
"""
MIDDLE_Z = """
zzzzzz
....z.
...z..
..z...
.z....
zzzzzz
"""
LARGE_Z = """
zzzzzzz
.....z.
....z..
...z...
..z....
.z.....
zzzzzzz
"""
# A "z" that grows as it rises: left, top and drawing, in a 16x24 frame.
ZS = ((2, 17, SMALL_Z), (5, 9, MIDDLE_Z), (7, 1, LARGE_Z))


def sleep_z(step: int) -> Image.Image:
    """One "z" in the cream of the interface, with a dark outline so that it reads on the floor, wall and board."""
    c = Canvas(16, 24)
    left, top, drawing = ZS[step]
    c.pattern(left, top, drawing.split(), {"z": WHITE})
    c.outline()
    return c.image()


SHEETS = {
    "duck-sleep": lambda: strip([sleeping_duck(breath) for breath in (0, 1)]),
    "sleep-z": lambda: strip([sleep_z(step) for step in range(len(ZS))]),
}
