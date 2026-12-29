"""Checks that hold for every drawn sprite."""

import sys
from pathlib import Path

import pytest
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from build import drawings  # noqa: E402
from canvas import PALETTE, Canvas  # noqa: E402
from office import word  # noqa: E402

SPRITES = drawings()


@pytest.mark.parametrize("name", SPRITES)
def test_uses_only_palette_colours_and_full_opacity(name):
    for _, (red, green, blue, alpha) in SPRITES[name].getcolors(1 << 20):
        assert alpha in (0, 255)
        assert alpha == 0 or f"{red:02x}{green:02x}{blue:02x}" in PALETTE


@pytest.mark.parametrize("name", [name for name in SPRITES if name.startswith(("floor", "wall"))])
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


def test_the_chair_has_a_picture_for_each_way_that_its_rider_faces():
    pictures = [SPRITES[f"chair-{facing}"] for facing in ("down", "up", "left", "right")]
    assert {picture.size for picture in pictures} == {SPRITES["chair-back"].size}
    assert len({picture.tobytes() for picture in pictures}) == 4


def test_each_throwable_and_its_splat_are_their_own_picture():
    pictures = [SPRITES[name] for name in ("paper-ball", "tomato", "splat-paper", "splat-tomato")]
    assert len({picture.tobytes() for picture in pictures}) == 4
    assert (0xD2, 0x4B, 0x47, 255) in [colour for _, colour in SPRITES["splat-tomato"].getcolors(1 << 20)]


def test_drawing_twice_gives_the_same_result():
    again = drawings()
    assert all(again[name].tobytes() == image.tobytes() for name, image in SPRITES.items())


def test_canvas_rejects_a_colour_outside_the_palette():
    canvas = Canvas(1, 1)
    with pytest.raises(ValueError, match="palette"):
        canvas.px(0, 0, "123456")
