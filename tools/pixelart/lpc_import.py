"""Import the LPC character pieces of the catalogue, packed into one sheet per layer.

Each output sheet is nine columns of 64 px frames. Most are 576x1280, with twenty rows.

Each animation of ANIMATIONS takes four rows, one per direction (up, left, down, right). Unused cells stay transparent.

A piece that can flap has four more rows, one per direction, with the poses of wing_flap, so its sheets are 576x1536.

Files are read from one pinned commit of the LPC generator and kept in a local cache, so a second run needs no network.

Sheets keep their source colours, because the game changes them in the browser and one sheet serves every colour.

The script checks that each sheet is really painted in the palette it declares.

It also writes shared/src/catalogue.json, which the game and the server read.

It writes CREDITS.txt as well, which the credits page links to, taken from the CREDITS.csv of the project.

A piece with no credit entry, with a missing animation or with the wrong palette stops the import.

usage: python -I tools/pixelart/lpc_import.py [--out <folder>] [--catalogue <file>] [--cache <folder>]
"""

from __future__ import annotations

import argparse
import csv
import http.client
import io
import json
import sys
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any

from PIL import Image

HERE = Path(__file__).resolve().parent
# Isolated mode leaves the script folder off the import path, so it is added before the drawing module loads.
if str(HERE) not in sys.path:
    sys.path.insert(0, str(HERE))

import wing_flap
from import_problem import ImportProblem

REPO = HERE.parent.parent
PIECES_FILE = HERE / "lpc_catalogue.json"
DEFAULT_OUT = REPO / "client" / "public" / "assets" / "lpc"
DEFAULT_CATALOGUE = REPO / "shared" / "src" / "catalogue.json"
DEFAULT_CACHE = HERE / ".cache"

FRAME = 64
COLUMNS = 9
DIRECTIONS = 4
# Frames per animation, in the row order of the packed sheet.
ANIMATIONS = {"idle": 2, "walk": 9, "run": 8, "sit": 3, "emote": 3}
# Frames of the source animations that are read only to make the flap.
FLAP_ONLY_ANIMATIONS = {"jump": 5}
# The key of a piece that can flap, which names its kind of wing in the pieces file and marks it in the catalogue.
FLAP = "flap"
# The palette that the source wings are painted in.
WING_PALETTE = ("body", "light")
COLOUR_TOLERANCE = 1
MATERIALS = ("body", "hair", "cloth", "metal", "eye")
# Share of the visible pixels that must belong to the source palette. A head also has eye colours, so it stays below 1.
MIN_COVERAGE = 0.9
# The same share for pieces marked as partial, which keep some details in a fixed colour, such as horns or buckles.
MIN_PARTIAL_COVERAGE = 0.65

Rgb = tuple[int, int, int]


def parse_hex(colour: str) -> Rgb:
    """Converts #rrggbb into a tuple."""
    value = colour.lstrip("#")
    return int(value[0:2], 16), int(value[2:4], 16), int(value[4:6], 16)


def coverage(image: Image.Image, palette: list[str]) -> float:
    """Returns the share of visible pixels painted with a colour of the palette."""
    colours = [parse_hex(colour) for colour in palette]
    visible = matching = 0
    for count, (*rgb, alpha) in image.getcolors(image.width * image.height):
        if alpha == 0:
            continue
        visible += count
        if any(all(abs(a - b) <= COLOUR_TOLERANCE for a, b in zip(rgb, colour)) for colour in colours):
            matching += count
    return matching / visible if visible else 1.0


def pack(sheets: dict[str, Image.Image]) -> Image.Image:
    """Stacks the animation sheets of a layer into one image."""
    packed = Image.new("RGBA", (COLUMNS * FRAME, len(ANIMATIONS) * DIRECTIONS * FRAME))
    for index, (name, frames) in enumerate(ANIMATIONS.items()):
        sheet = sheets[name]
        expected = (frames * FRAME, DIRECTIONS * FRAME)
        if sheet.size != expected:
            raise ImportProblem(f"{name} is {sheet.size}, expected {expected}")
        packed.paste(sheet, (0, index * DIRECTIONS * FRAME))
    return packed


class Source:
    """Files of the pinned commit, downloaded once into the cache."""

    def __init__(self, repository: str, commit: str, cache: Path) -> None:
        self.base = f"https://raw.githubusercontent.com/{repository}/{commit}/"
        self.cache = cache / commit

    def read(self, path: str) -> bytes:
        """Returns the content of a file, from the cache when it is there."""
        local = self.cache / path
        if local.is_file():
            return local.read_bytes()
        try:
            with urllib.request.urlopen(self.base + urllib.parse.quote(path), timeout=30) as response:
                content = response.read()
        except urllib.error.HTTPError as error:
            raise ImportProblem(f"{path}: HTTP {error.code}") from error
        except (OSError, http.client.HTTPException) as error:
            raise ImportProblem(f"{path}: {error}") from error
        local.parent.mkdir(parents=True, exist_ok=True)
        # Written aside and then renamed, so that an interrupted run never leaves half a file that looks complete.
        partial = local.with_name(local.name + ".part")
        partial.write_bytes(content)
        partial.replace(local)
        return content


def read_credits(source: Source) -> dict[str, dict[str, str]]:
    """Reads CREDITS.csv into a map from sprite path to its entry."""
    text = source.read("CREDITS.csv").decode("utf-8")
    rows = csv.DictReader(io.StringIO(text), skipinitialspace=True)
    return {row["filename"].strip(): {key: (value or "").strip() for key, value in row.items() if key} for row in rows}


def credit_lines(used: list[str], entries: dict[str, dict[str, str]], notes: list[str] | None = None) -> list[str]:
    """Builds the credits document, and fails on a file with no author or licence."""
    lines = [
        "# Character art credits",
        "",
        "The character sprites in this folder come from the Liberated Pixel Cup collection. "
        "They were repacked by `tools/pixelart/lpc_import.py`. "
        "Each one keeps the licences listed here, which are separate from the licence of the code.",
    ]
    for note in notes or []:
        lines += ["", note]
    uncredited = [
        path for path in sorted(used) if not all(entries.get(path, {}).get(key) for key in ("authors", "licenses"))
    ]
    if uncredited:
        raise ImportProblem("\n".join(f"{path} has no credit entry" for path in uncredited))
    for path in sorted(used):
        entry = entries[path]
        lines += ["", f"## {path}", "", f"- Authors: {entry['authors']}", f"- Licences: {entry['licenses']}"]
        lines += [f"- Source: <{url.strip()}>" for url in entry["urls"].split(",") if url.strip()]
    return lines


def read_sheets(
    source: Source, folder: str, variant: str | None, animations: tuple[str, ...] = tuple(ANIMATIONS)
) -> dict[str, Image.Image]:
    """Reads the animations of a layer, in a ready-made colour when the piece names one."""
    paths = {name: f"{folder}/{name}/{variant}.png" if variant else f"{folder}/{name}.png" for name in animations}
    return {
        name: Image.open(io.BytesIO(source.read(f"spritesheets/{path}"))).convert("RGBA")
        for name, path in paths.items()
    }


def check_palette(sheets: dict[str, Image.Image], colours: list[str], minimum: float) -> None:
    """Fails when an animation is drawn in other colours, which would make clothes change colour while walking."""
    for animation, image in sheets.items():
        share = coverage(image, colours)
        if share < minimum:
            raise ImportProblem(f"{animation} has {share:.0%} of its pixels in the declared palette")


def _layer_name(layer: dict[str, Any]) -> str:
    """Whether a layer of a wing is the front or the back one, which its source folder is named after."""
    return layer["source"].rsplit("/", 1)[-1]


class Importer:
    """Writes the sheets and collects what the catalogue and the credits need."""

    def __init__(self, config: dict[str, Any], source: Source, out: Path) -> None:
        self.source = source
        self.out = out
        self.bodies: dict[str, dict[str, str]] = config["bodies"]
        self.palettes = {
            name: json.loads(source.read(f"palette_definitions/{name}/{name}_ulpc.json")) for name in MATERIALS
        }
        self.used: set[str] = set()
        self.files: set[str] = set()
        # The kinds of wing whose flap was made, which the credits tell about.
        self.flaps: set[str] = set()

    def add(self, name: str, piece: dict[str, Any]) -> dict[str, Any]:
        """Imports a piece and returns its catalogue entry."""
        entry: dict[str, Any] = {
            "layers": [self._add_layer(name, index, layer, piece) for index, layer in enumerate(piece["layers"])]
        }
        if "dye" in piece:
            material, original = piece["dye"].split(":")
            entry["dye"] = {"material": material, "from": original}
        if piece.get("eyes"):
            entry["eyes"] = True
        if FLAP in piece:
            entry[FLAP] = True
        return entry

    def _add_layer(self, name: str, index: int, layer: dict[str, Any], piece: dict[str, Any]) -> dict[str, Any]:
        stem = name if index == 0 else f"{name}-{index + 1}"
        folders = {body: layer["source"].format(**parts) for body, parts in self.bodies.items()}
        shared = len(set(folders.values())) == 1
        files = {}
        for body, folder in folders.items():
            files[body] = f"{stem}.png" if shared else f"{stem}-{body}.png"
            if files[body] in self.files:
                continue
            sheets = read_sheets(self.source, folder, piece.get("variant"))
            if "dye" in piece:
                material, original = piece["dye"].split(":")
                minimum = MIN_PARTIAL_COVERAGE if piece.get("partial") else MIN_COVERAGE
                check_palette(sheets, self.palettes[material][original], minimum)
            packed = pack(sheets)
            if FLAP in piece:
                packed = self._add_flap(packed, layer, piece)
            packed.save(self.out / files[body], optimize=True)
            self.files.add(files[body])
            self.used.update(f"{folder}/{animation}.png" for animation in ANIMATIONS)
        return {"files": files, "z": layer["z"]}

    def _add_flap(self, packed: Image.Image, layer: dict[str, Any], piece: dict[str, Any]) -> Image.Image:
        """Puts the flap rows of a layer under its animations. The frames of one layer may come from another, so the
        sources of every layer of the piece are read."""
        kind = piece[FLAP]
        sheets = {_layer_name(other): self._flap_sources(other["source"], piece) for other in piece["layers"]}
        material, colours = WING_PALETTE
        art = wing_flap.Art(sheets, wing_flap.Ramp.of(self.palettes[material][colours]))
        rows = wing_flap.flap_rows(kind, _layer_name(layer), art)
        self.flaps.add(kind)
        result = Image.new("RGBA", (packed.width, packed.height + rows.height))
        result.paste(packed, (0, 0))
        result.paste(rows, (0, packed.height))
        return result

    def _flap_sources(self, folder: str, piece: dict[str, Any]) -> dict[str, Image.Image]:
        """Reads what the flap needs of a layer, checks what the animations do not read and records the files."""
        names = wing_flap.sources_of(piece[FLAP])
        sheets = read_sheets(self.source, folder, piece.get("variant"), names)
        extra = {name: sheet for name, sheet in sheets.items() if name not in ANIMATIONS}
        for name, sheet in extra.items():
            expected = (FLAP_ONLY_ANIMATIONS[name] * FRAME, DIRECTIONS * FRAME)
            if sheet.size != expected:
                raise ImportProblem(f"{name} is {sheet.size}, expected {expected}")
        material, colours = WING_PALETTE
        check_palette(extra, self.palettes[material][colours], MIN_COVERAGE)
        self.used.update(f"{folder}/{name}.png" for name in names)
        return sheets


def import_catalogue(config: dict[str, Any], source: Source, out: Path, catalogue_file: Path) -> None:
    """Writes every sheet, the catalogue and the credits, and reports every faulty piece at once."""
    entries = read_credits(source)
    out.mkdir(parents=True, exist_ok=True)
    importer = Importer(config, source, out)
    problems = []

    def attempt(name: str, piece: dict[str, Any]) -> dict[str, Any] | None:
        """Imports one piece, recording the reason instead of raising when it cannot be imported."""
        try:
            return importer.add(name, piece)
        except ImportProblem as problem:
            problems.append(f"{name}: {problem}")
            return None

    body = attempt("body", config["body"])
    pieces = {
        category: {name: attempt(f"{category}-{name}", piece) for name, piece in group.items()}
        for category, group in config["pieces"].items()
    }
    if problems:
        raise ImportProblem("\n".join(problems))
    notes = [wing_flap.CREDIT_NOTES[kind] for kind in sorted(importer.flaps)]
    credits_text = "\n".join(credit_lines(sorted(importer.used), entries, notes)) + "\n"
    for stale in out.glob("*.png"):
        if stale.name not in importer.files:
            stale.unlink()
            print(f"removed {stale.name}")
    catalogue = {
        "frame": FRAME,
        "columns": COLUMNS,
        "animations": ANIMATIONS,
        "palettes": importer.palettes,
        "body": body,
        "pieces": pieces,
    }
    catalogue_file.write_text(json.dumps(catalogue, indent=1) + "\n", encoding="utf-8", newline="\n")
    # The byte order mark makes browsers show accented names correctly when the server sends no charset.
    (out / "CREDITS.txt").write_text(credits_text, encoding="utf-8-sig", newline="\n")
    print(f"{len(importer.files)} sheets")


def main() -> int:
    """Runs the import and reports a problem without a traceback."""
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--out", type=Path, default=DEFAULT_OUT)
    parser.add_argument("--catalogue", type=Path, default=DEFAULT_CATALOGUE)
    parser.add_argument("--cache", type=Path, default=DEFAULT_CACHE)
    options = parser.parse_args()
    config = json.loads(PIECES_FILE.read_text(encoding="utf-8"))
    try:
        source = Source(config["repository"], config["commit"], options.cache)
        import_catalogue(config, source, options.out, options.catalogue)
    except ImportProblem as problem:
        print(f"error: {problem}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
