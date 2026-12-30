#!/usr/bin/env bash
# Usage: bash scripts/prepare-watermark-ocr.sh ABSOLUTE_NEW_VENV [OFFLINE_ARTIFACT_DIR]
set -euo pipefail
[[ $# -ge 1 && $# -le 2 && $1 = /* && ! -e $1 && ! -L $1 ]] || { printf 'Expected a new absolute venv path\n' >&2; exit 2; }
venv=$1
artifacts=${2:-}
scripts=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)
[[ $(uname -m) = x86_64 ]] || { printf 'This lock is for Linux x86_64\n' >&2; exit 2; }
/usr/bin/python3 -c 'import sys; assert sys.platform == "linux" and sys.version_info[:2] == (3, 14)'
command -v uv >/dev/null
command -v bwrap >/dev/null
umask 022
/usr/bin/python3 -m venv --without-pip "$venv"
options=(--default-index https://pypi.org/simple)
if [[ -n $artifacts ]]; then
    options=(--offline --no-index --find-links "$artifacts/wheels")
fi
uv pip sync --python "$venv/bin/python" --require-hashes --only-binary :all: \
    "${options[@]}" "$scripts/watermark-ocr.requirements.txt"
models=$("$venv/bin/python" -I -B -c 'from pathlib import Path; import rapidocr; print(Path(rapidocr.__file__).resolve().parent / "models")')
base=https://www.modelscope.cn/models/RapidAI/RapidOCR/resolve/v3.10.0/onnx/PP-OCRv6
install_model() {
    local name=$1 part=$2 hash=$3 tmp
    tmp=$(mktemp "$models/.model.XXXXXXXX")
    if [[ -n $artifacts ]]; then
        cp -- "$artifacts/model-picker/$name" "$tmp"
    else
        curl --fail --silent --show-error --location --proto '=https' --proto-redir '=https' --max-time 90 --output "$tmp" "$base/$part/$name"
    fi
    printf '%s  %s\n' "$hash" "$tmp" | sha256sum -c --status
    chmod 0644 "$tmp"
    mv -f -- "$tmp" "$models/$name"
}
install_model PP-OCRv6_det_tiny.onnx det f42c0fbd294d95eac1a550e131b277dac97462c8025fa4b6c3cec1b7894bd3d5
install_model PP-OCRv6_rec_tiny.onnx rec e16e242de5937ad92609223f19bc2aff3727ee40b095f996907c24749bad251b
( cd "$models" && printf '%s\n' 'e47acedf663230f8863ff1ab0e64dd2d82b838fceb5957146dab185a89d6215c  ch_ppocr_mobile_v2.0_cls_mobile.onnx' | sha256sum -c )
uv pip check --python "$venv/bin/python"
printf 'Prepared OCR interpreter: %s\n' "$venv/bin/python"
