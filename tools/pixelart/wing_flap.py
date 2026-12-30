"""The frames of the wing flap, which the source art has only in part.

A flap is four poses (raised, spread, bottom, recover) in the four directions, for the front and the back layer.

Every frame is meant to lie over the first idle frame of a body, whose shoulders do not move.

The bat wings are source art: its idle frame, and the frames of its jump moved back as far as the body jumps.

The lizard wings have no open pose in the source art, so three of their poses are rasterised from outlines.

Their outlines are drawn at full size in the colours of the source, and their last pose is the source idle frame.

The outlines in this file and the frames that it produces derive from the source art and carry its licences

(CC-BY-SA 3.0, GPL 3.0, OGA-BY 3.0, as CREDITS.txt lists them for each file), apart from the licence of the code.
"""

from __future__ import annotations

import math
from dataclasses import dataclass

from PIL import Image, ImageDraw

from import_problem import ImportProblem

FRAME = 64
RGBA = "RGBA"
DIRECTIONS = UP, LEFT, DOWN, RIGHT = ("up", "left", "down", "right")
POSES = RAISED, SPREAD, BOTTOM, RECOVER = ("raised", "spread", "bottom", "recover")
BAT, LIZARD = ("bat", "lizard")
# The animations of the source art that each kind of wing reads.
IDLE, JUMP = ("idle", "jump")
SOURCES = {BAT: (IDLE, JUMP), LIZARD: (IDLE,)}
# The layers of a sheet, in front of the body and behind it.
FRONT, BACK = ("fg", "bg")
# How a wing faces the camera: seen from behind, with its membrane towards it, or as the far one of a side view.
LIT, INNER, FAR = ("lit", "inner", "far")
# What the credits say of the frames that are not copied as they are.
CREDIT_NOTES = {
    BAT: "The raised, spread and recover frames of the bat wings in the flap are frames of the jump, moved over the "
    "idle shoulders, and the bottom one is the idle frame. Seen from behind, their part above the neck goes behind "
    "the head, without the strut between the tips.",
    LIZARD: "The flap frames of the lizard wings are derived work: new drawings in the style and colours of the "
    "lizard wing art, made by `tools/pixelart/wing_flap.py`, under the licences of that art.",
}

Point = tuple[int, int]
Rgba = tuple[int, int, int, int]


def sources_of(kind: str) -> tuple[str, ...]:
    """The animations of the source art that the flap of a kind of wing reads."""
    if kind not in SOURCES:
        raise ImportProblem(f"{kind} is not a kind of wing")
    return SOURCES[kind]


def cell(sheet: Image.Image, column: int, row: int) -> Image.Image:
    """Returns one frame of a sheet."""
    return sheet.crop((column * FRAME, row * FRAME, (column + 1) * FRAME, (row + 1) * FRAME))


def moved(image: Image.Image, dx: int, dy: int) -> Image.Image:
    """Moves a frame by whole pixels, and fails if a visible pixel would leave it."""
    result = Image.new(RGBA, (FRAME, FRAME))
    result.paste(image, (dx, dy))
    if _visible(image) != _visible(result):
        raise ImportProblem(f"an offset of {dx},{dy} cuts the frame")
    return result


def _visible(image: Image.Image) -> int:
    """Counts the pixels that are not transparent."""
    return image.getchannel("A").histogram()[0] ^ (FRAME * FRAME)


# --- Bat wings ----------------------------------------------------------------------------------------------------

# The column of the jump that shows each pose. A pose that is not here is the idle frame.
BAT_JUMP_COLUMNS = {RAISED: 3, SPREAD: 4, RECOVER: 2}
# How far the jump moves the shoulders from their idle place, by direction and column of the jump, as measured on the
# head and body sheets. Seen from behind, the head nods one pixel more than the shoulders.
JUMP_SHOULDERS = {
    UP: {2: (0, -4), 3: (0, -6), 4: (0, -2)},
    LEFT: {2: (0, -1), 3: (0, -3), 4: (0, 1)},
    DOWN: {2: (0, 0), 3: (0, -3), 4: (0, 1)},
    RIGHT: {2: (0, -1), 3: (0, -3), 4: (0, 1)},
}
# The first row under the head seen from behind.
NECK_ROW = 33
# The columns of the thin strut between the tips of the open wings, which reads as a wire above the head.
STRUT_COLUMNS = (29, 35)


def _bat_pose(sheets: dict[str, Image.Image], pose: str, direction: str) -> Image.Image:
    """Returns a bat wing frame of one layer over the idle shoulders."""
    row = DIRECTIONS.index(direction)
    column = BAT_JUMP_COLUMNS.get(pose)
    if column is None:
        return cell(sheets[IDLE], 0, row)
    dx, dy = JUMP_SHOULDERS[direction][column]
    return moved(cell(sheets[JUMP], column, row), -dx, -dy)


def _bat_frame(art: "Art", layer: str, pose: str, direction: str) -> Image.Image:
    """Returns a bat wing frame. Seen from behind, the part above the neck goes to the back layer, so that the head
    covers it, however big its hair or its hat is."""
    frame = _bat_pose(art.sheets[layer], pose, direction)
    if direction != UP:
        return frame
    front = _bat_pose(art.sheets[FRONT], pose, direction)
    result = Image.new(RGBA, (FRAME, FRAME))
    if layer == FRONT:
        below = (0, NECK_ROW, FRAME, FRAME)
        result.paste(front.crop(below), below)
        return result
    above = front.crop((0, 0, FRAME, NECK_ROW))
    left, right = STRUT_COLUMNS
    above.paste((0, 0, 0, 0), (left, 0, right, NECK_ROW))
    result.paste(above, (0, 0))
    result.alpha_composite(frame)
    return result


# --- Lizard wings -------------------------------------------------------------------------------------------------


@dataclass(frozen=True)
class Shape:
    """The outline of one wing. `arm` is the leading bone from the shoulder to the tip, `edge` goes on from the tip
    back to the shoulder, and `spars` are the fingers."""

    arm: tuple[Point, ...]
    edge: tuple[Point, ...]
    spars: tuple[tuple[Point, Point], ...]


# The left wing seen from the front or the back.
FACING = {
    RAISED: Shape(
        arm=((28, 38), (22, 31), (16, 21), (10, 16), (3, 15)),
        edge=((4, 22), (7, 30), (12, 29), (13, 37), (18, 35), (22, 44), (28, 42)),
        spars=(((16, 22), (8, 30)), ((17, 23), (14, 36)), ((19, 26), (22, 43))),
    ),
    SPREAD: Shape(
        arm=((28, 38), (21, 33), (14, 29), (7, 31), (2, 36)),
        edge=((6, 44), (10, 41), (13, 49), (18, 45), (23, 49), (25, 44), (28, 42)),
        spars=(((14, 30), (7, 43)), ((15, 31), (13, 47)), ((17, 33), (23, 47))),
    ),
    BOTTOM: Shape(
        arm=((28, 38), (18, 39), (10, 43), (6, 50), (7, 61)),
        edge=((11, 57), (13, 52), (17, 56), (18, 49), (23, 51), (23, 45), (28, 42)),
        spars=(((10, 44), (11, 55)), ((13, 43), (17, 54)), ((17, 42), (22, 49))),
    ),
}
# The bottom pose seen from behind. Its bones leave the shoulder blades downwards and pass behind the arms, because
# level ones across the back read as a second pair of arms.
BACK_BOTTOM = Shape(
    arm=((30, 36), (23, 39), (15, 43), (9, 50), (5, 60)),
    edge=((10, 57), (13, 52), (17, 57), (19, 50), (23, 53), (24, 45), (30, 40)),
    spars=(((14, 46), (11, 56)), ((17, 47), (18, 55)), ((21, 45), (23, 52))),
)
# The near wing of a character that faces left, so the wing trails to the right.
SIDE = {
    RAISED: Shape(
        arm=((34, 38), (37, 28), (42, 19), (48, 13), (55, 12)),
        edge=((54, 19), (56, 27), (50, 26), (50, 35), (45, 34), (43, 43), (34, 42)),
        spars=(((43, 20), (54, 26)), ((42, 22), (49, 34)), ((39, 27), (43, 41))),
    ),
    SPREAD: Shape(
        arm=((34, 38), (41, 32), (49, 29), (56, 31), (61, 36)),
        edge=((58, 43), (54, 41), (52, 49), (47, 44), (43, 49), (39, 43), (34, 42)),
        spars=(((49, 30), (57, 41)), ((48, 31), (52, 47)), ((44, 33), (43, 47))),
    ),
    BOTTOM: Shape(
        arm=((34, 38), (45, 39), (53, 43), (57, 50), (56, 61)),
        edge=((52, 57), (50, 52), (46, 56), (45, 49), (40, 51), (40, 45), (34, 42)),
        spars=(((53, 44), (52, 55)), ((50, 43), (46, 54)), ((46, 42), (41, 49))),
    ),
}
# The far wing of a side view peeks ahead of and above the near one, as in the source run frames.
FAR_OFFSET = (-5, -3)
# The part of the back that lies between the arms, seen from behind: from this column to its mirror, above this row.
BACK_EDGE = 26
BACK_BOTTOM_ROW = 43

AROUND = ((1, 0), (-1, 0), (0, 1), (0, -1))
# Half the thickness of the arm at the shoulder, and how much of it is lost by the tip.
ARM_WIDTH = 5.2
ARM_TAPER = 2.4
# Distances from the leading bone, in pixels, up to which the arm takes each of its colours.
ARM_SHADOW = 1.5
ARM_BASE = 1.6
ARM_LIGHT = 2.8
# The light on the arm stays this far from the tip and from the shoulder.
LIGHT_FROM_TIP = 9
LIGHT_FROM_ROOT = 5
# The glow of the membrane seen from behind: around the shoulder, and then along the fingers.
ROOT_SHINE = 3
ROOT_LIGHT = 7
SPAR_LIGHT = 1.5
SPAR_BASE = 3


@dataclass(frozen=True)
class Ramp:
    """The six colours of the source wings, from the outline to the brightest."""

    outline: Rgba
    deep: Rgba
    shade: Rgba
    base: Rgba
    light: Rgba
    shine: Rgba

    @classmethod
    def of(cls, colours: list[str]) -> "Ramp":
        """Reads the ramp from a palette of #rrggbb colours."""
        return cls(*((*bytes.fromhex(colour.lstrip("#")), 255) for colour in colours))


def _distance(point: Point, line: tuple[Point, ...]) -> float:
    """Distance from a pixel to a polyline."""
    px, py = point
    best = math.inf
    for (ax, ay), (bx, by) in zip(line, line[1:]):
        dx, dy = bx - ax, by - ay
        along = max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)))
        best = min(best, math.hypot(px - ax - along * dx, py - ay - along * dy))
    return best


def _pixels(image: Image.Image) -> set[Point]:
    """The pixels that are set in a one bit image."""
    return {(x, y) for y in range(FRAME) for x in range(FRAME) if image.getpixel((x, y))}


def _touches(point: Point, pixels: set[Point]) -> bool:
    """Whether a neighbour of the pixel is one of the pixels."""
    return any((point[0] + dx, point[1] + dy) in pixels for dx, dy in AROUND)


class Painter:
    """Rasterises one wing. `face` is LIT, INNER or FAR."""

    def __init__(self, shape: Shape, face: str, ramp: Ramp) -> None:
        self.shape, self.face, self.ramp = shape, face, ramp
        image = Image.new("1", (FRAME, FRAME))
        ImageDraw.Draw(image).polygon(list(shape.arm + shape.edge), fill=1, outline=1)
        self.mask = _pixels(image)
        outside = {(x + dx, y + dy) for x, y in self.mask for dx, dy in AROUND} - self.mask
        self.outline = {point for point in self.mask if _touches(point, outside)}
        self.arm_length = sum(math.dist(a, b) for a, b in zip(shape.arm, shape.arm[1:]))
        # The arm is thick at the shoulder and ends in a point.
        self.band = {point for point in self.mask if _distance(point, shape.arm) <= self._width(point)}
        self.seam = {point for point in self.mask - self.band if _touches(point, self.band)}
        self.spars = set()
        for spar in shape.spars:
            line = Image.new("1", (FRAME, FRAME))
            ImageDraw.Draw(line).line(list(spar), fill=1)
            self.spars |= _pixels(line)

    def _width(self, point: Point) -> float:
        along = min(math.dist(point, self.shape.arm[0]), self.arm_length) / self.arm_length
        return ARM_WIDTH - ARM_TAPER * along

    def paint(self) -> Image.Image:
        """Returns the wing on a transparent frame."""
        image = Image.new(RGBA, (FRAME, FRAME))
        for point in self.mask:
            image.putpixel(point, self._colour(point))
        return image

    def _colour(self, point: Point) -> Rgba:
        if point in self.band and point not in self.outline:
            return self._arm_colour(point)
        if point in self.outline or point in self.seam:
            return self.ramp.outline
        return self._membrane_colour(point)

    def _membrane_colour(self, point: Point) -> Rgba:
        if self.face == LIT:
            return self._lit_colour(point)
        return self.ramp.outline if self.face == INNER and point in self.spars else self.ramp.deep

    def _arm_colour(self, point: Point) -> Rgba:
        rim = _touches(point, self.outline)
        if self.face == FAR:
            return self.ramp.deep if rim else self.ramp.shade
        distance = _distance(point, self.shape.arm)
        if rim:
            return self.ramp.deep if distance > ARM_SHADOW else self.ramp.shade
        return self._inner_arm_colour(point, distance)

    def _inner_arm_colour(self, point: Point, distance: float) -> Rgba:
        if distance > ARM_LIGHT:
            return self.ramp.shade
        lit = (
            distance > ARM_BASE
            and math.dist(point, self.shape.arm[-1]) > LIGHT_FROM_TIP
            and math.dist(point, self.shape.arm[0]) > LIGHT_FROM_ROOT
        )
        return self.ramp.light if lit else self.ramp.base

    def _lit_colour(self, point: Point) -> Rgba:
        root = math.dist(point, self.shape.arm[0])
        if point in self.spars:
            colour = self.ramp.deep
        elif _touches(point, self.outline):
            colour = self.ramp.shade
        elif root <= ROOT_LIGHT:
            colour = self.ramp.shine if root <= ROOT_SHINE else self.ramp.light
        else:
            colour = self._glow_colour(point)
        return colour

    def _glow_colour(self, point: Point) -> Rgba:
        spar = min(_distance(point, line) for line in self.shape.spars)
        if spar <= SPAR_LIGHT:
            return self.ramp.light
        return self.ramp.base if spar <= SPAR_BASE else self.ramp.shade


def _pair(shape: Shape, face: str, ramp: Ramp) -> Image.Image:
    """Both wings of a view from the front or the back, which mirror each other."""
    left = Painter(shape, face, ramp).paint()
    image = left.copy()
    image.alpha_composite(left.transpose(Image.Transpose.FLIP_LEFT_RIGHT))
    return image


def _behind_arms(shape: Shape, layer: str, ramp: Ramp) -> Image.Image:
    """Both wings seen from behind, going behind the arms: whole in the back layer, where the arms cover them, and in
    the front layer only the roots of their bones, which lie on the back."""
    if layer == BACK:
        return _pair(shape, LIT, ramp)
    painter = Painter(shape, LIT, ramp)
    wing = painter.paint()
    root = Image.new(RGBA, (FRAME, FRAME))
    for x, y in painter.band:
        if x >= BACK_EDGE and y < BACK_BOTTOM_ROW:
            root.putpixel((x, y), wing.getpixel((x, y)))
    root.alpha_composite(root.transpose(Image.Transpose.FLIP_LEFT_RIGHT))
    return root


def _side_view(pose: str, ramp: Ramp) -> Image.Image:
    """Both wings of a character that faces left."""
    image = Image.new(RGBA, (FRAME, FRAME))
    image.alpha_composite(moved(Painter(SIDE[pose], FAR, ramp).paint(), *FAR_OFFSET))
    image.alpha_composite(Painter(SIDE[pose], INNER, ramp).paint())
    return image


def _lizard_frame(art: "Art", layer: str, pose: str, direction: str) -> Image.Image:
    """Returns a lizard wing frame, drawn or taken from the idle sheet."""
    if pose == RECOVER:
        frame = cell(art.sheets[layer][IDLE], 0, DIRECTIONS.index(direction))
    elif direction == UP and pose == BOTTOM:
        frame = _behind_arms(BACK_BOTTOM, layer, art.ramp)
    # The source puts the wings in front of the body seen from behind, and at the back of it otherwise.
    elif layer != (FRONT if direction == UP else BACK):
        frame = Image.new(RGBA, (FRAME, FRAME))
    else:
        frame = _drawn_frame(pose, direction, art.ramp)
    return frame


def _drawn_frame(pose: str, direction: str, ramp: Ramp) -> Image.Image:
    """Returns the lizard wings of a pose that is drawn from outlines."""
    if direction in (UP, DOWN):
        return _pair(FACING[pose], LIT if direction == UP else INNER, ramp)
    view = _side_view(pose, ramp)
    return view if direction == LEFT else view.transpose(Image.Transpose.FLIP_LEFT_RIGHT)


@dataclass(frozen=True)
class Art:
    """What the frames of a kind of wing are made of: the source sheets of each layer by animation, and the colours."""

    sheets: dict[str, dict[str, Image.Image]]
    ramp: Ramp


def flap_rows(kind: str, layer: str, art: Art) -> Image.Image:
    """The flap of one layer of a kind of wing: a column for each pose and a row for each direction."""
    sources_of(kind)
    if kind == BAT and FRONT not in art.sheets:
        raise ImportProblem(f"a {kind} flap needs a {FRONT} layer")
    frame = _bat_frame if kind == BAT else _lizard_frame
    sheet = Image.new(RGBA, (len(POSES) * FRAME, len(DIRECTIONS) * FRAME))
    for row, direction in enumerate(DIRECTIONS):
        for column, pose in enumerate(POSES):
            sheet.paste(frame(art, layer, pose, direction), (column * FRAME, row * FRAME))
    return sheet
