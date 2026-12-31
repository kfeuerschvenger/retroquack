"""The window in layers with its clouds and its night, and the contact shadow where the floor meets the wall.

The layers of a window, from behind, are a sky, the clouds and the frame. The game stacks them, so that the view can
change behind a frame that stays.
"""

from __future__ import annotations

import random
from collections.abc import Callable

from PIL import Image

from canvas import BLUE, INK, METAL, TEAL, WHITE, YELLOW, Canvas, strip

WINDOW = (96, 60)
# The glass under the blind and over the sill, and the columns of the two mullions.
GLASS = (5, 12, 91, 49)
MULLIONS = (33, 62)
MULLION_WIDTH = 3
# Left and height of each building of the skyline.
BUILDINGS = ((5, 12), (14, 20), (24, 14), (33, 24), (43, 10), (52, 17), (61, 22), (71, 13), (80, 18))
# The stars of each window, and whether the moon is in it.
NIGHTS = (
    (((9, 16), (27, 21), (41, 14), (47, 30), (57, 18), (12, 28), (66, 15)), True),
    (((14, 20), (23, 14), (39, 24), (52, 15), (68, 28), (76, 17), (87, 22), (83, 13)), False),
)
CLOUD_SIZE = (20, 6)
# Each cloud as rows of rectangles (left, top, width).
CLOUDS = (
    ((0, 2, 14), (4, 0, 7)),
    ((0, 2, 18), (5, 0, 8)),
    ((2, 2, 11), (0, 4, 16), (5, 0, 5)),
)
# Where the clouds of the still picture of the window lie. CLOUDS of client/src/office/clouds.ts starts them there.
STILL_CLOUDS = ((12, 15), (58, 19))
# The opacity of each row under the skirting board, from the wall outwards.
CONTACT = (80, 52, 24)
CONTACT_WIDTH = 32


def woodwork() -> Canvas:
    """The frame, the mullions, the blind and the sill, with the glass still empty."""
    c = Canvas(*WINDOW)
    c.panel(1, 1, 94, 54, [METAL[3], METAL[4], METAL[5]])
    for x in MULLIONS:
        c.rect(x, 5, MULLION_WIDTH, 45, METAL[4])
        c.rect(x, 5, 1, 45, METAL[5])
    c.rect(5, 5, 86, 7, METAL[5])
    for y in (7, 9, 11):
        c.rect(5, y, 86, 1, METAL[3])
    c.rect(5, 49, 86, 1, METAL[2])
    c.panel(0, 54, 96, 5, [METAL[2], METAL[4], METAL[5]])
    c.outline()
    return c


def frame() -> Image.Image:
    """The window without its view: the glass is a hole, crossed by the mullions."""
    c = woodwork()
    left, top, right, bottom = GLASS
    panes = [x for x in range(left, right) if not any(start <= x < start + MULLION_WIDTH for start in MULLIONS)]
    for y in range(top, bottom):
        for x in panes:
            c.px(x, y, None)
    return c.image()


def buildings(c: Canvas, colours: tuple[str, str], window_colour: Callable[[], str]) -> None:
    """The skyline. `colours` alternate with the height, and `window_colour` says what each small window shows."""
    for x, height in BUILDINGS:
        c.rect(x, 50 - height, 9 if x < 80 else 11, height, colours[height % 2])
        for wy in range(50 - height + 3, 48, 4):
            for wx in range(x + 2, x + 8, 3):
                c.px(wx, wy, window_colour())


def sky_day() -> Image.Image:
    """The sky and the city by day, without clouds."""
    c = Canvas(*WINDOW)
    c.rect(5, 5, 86, 45, BLUE[3])
    c.rect(5, 26, 86, 24, BLUE[4])
    buildings(c, (TEAL[4], BLUE[2]), lambda: YELLOW[4])
    return c.image()


def moon(c: Canvas) -> None:
    """A crescent in the upper right of a window."""
    c.ball(79, 17, 4.5, 4.5, [WHITE])
    bite = Canvas(*WINDOW)
    bite.ball(81.5, 15.5, 3.8, 3.8, [WHITE])
    for x, y in bite.cells:
        c.px(x, y, None)


def night_windows(side: int) -> Canvas:
    """The lit windows of the city, the stars and the moon of the left (0) or the right (1) window."""
    stars, has_moon = NIGHTS[side]
    dice = random.Random(17)
    c = Canvas(*WINDOW)
    lit = Canvas(*WINDOW)
    buildings(lit, (INK, INK), lambda: dice.choice((YELLOW[3], YELLOW[3], YELLOW[2], METAL[0], METAL[0])))
    for (x, y), colour in lit.cells.items():
        if colour in (YELLOW[3], YELLOW[2]):
            c.px(x, y, colour)
    for x, y in stars:
        c.px(x, y, METAL[4])
    if has_moon:
        moon(c)
    return c


def sky_night(side: int) -> Image.Image:
    """The night sky of one window with the dark city and its lit windows."""
    c = Canvas(*WINDOW)
    c.rect(5, 5, 86, 45, BLUE[0])
    c.rect(5, 34, 86, 16, BLUE[1])
    buildings(c, (METAL[0], TEAL[0]), lambda: METAL[0])
    image = c.image()
    image.alpha_composite(night_windows(side).image())
    return image


def night_lights(side: int) -> Image.Image:
    """The lights alone, cut to what the frame leaves in view, to draw over the dark of a blackout."""
    image, over = night_windows(side).image(), frame()
    for y in range(WINDOW[1]):
        for x in range(WINDOW[0]):
            if over.getpixel((x, y))[3]:
                image.putpixel((x, y), (0, 0, 0, 0))
    return image


def cloud(index: int) -> Image.Image:
    """One cloud."""
    c = Canvas(*CLOUD_SIZE)
    for x, y, width in CLOUDS[index]:
        c.rect(x, y, width, 2, WHITE)
    return c.image()


def window() -> Image.Image:
    """The still picture of a window by day, which a page of 0.17.0 loads, 96x60."""
    image = sky_day()
    for index, place in enumerate(STILL_CLOUDS):
        image.alpha_composite(cloud(index), place)
    image.alpha_composite(frame())
    return image


def skirting_shadow() -> Image.Image:
    """A tile of the thin shadow under the skirting board, to repeat across the room at the top of the floor."""
    ink = tuple(int(INK[start:start + 2], 16) for start in (0, 2, 4))
    image = Image.new("RGBA", (CONTACT_WIDTH, len(CONTACT)))
    for y, alpha in enumerate(CONTACT):
        for x in range(CONTACT_WIDTH):
            image.putpixel((x, y), (*ink, alpha))
    return image


SHEETS = {
    "window-layers": lambda: strip([frame(), sky_day(), sky_night(0), sky_night(1), night_lights(0),
                                    night_lights(1)]),
    "clouds": lambda: strip([cloud(index) for index in range(len(CLOUDS))]),
    "skirting-shadow": skirting_shadow,
}
