import warnings
from io import BytesIO

from PIL import Image, ImageOps, UnidentifiedImageError


def prepare_image(raw: bytes, max_bytes: int) -> bytes:
    if not raw or len(raw) > max_bytes:
        raise ValueError("Image is empty or too large")
    try:
        with warnings.catch_warnings():
            warnings.simplefilter("error", Image.DecompressionBombWarning)
            with Image.open(BytesIO(raw)) as source:
                if source.format not in {"JPEG", "PNG", "WEBP"}:
                    raise ValueError("Unsupported image format")
                if source.width * source.height > 25_000_000:
                    raise ValueError("Image dimensions are too large")
                image = ImageOps.exif_transpose(source).convert("RGB")
                image.thumbnail((1600, 1600))
                output = BytesIO()
                image.save(output, "JPEG", quality=85)  # Re-encode; do not forward EXIF/location metadata.
                return output.getvalue()
    except (
        UnidentifiedImageError,
        OSError,
        Image.DecompressionBombWarning,
        Image.DecompressionBombError,
    ) as exc:
        raise ValueError("Image could not be decoded") from exc
