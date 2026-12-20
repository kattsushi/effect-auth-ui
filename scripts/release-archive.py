"""Package and restore immutable, version-prefixed static files on the CI runner."""
import re
import sys
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED

operation, version, source, target = sys.argv[1:]
if not re.fullmatch(r"\d+\.\d+\.\d+-beta\.\d+", version):
    sys.exit("Invalid archive version")

if operation == "pack":
    root = Path(source)
    with ZipFile(target, "x", ZIP_DEFLATED) as archive:
        for path in sorted(root.rglob("*")):
            if path.is_symlink():
                sys.exit("Unexpected link")
            if path.is_file():
                archive.writestr(f"{version}/{path.relative_to(root)}", path.read_bytes())
elif operation == "restore":
    root = Path(target) / version
    with ZipFile(source) as archive:
        entries = archive.infolist()
        if not 0 < len(entries) <= 20000:
            sys.exit("Invalid archive size")
        for entry in entries:
            parts = entry.filename.split("/")
            if (parts[0] != version or len(parts) < 2 or "\\" in entry.filename
                    or any(not part or part.startswith(".") for part in parts)
                    or entry.file_size > 25 * 1024 * 1024):
                sys.exit("Invalid archive member")
        root.mkdir(parents=True, exist_ok=False)
        for entry in entries:
            path = Path(target) / entry.filename
            path.parent.mkdir(parents=True, exist_ok=True)
            with path.open("xb") as output:
                output.write(archive.read(entry))
else:
    sys.exit("Expected pack or restore")
