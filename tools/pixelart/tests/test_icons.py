"""Tests of the icons of the interface."""

import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import icons  # noqa: E402


def test_the_module_of_the_client_holds_the_icons_as_they_are_drawn():
    assert icons.MODULE.read_text(encoding="utf-8") == icons.typescript()


def test_writing_makes_the_module(tmp_path):
    icons.write(tmp_path / "pixelIcons.ts")
    assert (tmp_path / "pixelIcons.ts").read_text(encoding="utf-8") == icons.typescript()


@pytest.mark.parametrize("name", icons.ICONS)
def test_each_path_paints_the_pixels_of_its_grid(name):
    rows = icons.ICONS[name]
    painted = set()
    for run in icons.path(name).split("z")[:-1]:
        start, width = run[1:].split("h")[:2]
        x, y = map(int, start.split())
        painted |= {(x + step, y) for step in range(int(width.split("v")[0]))}
    assert painted == {(x, y) for y, row in enumerate(rows) for x, pixel in enumerate(row) if pixel == "x"}
    assert len({len(row) for row in rows}) == 1
