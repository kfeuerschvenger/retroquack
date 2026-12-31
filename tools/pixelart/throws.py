"""Thrown things and what they leave: the turning projectiles, the pop, the floor marks, the bits and the shadow.

Marks lie flat on the floor. They have no ink outline and no bright crown, so that they never read as an object to use.
"""

from __future__ import annotations

from PIL import Image

from canvas import BLUE, GREEN, METAL, RED, WHITE, WOOD, YELLOW, Canvas, strip

# Tomato: juice is the light red, pulp the mid red. The dark reds are left out, or a mark would read as a wound.
TOMATO_MARK = {"j": RED[3], "p": RED[2], "s": YELLOW[4], "g": GREEN[2], "l": GREEN[3]}
# Paper: the sheet, three greys for folds and writing, the ruled lines and margin of a notebook, and one row of floor
# shade under it in place of an outline. The sheet lies a shade under one in the air, with only its folds lit, or white
# paper would be the brightest thing on the floor and pull the eye more than anything that can be used.
PAPER_MARK = {
    "w": METAL[4], "p": METAL[5], "c": METAL[3], "d": METAL[2], "b": BLUE[2], "m": RED[2], "_": WOOD[2],
}
# A flake is in the air and gone in a moment, so it keeps the white of the ball that it comes from.
PAPER_BIT = {"w": WHITE, "p": METAL[5], "c": METAL[4]}

TOMATO_MARKS = (
    # A round puddle of thick lobes, with the stalk that stayed on it and two drops at one side.
    [
        "           jjjj           ",
        "    jj   jjjjjjjj    j    ",
        "   jjjj jjjjpppjjjj       ",
        "    jjjjjppppppppjjjj     ",
        "  jjjjpppppgglgppppjjj  jj",
        " jjjppspppppgpppsppjjj  jj",
        " jjjppppppppppppppjjj     ",
        "  jjjjppppspppppjjjj      ",
        "    jjjjjjppppjjjjjj      ",
        "   jj  jjjjjjj    jjj     ",
        "  j      jjj        j     ",
    ],
    # An uneven splash that leans one way. Nothing sticks out in pairs, or it would read as a creature.
    [
        "    jjj                   ",
        "   jjjjjj     jjj         ",
        "   jjpppjjj  jjjjj        ",
        "    jpppppjjjjpjj    jj   ",
        "  jjjppsppppppppjjj  jj   ",
        " jjppppppppppsppppjj      ",
        "jjjpppppppppppppppjjjj    ",
        " jjjjppspppppppjjjjjjjj  j",
        "   jjjjjpppjjjj     jjj   ",
        "      jjjjjj   j          ",
        "  jj    jj        j       ",
    ],
    # One splash that burst upwards and to the right, with round blobs at the ends of its throws.
    [
        "                 jj       ",
        "    jj    jjj   jjjj      ",
        "   jjjj  jjjjj jjjj       ",
        "    jjjjjjpppjjjjj        ",
        "     jjppppppspjjj        ",
        "   jjjppspppppppjjjjj     ",
        "  jjpppppppppppppjjjjj    ",
        "  jjjpppppsppppjjj  jj  jj",
        "   jjjjppppppjjjj       jj",
        "     jjjjjjjjjjj          ",
        " jj   jjj    jj    j      ",
        " j                        ",
    ],
)

PAPER_MARKS = (
    # A written note that opened again: its lines, the fold down the middle and a turned corner.
    [
        "     wwwwwwwwpwwwwwwwwww    ",
        "     wwdddddwwpwddddwwwwcc  ",
        "    wwwwwwwwwppwwwwwwwwwc   ",
        "    wwddddddwpwwdddddwpp    ",
        "   wwwwwwwwwpppwwwwwwppp    ",
        "   wwdddwwwpwwwwdddwwpp     ",
        "  wwwwwwwwppwwwwwwwwppp     ",
        "  wwwwwwcppwwwwwwcccpp      ",
        "  ____ccc____      __       ",
    ],
    # A ball that fell flat: sharp corners, and facets of different shades that meet in straight folds.
    [
        "          ww                ",
        "   ww    wwwwp      cc      ",
        "   wwwwwwwwwppppccccc       ",
        "    cwwwwwwdppppppcc        ",
        "    ccccwwwdpppppwwww       ",
        "  wwwwwccccdppwwwwwwwwp     ",
        " wwwwwwwwwwdddcccccpppp     ",
        "   pppwwwwdcwwwccccc        ",
        "      ppppdcwwwwwpp         ",
        "      ___ccccc__wpp         ",
        "          ___     _         ",
    ],
    # A crumpled ball opened out again: a ragged page with its ruled lines broken by the creases across it.
    [
        "        ww         cc     ",
        "   cc  wwwwpw    wwww     ",
        "   wwwwwbbbcpbbbbbwwpp    ",
        "    wmwwwwwwcpwwwwcwwpp   ",
        "  wwwmbbbbbbbcpbbcbbwwpcc ",
        "   cwmwwwwwwwwcpcwwwwwpp  ",
        "    wmbbbbbbbbcdbbbbwpp   ",
        "  wwwmwwwwwwcpwcpwwwwwpp  ",
        " ppppbbbbbcpwwwwcpbbcccc  ",
        "  __ wwwcppp___ wcpp___   ",
        "      _pp_       __       ",
    ],
)

MARKS = {"tomato": (TOMATO_MARKS, TOMATO_MARK), "paper": (PAPER_MARKS, PAPER_MARK)}
# Every frame size is even, so that a picture centred on a whole pixel is drawn on whole pixels.
MARK_SIZE = (32, 18)


def drawn(rows: list[str], colours: dict[str, str], size: tuple[int, int], ink: bool = False) -> Image.Image:
    """A frame with a drawing in its middle, optionally wrapped in the ink outline."""
    c = Canvas(*size)
    width = max(map(len, rows))
    left, top = (size[0] - width) // 2, (size[1] - len(rows)) // 2
    c.pattern(left, top, [row.replace(" ", ".") for row in rows], colours)
    if ink:
        c.outline()
    return c.image()


def mark(kind: str, variant: int) -> Image.Image:
    """One mark on the floor, 32x18. The game may flip it."""
    variants, colours = MARKS[kind]
    return drawn(variants[variant], colours, MARK_SIZE)


# The turning projectiles, drawn frame by frame: the light stays upper left while the creases or the stalk go round.
BALL_SIZE = (16, 16)
PAPER_BALL = {"w": WHITE, "p": METAL[5], "c": METAL[3], "d": METAL[2]}
# A lumpy ball that is longer one way than the other, a quarter turn in each frame: its long side lies flat, falls,
# stands and rises, and its shaded face goes round with it, from the right to under, to the left and on top.
PAPER_FRAMES = (
    [
        "    ww  ww    ",
        "  wwwwcwwpcc  ",
        " wwwwwwcpcccc ",
        "wwcccwwwpccddd",
        " wwwwcwwpccdd ",
        "ppwwwwcpccd   ",
        "   pp pppd    ",
    ],
    [
        " wwww        ",
        " wwcwwp      ",
        "  wwcwwwpp   ",
        " wwwwcwwwwp  ",
        "  pwwwccwwwpp",
        "  ccppwwwcpp ",
        "   ddccpppcpc",
        "    dddccccd ",
        "       ddd   ",
    ],
    [
        "     www  ",
        "    wwwwcw",
        "  ddcwwcw ",
        " dddcpcwww",
        "dddccpwwww",
        " ddccpcwww",
        "  dccpwcww",
        " ddcpwwwcp",
        "   cpwwpp ",
        "    pppp  ",
        "    pp    ",
    ],
    [
        "        dddd ",
        "     ddddccdd",
        "   ddcccccdd ",
        "    cppcccpp ",
        "  pppwcwpppp ",
        " wwwwcwwwpp  ",
        "  wwcwwwpp   ",
        " wwcwppp     ",
        "  ww   p     ",
    ],
)

TOMATO_BALL = {"h": RED[3], "r": RED[2], "d": RED[1], "g": GREEN[2], "l": GREEN[3], "w": WHITE}
# The stalk on top, to the right, under and to the left: a quarter turn each.
TOMATO_FRAMES = (
    [
        "     l     ",
        "   gglgg   ",
        "  hhrggrr  ",
        " hwhrrrrrr ",
        " hhrrrrrrd ",
        " rrrrrrrdd ",
        "  rrrrddd  ",
        "   dddd    ",
    ],
    [
        "           ",
        "   hhrrr   ",
        "  hwhrrrg  ",
        " hhrrrrggr ",
        " hrrrrrrgll",
        " rrrrrrggd ",
        "  rrrrdgd  ",
        "   ddddd   ",
        "           ",
    ],
    [
        "   hhrr    ",
        "  hwhrrrr  ",
        " hhrrrrrrr ",
        " hrrrrrrrd ",
        " rrrrrrrdd ",
        "  rrggrdd  ",
        "   gglgg   ",
        "     l     ",
    ],
    [
        "           ",
        "   hhrrr   ",
        "  ghhrrrr  ",
        " gghwrrrrr ",
        "llgrrrrrrd ",
        " ggrrrrrdd ",
        "  grrrrdd  ",
        "   ddddd   ",
        "           ",
    ],
)

BALLS = {"tomato": (TOMATO_FRAMES, TOMATO_BALL), "paper": (PAPER_FRAMES, PAPER_BALL)}


def projectile(kind: str, step: int) -> Image.Image:
    """One frame of a thing that turns in the air, 16x16."""
    frames, colours = BALLS[kind]
    return drawn(frames[step], colours, BALL_SIZE, ink=True)


# The pop, before the mark: the tomato squashes, bursts upwards and lies down as a wet heap on its own mark, so that
# nothing shrinks when the mark is left alone.
POP_SIZE = (32, 22)
# The point of a pop frame that lies on the landing point. The middle of a mark lies there too.
POP_ANCHOR = (16, 13)
POP = {**TOMATO_BALL, "j": RED[3], "s": YELLOW[4]}
POP_SQUASH = [
    "      g l g      ",
    "     hhglgrr     ",
    "   hwhrrrrrrrr   ",
    "  hhrrrrrrrrrdd  ",
    "jjrrrrrrrrrrrddjj",
    "  jjddddddddjj   ",
]
POP_BURST = [
    "j           j       j   ",
    "jj    g    jj      jj   ",
    " jj   lg   jrj    jj    ",
    "  jrj  g  jrrj   jrj    ",
    "   jrrj  jrrrj  jrrj   j",
    "j  jrrrjjrrrrrjjrrrj  jj",
    " jj jrrrrsrrrrrrrrrjjj  ",
    "  jjrrsrrrrrrrsrrrj     ",
    "    jjrrrrrrrrrrjj      ",
    "      jjjjjjjjjjj       ",
]
# The shine of the juice while it is still wet, as offsets from the landing point. It covers nothing of the shape.
POP_SHINE = ((-6, -2, "h"), (-5, -2, "h"), (-6, -1, "h"), (-4, -3, "w"), (3, 1, "h"), (4, 1, "h"), (1, -3, "h"))
# The row of the squash and of the burst that stands on the floor.
POP_BOTTOMS = (16, 17)
SPREAD_STEP = 2


def spread(variant: int) -> Image.Image:
    """The mark of a variant while it is still wet."""
    image = Image.new("RGBA", POP_SIZE)
    image.paste(mark("tomato", variant), (0, POP_ANCHOR[1] - MARK_SIZE[1] // 2))
    shine = Canvas(*POP_SIZE)
    for dx, dy, key in POP_SHINE:
        shine.px(POP_ANCHOR[0] + dx, POP_ANCHOR[1] + dy, POP[key])
    image.alpha_composite(shine.image())
    return image


def pop(step: int, variant: int = 0) -> Image.Image:
    """One frame of a tomato that pops, 32x22. The last step ends in the mark of a variant."""
    if step == SPREAD_STEP:
        return spread(variant)
    rows = (POP_SQUASH, POP_BURST)[step]
    c = Canvas(*POP_SIZE)
    left, top = (POP_SIZE[0] - len(rows[0])) // 2, POP_BOTTOMS[step] - len(rows) + 1
    c.pattern(left, top, [row.replace(" ", ".") for row in rows], POP)
    if step == 0:
        c.outline()
    return c.image()


# The paper that gives way between its last bounce and its mark.
SETTLE = [
    "     wwww         ",
    "  wwwwwdcpp  ww   ",
    " wwwwwwdcppppwp   ",
    "cwwwwwdccpppppp   ",
    "ccccwwdwwwccccc   ",
    " pppccdwwwwcpp    ",
    "  __ppccppppp_    ",
    "     ___ ___      ",
]


def settle() -> Image.Image:
    """A ball of paper that gives way as it comes to rest, in a frame of the size of a mark."""
    return drawn(SETTLE, PAPER_MARK, MARK_SIZE)


# Drops: round, stretched in the fall and landed.
DROPS = (["rr", "rd"], ["h", "r", "r", "d"], [" jj ", "jrrj", " jj "])
# A flake of paper as it turns: flat, tipped, on its edge and tipped the other way.
BITS = (
    [" www ", "wwppc", " pc  "],
    ["ww   ", "wwpp ", "  ppc", "   c "],
    ["wwwpcc", " ppcc "],
    ["   ww", " wwpc", "wppc ", "cc   "],
)
DROP_SIZE = (8, 8)
BIT_SIZE = (10, 8)


def drop(step: int) -> Image.Image:
    """One drop of juice, 8x8."""
    return drawn(DROPS[step], POP, DROP_SIZE)


def bit(step: int) -> Image.Image:
    """One flake of paper, 10x8."""
    return drawn(BITS[step], PAPER_BIT, BIT_SIZE)


# The shadow of a thing in the air, as textures.ts paints the others: ink, denser at its core. Small when high.
SHADOW_SIZES = ((10, 6), (8, 4), (6, 4))
SHADOW_FRAME = (10, 6)
SHADOW_INK = (39, 25, 32)
SHADOW_CORE_ALPHA, SHADOW_RIM_ALPHA = 80, 40
SHADOW_CORE_REACH = 0.6


def shadow(step: int) -> Image.Image:
    """The flight shadow in a frame of 10x6, from the widest near the floor to the smallest at the top of the arc."""
    width, height = SHADOW_SIZES[step]
    left, top = (SHADOW_FRAME[0] - width) // 2, (SHADOW_FRAME[1] - height) // 2
    image = Image.new("RGBA", SHADOW_FRAME)
    for y in range(height):
        for x in range(width):
            distance = ((x + 0.5) / (width / 2) - 1) ** 2 + ((y + 0.5) / (height / 2) - 1) ** 2
            if distance <= 1:
                alpha = SHADOW_RIM_ALPHA if distance > SHADOW_CORE_REACH else SHADOW_CORE_ALPHA
                image.putpixel((left + x, top + y), (*SHADOW_INK, alpha))
    return image


# The sheets. The client names a frame by its number, so this order is a contract.
KINDS = ("tomato", "paper")


def mark_sheet() -> Image.Image:
    """Three tomato marks, three paper marks and the paper that settles."""
    return strip([mark(kind, variant) for kind in KINDS for variant in range(3)] + [settle()])


def ball_sheet() -> Image.Image:
    """The four turns of the tomato, then those of the paper."""
    return strip([projectile(kind, step) for kind in KINDS for step in range(4)])


def pop_sheet() -> Image.Image:
    """The squash, the burst and the spread on each of the three tomato marks."""
    return strip([pop(0), pop(1), *(pop(SPREAD_STEP, variant) for variant in range(3))])


def drop_sheet() -> Image.Image:
    """Round, falling and landed."""
    return strip([drop(step) for step in range(len(DROPS))])


def bit_sheet() -> Image.Image:
    """The four turns of a flake."""
    return strip([bit(step) for step in range(len(BITS))])


def shadow_sheet() -> Image.Image:
    """Low, middle and high."""
    return strip([shadow(step) for step in range(len(SHADOW_SIZES))])


SHEETS = {
    "throw-marks": mark_sheet,
    "throw-balls": ball_sheet,
    "tomato-pop": pop_sheet,
    "juice-drops": drop_sheet,
    "paper-bits": bit_sheet,
    "flight-shadows": shadow_sheet,
}
