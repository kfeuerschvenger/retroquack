"""Checks that hold for every drawn sprite."""

import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from build import drawings  # noqa: E402
from canvas import PALETTE, Canvas  # noqa: E402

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


def test_drawing_twice_gives_the_same_result():
    again = drawings()
    assert all(again[name].tobytes() == image.tobytes() for name, image in SPRITES.items())


def test_canvas_rejects_a_colour_outside_the_palette():
    canvas = Canvas(1, 1)
    with pytest.raises(ValueError, match="palette"):
        canvas.px(0, 0, "123456")
