"""Tests of the frames of the wing flap, drawn from blank and from marked source sheets."""

import sys
from pathlib import Path

import pytest
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import wing_flap  # noqa: E402
from import_problem import ImportProblem  # noqa: E402
from wing_flap import DIRECTIONS, FRAME, POSES, Art, Ramp, flap_rows  # noqa: E402

COLOURS = ["#271920", "#99423c", "#cc8665", "#e4a47c", "#f9d5ba", "#faece7"]
RAMP = Ramp.of(COLOURS)
INK = (10, 200, 10, 255)
SHEETS = Path(__file__).resolve().parents[3] / "client" / "public" / "assets" / "lpc"
# The row of a committed sheet where its flap begins.
FLAP_ROW = 20
# The poses that are drawn from outlines, which are the first columns of the flap.
DRAWN = POSES[:-1]


def sheet(columns: int, *marks: tuple[int, int, int, int]) -> Image.Image:
    """A blank sheet of an animation with a pixel at each mark, given as column, row, x and y."""
    image = Image.new("RGBA", (columns * FRAME, len(DIRECTIONS) * FRAME))
    for column, row, x, y in marks:
        image.putpixel((column * FRAME + x, row * FRAME + y), INK)
    return image


def art(idle: Image.Image | None = None, jump: Image.Image | None = None, back: dict | None = None) -> Art:
    """The same sources for both layers, unless the back one is given apart."""
    front = {"idle": idle or sheet(2), "jump": jump or sheet(5)}
    return Art({"fg": front, "bg": back or front}, RAMP)


def frame(rows: Image.Image, pose: str, direction: str) -> Image.Image:
    column, row = POSES.index(pose), DIRECTIONS.index(direction)
    return rows.crop((column * FRAME, row * FRAME, (column + 1) * FRAME, (row + 1) * FRAME))


def colours(image: Image.Image) -> set:
    return {pixel for _count, pixel in image.getcolors(FRAME * FRAME) if pixel[3]}


@pytest.mark.parametrize("kind", ["bat", "lizard"])
def test_flap_has_a_column_for_each_pose_and_a_row_for_each_direction(kind):
    assert flap_rows(kind, "fg", art()).size == (4 * FRAME, 4 * FRAME)


@pytest.mark.parametrize(("layer", "file"), [("fg", "extra-wings.png"), ("bg", "extra-wings-2.png")])
def test_lizard_drawn_frames_are_the_ones_of_the_committed_sheets(layer, file):
    with Image.open(SHEETS / file) as committed:
        top = FLAP_ROW * FRAME
        kept = committed.convert("RGBA").crop((0, top, len(DRAWN) * FRAME, top + len(DIRECTIONS) * FRAME))
    drawn = flap_rows("lizard", layer, art()).crop((0, 0, len(DRAWN) * FRAME, len(DIRECTIONS) * FRAME))
    assert drawn.tobytes() == kept.tobytes()


@pytest.mark.parametrize("direction", DIRECTIONS)
def test_lizard_recover_is_the_idle_frame_of_the_source(direction):
    row = DIRECTIONS.index(direction)
    rows = flap_rows("lizard", "bg", art(idle=sheet(2, (0, row, 5, 6))))
    assert frame(rows, "recover", direction).getpixel((5, 6)) == INK


@pytest.mark.parametrize("pose", ["raised", "spread", "bottom"])
@pytest.mark.parametrize("direction", DIRECTIONS)
def test_lizard_drawn_frames_use_only_the_colours_of_the_wings(pose, direction):
    drawn = [frame(flap_rows("lizard", layer, art()), pose, direction) for layer in ("fg", "bg")]
    used = colours(drawn[0]) | colours(drawn[1])
    assert used
    assert used <= set(vars(RAMP).values())


@pytest.mark.parametrize(("pose", "direction", "front"), [("raised", "up", True), ("spread", "down", False)])
def test_lizard_wings_are_in_front_only_seen_from_behind(pose, direction, front):
    assert bool(colours(frame(flap_rows("lizard", "fg", art()), pose, direction))) is front
    assert bool(colours(frame(flap_rows("lizard", "bg", art()), pose, direction))) is not front


def test_lizard_bottom_seen_from_behind_keeps_only_the_roots_of_the_bones_in_front():
    front = frame(flap_rows("lizard", "fg", art()), "bottom", "up").getbbox()
    back = frame(flap_rows("lizard", "bg", art()), "bottom", "up").getbbox()
    assert front[0] >= wing_flap.BACK_EDGE
    assert front[2] <= FRAME - wing_flap.BACK_EDGE
    assert front[3] <= wing_flap.BACK_BOTTOM_ROW
    assert back[0] < wing_flap.BACK_EDGE
    assert back[3] > wing_flap.BACK_BOTTOM_ROW


@pytest.mark.parametrize("direction", DIRECTIONS)
def test_side_and_front_views_mirror_each_other(direction):
    opposite = {"left": "right", "right": "left", "up": "up", "down": "down"}[direction]
    layer = "fg" if direction == "up" else "bg"
    rows = flap_rows("lizard", layer, art())
    mirrored = frame(rows, "spread", opposite).transpose(Image.Transpose.FLIP_LEFT_RIGHT)
    assert frame(rows, "spread", direction).tobytes() == mirrored.tobytes()


BLANK_BACK = {"idle": sheet(2), "jump": sheet(5)}


@pytest.mark.parametrize(("pose", "column"), [("raised", 3), ("spread", 4), ("recover", 2)])
@pytest.mark.parametrize("direction", ["left", "down", "right"])
def test_bat_frames_are_jump_frames_moved_back_over_the_idle_shoulders(pose, column, direction):
    row = DIRECTIONS.index(direction)
    rows = flap_rows("bat", "bg", art(jump=sheet(5, (column, row, 20, 40))))
    dx, dy = wing_flap.JUMP_SHOULDERS[direction][column]
    assert frame(rows, pose, direction).getbbox() == (20 - dx, 40 - dy, 21 - dx, 41 - dy)


def test_bat_bottom_is_the_idle_frame():
    rows = flap_rows("bat", "bg", art(idle=sheet(2, (0, 2, 7, 8))))
    assert frame(rows, "bottom", "down").getpixel((7, 8)) == INK


@pytest.mark.parametrize(("height", "layer"), [(wing_flap.NECK_ROW - 1, "bg"), (wing_flap.NECK_ROW, "fg")])
def test_bat_wings_seen_from_behind_go_behind_the_head_above_the_neck(height, layer):
    up = DIRECTIONS.index("up")
    idle = sheet(2, (0, up, 10, height))
    drawn = art(idle=idle, back=BLANK_BACK)
    for candidate in ("fg", "bg"):
        shown = frame(flap_rows("bat", candidate, drawn), "bottom", "up").getbbox()
        assert bool(shown) is (candidate == layer)


def test_bat_strut_above_the_head_is_cleared():
    up = DIRECTIONS.index("up")
    idle = sheet(2, (0, up, wing_flap.STRUT_COLUMNS[0], 10))
    drawn = art(idle=idle, back=BLANK_BACK)
    for layer in ("fg", "bg"):
        assert not frame(flap_rows("bat", layer, drawn), "bottom", "up").getbbox()


def test_moved_refuses_to_cut_a_pixel_off_the_frame():
    image = Image.new("RGBA", (FRAME, FRAME))
    image.putpixel((0, 0), INK)
    with pytest.raises(ImportProblem, match="cuts the frame"):
        wing_flap.moved(image, -1, 0)


def test_a_kind_of_wing_that_does_not_exist_is_a_problem():
    drawn = art()
    with pytest.raises(ImportProblem, match="moth is not a kind of wing"):
        flap_rows("moth", "fg", drawn)


def test_bat_flap_without_a_front_layer_is_a_problem():
    drawn = Art({"bg": BLANK_BACK}, RAMP)
    with pytest.raises(ImportProblem, match="needs a fg layer"):
        flap_rows("bat", "bg", drawn)
