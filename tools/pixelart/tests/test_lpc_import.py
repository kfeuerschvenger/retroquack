"""Tests of the LPC import that need no network."""

import sys
from pathlib import Path

import pytest
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from lpc_import import ANIMATIONS, FRAME, ImportProblem, coverage, credit_lines, pack, recolour  # noqa: E402


def sheets():
    """One blank sheet per animation, at the right size."""
    return {name: Image.new("RGBA", (frames * FRAME, 4 * FRAME)) for name, frames in ANIMATIONS.items()}


def test_recolour_maps_by_position_and_keeps_other_colours():
    image = Image.new("RGBA", (3, 1))
    image.putdata([(16, 16, 16, 255), (200, 0, 0, 255), (16, 16, 16, 0)])
    result = recolour(image, ["#101010"], ["#aabbcc"])
    assert [result.getpixel((x, 0)) for x in range(3)] == [(170, 187, 204, 255), (200, 0, 0, 255), (16, 16, 16, 0)]


def test_recolour_does_not_chain_replacements():
    image = Image.new("RGBA", (1, 1), (16, 16, 16, 255))
    assert recolour(image, ["#101010", "#202020"], ["#202020", "#303030"]).getpixel((0, 0)) == (32, 32, 32, 255)


def test_pack_places_each_animation_on_its_own_rows():
    parts = sheets()
    parts["walk"].putpixel((0, 0), (1, 2, 3, 255))
    packed = pack(parts)
    assert packed.size == (576, 1280)
    assert packed.getpixel((0, 4 * FRAME)) == (1, 2, 3, 255)


def test_pack_rejects_an_unexpected_size():
    parts = sheets()
    parts["sit"] = Image.new("RGBA", (64, 64))
    with pytest.raises(ImportProblem, match="sit"):
        pack(parts)


def test_credits_reject_a_file_without_an_entry():
    with pytest.raises(ImportProblem, match="no credit entry"):
        credit_lines(["a.png"], {})


def test_coverage_ignores_transparent_pixels():
    image = Image.new("RGBA", (4, 1))
    image.putdata([(16, 16, 16, 255), (200, 0, 0, 255), (0, 0, 0, 0), (0, 0, 0, 0)])
    assert coverage(image, ["#101010"]) == 0.5
