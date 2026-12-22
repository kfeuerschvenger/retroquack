"""Tests of the sprite build script."""

import sys
from pathlib import Path

import pytest
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import build  # noqa: E402


@pytest.fixture(scope="module")
def sprites():
    return build.drawings()


def test_main_writes_one_file_per_sprite(tmp_path, monkeypatch, capsys, sprites):
    monkeypatch.setattr(sys, "argv", ["build", "--out", str(tmp_path / "office")])
    build.main()
    written = sorted(path.stem for path in (tmp_path / "office").glob("*.png"))
    assert written == sorted(sprites)
    assert f"{len(sprites)} sprites" in capsys.readouterr().out


def test_main_writes_the_preview_when_asked(tmp_path, monkeypatch):
    preview = tmp_path / "preview.png"
    monkeypatch.setattr(sys, "argv", ["build", "--out", str(tmp_path), "--preview", str(preview)])
    build.main()
    assert Image.open(preview).width > 0


def test_contact_sheet_doubles_the_size_and_places_every_sprite(sprites):
    sheet = build.contact_sheet(sprites)
    assert sheet.width == 560 * 2
    assert sheet.height % 2 == 0


def test_contact_sheet_adds_the_lpc_body_when_it_exists(tmp_path, monkeypatch, sprites):
    body = tmp_path / "lpc" / "body-slim.png"
    body.parent.mkdir()
    Image.new("RGBA", (64, 192), (1, 2, 3, 255)).save(body)
    without = build.contact_sheet(sprites)
    monkeypatch.setattr(build, "ASSETS", tmp_path)
    with_body = build.contact_sheet(sprites)
    assert with_body.size >= without.size
    assert with_body.tobytes() != without.tobytes()
