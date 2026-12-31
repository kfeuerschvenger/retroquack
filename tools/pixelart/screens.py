"""Draws what the monitor and the laptop show. Every frame has exactly the size of the glass of its computer.

Each sheet has a row for each program, whose order and number of steps the client names by number.
"""

from __future__ import annotations

from dataclasses import dataclass

from PIL import Image

from canvas import BLUE, GREEN, INK, METAL, ORANGE, PINK, PURPLE, TEAL, WHITE, YELLOW, Canvas, grid


@dataclass(frozen=True)
class Screen:
    """The glass of a computer: its size, where it lies in the 44x42 picture, and what it lists today."""

    width: int
    height: int
    left: int
    top: int
    # Indent, length and colour of each line of code. The first ones are those of the picture in use.
    code: tuple[tuple[int, int, str], ...]
    # The pale marks of the picture in use, as line and column.
    marks: tuple[tuple[int, int], ...]
    visible: int


MONITOR = Screen(38, 20, 3, 3, (
    (0, 9, PURPLE[2]), (3, 14, BLUE[3]), (3, 8, GREEN[4]), (6, 17, YELLOW[3]), (6, 10, BLUE[3]), (3, 5, PINK[1]),
    (0, 3, PURPLE[2]), (0, 0, BLUE[3]), (0, 12, PURPLE[2]), (3, 7, BLUE[3]), (3, 19, GREEN[4]), (0, 3, PURPLE[2]),
), ((1, 21), (3, 27)), 6)
LAPTOP = Screen(22, 15, 11, 13, (
    (0, 8, GREEN[4]), (3, 12, BLUE[3]), (3, 7, YELLOW[3]), (0, 5, PINK[1]),
    (0, 0, BLUE[3]), (0, 10, PURPLE[2]), (3, 9, BLUE[3]), (0, 3, PURPLE[2]),
), (), 4)


def blank(screen: Screen, colour: str) -> Canvas:
    """A screen of one colour."""
    c = Canvas(screen.width, screen.height)
    c.rect(0, 0, screen.width, screen.height, colour)
    return c


def code(screen: Screen, step: int) -> Canvas:
    """Code that scrolls up by one line. Step 0 is what the computer shows today."""
    c = blank(screen, BLUE[0])
    for row in range(screen.visible):
        line = (row + step) % len(screen.code)
        indent, length, colour = screen.code[line]
        c.rect(2 + indent, 2 + row * 3, length, 1, colour)
        for marked, column in screen.marks:
            if marked == line:
                c.rect(column, 2 + row * 3, 5, 1, WHITE)
    return c


TICK = """
...g
..gg
g.g.
gg..
g...
"""


def tests(screen: Screen, step: int) -> Canvas:
    """A run of tests: one passes on each step, and the bar at the foot fills. The last step holds, all green."""
    c = blank(screen, BLUE[0])
    total = (screen.height - 4) // 3
    for row in range(total):
        y = 1 + row * 3
        colour = METAL[1]
        if row < step:
            colour = GREEN[3]
        elif row == step:
            colour = YELLOW[3]
        c.rect(2, y, 2, 2, colour)
        c.rect(6, y, (screen.width - 12) - (row * 5) % 9, 1, METAL[3] if row <= step else METAL[1])
    bar = screen.width - 4
    c.rect(2, screen.height - 3, bar, 2, METAL[0])
    c.rect(2, screen.height - 3, bar * min(step, total) // total, 2, GREEN[3])
    if step >= total:
        c.pattern(screen.width - 6, 2, TICK.split(), {"g": GREEN[4]})
    return c


def chart(screen: Screen, step: int) -> Canvas:
    """A chart of bars that grows one bar at a time, and then a line of dots over their tops."""
    c = blank(screen, BLUE[0])
    base = screen.height - 3
    c.rect(2, 2, 1, base - 1, METAL[2])
    c.rect(2, base, screen.width - 4, 1, METAL[2])
    count = 6 if screen.width > 30 else 4
    for bar in range(count):
        if bar > step:
            break
        height = 3 + bar * (base - 6) // count + (0, 1, -1, 2, 0, 2)[bar]
        x = 5 + bar * (screen.width - 8) // count
        c.rect(x, base - height, 3, height, BLUE[2] if bar % 2 else TEAL[3])
        c.rect(x, base - height, 3, 1, BLUE[3])
        if step >= count:
            c.rect(x + 1, base - height - 2, 1, 1, YELLOW[3])
    return c


def spreadsheet(screen: Screen, step: int) -> Canvas:
    """A spreadsheet that gets a cell filled in on each step, under the box of the cursor."""
    c = blank(screen, METAL[4])
    c.rect(0, 0, screen.width, 3, GREEN[2])
    c.rect(0, 3, 5, screen.height - 3, METAL[3])
    for y in range(6, screen.height, 4):
        c.rect(0, y, screen.width, 1, METAL[3])
    for x in range(5, screen.width, 8):
        c.rect(x, 3, 1, screen.height - 3, METAL[3])
    columns, rows = (screen.width - 5) // 8, (screen.height - 3) // 4
    for cell in range(columns * rows):
        column, row = cell % columns, cell // columns
        x, y = 7 + column * 8, 4 + row * 4
        if cell < columns + step:
            c.rect(x, y, 2 + (cell * 3) % 4, 1, METAL[0] if column == 0 else METAL[1])
        if cell == columns + step:
            for left, top, width, height in ((x - 2, y - 2, 9, 1), (x - 2, y + 2, 9, 1), (x - 2, y - 2, 1, 5),
                                             (x + 6, y - 2, 1, 5)):
                c.rect(left, top, width, height, BLUE[2])
    return c


LOGO = """
....yyy..
....ykyoo
....yyy..
y..yyyy..
yyyyyyyy.
yyywwyyy.
.yyyyyy..
..yyyy...
"""
LOGO_COLOURS = {"y": YELLOW[3], "k": INK, "o": ORANGE[2], "w": YELLOW[1]}


def triangle(step: int, reach: int, speed: int) -> int:
    """A position that goes from 0 to `reach` and back at a whole number of pixels for each step."""
    at = step * speed % (2 * reach)
    return at if at <= reach else 2 * reach - at


def logo(screen: Screen, step: int) -> Canvas:
    """A duck that bounces from wall to wall, as the logo of an idle screen does."""
    c = blank(screen, INK)
    if screen.width > 30:
        x, y = 2 + triangle(step + 3, 24, 2), triangle(step, 12, 2)
    else:
        x, y = triangle(step + 2, 12, 2), 1 + triangle(step, 6, 1)
    c.pattern(x, y, LOGO.split(), LOGO_COLOURS)
    return c


def crashed(screen: Screen, step: int) -> Canvas:
    """A blue screen with the duck of the logo on its back, legs in the air, and dots that count while it restarts."""
    c = blank(screen, BLUE[1])
    left = screen.width // 2 - 5
    top = 3 if screen.height > 16 else 2
    c.pattern(left, top, LOGO.split()[::-1], LOGO_COLOURS)
    for leg in (left + 2, left + 5):
        c.rect(leg, top - 1, 1, 1, ORANGE[2])
        c.rect(leg - 1, top - 2, 3, 1, ORANGE[2])
    if screen.height > 16:
        c.rect(6, 12, screen.width - 12, 1, BLUE[4])
        c.rect(10, 14, screen.width - 20, 1, BLUE[3])
    for dot in range(4):
        c.rect(screen.width // 2 - 7 + dot * 4, screen.height - 3, 2, 2, WHITE if dot <= step else BLUE[2])
    return c


# Program, how to draw a step of it, and its steps on the monitor and on the laptop. The row of a sheet is its
# place here.
PROGRAMS = (
    ("code", code, 12, 8),
    ("tests", tests, 6, 5),
    ("chart", chart, 7, 5),
    ("spreadsheet", spreadsheet, 5, 5),
    ("duck logo", logo, 24, 12),
    ("blue screen", crashed, 4, 4),
)


def frames(screen: Screen, program: int) -> list[Image.Image]:
    """Every step of one program on one screen."""
    _, draw, on_monitor, on_laptop = PROGRAMS[program]
    steps = on_monitor if screen is MONITOR else on_laptop
    return [draw(screen, step).image() for step in range(steps)]


def sheet(screen: Screen) -> Image.Image:
    """One row for each program, padded to the longest."""
    return grid([frames(screen, program) for program in range(len(PROGRAMS))])


SHEETS = {"screens-monitor": lambda: sheet(MONITOR), "screens-laptop": lambda: sheet(LAPTOP)}
