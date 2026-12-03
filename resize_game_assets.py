"""Reduce game-used textures while keeping sprite-sheet frame layouts intact."""

from __future__ import annotations

import argparse
import math
import os
import tempfile
from dataclasses import dataclass
from pathlib import Path
from typing import Optional, Sequence

from PIL import Image


ROOT = Path(__file__).resolve().parent
RESAMPLING = Image.Resampling.NEAREST
STANDARD_FRAME_SIZE = 192
DOOR_FRAME_SIZE = 256


@dataclass(frozen=True)
class SpriteSheet:
    path: Path
    frame_count: int
    columns: int
    frame_size: int


GAME_SHEETS = (
    SpriteSheet(Path("assets/animations/DanBlink.png"), 10, 4, STANDARD_FRAME_SIZE),
    SpriteSheet(Path("assets/animations/DanRun.png"), 12, 4, STANDARD_FRAME_SIZE),
    SpriteSheet(Path("assets/animations/DanHurt.png"), 14, 4, STANDARD_FRAME_SIZE),
    SpriteSheet(Path("assets/animations/DavenTake.png"), 7, 3, STANDARD_FRAME_SIZE),
    SpriteSheet(Path("assets/animations/DynamiteExplode.png"), 15, 4, STANDARD_FRAME_SIZE),
    SpriteSheet(Path("assets/animations/HealthRegen.png"), 14, 4, STANDARD_FRAME_SIZE),
    SpriteSheet(Path("assets/animations/TileDoorOpenAnim.png"), 13, 4, DOOR_FRAME_SIZE),
    SpriteSheet(Path("assets/animations/CragAppear.png"), 217, 15, STANDARD_FRAME_SIZE),
)
GAME_IMAGES = ((Path("assets/TileSafe.png"), (128, 128)),)


def resize_sprite_sheet(
    source: Image.Image,
    frame_count: int,
    columns: int,
    frame_size: int,
) -> Image.Image:
    if frame_count < 1 or columns < 1 or frame_size < 1:
        raise ValueError("frame count, columns, and frame size must be positive")
    columns = min(columns, frame_count)
    rows = math.ceil(frame_count / columns)
    if source.width % columns or source.height % rows:
        raise ValueError("sprite sheet dimensions must divide evenly into its grid")

    source_cell_width = source.width // columns
    source_cell_height = source.height // rows
    if source_cell_width != source_cell_height:
        raise ValueError("source sprite-sheet cells must be square")

    output = Image.new(
        "RGBA",
        (columns * frame_size, rows * frame_size),
        (0, 0, 0, 0),
    )
    source = source.convert("RGBA")
    for index in range(frame_count):
        column = index % columns
        row = index // columns
        cell = source.crop(
            (
                column * source_cell_width,
                row * source_cell_height,
                (column + 1) * source_cell_width,
                (row + 1) * source_cell_height,
            )
        )
        cell = cell.resize((frame_size, frame_size), RESAMPLING)
        output.alpha_composite(cell, (column * frame_size, row * frame_size))
    return output


def _replace_png(path: Path, image: Image.Image) -> None:
    temporary_path: Optional[Path] = None
    try:
        with tempfile.NamedTemporaryFile(
            dir=path.parent, suffix=".png", delete=False
        ) as temporary:
            temporary_path = Path(temporary.name)
        image.save(temporary_path, format="PNG", optimize=True)
        os.replace(temporary_path, path)
    finally:
        if temporary_path is not None and temporary_path.exists():
            temporary_path.unlink()


def resize_game_assets(root: Path = ROOT, dry_run: bool = False) -> list[str]:
    results = []
    for asset in GAME_SHEETS:
        path = root / asset.path
        with Image.open(path) as source:
            original_size = source.size
            resized = resize_sprite_sheet(
                source, asset.frame_count, asset.columns, asset.frame_size
            )
        if not dry_run:
            _replace_png(path, resized)
        results.append(
            f"{path}: {original_size[0]}x{original_size[1]} -> "
            f"{resized.width}x{resized.height}"
        )

    for relative_path, size in GAME_IMAGES:
        path = root / relative_path
        with Image.open(path) as source:
            original_size = source.size
            resized = source.convert("RGBA").resize(size, RESAMPLING)
        if not dry_run:
            _replace_png(path, resized)
        results.append(
            f"{path}: {original_size[0]}x{original_size[1]} -> "
            f"{resized.width}x{resized.height}"
        )
    return results


def main(argv: Optional[Sequence[str]] = None) -> int:
    parser = argparse.ArgumentParser(
        description=(
            "Downscale game-used sprite sheets and textures with nearest-neighbor "
            "resampling while preserving their frame grids."
        )
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="report target dimensions without changing files",
    )
    args = parser.parse_args(argv)
    try:
        for result in resize_game_assets(dry_run=args.dry_run):
            print(result)
    except (OSError, ValueError) as error:
        parser.error(str(error))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
