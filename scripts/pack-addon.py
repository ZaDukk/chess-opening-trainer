"""Zips the Anki add-on. Its files must sit at the top level of the archive."""
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile

source = Path(__file__).parent.parent / "anki-addon" / "chess_breaks"
target = source.with_suffix(".ankiaddon")
with ZipFile(target, "w", ZIP_DEFLATED) as archive:
    for file in sorted(source.iterdir()):
        if file.is_file():
            archive.write(file, file.name)
print(target)
