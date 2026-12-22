"""Tests of the LPC import flow, run against an in-memory source so that they need no network."""

import io
import json
import sys
import urllib.error
from pathlib import Path

import pytest
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import lpc_import  # noqa: E402
from lpc_import import ANIMATIONS, FRAME, ImportProblem, Source  # noqa: E402

INK = (16, 16, 16, 255)
CREDITS_HEADER = "filename,authors,licenses,urls\n"


def png(frames: int, colour=INK) -> bytes:
    """A sheet of one animation, filled with one colour."""
    buffer = io.BytesIO()
    Image.new("RGBA", (frames * FRAME, 4 * FRAME), colour).save(buffer, format="PNG")
    return buffer.getvalue()


class FakeSource:
    """Serves the files of a tiny generator from memory."""

    def __init__(self, colour=INK, credited=True):
        self.colour = colour
        self.credited = credited
        self.reads = []

    def read(self, path: str) -> bytes:
        self.reads.append(path)
        if path == "CREDITS.csv":
            return self._credits()
        if path.startswith("palette_definitions/"):
            return json.dumps({"base": ["#101010"]}).encode()
        parts = path.removeprefix("spritesheets/").removesuffix(".png").split("/")
        animation = next(part for part in parts if part in ANIMATIONS)
        return png(ANIMATIONS[animation], self.colour)

    def _credits(self) -> bytes:
        rows = ""
        if self.credited:
            for folder in ("body/slim", "hair/short"):
                for animation in ANIMATIONS:
                    rows += f"{folder}/{animation}.png, Ana, CC0, https://a.test/x\n"
        return (CREDITS_HEADER + rows).encode()


CONFIG = {
    "repository": "owner/repo",
    "commit": "abc123",
    "bodies": {"slim": {"shape": "slim"}},
    "body": {"layers": [{"source": "body/{shape}", "z": 1}]},
    "pieces": {
        "hair": {
            "short": {"layers": [{"source": "hair/short", "z": 2}], "dye": "hair:base", "eyes": True},
        }
    },
}


def run_import(tmp_path, source):
    out = tmp_path / "lpc"
    catalogue = tmp_path / "catalogue.json"
    lpc_import.import_catalogue(CONFIG, source, out, catalogue)
    return out, catalogue


def test_parse_hex_reads_the_three_channels():
    assert lpc_import.parse_hex("#0a0b0c") == (10, 11, 12)


def test_import_writes_sheets_catalogue_and_credits(tmp_path, capsys):
    out, catalogue_file = run_import(tmp_path, FakeSource())
    assert sorted(path.name for path in out.glob("*.png")) == ["body.png", "hair-short.png"]
    assert Image.open(out / "body.png").size == (576, 1280)
    catalogue = json.loads(catalogue_file.read_text(encoding="utf-8"))
    assert catalogue["body"]["layers"] == [{"files": {"slim": "body.png"}, "z": 1}]
    assert catalogue["pieces"]["hair"]["short"]["dye"] == {"material": "hair", "from": "base"}
    assert catalogue["pieces"]["hair"]["short"]["eyes"] is True
    credits_text = (out / "CREDITS.txt").read_text(encoding="utf-8-sig")
    assert "## body/slim/idle.png" in credits_text
    assert credits_text.count("- Source: <https://a.test/x>") == 2 * len(ANIMATIONS)
    assert "2 sheets" in capsys.readouterr().out


def test_import_removes_sheets_that_are_no_longer_used(tmp_path, capsys):
    out = tmp_path / "lpc"
    out.mkdir()
    (out / "old.png").write_bytes(b"stale")
    run_import(tmp_path, FakeSource())
    assert not (out / "old.png").exists()
    assert "removed old.png" in capsys.readouterr().out


def test_import_reports_every_faulty_piece(tmp_path):
    source = FakeSource(colour=(250, 0, 0, 255))
    with pytest.raises(ImportProblem, match="hair-short"):
        run_import(tmp_path, source)


def test_import_fails_on_a_file_with_no_credit(tmp_path):
    source = FakeSource(credited=False)
    with pytest.raises(ImportProblem, match="no credit entry"):
        run_import(tmp_path, source)


def test_read_sheets_uses_the_variant_folder_when_given():
    source = FakeSource()
    sheets = lpc_import.read_sheets(source, "hair/short", "red")
    assert set(sheets) == set(ANIMATIONS)
    assert "spritesheets/hair/short/idle/red.png" in source.reads


def test_credit_lines_list_authors_licences_and_sources():
    entries = {"a.png": {"authors": "Ana", "licenses": "CC0", "urls": "https://a.test, https://b.test"}}
    lines = lpc_import.credit_lines(["a.png"], entries)
    assert "- Authors: Ana" in lines
    assert "- Licences: CC0" in lines
    assert "- Source: <https://a.test>" in lines
    assert "- Source: <https://b.test>" in lines


def test_source_reads_from_the_cache_without_the_network(tmp_path, monkeypatch):
    source = Source("owner/repo", "abc", tmp_path)
    (tmp_path / "abc").mkdir()
    (tmp_path / "abc" / "file.txt").write_bytes(b"cached")
    monkeypatch.setattr(lpc_import.urllib.request, "urlopen", pytest.fail)
    assert source.read("file.txt") == b"cached"


class Response(io.BytesIO):
    """A urlopen result that works as a context manager."""


def test_source_downloads_once_and_keeps_the_file(tmp_path, monkeypatch):
    calls = []

    def fake_urlopen(url, timeout):
        calls.append(url)
        return Response(b"fresh")

    monkeypatch.setattr(lpc_import.urllib.request, "urlopen", fake_urlopen)
    source = Source("owner/repo", "abc", tmp_path)
    assert source.read("dir/a b.txt") == b"fresh"
    assert source.read("dir/a b.txt") == b"fresh"
    assert calls == ["https://raw.githubusercontent.com/owner/repo/abc/dir/a%20b.txt"]
    assert not list((tmp_path / "abc" / "dir").glob("*.part"))


@pytest.mark.parametrize(
    ("error", "message"),
    [
        (urllib.error.HTTPError("u", 404, "missing", None, None), "HTTP 404"),
        (OSError("offline"), "offline"),
    ],
)
def test_source_turns_network_errors_into_import_problems(tmp_path, monkeypatch, error, message):
    def failing(url, timeout):
        raise error

    monkeypatch.setattr(lpc_import.urllib.request, "urlopen", failing)
    source = Source("owner/repo", "abc", tmp_path)
    with pytest.raises(ImportProblem, match=message):
        source.read("a.png")


def set_arguments(monkeypatch, tmp_path):
    """Points the command line at a folder of the test."""
    arguments = ["--out", tmp_path / "out", "--catalogue", tmp_path / "c.json", "--cache", tmp_path]
    monkeypatch.setattr(sys, "argv", ["lpc_import", *map(str, arguments)])


def test_main_reports_a_problem_without_a_traceback(tmp_path, monkeypatch, capsys):
    config_file = tmp_path / "pieces.json"
    config_file.write_text(json.dumps(CONFIG), encoding="utf-8")
    monkeypatch.setattr(lpc_import, "PIECES_FILE", config_file)
    monkeypatch.setattr(lpc_import, "Source", lambda *args: FakeSource(credited=False))
    set_arguments(monkeypatch, tmp_path)
    assert lpc_import.main() == 1
    assert "error:" in capsys.readouterr().err


def test_main_returns_zero_when_the_import_succeeds(tmp_path, monkeypatch):
    config_file = tmp_path / "pieces.json"
    config_file.write_text(json.dumps(CONFIG), encoding="utf-8")
    monkeypatch.setattr(lpc_import, "PIECES_FILE", config_file)
    monkeypatch.setattr(lpc_import, "Source", lambda *args: FakeSource())
    set_arguments(monkeypatch, tmp_path)
    assert lpc_import.main() == 0
    assert (tmp_path / "c.json").is_file()
