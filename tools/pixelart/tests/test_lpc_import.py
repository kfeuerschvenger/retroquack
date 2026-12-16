"""Tests of the LPC import that need no network."""

import sys
from pathlib import Path

import pytest
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from lpc_import import ANIMATIONS, FRAME, ImportProblem, check_palette, coverage, credit_lines, pack  # noqa: E402


def sheets():
    """One blank sheet per animation, at the right size."""
    return {name: Image.new("RGBA", (frames * FRAME, 4 * FRAME)) for name, frames in ANIMATIONS.items()}


def test_palette_check_rejects_an_animation_in_other_colours():
    parts = sheets()
    parts["run"].putpixel((0, 0), (200, 0, 0, 255))
    with pytest.raises(ImportProblem, match="run has 0%"):
        check_palette(parts, ["#101010"], 0.9)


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
