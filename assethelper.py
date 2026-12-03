"""Convert source images into static game textures or animation sprite sheets."""

from __future__ import annotations

import argparse
import glob
import math
import sys
from pathlib import Path
from typing import Iterable, Iterator, Optional, Sequence, Tuple

from PIL import Image, ImageChops, ImageDraw, ImageOps


SUPPORTED_EXTENSIONS = {
    ".bmp",
    ".gif",
    ".jpeg",
    ".jpg",
    ".png",
    ".tif",
    ".tiff",
    ".webp",
}
DEFAULT_MAX_TEXTURE = 8192
DEFAULT_STATIC_MAX_SIZE = 1024
DEFAULT_FRAME_SIZE = (192, 192)
Resampling = Image.Resampling
Color = Tuple[int, int, int]


def parse_color(value: str) -> Optional[Color]:
    """Parse a #RGB or #RRGGBB background color; 'auto' and 'none' disable explicit keys."""
    normalized = value.strip().lower()
    if normalized in {"auto", "none"}:
        return None

    color = normalized.removeprefix("#")
    if len(color) == 3:
        color = "".join(component * 2 for component in color)
    if len(color) != 6:
        raise ValueError("background must be 'auto', 'none', #RGB, or #RRGGBB")

    try:
        return (
            int(color[0:2], 16),
            int(color[2:4], 16),
            int(color[4:6], 16),
        )
    except ValueError as error:
        raise ValueError("background color must contain hexadecimal digits") from error


def _parse_background(value: str) -> str:
    try:
        parse_color(value)
    except ValueError as error:
        raise argparse.ArgumentTypeError(str(error)) from error
    return value.lower()


def _parse_frame_size(value: str) -> tuple[int, int]:
    try:
        width, height = (int(part) for part in value.lower().split("x", maxsplit=1))
    except ValueError as error:
        raise argparse.ArgumentTypeError("frame size must be WIDTHxHEIGHT") from error
    if width < 1 or height < 1:
        raise argparse.ArgumentTypeError("frame dimensions must be positive")
    if width != height:
        raise argparse.ArgumentTypeError("frame size must be square")
    return width, height


def _key_background(image: Image.Image, color: Color, tolerance: int) -> Image.Image:
    candidate = Image.new("L", image.size, 0)
    for channel, component in zip(("R", "G", "B"), color):
        difference = ImageChops.difference(
            image.getchannel(channel), Image.new("L", image.size, component)
        )
        outside_tolerance = difference.point(
            lambda value: 255 if value > tolerance else 0
        )
        candidate = ImageChops.lighter(candidate, outside_tolerance)

    candidate = ImageChops.multiply(
        ImageChops.invert(candidate),
        image.getchannel("A").point(lambda alpha: 255 if alpha > 0 else 0),
    )
    background = candidate.copy()
    width, height = image.size
    for x in range(width):
        if background.getpixel((x, 0)) == 255:
            ImageDraw.floodfill(background, (x, 0), 0)
        if height > 1 and background.getpixel((x, height - 1)) == 255:
            ImageDraw.floodfill(background, (x, height - 1), 0)
    for y in range(1, height - 1):
        if background.getpixel((0, y)) == 255:
            ImageDraw.floodfill(background, (0, y), 0)
        if width > 1 and background.getpixel((width - 1, y)) == 255:
            ImageDraw.floodfill(background, (width - 1, y), 0)

    image.putalpha(
        ImageChops.multiply(
            image.getchannel("A"),
            ImageChops.invert(ImageChops.subtract(candidate, background)),
        )
    )
    return image


def _frame_layout(input_path: Path) -> tuple[int, tuple[int, int], int]:
    with Image.open(input_path) as source:
        start = 1 if source.info.get("default_image") else 0
        indices = range(start, source.n_frames)
        if not len(indices):
            raise ValueError(f"{input_path} contains no image frames")

        width = height = 0
        for index in indices:
            source.seek(index)
            frame_width, frame_height = ImageOps.exif_transpose(source).size
            width = max(width, frame_width)
            height = max(height, frame_height)
    return len(indices), (width, height), start


def _iter_processed_frames(
    input_path: Path,
    background: str,
    tolerance: int,
    canvas_size: tuple[int, int],
    start_index: int,
    *,
    first_only: bool = False,
) -> Iterator[Image.Image]:
    with Image.open(input_path) as source:
        indices = range(start_index, source.n_frames)
        if first_only:
            indices = range(start_index, start_index + 1)

        key_color = parse_color(background) if background not in {"auto", "none"} else None
        if background == "auto":
            source.seek(start_index)
            first = ImageOps.exif_transpose(source).convert("RGBA")
            corner = first.getpixel((0, 0))
            if corner[3] == 255:
                key_color = corner[:3]

        for index in indices:
            source.seek(index)
            frame = ImageOps.exif_transpose(source).convert("RGBA")
            if frame.size != canvas_size:
                canvas = Image.new("RGBA", canvas_size, (0, 0, 0, 0))
                canvas.alpha_composite(frame, (0, 0))
                frame = canvas
            if key_color is not None:
                frame = _key_background(frame, key_color, tolerance)
            yield frame


def _find_content_bounds(
    frames: Iterable[Image.Image],
) -> Optional[tuple[int, int, int, int]]:
    bounds = None
    for frame in frames:
        frame_bounds = frame.getchannel("A").getbbox()
        if frame_bounds:
            if bounds is None:
                bounds = frame_bounds
            else:
                left, top, right, bottom = bounds
                frame_left, frame_top, frame_right, frame_bottom = frame_bounds
                bounds = (
                    min(left, frame_left),
                    min(top, frame_top),
                    max(right, frame_right),
                    max(bottom, frame_bottom),
                )
    return bounds


def _resize_if_needed(
    image: Image.Image, max_texture: int, resampling: Image.Resampling
) -> Image.Image:
    scale = min(max_texture / image.width, max_texture / image.height, 1)
    if scale == 1:
        return image
    size = (max(1, int(image.width * scale)), max(1, int(image.height * scale)))
    return image.resize(size, resampling)


def _make_sheet(
    frames: Iterable[Image.Image],
    frame_count: int,
    bounds: tuple[int, int, int, int],
    columns: Optional[int],
    max_texture: int,
    resampling: Image.Resampling,
    frame_size: Optional[tuple[int, int]],
) -> Image.Image:
    source_width = bounds[2] - bounds[0]
    source_height = bounds[3] - bounds[1]
    if frame_size is None:
        frame_width = frame_height = max(source_width, source_height)
        content_width, content_height = source_width, source_height
        content_x = (frame_width - content_width) // 2
        content_y = (frame_height - content_height) // 2
    else:
        frame_width = frame_height = frame_size[0]
        content_scale = min(
            1,
            frame_width / source_width,
            frame_height / source_height,
        )
        content_width = max(1, int(source_width * content_scale))
        content_height = max(1, int(source_height * content_scale))
        content_x = (frame_width - content_width) // 2
        content_y = (frame_height - content_height) // 2

    if columns is None:
        columns = math.ceil(math.sqrt(frame_count))
    else:
        columns = min(columns, frame_count)

    rows = math.ceil(frame_count / columns)
    scale = min(
        1,
        max_texture / (frame_width * columns),
        max_texture / (frame_height * rows),
    )
    if scale < 1:
        frame_width = frame_height = max(1, int(frame_width * scale))
        content_width = max(1, int(content_width * scale))
        content_height = max(1, int(content_height * scale))
        content_x = int(content_x * scale)
        content_y = int(content_y * scale)

    sheet = Image.new(
        "RGBA", (frame_width * columns, frame_height * rows), (0, 0, 0, 0)
    )
    for index, frame in enumerate(frames):
        frame = frame.crop(bounds)
        if frame.size != (content_width, content_height):
            frame = frame.resize((content_width, content_height), resampling)
        cell = Image.new("RGBA", (frame_width, frame_height), (0, 0, 0, 0))
        cell.alpha_composite(frame, (content_x, content_y))
        sheet.alpha_composite(
            cell, ((index % columns) * frame_width, (index // columns) * frame_height)
        )
    return sheet


def convert_image(
    input_path: Path,
    output_path: Path,
    *,
    mode: str = "auto",
    columns: Optional[int] = None,
    background: str = "auto",
    tolerance: int = 15,
    crop: bool = True,
    max_texture: int = DEFAULT_MAX_TEXTURE,
    resampling: Image.Resampling = Resampling.NEAREST,
    frame_size: Optional[tuple[int, int]] = DEFAULT_FRAME_SIZE,
    static_max_size: int = DEFAULT_STATIC_MAX_SIZE,
    overwrite: bool = False,
) -> tuple[Image.Image, str]:
    """Convert one image, returning its output image and selected output mode."""
    if output_path.exists() and not overwrite:
        raise FileExistsError(f"{output_path} already exists (use --overwrite to replace it)")
    if not 0 <= tolerance <= 255:
        raise ValueError("tolerance must be between 0 and 255")
    if max_texture < 1:
        raise ValueError("maximum texture dimension must be positive")
    if static_max_size < 1:
        raise ValueError("maximum static image dimension must be positive")
    if columns is not None and columns < 1:
        raise ValueError("columns must be a positive integer")
    if frame_size is not None and (min(frame_size) < 1 or frame_size[0] != frame_size[1]):
        raise ValueError("frame dimensions must be positive and square")
    if mode not in {"auto", "image", "sheet"}:
        raise ValueError("mode must be 'auto', 'image', or 'sheet'")

    frame_count, canvas_size, start_index = _frame_layout(input_path)
    selected_mode = "sheet" if mode == "sheet" or (mode == "auto" and frame_count > 1) else "image"
    if selected_mode == "image":
        image = next(
            _iter_processed_frames(
                input_path,
                background.lower(),
                tolerance,
                canvas_size,
                start_index,
                first_only=True,
            )
        )
        if crop:
            bounds = image.getchannel("A").getbbox()
            if bounds is None:
                raise ValueError("the image is fully transparent after background removal")
            image = image.crop(bounds)
        output = _resize_if_needed(
            image, min(max_texture, static_max_size), resampling
        )
    else:
        frames = _iter_processed_frames(
            input_path,
            background.lower(),
            tolerance,
            canvas_size,
            start_index,
        )
        bounds = (
            _find_content_bounds(frames)
            if crop
            else (0, 0, canvas_size[0], canvas_size[1])
        )
        if bounds is None:
            raise ValueError("the image is fully transparent after background removal")
        output = _make_sheet(
            _iter_processed_frames(
                input_path,
                background.lower(),
                tolerance,
                canvas_size,
                start_index,
            ),
            frame_count,
            bounds,
            columns,
            max_texture,
            resampling,
            frame_size,
        )

    output_path.parent.mkdir(parents=True, exist_ok=True)
    output.save(output_path, format="PNG", optimize=True)
    return output, selected_mode


def _collect_inputs(inputs: Sequence[str], recursive: bool) -> list[Path]:
    candidates: list[Path] = []
    for value in inputs:
        path = Path(value)
        if path.is_dir():
            iterator = path.rglob("*") if recursive else path.iterdir()
            candidates.extend(
                item
                for item in iterator
                if item.is_file() and item.suffix.lower() in SUPPORTED_EXTENSIONS
            )
            continue

        matches = glob.glob(value)
        if matches:
            candidates.extend(Path(match) for match in matches if Path(match).is_file())
            continue

        if path.is_file():
            candidates.append(path)
        else:
            raise FileNotFoundError(f"input does not exist: {value}")

    unique = list(dict.fromkeys(path.resolve() for path in candidates))
    if not unique:
        raise FileNotFoundError("no input images found")
    return unique


def _parse_columns(value: str) -> Optional[int]:
    if value.lower() == "auto":
        return None
    try:
        columns = int(value)
    except ValueError as error:
        raise argparse.ArgumentTypeError("columns must be a positive integer or 'auto'") from error
    if columns < 1:
        raise argparse.ArgumentTypeError("columns must be a positive integer or 'auto'")
    return columns


def _build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description=(
            "Convert still images and animated image formats into PNG game textures. "
            "Animated inputs become sprite sheets with square frames arranged in a "
            "balanced multi-row grid by default."
        )
    )
    parser.add_argument(
        "inputs",
        nargs="*",
        help="image files, folders, or glob patterns (default: rawin/)",
    )
    parser.add_argument(
        "--output-dir",
        type=Path,
        default=Path(__file__).resolve().parent / "assets",
        help="asset root directory (default: this script's assets/ folder)",
    )
    parser.add_argument(
        "--output",
        type=Path,
        help="exact output PNG path; only valid with one input",
    )
    parser.add_argument("--mode", choices=("auto", "image", "sheet"), default="auto")
    parser.add_argument(
        "--columns",
        type=_parse_columns,
        default=None,
        metavar="N|auto",
        help="fixed number of columns; default: balanced multi-row grid",
    )
    parser.add_argument(
        "--background",
        type=_parse_background,
        default="auto",
        metavar="auto|none|#RRGGBB",
        help="background color to make transparent (default: opaque top-left pixel)",
    )
    parser.add_argument(
        "--tolerance",
        type=int,
        default=15,
        help="per-channel color-key tolerance from 0 to 255 (default: 15)",
    )
    parser.add_argument("--no-crop", action="store_true", help="keep the original frame bounds")
    parser.add_argument(
        "--max-texture",
        type=int,
        default=DEFAULT_MAX_TEXTURE,
        help=f"maximum output width and height in pixels (default: {DEFAULT_MAX_TEXTURE})",
    )
    parser.add_argument(
        "--frame-size",
        type=_parse_frame_size,
        default=DEFAULT_FRAME_SIZE,
        metavar="SIZExSIZE",
        help=(
            "fit each animation frame into this square transparent cell size "
            f"(default: {DEFAULT_FRAME_SIZE[0]}x{DEFAULT_FRAME_SIZE[1]})"
        ),
    )
    parser.add_argument(
        "--static-max-size",
        type=int,
        default=DEFAULT_STATIC_MAX_SIZE,
        metavar="PIXELS",
        help=(
            "maximum width or height for still images "
            f"(default: {DEFAULT_STATIC_MAX_SIZE})"
        ),
    )
    parser.add_argument(
        "--resampling",
        choices=("nearest", "bicubic", "lanczos"),
        default="nearest",
        help="filter used only when downscaling (default: nearest)",
    )
    parser.add_argument("--recursive", action="store_true", help="scan input folders recursively")
    parser.add_argument(
        "--overwrite", action="store_true", help="replace existing output files"
    )
    return parser


def main(argv: Optional[Sequence[str]] = None) -> int:
    parser = _build_parser()
    args = parser.parse_args(argv)
    try:
        inputs = args.inputs or [str(Path(__file__).resolve().parent / "rawin")]
        files = _collect_inputs(inputs, args.recursive)
        failed = False
        if args.output is not None and len(files) != 1:
            parser.error("--output requires exactly one input image")
        if not 0 <= args.tolerance <= 255:
            parser.error("--tolerance must be between 0 and 255")
        if args.max_texture < 1:
            parser.error("--max-texture must be positive")
        if args.static_max_size < 1:
            parser.error("--static-max-size must be positive")
        resampling = {
            "nearest": Resampling.NEAREST,
            "bicubic": Resampling.BICUBIC,
            "lanczos": Resampling.LANCZOS,
        }[args.resampling]
        for input_path in files:
            if args.output is not None:
                output_path = args.output
            else:
                try:
                    with Image.open(input_path) as source:
                        animated = source.n_frames > 1
                except OSError as error:
                    print(f"Error: cannot read {input_path}: {error}", file=sys.stderr)
                    failed = True
                    continue
                is_sheet = args.mode == "sheet" or (args.mode == "auto" and animated)
                folder = "animations" if is_sheet else "."
                output_path = args.output_dir / folder / f"{input_path.stem}.png"

            try:
                image, selected_mode = convert_image(
                    input_path,
                    output_path,
                    mode=args.mode,
                    columns=args.columns,
                    background=args.background,
                    tolerance=args.tolerance,
                    crop=not args.no_crop,
                    max_texture=args.max_texture,
                    resampling=resampling,
                    frame_size=args.frame_size,
                    static_max_size=args.static_max_size,
                    overwrite=args.overwrite,
                )
            except (OSError, ValueError) as error:
                print(f"Error: {input_path}: {error}", file=sys.stderr)
                failed = True
                continue
            print(
                f"{input_path} -> {output_path} "
                f"({selected_mode}, {image.width}x{image.height})"
            )
    except (FileNotFoundError, NotADirectoryError) as error:
        parser.error(str(error))
    return 1 if failed else 0


if __name__ == "__main__":
    raise SystemExit(main())
