"""Build the pinned Linux/Python 3.13 decoder layer outside the repository."""
from pathlib import Path
import subprocess
import sys
import tempfile
import zipfile

destination = Path(sys.argv[1]).resolve()
with tempfile.TemporaryDirectory(prefix="poetree-image-layer-") as directory:
    target = Path(directory) / "python"
    subprocess.run([sys.executable, "-m", "pip", "install", "--disable-pip-version-check", "--no-compile",
        "--platform", "manylinux_2_28_x86_64", "--implementation", "cp", "--python-version", "313", "--abi", "cp313",
        "--only-binary=:all:", "--no-deps", "--target", str(target), "Pillow==13.0.0"], check=True)
    with zipfile.ZipFile(destination, "w", zipfile.ZIP_DEFLATED) as archive:
        for file in sorted(target.rglob("*")):
            if file.is_file():
                entry = zipfile.ZipInfo(file.relative_to(directory).as_posix(), date_time=(2026, 1, 1, 0, 0, 0))
                entry.external_attr = 0o644 << 16
                archive.writestr(entry, file.read_bytes(), compress_type=zipfile.ZIP_DEFLATED)
