"""OCR a bounded, local image from stdin. Never interpret text as a URL."""

import io
import json
import math
import sys
import warnings
from pathlib import Path

from PIL import Image, ImageOps

MAX_BYTES = 10 * 1024 * 1024
MAX_PIXELS = 32_000_000
MAX_EDGE = 1600


def read_photo(expected_format):
    data = sys.stdin.buffer.read(MAX_BYTES + 1)
    if not data or len(data) > MAX_BYTES:
        raise ValueError("image bytes out of bounds")
    Image.MAX_IMAGE_PIXELS = MAX_PIXELS
    with warnings.catch_warnings():
        warnings.simplefilter("error", Image.DecompressionBombWarning)
        with Image.open(io.BytesIO(data), formats=[expected_format]) as image:
            if (image.format != expected_format or image.width * image.height > MAX_PIXELS
                    or min(image.size) < 24 or max(image.size) > 16_000 or getattr(image, "n_frames", 1) != 1):
                raise ValueError("image out of bounds")
            if expected_format == "JPEG":
                image.draft("RGB", (MAX_EDGE, MAX_EDGE))
            image.thumbnail((MAX_EDGE, MAX_EDGE))
            image = ImageOps.exif_transpose(image)
            if "A" in image.getbands() or "transparency" in image.info:
                rgba = image.convert("RGBA")
                rgb = Image.new("RGB", rgba.size, "white")
                rgb.paste(rgba, mask=rgba.getchannel("A"))
                return rgb
            return image.convert("RGB")


def recognize(image):
    import cv2
    import numpy as np
    import rapidocr

    cv2.setNumThreads(1)
    models = Path(rapidocr.__file__).resolve().parent / "models"
    paths = {"Det": models / "PP-OCRv6_det_tiny.onnx",
             "Cls": models / "ch_ppocr_mobile_v2.0_cls_mobile.onnx",
             "Rec": models / "PP-OCRv6_rec_tiny.onnx"}
    if not all(path.is_file() for path in paths.values()):
        raise RuntimeError("local OCR models are missing")
    ocr = rapidocr.RapidOCR(params={
        **{f"{key}.model_path": str(path) for key, path in paths.items()},
        "Global.log_level": "error",
        "Global.text_score": 0.55,
        "Global.max_side_len": MAX_EDGE,
        "Det.model_type": rapidocr.ModelType.TINY,
        "Rec.model_type": rapidocr.ModelType.TINY,
        "Det.limit_side_len": 832,
        "Det.limit_type": "max",
        "Det.max_candidates": 350,
        "EngineConfig.onnxruntime.intra_op_num_threads": 1,
        "EngineConfig.onnxruntime.inter_op_num_threads": 1,
    })
    frame = cv2.cvtColor(np.asarray(image), cv2.COLOR_RGB2BGR)
    # Keep a full-frame pass for watermarks anywhere; a lower crop improves small corner text.
    lower = frame[frame.shape[0] * 2 // 5:, :frame.shape[1] * 4 // 5]
    passes = []
    for region in (frame, lower):
        result = ocr(region)
        rows = []
        if result.txts is not None and result.scores is not None:
            for text, score in zip(result.txts[:160], result.scores[:160]):
                if text and math.isfinite(score):
                    rows.append({"text": text[:400], "confidence": float(score)})
        passes.append(rows)
    return passes


def main():
    if len(sys.argv) != 2 or sys.argv[1] not in {"JPEG", "PNG", "WEBP"}:
        return 1
    try:
        photo = read_photo(sys.argv[1])
    except (ValueError, OSError, SyntaxError,
            Image.DecompressionBombWarning, Image.DecompressionBombError):
        return 2
    output = recognize(photo)
    print(json.dumps({"passes": output}, ensure_ascii=False, allow_nan=False), flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
