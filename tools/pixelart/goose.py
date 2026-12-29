"""Draws the goose sheet.

The sheet has 48x48 frames in four rows in the LPC order.

Four columns show the charge, with the neck stretched low, and two show the honk, upright.

Its pixels are the size of those of the duck, and it stands a head taller.
"""

from __future__ import annotations

from typing import NamedTuple

from PIL import Image

from canvas import INK, METAL, ORANGE, RED, WHITE, Canvas

FRAME = 48
BODY = [METAL[3], METAL[4], METAL[5], WHITE]
WING = [METAL[2], METAL[3], METAL[4]]


class Pose(NamedTuple):
    """One frame: how high the body rises, how high each foot lifts, whether the neck is low and the beak open."""

    rise: int
    left: int
    right: int
    low: bool
    open_beak: bool


POSES = [
    Pose(rise=0, left=0, right=0, low=True, open_beak=True),
    Pose(rise=1, left=3, right=0, low=True, open_beak=True),
    Pose(rise=0, left=0, right=0, low=True, open_beak=False),
    Pose(rise=1, left=0, right=3, low=True, open_beak=False),
    Pose(rise=0, left=0, right=0, low=False, open_beak=False),
    Pose(rise=1, left=0, right=0, low=False, open_beak=True),
]


def foot(c: Canvas, x: int, y: int) -> None:
    """A leg with a flat webbed foot."""
    c.rect(x + 3, y - 5, 2, 5, ORANGE[1])
    c.rect(x, y, 7, 2, ORANGE[2])
    c.rect(x, y + 1, 7, 1, ORANGE[1])


def side(pose: Pose) -> Image.Image:
    """The goose facing right."""
    c = Canvas(FRAME, FRAME)
    foot(c, 14 + pose.left, 43 - pose.left)
    foot(c, 21 - pose.right, 44 - pose.right)
    y = -pose.rise
    c.ball(19, 31 + y, 13, 8, BODY)
    for step in range(5):
        c.rect(4 - step // 2, 28 + y - step, 6 - step, 1, METAL[4])
    if pose.low:
        for step in range(9):
            c.rect(27 + step, 27 + y - step // 2, 4, 5, WHITE)
        head_x, head_y = 39, 22 + y
        # The wing flares while it charges.
        c.ball(16, 25 + y, 8, 5, WING)
    else:
        for step in range(14):
            c.rect(27 + step // 5, 28 + y - step, 5, 3, WHITE)
        head_x, head_y = 32, 12 + y
        c.ball(17, 30 + y, 8, 4.5, WING)
    c.ball(head_x, head_y, 4.5, 4, BODY)
    c.rect(head_x + 4, head_y - 1, 4, 2, ORANGE[2])
    if pose.open_beak:
        c.rect(head_x + 4, head_y + 1, 3, 2, RED[1])
        c.rect(head_x + 4, head_y + 3, 3, 2, ORANGE[1])
    else:
        c.rect(head_x + 4, head_y + 1, 3, 2, ORANGE[1])
    c.rect(head_x, head_y - 2, 2, 2, INK)
    c.outline()
    return c.image()


def front(pose: Pose, back: bool) -> Image.Image:
    """The goose facing the viewer, or away from it."""
    c = Canvas(FRAME, FRAME)
    foot(c, 14, 44 - pose.left)
    foot(c, 27, 44 - pose.right)
    y = -pose.rise
    c.ball(23.5, 32 + y, 11, 9, BODY)
    flare = 3 if pose.low else 0
    c.ball(12.5 - flare, 31 + y - flare, 3 + flare, 6, WING)
    c.ball(34.5 + flare, 31 + y - flare, 3 + flare, 6, WING)
    head_y = (22 if pose.low else 12) + y
    if back:
        c.ball(23.5, 34 + y, 4, 4, [METAL[4], METAL[5], WHITE])
    c.rect(21, head_y, 6, 28 + y - head_y, WHITE)
    c.ball(23.5, head_y, 5, 4.5, BODY)
    if not back:
        for x in (20, 26):
            c.rect(x, head_y - 2, 2, 2, INK)
        c.rect(21, head_y + 1, 6, 2, ORANGE[2])
        if pose.open_beak:
            c.rect(21, head_y + 3, 6, 3, RED[1])
            c.rect(22, head_y + 6, 4, 1, ORANGE[1])
        else:
            c.rect(22, head_y + 3, 4, 2, ORANGE[1])
    c.outline()
    return c.image()


def goose_sheet() -> Image.Image:
    """All frames in all directions."""
    sheet = Image.new("RGBA", (len(POSES) * FRAME, 4 * FRAME))
    for column, pose in enumerate(POSES):
        right = side(pose)
        views = [front(pose, True), right.transpose(Image.Transpose.FLIP_LEFT_RIGHT), front(pose, False), right]
        for row, view in enumerate(views):
            sheet.paste(view, (column * FRAME, row * FRAME))
    return sheet
