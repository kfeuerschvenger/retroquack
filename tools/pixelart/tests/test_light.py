"""Checks for the layers of the window and the shadow under the skirting board."""

import sys
from pathlib import Path

from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from light import (  # noqa: E402
    CLOUDS,
    GLASS,
    MULLIONS,
    STILL_CLOUDS,
    cloud,
    frame,
    night_lights,
    skirting_shadow,
    sky_day,
    sky_night,
    window,
    woodwork,
)


def opaque(image: Image.Image):
    """The places of a picture that hide what is under it."""
    return {(x, y) for y in range(image.height) for x in range(image.width) if image.getpixel((x, y))[3]}


def test_the_frame_is_the_window_with_a_hole_where_the_glass_is():
    left, top, right, bottom = GLASS
    hole = opaque(woodwork().image()) - opaque(frame())
    assert hole == {(x, y) for x in range(left, right) for y in range(top, bottom)
                    if not any(start <= x < start + 3 for start in MULLIONS)}


def test_the_still_window_is_the_day_sky_its_two_clouds_and_the_frame():
    layers = sky_day()
    for index, place in enumerate(STILL_CLOUDS):
        layers.alpha_composite(cloud(index), place)
    layers.alpha_composite(frame())
    assert window().tobytes() == layers.tobytes()


def test_each_view_fills_the_whole_hole_of_the_frame():
    hole = opaque(woodwork().image()) - opaque(frame())
    for view in (sky_day(), sky_night(0), sky_night(1)):
        assert hole <= opaque(view)


def test_the_lights_of_the_night_are_in_view_and_are_those_of_the_night_sky():
    for side in (0, 1):
        lights, sky = night_lights(side), sky_night(side)
        assert not opaque(lights) & opaque(frame())
        assert all(lights.getpixel(place) == sky.getpixel(place) for place in opaque(lights))


def test_the_two_windows_have_nights_of_their_own():
    assert night_lights(0).tobytes() != night_lights(1).tobytes()


def test_the_clouds_differ():
    assert len({cloud(index).tobytes() for index in range(len(CLOUDS))}) == len(CLOUDS)


def test_the_shadow_under_the_skirting_board_fades_away_from_the_wall():
    image = skirting_shadow()
    alphas = [image.getpixel((0, y))[3] for y in range(image.height)]
    assert alphas == sorted(alphas, reverse=True)
    assert len(set(alphas)) == image.height
