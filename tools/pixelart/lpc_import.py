"""Import the chosen LPC character layers, recoloured and packed into one sheet per layer.

Each output sheet is 576x1280: nine columns of 64 px frames and twenty rows, four directions (up, left, down, right) for each animation of ANIMATIONS in order. Unused cells stay transparent. Files are read from one pinned commit of the LPC generator and kept in a local cache, so a second run needs no network and gives identical files.

The script also writes manifest.json, which the game reads, and CREDITS.txt, which the credits page links to, taken from the CREDITS.csv of the project. A layer with no credit entry, or with a missing animation, stops the import.

usage: python -I tools/pixelart/lpc_import.py [--out <folder>] [--cache <folder>]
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

from PIL import Image

HERE = Path(__file__).resolve().parent
REPO = HERE.parent.parent
LAYERS_FILE = HERE / "lpc_layers.json"
DEFAULT_OUT = REPO / "client" / "public" / "assets" / "lpc"
DEFAULT_CACHE = HERE / ".cache"

FRAME = 64
COLUMNS = 9
DIRECTIONS = 4
# Frames per animation, in the row order of the packed sheet.
ANIMATIONS = {"idle": 2, "walk": 9, "run": 8, "sit": 3, "emote": 3}
COLOUR_TOLERANCE = 1
# Share of the visible pixels that must belong to the source palette. A head also has eye colours, so it stays below 1.
MIN_COVERAGE = 0.9

Rgb = tuple[int, int, int]


class ImportProblem(Exception):
    """A layer that cannot be imported, with the reason."""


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


def recolour(image: Image.Image, source: list[str], target: list[str]) -> Image.Image:
    """Replaces each source colour with the target colour at the same position, and leaves other colours alone."""
    pairs = [(parse_hex(a), parse_hex(b)) for a, b in zip(source, target, strict=True)]
    result = image.copy()
    pixels = result.load()
    for y in range(result.height):
        for x in range(result.width):
            red, green, blue, alpha = pixels[x, y]
            if alpha == 0:
                continue
            for old, new in pairs:
                if all(abs(a - b) <= COLOUR_TOLERANCE for a, b in zip((red, green, blue), old)):
                    pixels[x, y] = (*new, alpha)
                    break
    return result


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


def credit_lines(used: list[str], entries: dict[str, dict[str, str]]) -> list[str]:
    """Builds the credits document, and fails on a file with no author or licence."""
    lines = [
        "# Character art credits",
        "",
        "The character sprites in this folder come from the Liberated Pixel Cup collection. They were recoloured and repacked by `tools/pixelart/lpc_import.py`. Each one keeps the licences listed here, which are separate from the licence of the code.",
    ]
    for path in sorted(used):
        entry = entries.get(path)
        if not entry or not entry["authors"] or not entry["licenses"]:
            raise ImportProblem(f"{path} has no credit entry")
        lines += ["", f"## {path}", "", f"- Authors: {entry['authors']}", f"- Licences: {entry['licenses']}"]
        lines += [f"- Source: <{url.strip()}>" for url in entry["urls"].split(",") if url.strip()]
    return lines


def import_layers(config: dict, source: Source, out: Path) -> None:
    """Writes every sheet, the manifest and the credits."""
    entries = read_credits(source)
    out.mkdir(parents=True, exist_ok=True)
    used: list[str] = []
    manifest = {
        "frame": FRAME,
        "columns": COLUMNS,
        "animations": ANIMATIONS,
        "layers": {name: {"file": f"{name}.png", "z": layer["z"]} for name, layer in config["layers"].items()},
    }
    for name, layer in config["layers"].items():
        sheets = {}
        for animation in ANIMATIONS:
            folder = f"{layer['source']}/{animation}"
            used.append(f"{folder}.png")
            path = f"{folder}/{layer['variant']}.png" if "variant" in layer else f"{folder}.png"
            sheets[animation] = Image.open(io.BytesIO(source.read(f"spritesheets/{path}"))).convert("RGBA")
        if "recolor" in layer:
            rule = layer["recolor"]
            material = rule["material"]
            palettes = json.loads(source.read(f"palette_definitions/{material}/{material}_ulpc.json"))
            original = palettes[rule["from"]]
            for animation, image in sheets.items():
                # Some layers are drawn in different colours per animation, which would make clothes change colour.
                if coverage(image, original) < MIN_COVERAGE:
                    raise ImportProblem(f"{name}: {animation} is not painted in the {material} palette {rule['from']}")
                sheets[animation] = recolour(image, original, palettes[rule["to"]])
        sheet = pack(sheets)
        sheet.save(out / f"{name}.png", optimize=True)
        print(f"{name}.png")
    for stale in out.glob("*.png"):
        if stale.stem not in config["layers"]:
            stale.unlink()
            print(f"removed {stale.name}")
    (out / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8", newline="\n")
    # The byte order mark makes browsers show accented names correctly when the server sends no charset.
    credits_text = "\n".join(credit_lines(sorted(set(used)), entries)) + "\n"
    (out / "CREDITS.txt").write_text(credits_text, encoding="utf-8-sig", newline="\n")


def main() -> int:
    """Runs the import and reports a problem without a traceback."""
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--out", type=Path, default=DEFAULT_OUT)
    parser.add_argument("--cache", type=Path, default=DEFAULT_CACHE)
    options = parser.parse_args()
    config = json.loads(LAYERS_FILE.read_text(encoding="utf-8"))
    try:
        import_layers(config, Source(config["repository"], config["commit"], options.cache), options.out)
    except ImportProblem as problem:
        print(f"error: {problem}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
