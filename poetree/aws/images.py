"""Fully decode untrusted JPEGs and store fresh pixels without uploaded metadata."""
from io import BytesIO
import warnings
from PIL import Image, ImageOps, UnidentifiedImageError

Image.MAX_IMAGE_PIXELS = 12000000


def sanitize_image(value, avatar=False):
    maximum = 108000 if avatar else 450000
    if not isinstance(value, str) or len(value) > maximum * 4 // 3 + 100 or not value.startswith("data:image/jpeg;base64,"):
        raise ValueError("Choose a smaller JPEG image.")
    try:
        binary = base64.b64decode(value.split(",", 1)[1], validate=True)
        if not 4 <= len(binary) <= maximum: raise ValueError()
        with warnings.catch_warnings():
            warnings.simplefilter("error", Image.DecompressionBombWarning)
            with Image.open(BytesIO(binary), formats=["JPEG"]) as image:
                if image.format != "JPEG" or min(image.size) < 1 or max(image.size) > (2048 if avatar else 4096): raise ValueError()
                image.verify()
            with Image.open(BytesIO(binary), formats=["JPEG"]) as image:
                image.load()
                pixels = ImageOps.exif_transpose(image).convert("RGB")
                pixels.thumbnail((256, 256) if avatar else (1600, 1600))
                clean = Image.new("RGB", pixels.size)
                clean.paste(pixels)
                output = BytesIO()
                clean.save(output, format="JPEG", quality=82, optimize=True)
                result = output.getvalue()
        if len(result) > maximum: raise ValueError()
        return result
    except (ValueError, OSError, SyntaxError, UnidentifiedImageError, Image.DecompressionBombError, Image.DecompressionBombWarning, binascii.Error) as error:
        raise ValueError("This image cannot be safely decoded. Choose a smaller JPEG image.") from error
