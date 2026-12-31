"""Checks that hold for every drawn sprite."""

import re
import sys
from pathlib import Path

import pytest
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from build import drawings  # noqa: E402
from canvas import INK, METAL, PALETTE, WHITE, Canvas  # noqa: E402
from desk_things import COMPUTERS, MUGS, PAPERS  # noqa: E402
from effects import feather, puff  # noqa: E402
from furniture import DESKS  # noqa: E402
from office import UPHOLSTERY, chair, word  # noqa: E402
from plants import PLANTS  # noqa: E402
from room import crack, dark_board, knot, nailed_plank, picture_trace, scratch, socket  # noqa: E402
from screens import LAPTOP, MONITOR  # noqa: E402

SPRITES = drawings()


# The shadows of a throw and of the skirting board, and the steam of the coffee, are soft.
SOFT = ("flight-shadows", "coffee-steam", "skirting-shadow")


@pytest.mark.parametrize("name", [name for name in SPRITES if name not in SOFT])
def test_uses_only_palette_colours_and_full_opacity(name):
    for _, (red, green, blue, alpha) in SPRITES[name].getcolors(1 << 20):
        assert alpha in (0, 255)
        assert alpha == 0 or f"{red:02x}{green:02x}{blue:02x}" in PALETTE


@pytest.mark.parametrize("name", ["floor", "floor-tiles", "wall"])
def test_tiles_have_no_holes(name):
    assert SPRITES[name].getchannel("A").getextrema() == (255, 255)


@pytest.mark.parametrize("name", ["cabinet", "wardrobe", "news", "board", "feedback"])
def test_open_and_closed_furniture_share_a_size(name):
    assert SPRITES[f"{name}-open"].size == SPRITES[f"{name}-closed"].size


@pytest.mark.parametrize("name", ["gong-strike-1", "gong-strike-2"])
def test_strike_frames_share_the_size_of_the_still_gong(name):
    assert SPRITES[name].size == SPRITES["gong-closed"].size


@pytest.mark.parametrize("name", ["mirror-ball", "beacon"])
def test_the_turns_of_a_lamp_share_a_size_and_differ(name):
    first, second = SPRITES[f"{name}-1"], SPRITES[f"{name}-2"]
    assert first.size == second.size
    assert first.tobytes() != second.tobytes()


def test_the_sign_of_the_red_button_is_written_across_its_plate():
    c = Canvas(43, 46)
    word(c, "PRESIONAR", 28, "271920")
    button = SPRITES["red-button"]
    assert c.cells
    assert all(button.getpixel(cell)[:3] == (0x27, 0x19, 0x20) for cell in c.cells)
    assert min(x for x, _ in c.cells) >= 3
    assert max(x for x, _ in c.cells) < 40


def test_the_lamp_of_the_helmet_is_seen_from_every_side_but_behind():
    helmets = {facing: SPRITES[f"helmet-{facing}"] for facing in ("down", "up", "left", "right")}
    lens = (0xC8, 0xE8, 0xFA, 255)
    seen = {facing for facing, image in helmets.items() if lens in [colour for _, colour in image.getcolors(1 << 20)]}
    assert seen == {"down", "left", "right"}
    assert len({image.size for image in helmets.values()}) == 1
    assert helmets["right"].tobytes() == helmets["left"].transpose(Image.Transpose.FLIP_LEFT_RIGHT).tobytes()


def test_the_goose_sheet_has_six_frames_in_four_directions_and_stands_taller_than_the_duck():
    goose, duck = SPRITES["goose"], SPRITES["duck"]
    assert goose.size == (6 * 48, 4 * 48)

    def height(sheet, frame):
        top, bottom = sheet.crop((0, 2 * frame, frame, 3 * frame)).getbbox()[1::2]
        return bottom - top

    assert height(goose, 48) > height(duck, 32)


def test_the_charge_of_the_goose_differs_from_its_honk():
    goose = SPRITES["goose"]
    charge, honk = goose.crop((0, 144, 48, 192)), goose.crop((192, 144, 240, 192))
    assert charge.tobytes() != honk.tobytes()


def chair_rows():
    sheet = SPRITES["chairs"]
    return [
        [sheet.crop((x, y, x + 32, y + 32)) for x in range(0, sheet.width, 32)] for y in range(0, sheet.height, 32)
    ]


def test_each_chair_has_its_own_picture_for_each_way_that_its_rider_faces_and_its_backrest():
    rows = chair_rows()
    assert SPRITES["chairs"].size == (5 * 32, len(UPHOLSTERY) * 32)
    assert len({picture.tobytes() for row in rows for picture in row}) == 5 * len(UPHOLSTERY)


def test_the_chairs_differ_in_their_upholstery_alone_and_also_in_greyscale():
    rows = chair_rows()
    shapes = [[picture.getchannel("A").tobytes() for picture in row] for row in rows]
    assert shapes.count(shapes[0]) == len(rows)
    assert len({row[0].convert("L").tobytes() for row in rows}) == len(rows)


def test_the_rows_of_the_chair_sheet_are_in_the_order_in_which_the_layout_names_the_chairs():
    layout = (Path(__file__).resolve().parents[3] / "shared" / "src" / "layout.ts").read_text(encoding="utf-8")
    named = re.findall(r"id: '(\w+)Chair', row: (\d+)", layout)
    assert named == [(colour, str(row)) for row, colour in enumerate(UPHOLSTERY)]
    for colour, row in zip(UPHOLSTERY, chair_rows()):
        assert row[0].tobytes() == chair(colour, "down").tobytes()


def test_each_throwable_and_its_splat_are_their_own_picture():
    # A page of 0.17.0 loads them.
    pictures = [SPRITES[name] for name in ("paper-ball", "tomato", "splat-paper", "splat-tomato")]
    assert len({picture.tobytes() for picture in pictures}) == 4
    assert (0xD2, 0x4B, 0x47, 255) in [colour for _, colour in SPRITES["splat-tomato"].getcolors(1 << 20)]


def frames(name, width):
    sheet = SPRITES[name]
    return [sheet.crop((x, 0, x + width, sheet.height)) for x in range(0, sheet.width, width)]


def colours(image):
    """The colours of what is drawn of a picture, without their opacity."""
    return {"%02x%02x%02x" % colour[:3] for _, colour in image.getcolors(1 << 20) if colour[3]}


# The client names a frame of these by its number, so their sizes and counts are a contract with it.
@pytest.mark.parametrize(
    "name, size, count",
    [
        ("throw-marks", (32, 18), 7),
        ("throw-balls", (16, 16), 8),
        ("tomato-pop", (32, 22), 5),
        ("juice-drops", (8, 8), 3),
        ("paper-bits", (10, 8), 4),
        ("flight-shadows", (10, 6), 3),
    ],
)
def test_each_sheet_of_the_throws_has_the_frames_that_the_client_asks_for(name, size, count):
    assert SPRITES[name].size == (size[0] * count, size[1])
    pictures = frames(name, size[0])
    assert all(picture.getbbox() for picture in pictures)
    assert len({picture.tobytes() for picture in pictures}) == count


def test_the_last_frame_of_a_pop_has_the_shape_of_its_mark():
    marks = frames("throw-marks", 32)
    for variant, wet in enumerate(frames("tomato-pop", 32)[2:]):
        # The landing point is at 13 of a pop frame and at 9 of a mark, and the shine of the wet one adds no pixel.
        placed = Image.new("RGBA", wet.size)
        placed.paste(marks[variant], (0, 13 - 9))
        assert wet.getchannel("A").tobytes() == placed.getchannel("A").tobytes()


def test_a_mark_of_paper_is_darker_than_the_paper_in_the_air():
    for mark in frames("throw-marks", 32)[3:]:
        counts = {"%02x%02x%02x" % colour[:3]: count for count, colour in mark.getcolors(1 << 20) if colour[3]}
        assert WHITE not in counts
        assert counts[METAL[4]] > counts.get(METAL[5], 0)
    assert any(WHITE in colours(flake) for flake in frames("paper-bits", 10))


def test_the_shadow_of_a_throw_is_a_faint_ink_that_shrinks_as_it_rises():
    shadows = frames("flight-shadows", 10)
    assert all(colours(shadow) == {INK} for shadow in shadows)
    assert max(shadow.getchannel("A").getextrema()[1] for shadow in shadows) < 128
    widths = [shadow.getbbox()[2] - shadow.getbbox()[0] for shadow in shadows]
    assert widths == sorted(widths, reverse=True)


def test_the_floor_sheet_holds_twelve_different_tiles_and_the_plain_one_is_the_first():
    tiles = frames("floor-tiles", 32)
    assert SPRITES["floor-tiles"].size == (12 * 32, 32)
    assert len({tile.tobytes() for tile in tiles}) == 12
    assert tiles[0].tobytes() == SPRITES["floor"].tobytes()


def test_any_two_floor_tiles_join_without_a_seam():
    tiles = frames("floor-tiles", 32)
    # Side columns meet each other, and every tile ends in a whole seam, where the boards of the tile below start.
    for box in ((0, 0, 1, 32), (31, 0, 32, 32), (0, 31, 32, 32)):
        assert len({tile.crop(box).tobytes() for tile in tiles}) == 1, box
    assert tiles[0].crop((0, 0, 1, 32)).tobytes() == tiles[0].crop((31, 0, 32, 32)).tobytes()
    assert tiles[0].crop((0, 31, 32, 32)).getcolors() == [(32, (0xC8, 0x93, 0x5A, 255))]


def test_the_darker_board_has_no_colour_of_its_own():
    tiles = frames("floor-tiles", 32)
    plain = {colour for _, colour in tiles[0].getcolors()}
    for tile in tiles[9:]:
        assert {colour for _, colour in tile.getcolors()} == plain


def test_each_wall_mark_has_its_own_drawing_and_leaves_the_wall_to_be_seen():
    marks = frames("wall-marks", 24)
    assert SPRITES["wall-marks"].size == (5 * 24, 24)
    assert len({mark.tobytes() for mark in marks}) == 5
    for mark in marks:
        assert mark.getbbox()
        assert mark.getchannel("A").getextrema()[0] == 0


def test_the_sheets_keep_the_order_by_which_the_client_names_their_frames():
    # PIECE in client/src/office/floor.ts and MARK in shared/src/layout.ts hold these numbers.
    special = [knot(), scratch(), nailed_plank(), *dark_board()]
    assert [tile.tobytes() for tile in frames("floor-tiles", 32)[6:]] == [piece.image().tobytes() for piece in special]
    marks = [crack(), picture_trace(), socket()]
    assert [mark.tobytes() for mark in frames("wall-marks", 24)[:3]] == [mark.image().tobytes() for mark in marks]


def test_the_rug_keeps_its_size_and_folds_one_corner():
    rug = SPRITES["rug"]
    assert rug.size == (160, 96)
    assert rug.getpixel((154, 94))[3] == 0
    assert rug.getpixel((5, 93))[3] == 255
    assert rug.getpixel((2, 4))[3] == 255


def test_drawing_twice_gives_the_same_result():
    again = drawings()
    assert all(again[name].tobytes() == image.tobytes() for name, image in SPRITES.items())


def test_canvas_rejects_a_colour_outside_the_palette():
    canvas = Canvas(1, 1)
    with pytest.raises(ValueError, match="palette"):
        canvas.px(0, 0, "123456")


LAYOUT = Path(__file__).resolve().parents[3] / "shared" / "src" / "layout.ts"
# Each sheet of variants: the constant of the layout that names its frames, its drawings and the size of one.
VARIANTS = {
    "desks": ("DESK", DESKS, (112, 58)),
    "plants": ("PLANT", PLANTS, (44, 66)),
    "computers": ("COMPUTER", COMPUTERS, (44, 42)),
    "mugs": ("MUG", MUGS, (12, 13)),
    "papers": ("PAPER", PAPERS, (22, 16)),
}
# The lowest row and the columns that each sprite touches the floor or the furniture with, which a variant keeps from
# the one that it replaces.
FOOTINGS = {
    "desks": (57, [*range(6, 11), *range(74, 106)]),
    "plants": (64, [*range(12, 32)]),
    "mugs": (11, [*range(1, 8)]),
    "papers": (14, [*range(2, 18)]),
    "sofa": (53, [*range(10, 15), *range(96, 101)]),
}


# The sheets whose frames have more rows under the one that the layout names.
ROWS = {"plants": 2}


def first_row(name, width, height):
    """The frames of a sheet that show a variant at rest."""
    return [picture.crop((0, 0, width, height)) for picture in frames(name, width)]


def footing(image):
    """The lowest row that a picture paints, and the columns that it paints there."""
    bottom = image.getbbox()[3] - 1
    return bottom, [x for x in range(image.width) if image.getpixel((x, bottom))[3]]


def layout_names(constant, source=LAYOUT):
    """The names that the client gives to frames, with the frame of each."""
    block = re.search(rf"const {constant} = \{{([^}}]*)\}} as const", source.read_text(encoding="utf-8"))
    return {name: int(frame) for name, frame in re.findall(r"(\w+): (\d+)", block.group(1))}


@pytest.mark.parametrize("name", VARIANTS)
def test_each_frame_of_a_sheet_is_the_drawing_that_the_layout_names(name):
    constant, drawers, (width, height) = VARIANTS[name]
    assert SPRITES[name].size == (width * len(drawers), height * ROWS.get(name, 1))
    names = layout_names(constant)
    assert len(names) == len(drawers)
    cells = first_row(name, width, height)
    for variant, frame in names.items():
        assert cells[frame].tobytes() == drawers[variant]().image().tobytes(), variant
    assert len({cell.tobytes() for cell in cells}) == len(cells)


@pytest.mark.parametrize("name", [name for name in VARIANTS if name in FOOTINGS])
def test_each_variant_stands_where_the_sprite_that_it_replaces_stood(name):
    for cell in first_row(name, *VARIANTS[name][2]):
        assert footing(cell) == FOOTINGS[name]


def test_the_sofa_keeps_its_size_and_its_feet():
    assert SPRITES["sofa"].size == (112, 54)
    assert footing(SPRITES["sofa"]) == FOOTINGS["sofa"]


def test_the_laptop_stands_on_the_row_of_the_monitor_that_it_shares_a_sheet_with():
    monitor, laptop = frames("computers", 44)
    assert footing(monitor)[0] == footing(laptop)[0] == 41


KINDS = Path(__file__).resolve().parents[3] / "client" / "src" / "office" / "particleKinds.ts"


def cell(name, column, row, width, height):
    """One frame of a sheet of particles."""
    return SPRITES[name].crop((column * width, row * height, (column + 1) * width, (row + 1) * height)).tobytes()


def test_the_sheet_of_puffs_holds_the_sizes_and_steps_that_the_client_names():
    sizes = layout_names("PUFF", KINDS)
    steps = int(re.search(r"const PUFF_STEPS = (\d+)", KINDS.read_text(encoding="utf-8")).group(1))
    assert SPRITES["puffs"].size == (steps * 24, len(sizes) * 16)
    for size, row in sizes.items():
        for step in range(steps):
            assert cell("puffs", step, row, 24, 16) == puff(size, step).image().tobytes(), (size, step)


def test_the_sheet_of_feathers_holds_the_colours_and_tilts_that_the_client_names():
    colours, tilts = layout_names("FEATHER", KINDS), layout_names("TILT", KINDS)
    assert SPRITES["feathers"].size == (len(tilts) * 16, len(colours) * 12)
    for colour, row in colours.items():
        for tilt, column in tilts.items():
            assert cell("feathers", column, row, 16, 12) == feather(colour, tilt).image().tobytes(), (colour, tilt)
    assert len({cell("feathers", column, row, 16, 12) for row in colours.values() for column in tilts.values()}) == 6


def test_a_puff_stands_on_one_row_as_it_ages_and_thins_out():
    for row in range(3):
        cells = [SPRITES["puffs"].crop((x, row * 16, x + 24, (row + 1) * 16)) for x in range(0, 96, 24)]
        assert {image.getbbox()[3] for image in cells[:3]} == {13}
        solid = [image.width * image.height - image.getchannel("A").histogram()[0] for image in cells]
        assert solid[0] > solid[3]


def test_the_single_pictures_of_a_chair_are_the_purple_row_of_the_sheet():
    # A page of 0.17.0 loads them.
    names = [*(f"chair-{facing}" for facing in ("down", "up", "left", "right")), "chair-back"]
    assert [SPRITES[name].tobytes() for name in names] == [picture.tobytes() for picture in chair_rows()[0]]


@pytest.mark.parametrize(
    "name, size, count",
    [
        ("red-button-press", (43, 46), 3),
        ("impact-ring", (80, 32), 3),
        ("coffee-counter-shake", (98, 80), 4),
        ("coffee-steam", (48, 48), 10),
        ("duck-crate-pop", (40, 50), 5),
    ],
)
def test_each_sheet_of_the_responses_has_the_frames_that_the_client_asks_for(name, size, count):
    assert SPRITES[name].size == (size[0] * count, size[1])
    pictures = frames(name, size[0])
    assert all(picture.getbbox() for picture in pictures)
    # The crate ends as it began, and every other frame is its own.
    assert len({picture.tobytes() for picture in pictures}) == count - (name == "duck-crate-pop")


@pytest.mark.parametrize(
    "sheet, still", [("red-button-press", "red-button"), ("coffee-counter-shake", "coffee-counter")]
)
def test_a_response_starts_from_the_picture_at_rest(sheet, still):
    rest = SPRITES[still]
    first = frames(sheet, rest.width)[0]
    # A sheet may grow upwards, and its picture keeps its place at the bottom.
    assert first.crop((0, first.height - rest.height, *first.size)).tobytes() == rest.tobytes()


def test_the_crate_starts_and_ends_a_release_as_it_rests():
    pictures = frames("duck-crate-pop", 40)
    rest = SPRITES["duck-crate"]
    for picture in (pictures[0], pictures[-1]):
        assert picture.crop((0, 10, 40, 50)).tobytes() == rest.tobytes()


def test_only_the_dome_of_the_button_moves_and_it_goes_down():
    tops = [picture.getbbox()[1] for picture in frames("red-button-press", 43)]
    assert tops == sorted(tops)
    assert len(set(tops)) == 3
    below = {picture.crop((0, 19, 43, 46)).tobytes() for picture in frames("red-button-press", 43)}
    assert len(below) == 1


def test_the_steam_is_soft():
    assert 0 < SPRITES["coffee-steam"].getchannel("A").getextrema()[1] < 255


def cells(name, width, height):
    """The frames of a sheet of several rows, row by row."""
    sheet = SPRITES[name]
    return [
        [sheet.crop((x, y, x + width, y + height)) for x in range(0, sheet.width, width)]
        for y in range(0, sheet.height, height)
    ]


# The client names a frame of these by its number, so their sizes and counts are a contract with it.
@pytest.mark.parametrize(
    "name, size, sheet",
    [
        ("screens-monitor", (38, 20), (24, 6)),
        ("screens-laptop", (22, 15), (12, 6)),
        ("clock-hands", (22, 22), (60, 3)),
        ("cooler-bubbles", (28, 68), (4, 1)),
        ("duck-sleep", (32, 32), (2, 1)),
        ("sleep-z", (16, 24), (3, 1)),
        ("mug-steam", (8, 14), (4, 1)),
    ],
)
def test_each_ambient_sheet_has_the_size_and_the_frames_that_the_client_asks_for(name, size, sheet):
    assert SPRITES[name].size == (size[0] * sheet[0], size[1] * sheet[1])


# Where the glass of each computer lies in its picture, and the column of the computers sheet that holds it.
@pytest.mark.parametrize("screen, computer", [(MONITOR, 0), (LAPTOP, 1)])
def test_the_first_step_of_the_code_is_what_the_computer_shows_at_rest(screen, computer):
    name = "screens-laptop" if computer else "screens-monitor"
    glass = frames("computers", 44)[computer].crop(
        (screen.left, screen.top, screen.left + screen.width, screen.top + screen.height)
    )
    assert cells(name, screen.width, screen.height)[0][0].tobytes() == glass.tobytes()


@pytest.mark.parametrize("name, size", [("screens-monitor", (38, 20)), ("screens-laptop", (22, 15))])
def test_every_program_of_a_screen_changes_and_fills_the_glass(name, size):
    programs = cells(name, *size)
    for program in programs:
        drawn = [frame for frame in program if frame.getbbox()]
        assert len({frame.tobytes() for frame in drawn}) > 1
        assert all(frame.getchannel("A").getextrema() == (255, 255) for frame in drawn)


def test_the_first_frame_of_the_cooler_is_the_still_cooler_and_the_others_bubble():
    glug = frames("cooler-bubbles", 28)
    assert glug[0].tobytes() == SPRITES["cooler"].tobytes()
    assert len({frame.tobytes() for frame in glug}) == 4


def test_the_face_of_the_clock_has_the_shape_of_the_still_clock_and_no_hand():
    face, still = SPRITES["clock-face"], SPRITES["clock"]
    assert face.getchannel("A").tobytes() == still.getchannel("A").tobytes()
    assert INK not in colours(face.crop((8, 5, 16, 12)))


def test_each_hand_of_the_clock_starts_on_the_pivot_and_turns_with_its_position():
    for row in cells("clock-hands", 22, 22):
        assert all(hand_at.getpixel((10, 10))[3] == 255 for hand_at in row)
        assert row[0].getbbox()[1] < row[30].getbbox()[1]
        assert row[15].getbbox()[2] > row[45].getbbox()[2]


def test_the_moved_plants_keep_their_pots_and_differ_above_them():
    resting, moved = cells("plants", 44, 66)
    for still, swayed in zip(resting, moved):
        assert still.tobytes() != swayed.tobytes()
        assert still.crop((0, 56, 44, 66)).tobytes() == swayed.crop((0, 56, 44, 66)).tobytes()

