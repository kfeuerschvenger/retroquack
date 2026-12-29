"""Draws the office: floor, walls, furniture and wall decoration, on the 32 px grid.

Furniture is seen from the front and slightly above, so each piece shows a lit top surface and a darker front.

The bottom row of every standing piece is the line where it touches the floor, which is what the game sorts by.
"""

from __future__ import annotations

from PIL import Image

from canvas import BLUE, GREEN, INK, METAL, ORANGE, PINK, PURPLE, RED, TEAL, WHITE, WOOD, YELLOW, Canvas


def floor(variant: int) -> Image.Image:
    """A tile of long wooden planks, 8 px each.

    Only one plank in four ends inside a tile, so boards span several tiles.
    """
    c = Canvas(32, 32)
    joint_plank, joint_x = [(0, 21), (2, 9), (3, 26), (1, 14)][variant]
    for plank in range(4):
        y = plank * 8
        c.rect(0, y, 32, 8, WOOD[4])
        c.rect(0, y + 7, 32, 1, WOOD[3])
    # One light streak and one dark one per tile. More than that reads as noise behind the characters.
    c.rect((variant * 9 + 3) % 20, (variant * 2 + 1) % 4 * 8 + 3, 7, 1, WOOD[5])
    c.rect((variant * 13 + 8) % 22, (variant + 2) % 4 * 8 + 5, 5, 1, WOOD[3])
    c.rect(joint_x, joint_plank * 8, 1, 7, WOOD[3])
    return c.image()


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


def window() -> Image.Image:
    """A wide window with a skyline and a rolled up blind, 96x60."""
    c = Canvas(96, 60)
    c.panel(1, 1, 94, 54, [METAL[3], METAL[4], METAL[5]])
    c.rect(5, 5, 86, 45, BLUE[3])
    c.rect(5, 26, 86, 24, BLUE[4])
    for x, y, w in ((12, 17, 14), (16, 15, 7), (58, 21, 18), (63, 19, 8)):
        c.rect(x, y, w, 2, WHITE)
    for x, height in ((5, 12), (14, 20), (24, 14), (33, 24), (43, 10), (52, 17), (61, 22), (71, 13), (80, 18)):
        c.rect(x, 50 - height, 9 if x < 80 else 11, height, BLUE[2] if height % 2 else TEAL[4])
        for wy in range(50 - height + 3, 48, 4):
            for wx in range(x + 2, x + 8, 3):
                c.px(wx, wy, YELLOW[4])
    for x in (33, 62):
        c.rect(x, 5, 3, 45, METAL[4])
        c.rect(x, 5, 1, 45, METAL[5])
    c.rect(5, 5, 86, 7, METAL[5])
    for y in (7, 9, 11):
        c.rect(5, y, 86, 1, METAL[3])
    c.rect(5, 49, 86, 1, METAL[2])
    c.panel(0, 54, 96, 5, [METAL[2], METAL[4], METAL[5]])
    c.outline()
    return c.image()


def board(opened: bool) -> Image.Image:
    """The retro board: four coloured regions with notes, in a wooden frame, 160x62.

    The open one has lost its notes, which are on screen.
    """
    c = Canvas(160, 62)
    c.panel(1, 1, 158, 56, [WOOD[1], WOOD[2], WOOD[4]])
    c.rect(4, 4, 152, 50, METAL[2])
    tones = ((GREEN[4], GREEN[2]), (RED[3], RED[1]), (YELLOW[4], YELLOW[1]), (BLUE[4], BLUE[1]))
    for index, (note, ink) in enumerate(tones):
        x = 5 + index * 38
        c.rect(x, 5, 36, 48, METAL[5])
        c.rect(x, 5, 36, 6, ink)
        c.rect(x + 4, 7, 20 + index % 3 * 3, 2, WHITE)
        for n in range(6 - index % 2):
            nx, ny = x + 3 + n % 3 * 11, 15 + n // 3 * 17 + (n * 7 + index * 3) % 4
            if opened and n % 2 == 0:
                # The pale mark of a note that is not there.
                c.rect(nx, ny, 9, 10, METAL[4])
                continue
            c.rect(nx + 1, ny + 1, 9, 10, METAL[3])
            c.rect(nx, ny, 9, 10, note)
            c.rect(nx + 1, ny + 3, 6, 1, ink)
            c.rect(nx + 1, ny + 5, 5 - n % 2 * 2, 1, ink)
    c.panel(20, 57, 120, 3, [METAL[1], METAL[2], METAL[4]])
    for x, colour in ((32, RED[2]), (42, BLUE[2]), (52, GREEN[2])):
        c.rect(x, 56, 7, 2, colour)
    c.outline()
    return c.image()


def desk() -> Image.Image:
    """A wide desk with a drawer unit, 112x58."""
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
    c.rect(1, 1, 110, 24, WOOD[4])
    c.rect(1, 1, 110, 1, WOOD[5])
    for x, y, w in ((8, 6, 26), (50, 10, 34), (20, 16, 40), (70, 20, 28), (6, 21, 18)):
        c.rect(x, y, w, 1, WOOD[3])
    c.rect(1, 25, 110, 5, WOOD[2])
    c.rect(1, 25, 110, 1, WOOD[3])
    c.rect(1, 29, 110, 1, WOOD[1])
    c.outline()
    return c.image()


def computer() -> Image.Image:
    """A monitor showing code, with its keyboard, 44x42."""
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
    for row, (indent, length, colour) in enumerate(code):
        c.rect(5 + indent, 5 + row * 3, length, 1, colour)
        if row in (1, 3):
            c.rect(7 + indent + length, 5 + row * 3, 5, 1, WHITE)
    c.px(41, 24, GREEN[4])
    c.panel(7, 35, 24, 6, [METAL[2], METAL[4], METAL[5]])
    for y in (36, 38):
        for x in range(9, 29, 2):
            c.px(x, y, METAL[2])
    c.ball(36, 38, 2.6, 3, [METAL[3], METAL[4], METAL[5]])
    c.outline()
    return c.image()


def mug() -> Image.Image:
    """A red coffee mug, 12x13."""
    c = Canvas(12, 13)
    c.rect(1, 3, 7, 8, RED[2])
    c.rect(1, 3, 2, 8, RED[3])
    c.rect(6, 3, 2, 8, RED[1])
    c.rect(2, 2, 5, 1, RED[3])
    c.rect(2, 3, 5, 1, WOOD[0])
    for x, y in ((8, 5), (9, 5), (9, 6), (9, 7), (8, 8)):
        c.px(x, y, RED[1])
    c.outline()
    return c.image()


def papers() -> Image.Image:
    """A folder with loose sheets, 22x16."""
    c = Canvas(22, 16)
    c.rect(2, 4, 16, 10, YELLOW[2])
    c.rect(2, 4, 6, 1, YELLOW[3])
    c.rect(5, 2, 14, 10, METAL[5])
    c.rect(5, 11, 14, 1, METAL[3])
    for y in (4, 6, 8):
        c.rect(7, y, 10 - y % 3, 1, METAL[2])
    c.outline()
    return c.image()


def chair_base(c: Canvas) -> None:
    """The wheels, the column and the seat of the office chair, whose top is 13 pixels over the floor."""
    c.rect(14, 22, 4, 5, METAL[2])
    c.rect(14, 22, 1, 5, METAL[4])
    c.rect(6, 26, 20, 2, METAL[1])
    c.rect(6, 26, 20, 1, METAL[3])
    for x, y in ((4, 27), (24, 27), (14, 28)):
        c.rect(x, y, 4, 3, METAL[0])
        c.px(x + 1, y + 1, METAL[3])
    c.panel(5, 18, 22, 4, [PURPLE[0], PURPLE[1], PURPLE[2]])


def chair_backrest(c: Canvas, top: int, height: int) -> None:
    """The padded back of the chair seen whole, with rounded corners and a seam across it."""
    c.panel(4, top, 24, height, [PURPLE[0], PURPLE[1], PURPLE[2]])
    for x, y in ((4, top), (27, top), (4, top + height - 1), (27, top + height - 1)):
        c.px(x, y, None)
    c.rect(8, top + height // 2, 16, 1, PURPLE[0])
    c.rect(8, top + height // 2 + 1, 16, 1, PURPLE[2])


def chair(facing: str) -> Image.Image:
    """The rolling chair as its rider faces one way, 32x32. Facing away, the backrest is a picture of its own."""
    c = Canvas(32, 32)
    if facing == "down":
        chair_backrest(c, 4, 13)
        c.rect(14, 17, 4, 1, METAL[1])
    elif facing in ("left", "right"):
        x = 23 if facing == "left" else 5
        c.panel(x, 4, 4, 13, [PURPLE[0], PURPLE[1], PURPLE[2]])
        c.rect(x + 1, 17, 2, 1, METAL[1])
    chair_base(c)
    c.outline()
    return c.image()


def chair_back() -> Image.Image:
    """The backrest alone, drawn over a rider who faces away. It leaves the shoulders and the head in view."""
    c = Canvas(32, 32)
    chair_backrest(c, 8, 10)
    c.rect(14, 18, 4, 1, METAL[1])
    c.outline()
    return c.image()


def daze() -> Image.Image:
    """Two small stars over the head of somebody who was bumped, 18x9, for when nothing may move."""
    c = Canvas(18, 9)
    for x, y in ((4, 4), (13, 3)):
        c.pattern(x - 2, y - 2, ["..a..", ".aba.", "abbba", ".aba.", "..a.."], {"a": YELLOW[2], "b": YELLOW[4]})
    c.outline()
    return c.image()


def paper_ball() -> Image.Image:
    """A crumpled ball of paper, 11x11."""
    c = Canvas(11, 11)
    c.ball(5, 5, 4, 4, [METAL[3], METAL[4], METAL[5], WHITE])
    for x, y in ((3, 4), (4, 5), (6, 3), (7, 6), (5, 7)):
        c.px(x, y, METAL[3])
    c.outline()
    return c.image()


def tomato() -> Image.Image:
    """A rubber tomato with its green stalk, 11x11."""
    c = Canvas(11, 11)
    c.ball(5, 6, 4, 3.5, RED)
    c.rect(3, 2, 5, 1, GREEN[2])
    c.rect(5, 1, 1, 2, GREEN[3])
    c.outline()
    return c.image()


def splat_tomato() -> Image.Image:
    """The red splat of a tomato on somebody, 22x18."""
    c = Canvas(22, 18)
    c.ball(10.5, 8, 7, 5.5, RED)
    for x, y, radius in ((3, 4, 2), (18, 5, 2), (5, 14, 1.5), (16, 13, 2), (11, 2, 1.5)):
        c.ball(x, y, radius, radius, RED)
    c.rect(10, 13, 2, 4, RED[2])
    for x, y in ((8, 7), (12, 9), (13, 6)):
        c.px(x, y, YELLOW[4])
    c.outline()
    return c.image()


def splat_paper() -> Image.Image:
    """The small puff of a paper ball on somebody, 18x14."""
    c = Canvas(18, 14)
    for x, y, radius in ((8, 7, 3.5), (4, 8, 2.5), (12, 6, 3), (9, 3.5, 2)):
        c.ball(x, y, radius, radius, [METAL[3], METAL[4], METAL[5], WHITE])
    for x, y in ((1, 3), (16, 2), (15, 11), (2, 12)):
        c.rect(x, y, 1, 1, WHITE)
    c.outline()
    return c.image()


def plant() -> Image.Image:
    """A tall potted plant, 44x66."""
    c = Canvas(44, 66)
    stems = (
        (21, 46, 10, 22),
        (21, 46, 33, 20),
        (21, 46, 21, 12),
        (21, 46, 6, 34),
        (21, 46, 37, 33),
        (21, 46, 14, 10),
        (21, 46, 30, 9),
    )
    for x0, y0, x1, y1 in stems:
        for step in range(40):
            t = step / 39
            c.px(round(x0 + (x1 - x0) * t * t), round(y0 + (y1 - y0) * t), GREEN[1])
    leaves = (
        (6, 33, 5, 4),
        (37, 32, 5.5, 4),
        (10, 21, 6.5, 5),
        (33, 19, 6.5, 5),
        (14, 10, 6, 5),
        (30, 8, 6, 5),
        (21, 27, 7, 6),
        (22, 15, 6.5, 7),
        (15, 36, 5.5, 4),
        (28, 36, 5.5, 4),
    )
    for x, y, rx, ry in leaves:
        c.ball(x, y, rx, ry, GREEN)
        for step in range(int(rx)):
            c.px(round(x - rx / 2 + step), round(y + 1 - step / 3), GREEN[1])
    c.rect(12, 46, 20, 18, WHITE)
    c.rect(26, 46, 6, 18, METAL[4])
    c.rect(30, 46, 2, 18, METAL[3])
    c.rect(13, 63, 18, 1, METAL[3])
    c.rect(10, 43, 24, 5, WHITE)
    c.rect(10, 47, 24, 1, METAL[3])
    c.rect(29, 43, 5, 5, METAL[4])
    c.rect(13, 43, 18, 2, WOOD[0])
    c.outline()
    return c.image()


def cabinet(opened: bool) -> Image.Image:
    """The filing cabinet, 46x84. The open one has its top drawer out, with folders inside."""
    c = Canvas(46, 84)
    c.rect(2, 8, 42, 74, METAL[3])
    c.rect(2, 8, 2, 74, METAL[4])
    c.rect(41, 8, 3, 74, METAL[1])
    c.rect(2, 1, 42, 8, METAL[5])
    c.rect(2, 8, 42, 1, METAL[2])
    c.rect(2, 80, 42, 2, METAL[0])
    for index in range(3):
        y = 12 + index * 23
        c.panel(5, y, 35, 20, [METAL[1], METAL[2], METAL[4]])
        c.rect(6, y + 1, 33, 18, METAL[3])
        c.rect(6, y + 17, 33, 2, METAL[2])
        c.rect(14, y + 4, 17, 5, WHITE)
        c.rect(16, y + 6, 11 - index * 2, 1, METAL[1])
        c.rect(16, y + 12, 13, 2, METAL[1])
        c.rect(16, y + 12, 13, 1, METAL[5])
    if opened:
        c.rect(5, 12, 35, 20, METAL[0])
        notes = ((YELLOW[2], YELLOW[3]), (RED[2], RED[3]), (BLUE[2], BLUE[3]), (GREEN[2], GREEN[3]))
        for n, (colour, light) in enumerate(notes):
            y = 11 + n * 4
            c.rect(7, y, 31, 16, colour)
            c.rect(7, y, 31, 1, light)
            c.rect(9 + n * 7, y - 2, 8, 3, colour)
            c.rect(9 + n * 7, y - 2, 8, 1, light)
        c.panel(3, 27, 39, 23, [METAL[1], METAL[3], METAL[5]])
        c.rect(4, 47, 37, 2, METAL[2])
        c.rect(13, 31, 19, 6, WHITE)
        c.rect(15, 33, 12, 1, METAL[1])
        c.rect(15, 41, 15, 2, METAL[1])
        c.rect(15, 41, 15, 1, METAL[5])
        c.rect(5, 50, 35, 3, METAL[0])
    c.outline()
    return c.image()


def rug() -> Image.Image:
    """A soft rug with a border, 160x96."""
    c = Canvas(160, 96)
    c.rect(1, 1, 158, 94, TEAL[2])
    for x, y in ((1, 1), (158, 1), (1, 94), (158, 94)):
        c.px(x, y, None)
    c.rect(5, 5, 150, 86, TEAL[4])
    c.rect(7, 7, 146, 82, TEAL[3])
    for y in range(12, 86, 12):
        for x in range(13 + (y // 12 % 2) * 8, 148, 16):
            c.pattern(x, y, [".a.", "aaa", ".a."], {"a": TEAL[4]})
    c.outline(TEAL[1])
    return c.image()


def clock() -> Image.Image:
    """A wall clock, 22x22."""
    c = Canvas(22, 22)
    c.ball(10.5, 10.5, 9.4, 9.4, [RED[1], RED[2], RED[3]])
    c.ball(10.5, 10.5, 7.2, 7.2, [WHITE])
    for x, y in ((10, 4), (10, 16), (4, 10), (16, 10)):
        c.px(x, y, METAL[1])
    c.rect(10, 6, 1, 5, INK)
    c.rect(11, 10, 4, 1, INK)
    c.outline()
    return c.image()


def poster() -> Image.Image:
    """A "wanted" poster with a duck on it, 30x40."""
    c = Canvas(30, 40)
    c.rect(1, 1, 28, 38, WOOD[5])
    c.rect(1, 38, 28, 1, WOOD[4])
    c.rect(28, 1, 1, 38, WOOD[4])
    c.rect(5, 4, 20, 3, RED[1])
    for x in (8, 12, 16, 20):
        c.px(x, 5, WOOD[5])
    c.rect(5, 9, 20, 18, WOOD[4])
    c.ball(14, 21, 7, 4.5, YELLOW[1:])
    c.ball(18, 14, 4, 4, YELLOW[1:])
    c.rect(21, 14, 4, 2, ORANGE[2])
    c.rect(16, 13, 6, 2, INK)
    c.px(19, 13, WHITE)
    for y, width in ((29, 18), (32, 14), (35, 10)):
        c.rect(15 - width // 2, y, width, 1, WOOD[1])
    c.outline()
    return c.image()


def bin_() -> Image.Image:
    """A wire bin with paper balls in and around it, 30x28."""
    c = Canvas(30, 28)
    c.ball(8, 7, 4, 4, [METAL[3], METAL[4], WHITE])
    c.ball(14, 5, 4, 4, [METAL[3], METAL[4], WHITE])
    c.rect(3, 9, 18, 17, METAL[1])
    c.rect(2, 8, 20, 2, METAL[3])
    for x in range(5, 21, 4):
        c.rect(x, 10, 1, 16, METAL[2])
    for y in (14, 19):
        c.rect(3, y, 18, 1, METAL[2])
    c.rect(19, 10, 2, 16, METAL[0])
    c.ball(26, 24, 2.6, 2.4, [METAL[3], METAL[4], WHITE])
    c.outline()
    return c.image()


def cooler() -> Image.Image:
    """A water cooler, 28x68."""
    c = Canvas(28, 68)
    c.ball(13.5, 9, 9, 8, BLUE[2:])
    c.rect(5, 9, 18, 14, BLUE[3])
    c.rect(5, 9, 3, 14, BLUE[4])
    c.rect(20, 9, 3, 14, BLUE[2])
    c.rect(10, 22, 8, 4, BLUE[2])
    for x, y in ((11, 12), (15, 16), (12, 18)):
        c.px(x, y, WHITE)
    c.panel(3, 25, 22, 41, [METAL[3], METAL[4], WHITE])
    c.rect(21, 26, 3, 39, METAL[3])
    c.rect(7, 31, 13, 11, METAL[1])
    c.rect(9, 31, 3, 3, BLUE[2])
    c.rect(15, 31, 3, 3, RED[2])
    c.rect(7, 41, 13, 1, METAL[0])
    c.outline()
    return c.image()


def sofa() -> Image.Image:
    """A two seat sofa seen from the front, 112x54."""
    c = Canvas(112, 54)
    ramp = [ORANGE[0], ORANGE[1], ORANGE[2]]
    for x in (10, 96):
        c.rect(x, 48, 5, 5, WOOD[1])
    c.panel(8, 1, 96, 28, ramp)
    c.rect(55, 2, 1, 26, ORANGE[0])
    c.rect(9, 2, 94, 2, YELLOW[2])
    c.panel(12, 26, 43, 12, ramp)
    c.panel(56, 26, 44, 12, ramp)
    c.rect(12, 38, 88, 11, ORANGE[1])
    c.rect(12, 38, 88, 1, ORANGE[0])
    c.rect(12, 47, 88, 2, ORANGE[0])
    for x in (1, 99):
        c.panel(x, 14, 12, 35, ramp)
        c.rect(x + 1, 15, 10, 4, YELLOW[2])
    c.panel(18, 12, 18, 16, [TEAL[2], TEAL[4], BLUE[3]])
    c.outline()
    return c.image()


def low_table() -> Image.Image:
    """A low table for the sofa, 74x32."""
    c = Canvas(74, 32)
    for x in (6, 64):
        c.rect(x, 18, 4, 13, METAL[1])
        c.rect(x, 18, 1, 13, METAL[3])
    c.rect(1, 1, 72, 15, WOOD[4])
    c.rect(1, 1, 72, 1, WOOD[5])
    c.rect(10, 6, 22, 1, WOOD[3])
    c.rect(38, 11, 26, 1, WOOD[3])
    c.rect(1, 16, 72, 4, WOOD[2])
    c.rect(1, 19, 72, 1, WOOD[1])
    c.outline()
    return c.image()


def bookshelf() -> Image.Image:
    """A bookshelf with books, folders and a rubber duck, 66x94."""
    c = Canvas(66, 94)
    c.rect(1, 1, 64, 92, WOOD[3])
    c.rect(1, 1, 64, 6, WOOD[4])
    c.rect(1, 1, 64, 1, WOOD[5])
    c.rect(63, 7, 2, 86, WOOD[2])
    colours = [RED[2], BLUE[2], YELLOW[2], GREEN[2], PURPLE[1], TEAL[4], WHITE, ORANGE[2], BLUE[1], PINK[0]]
    for shelf in range(3):
        y = 10 + shelf * 27
        c.rect(5, y, 56, 22, WOOD[0])
        c.rect(5, y, 56, 3, INK)
        x = 7
        index = shelf * 3
        while x < (44 if shelf == 1 else 56):
            width = 3 + (index * 5 + shelf) % 3
            height = 14 + (index * 7 + shelf * 2) % 5
            colour = colours[(index * 3 + shelf) % len(colours)]
            c.rect(x, y + 22 - height, width, height, colour)
            c.rect(x, y + 25 - height, width, 1, WHITE if colour != WHITE else METAL[3])
            x += width + 1
            index += 1
        c.rect(5, y + 22, 56, 2, WOOD[5])
        c.rect(5, y + 24, 56, 1, WOOD[2])
    c.ball(51, 54, 5, 3.6, YELLOW[1:])
    c.ball(53, 48, 3.2, 3.2, YELLOW[1:])
    c.rect(56, 48, 3, 2, ORANGE[2])
    c.px(54, 47, INK)
    c.rect(1, 89, 64, 4, WOOD[1])
    c.outline()
    return c.image()


def coffee_counter() -> Image.Image:
    """A counter with a coffee machine and a stack of cups, 98x78."""
    c = Canvas(98, 78)
    c.rect(1, 30, 96, 12, METAL[5])
    c.rect(1, 41, 96, 4, METAL[3])
    c.rect(3, 45, 92, 31, WOOD[4])
    c.rect(3, 45, 92, 2, WOOD[2])
    for x in (3, 34, 65):
        c.panel(x, 47, 30, 27, [WOOD[2], WOOD[3], WOOD[5]])
        c.rect(x + 2, 49, 26, 23, WOOD[4])
        c.rect(x + 11, 51, 8, 2, METAL[1])
    c.rect(3, 74, 92, 2, WOOD[1])
    c.panel(14, 2, 34, 34, [METAL[0], METAL[1], METAL[3]])
    c.rect(16, 4, 30, 8, RED[2])
    c.rect(16, 4, 30, 1, RED[3])
    for x, colour in ((19, GREEN[4]), (23, YELLOW[3]), (27, WHITE)):
        c.rect(x, 7, 2, 2, colour)
    c.rect(19, 15, 24, 16, METAL[0])
    for x in (24, 34):
        c.rect(x, 15, 4, 4, METAL[3])
    c.rect(22, 25, 8, 6, WHITE)
    c.rect(28, 25, 2, 6, METAL[4])
    c.rect(19, 31, 24, 2, METAL[3])
    for n in range(4):
        c.rect(58, 31 - n * 4, 10, 4, WHITE)
        c.rect(58, 34 - n * 4, 10, 1, METAL[3])
    c.rect(76, 22, 12, 14, GREEN[3])
    c.rect(76, 22, 12, 3, GREEN[4])
    c.rect(78, 28, 8, 3, WHITE)
    c.outline()
    return c.image()


def meeting_table() -> Image.Image:
    """A big table for meetings, 170x70."""
    c = Canvas(170, 70)
    for x in (14, 146):
        c.rect(x, 44, 10, 25, METAL[1])
        c.rect(x, 44, 2, 25, METAL[3])
    c.rect(24, 48, 122, 6, METAL[0])
    c.rect(1, 1, 168, 40, METAL[5])
    for x, y in ((1, 1), (168, 1)):
        c.px(x, y, None)
    for x, y, w in ((12, 9, 40), (90, 14, 52), (40, 27, 60), (118, 33, 34)):
        c.rect(x, y, w, 1, METAL[4])
    c.rect(1, 41, 168, 5, METAL[3])
    c.rect(1, 45, 168, 1, METAL[2])
    c.rect(1, 40, 168, 1, METAL[4])
    c.outline()
    return c.image()


def arrow() -> Image.Image:
    """The arrow that points at something worth trying, 19x18."""
    c = Canvas(19, 18)
    c.rect(6, 1, 7, 8, YELLOW[3])
    c.rect(6, 1, 2, 8, YELLOW[4])
    for row in range(8):
        c.rect(2 + row, 8 + row, 15 - row * 2, 1, YELLOW[3] if row < 5 else YELLOW[2])
    c.rect(2, 8, 4, 1, YELLOW[4])
    c.outline()
    return c.image()


def wardrobe(opened: bool) -> Image.Image:
    """The wardrobe, 48x94. The open one shows clothes on their hangers."""
    c = Canvas(48, 94)
    c.rect(3, 6, 42, 82, PURPLE[0])
    c.rect(1, 2, 46, 5, PURPLE[1])
    c.rect(1, 2, 46, 1, PURPLE[2])
    c.rect(3, 86, 42, 3, PURPLE[0])
    for x in (5, 37):
        c.rect(x, 89, 6, 3, WOOD[0])
    if opened:
        c.rect(5, 9, 38, 76, INK)
        c.rect(5, 14, 38, 2, METAL[3])
        bars = ((TEAL[2:5], 36), (ORANGE, 44), (METAL[1:4], 40), (RED[1:4], 34), (YELLOW[1:4], 42))
        for n, (ramp, length) in enumerate(bars):
            x = 7 + n * 7
            c.rect(x + 2, 12, 2, 5, METAL[4])
            c.rect(x, 18, 6, length, ramp[1])
            c.rect(x + 1, 17, 4, 1, ramp[2])
            c.rect(x, 18, 1, length, ramp[2])
            c.rect(x + 5, 19, 1, length - 1, ramp[0])
        for x, ramp in ((8, RED), (26, BLUE)):
            c.rect(x, 77, 6, 5, ramp[2])
            c.rect(x + 7, 77, 6, 5, ramp[2])
            c.rect(x, 81, 13, 1, WHITE)
    else:
        for x in (5, 24):
            c.panel(x, 9, 19, 76, [PURPLE[0], PURPLE[1], PURPLE[2]])
            c.panel(x + 3, 13, 13, 30, [PURPLE[2], PURPLE[1], PURPLE[0]])
            c.panel(x + 3, 48, 13, 32, [PURPLE[2], PURPLE[1], PURPLE[0]])
        c.rect(21, 42, 2, 8, YELLOW[3])
        c.rect(25, 42, 2, 8, YELLOW[3])
        c.pattern(30, 20, ["..y..", "yyyyy", ".yyy.", ".y.y."], {"y": YELLOW[3]})
    c.outline()
    return c.image()


def news_board(opened: bool) -> Image.Image:
    """The news notebook, 60x26, lying open on the meeting table. The open one has the corner of a page turning."""
    c = Canvas(60, 26)
    c.rect(2, 23, 58, 3, METAL[3])
    c.rect(0, 1, 58, 23, RED[2])
    c.rect(0, 1, 58, 1, RED[3])
    c.rect(0, 22, 58, 2, RED[1])
    c.rect(2, 3, 27, 18, WHITE)
    c.rect(29, 3, 27, 18, WHITE)
    c.rect(2, 21, 54, 1, METAL[4])
    c.rect(26, 3, 3, 18, METAL[4])
    c.rect(29, 3, 2, 18, METAL[3])
    c.rect(5, 5, 10, 2, RED[2])
    for n in range(4):
        c.rect(5, 9 + n * 3, 20 - n % 2 * 5, 1, METAL[2])
    c.rect(34, 5, 14, 1, METAL[1])
    for n in range(3):
        c.rect(34, 8 + n * 3, 18 - n % 3 * 4, 1, METAL[2])
    if opened:
        c.rect(46, 3, 10, 7, METAL[4])
        c.rect(46, 3, 10, 1, METAL[5])
        c.rect(46, 9, 10, 1, METAL[3])
        c.rect(34, 17, 10, 1, METAL[2])
    else:
        c.rect(44, 14, 10, 6, YELLOW[3])
        c.rect(44, 14, 10, 1, YELLOW[4])
        c.rect(46, 17, 6, 1, YELLOW[1])
    c.rect(29, 17, 3, 8, YELLOW[3])
    c.rect(29, 17, 1, 8, YELLOW[4])
    c.outline()
    return c.image()


def feedback_box(opened: bool) -> Image.Image:
    """The suggestion box, 28x44: a blue box with a slot and a heart label, on a wooden post.

    The open one has a folded note going into the slot.
    """
    c = Canvas(28, 44)
    c.rect(5, 40, 18, 3, WOOD[0])
    c.rect(6, 39, 16, 1, WOOD[1])
    c.rect(11, 25, 6, 15, WOOD[2])
    c.rect(11, 25, 1, 15, WOOD[3])
    c.rect(16, 25, 1, 15, WOOD[1])
    c.rect(10, 23, 8, 2, WOOD[0])
    c.panel(2, 6, 24, 18, [BLUE[1], BLUE[2], BLUE[3]])
    c.rect(1, 3, 26, 4, BLUE[3])
    c.rect(1, 3, 26, 1, BLUE[4])
    c.rect(1, 6, 26, 1, BLUE[1])
    c.rect(7, 10, 14, 2, INK)
    c.rect(7, 12, 14, 1, BLUE[0])
    c.rect(9, 15, 10, 6, WHITE)
    c.rect(9, 20, 10, 1, METAL[3])
    c.pattern(11, 16, [".r.r.", "rrrrr", ".rrr.", "..r.."], {"r": RED[2]})
    if opened:
        c.rect(10, 4, 8, 8, WHITE)
        c.rect(10, 4, 8, 1, METAL[5])
        c.rect(17, 5, 1, 7, METAL[3])
        c.rect(12, 6, 4, 1, METAL[2])
        c.rect(12, 8, 3, 1, METAL[2])
    c.outline()
    return c.image()


BANG = "...oo..."
HOOK = "...bb..."
EMOTES = {
    "heart": [".rr..rr.", "rwrrrrrr", "rrrrrrrr", "rrrrrrrr", ".rrrrrr.", "..rrrr..", "...rr..."],
    "laugh": ["..yyyy..", ".yyyyyy.", "ykyyykyy", "kykykyky", "yyyyyyyy", "ykkkkkky", ".ykrrky.", "..yyyy.."],
    "surprise": [BANG, BANG, BANG, BANG, BANG, "........", BANG, BANG],
    "question": ["..bbbb..", ".bb..bb.", ".....bb.", "....bb..", "...bb...", "........", HOOK, HOOK],
    "idea": ["..yyyy..", ".ywyyyy.", ".yyyyyy.", ".yyyyyy.", "..yyyy..", "..mmmm..", "..mmmm..", "...mm..."],
    "wave": [".s.s.s..", ".s.s.s..", ".s.s.s.s", ".sssss.s", ".sssssss", ".ssssss.", "..ssss..", "..ssss.."],
}


def gong(swing: int) -> Image.Image:
    """The gong, 36x52: a brass disc that hangs in a wooden frame, with its mallet.

    A swing of 1 or -1 is a picture of a strike, with the disc pushed to one side and ripples around it.
    """
    c = Canvas(36, 52)
    c.rect(2, 48, 9, 3, WOOD[0])
    c.rect(25, 48, 9, 3, WOOD[0])
    for x in (4, 29):
        c.panel(x, 4, 4, 45, [WOOD[0], WOOD[1], WOOD[3]])
    c.panel(1, 2, 34, 5, [WOOD[0], WOOD[2], WOOD[4]])
    centre = 17.5 + swing * 2
    for x in (int(centre) - 5, int(centre) + 5):
        c.rect(x, 7, 1, 9, METAL[1])
    c.ball(centre, 25, 10, 10, [YELLOW[0], YELLOW[1], YELLOW[2], YELLOW[3]])
    c.ball(centre, 25, 4, 4, [YELLOW[1], YELLOW[2], YELLOW[3], YELLOW[4]])
    if swing:
        for x, y in ((10, 17), (9, 19), (9, 31), (10, 33), (25, 17), (26, 19), (26, 31), (25, 33)):
            c.px(x, y, WHITE)
    # The mallet leans on the right post, and touches the disc while it is struck.
    head_x, head_y = (25, 27) if swing else (26, 37)
    c.rect(head_x + 2, head_y + 3, 2, 8, WOOD[3])
    c.ball(head_x + 2, head_y + 2, 3, 3, [RED[0], RED[1], RED[2]])
    c.outline()
    return c.image()


# The capitals of the sign by the red button, 3 pixels wide and 5 high, except the N, which needs 4.
LETTERS = {
    "A": [".x.", "x.x", "xxx", "x.x", "x.x"],
    "E": ["xxx", "x..", "xx.", "x..", "xxx"],
    "I": ["xxx", ".x.", ".x.", ".x.", "xxx"],
    "N": ["x..x", "xx.x", "x.xx", "x..x", "x..x"],
    "O": [".x.", "x.x", "x.x", "x.x", ".x."],
    "P": ["xx.", "x.x", "xx.", "x..", "x.."],
    "R": ["xx.", "x.x", "xx.", "x.x", "x.x"],
    "S": [".xx", "x..", ".x.", "..x", "xx."],
}


def word(c: Canvas, text: str, top: int, colour: str) -> None:
    """Writes a word centred across the canvas."""
    width = sum(len(LETTERS[letter][0]) + 1 for letter in text) - 1
    x = (c.width - width) // 2
    for letter in text:
        c.pattern(x, top, LETTERS[letter], {"x": colour})
        x += len(LETTERS[letter][0]) + 1


def red_button() -> Image.Image:
    """The big red button, 43x46: a red dome on a metal post, with the "NO PRESIONAR" sign on a plate in front."""
    c = Canvas(43, 46)
    c.rect(11, 42, 21, 3, METAL[0])
    c.rect(12, 41, 19, 1, METAL[2])
    c.rect(18, 13, 7, 28, METAL[2])
    c.rect(18, 13, 1, 28, METAL[4])
    c.rect(24, 13, 1, 28, METAL[1])
    c.rect(13, 11, 17, 4, METAL[1])
    c.ball(21, 8, 8.5, 6.5, [RED[0], RED[1], RED[2], RED[3]])
    c.rect(14, 11, 15, 1, RED[1])
    c.rect(17, 4, 3, 2, WHITE)
    c.panel(1, 19, 41, 17, [YELLOW[1], YELLOW[2], YELLOW[3]])
    c.rect(3, 21, 37, 13, WHITE)
    word(c, "NO", 22, RED[1])
    word(c, "PRESIONAR", 28, INK)
    c.outline()
    return c.image()


def duck_crate() -> Image.Image:
    """The crate that ducks come out of, 40x40: slats of wood with a duck that peeks over the rim."""
    c = Canvas(40, 40)
    c.ball(20, 11, 6, 6, YELLOW[1:])
    for x in (17, 22):
        c.rect(x, 8, 2, 3, INK)
        c.px(x, 8, WHITE)
    c.rect(18, 12, 5, 2, ORANGE[2])
    c.rect(18, 14, 5, 1, ORANGE[1])
    c.rect(3, 15, 34, 3, WOOD[0])
    c.panel(2, 18, 36, 21, [WOOD[0], WOOD[2], WOOD[3]])
    for y in (25, 32):
        c.rect(3, y, 34, 1, WOOD[0])
        c.rect(3, y + 1, 34, 1, WOOD[4])
    for x in (4, 32):
        c.panel(x, 16, 4, 23, [WOOD[0], WOOD[1], WOOD[3]])
    # A small duck stencilled on the front says what is inside.
    c.ball(20, 30, 5, 3, YELLOW[1:4])
    c.ball(23, 26, 2.5, 2.5, YELLOW[1:4])
    c.rect(25, 26, 2, 1, ORANGE[2])
    c.outline()
    return c.image()


def beacon(turn: int) -> Image.Image:
    """The emergency beacon that comes down from the ceiling, 28x22. The two turns show its reflector on either side."""
    c = Canvas(28, 22)
    c.ball(13.5, 11, 10, 9, [RED[0], RED[1], RED[2], RED[3]])
    c.rect(2, 1, 24, 6, None)
    c.panel(4, 1, 20, 7, [METAL[0], METAL[1], METAL[3]])
    c.panel(2, 16, 24, 5, [METAL[1], METAL[2], METAL[4]])
    x = 7 if turn == 0 else 17
    c.rect(x, 9, 4, 6, YELLOW[4])
    c.rect(x + 1, 10, 2, 3, WHITE)
    c.outline()
    return c.image()


def helmet(facing: str) -> Image.Image:
    """The hard hat with a headlamp that people wear in a blackout, 28x15, as it looks on a head that faces one way.

    Facing away, the lamp is on the far side and is not seen.
    """
    c = Canvas(28, 15)
    c.ball(13.5, 10, 11.5, 9.5, [YELLOW[0], YELLOW[1], YELLOW[2], YELLOW[3]])
    c.rect(0, 11, 28, 4, None)
    c.rect(12, 1, 4, 9, YELLOW[3])
    c.rect(2, 10, 24, 2, YELLOW[1])
    if facing == "up":
        c.rect(3, 9, 22, 1, METAL[1])
    elif facing == "down":
        c.rect(1, 11, 26, 2, YELLOW[2])
        c.panel(10, 6, 8, 7, [METAL[0], METAL[2], METAL[4]])
        c.rect(12, 8, 4, 3, BLUE[4])
        c.rect(13, 9, 2, 1, WHITE)
    else:
        c.rect(0, 11, 24, 2, YELLOW[2])
        c.panel(1, 6, 5, 7, [METAL[0], METAL[2], METAL[4]])
        c.rect(1, 8, 2, 3, BLUE[4])
        c.px(1, 9, WHITE)
    c.outline()
    image = c.image()
    return image.transpose(Image.Transpose.FLIP_LEFT_RIGHT) if facing == "right" else image


def mirror_ball(turn: int) -> Image.Image:
    """The mirror ball, 28x48, on its cord. The two turns differ in which of its tiles shine."""
    c = Canvas(28, 48)
    c.rect(13, 1, 2, 22, METAL[1])
    c.ball(13.5, 34, 12, 12, [METAL[1], METAL[2], METAL[3], METAL[4]])
    for y in range(24, 46, 4):
        for x in range(3, 26, 4):
            if (x - 13.5) ** 2 + (y - 34) ** 2 > 90:
                continue
            shine = (x // 4 + y // 4 + turn) % 3 == 0
            c.rect(x, y, 2, 2, WHITE if shine else BLUE[2])
    c.outline()
    return c.image()


def emote(name: str) -> Image.Image:
    """A speech bubble with a small icon, 20x21."""
    c = Canvas(20, 21)
    c.rect(2, 1, 16, 14, WHITE)
    c.rect(1, 2, 18, 12, WHITE)
    c.rect(8, 15, 4, 2, WHITE)
    c.rect(9, 17, 2, 2, WHITE)
    colours = {
        "r": RED[2],
        "w": WHITE,
        "y": YELLOW[2],
        "k": INK,
        "o": ORANGE[1],
        "b": BLUE[1],
        "m": METAL[2],
        "s": WOOD[3],
    }
    c.pattern(6, 4, EMOTES[name], colours)
    c.outline()
    return c.image()


SPRITES = {
    "floor-1": lambda: floor(0),
    "floor-2": lambda: floor(1),
    "floor-3": lambda: floor(2),
    "floor-4": lambda: floor(3),
    "wall": wall,
    "window": window,
    "board-closed": lambda: board(False),
    "board-open": lambda: board(True),
    "desk": desk,
    "computer": computer,
    "mug": mug,
    "papers": papers,
    **{f"chair-{facing}": lambda facing=facing: chair(facing) for facing in ("down", "up", "left", "right")},
    "chair-back": chair_back,
    "daze": daze,
    "paper-ball": paper_ball,
    "tomato": tomato,
    "splat-tomato": splat_tomato,
    "splat-paper": splat_paper,
    "plant": plant,
    "cabinet-closed": lambda: cabinet(False),
    "cabinet-open": lambda: cabinet(True),
    "rug": rug,
    "clock": clock,
    "poster": poster,
    "bin": bin_,
    "cooler": cooler,
    "sofa": sofa,
    "low-table": low_table,
    "bookshelf": bookshelf,
    "coffee-counter": coffee_counter,
    "meeting-table": meeting_table,
    "arrow": arrow,
    "wardrobe-closed": lambda: wardrobe(False),
    "wardrobe-open": lambda: wardrobe(True),
    "news-closed": lambda: news_board(False),
    "news-open": lambda: news_board(True),
    "feedback-closed": lambda: feedback_box(False),
    "feedback-open": lambda: feedback_box(True),
    "gong-closed": lambda: gong(0),
    "gong-strike-1": lambda: gong(1),
    "gong-strike-2": lambda: gong(-1),
    "red-button": red_button,
    "duck-crate": duck_crate,
    "beacon-1": lambda: beacon(0),
    "beacon-2": lambda: beacon(1),
    **{f"helmet-{facing}": lambda facing=facing: helmet(facing) for facing in ("down", "up", "left", "right")},
    "mirror-ball-1": lambda: mirror_ball(0),
    "mirror-ball-2": lambda: mirror_ball(1),
    **{f"emote-{name}": lambda name=name: emote(name) for name in EMOTES},
}
