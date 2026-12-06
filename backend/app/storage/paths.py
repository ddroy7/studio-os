"""Safe path handling, file categorisation and revision detection.

Security rules:
* Every on-disk access goes through ``safe_join`` which rejects absolute paths, '..' segments,
  NUL bytes and anything whose *real* path (symlinks resolved) escapes the real storage root.
* Scans never follow symbolic links.
"""
from __future__ import annotations

import os
import re
import unicodedata
from pathlib import Path

CATEGORIES: dict[str, set[str]] = {
    "cad": {"dwg", "dxf", "dgn"},
    "bim": {"rvt", "rfa", "ifc"},
    "model3d": {"skp", "3dm", "obj", "fbx", "blend", "max"},
    "document": {"pdf", "docx", "doc", "xlsx", "xls", "pptx", "ppt", "csv", "txt", "md", "rtf"},
    "graphics": {"ai", "psd", "indd", "svg"},
    "image": {"jpg", "jpeg", "png", "tif", "tiff", "webp", "gif", "bmp"},
    "archive": {"zip", "7z", "rar"},
}
EXT_TO_CATEGORY = {ext: cat for cat, exts in CATEGORIES.items() for ext in exts}

PREVIEWABLE = {
    "pdf": "application/pdf", "png": "image/png", "jpg": "image/jpeg", "jpeg": "image/jpeg",
    "webp": "image/webp", "gif": "image/gif", "txt": "text/plain; charset=utf-8", "csv": "text/plain; charset=utf-8",
    "md": "text/plain; charset=utf-8",
}
# SVG is deliberately NOT previewed inline (can carry script). It downloads as an attachment.

IGNORED_NAMES = {".ds_store", "thumbs.db", "desktop.ini", ".spotlight-v100", ".trashes", ".fseventsd",
                 "$recycle.bin", "system volume information", "@eadir", ".appledouble"}
IGNORED_PREFIXES = ("~$", "._", ".~lock")
IGNORED_SUFFIXES = (".tmp", ".bak.tmp", ".dwl", ".dwl2", ".lck")

REVISION_PATTERNS = [
    re.compile(r"(?:^|[-_ .])R(?:EV)?[-_ ]?(\d{1,3})(?=$|[-_ .])", re.I),
    re.compile(r"(?:^|[-_ .])rev(?:ision)?[-_ ]?([A-Z]|\d{1,3})(?=$|[-_ .])", re.I),
    re.compile(r"(?:^|[-_ .])v(\d{1,3})(?=$|[-_ .])", re.I),
]


class UnsafePathError(ValueError):
    pass


def normalize_rel(rel: str) -> str:
    rel = (rel or "").replace("\\", "/")
    if "\x00" in rel:
        raise UnsafePathError("NUL byte in path")
    parts = [p for p in rel.split("/") if p not in ("", ".")]
    if any(p == ".." for p in parts):
        raise UnsafePathError("Parent directory segments are not allowed")
    if rel.startswith("/") or re.match(r"^[a-zA-Z]:", rel):
        raise UnsafePathError("Absolute paths are not allowed")
    return "/".join(parts)


def safe_join(root: str, rel: str) -> Path:
    """Join rel under root and verify the real path stays inside the real root."""
    rel_n = normalize_rel(rel)
    root_real = os.path.realpath(root)
    target = os.path.join(root_real, *rel_n.split("/")) if rel_n else root_real
    target_real = os.path.realpath(target)
    try:
        common = os.path.commonpath([os.path.normcase(root_real), os.path.normcase(target_real)])
    except ValueError as exc:  # different drives on Windows
        raise UnsafePathError("Path escapes storage root") from exc
    if common != os.path.normcase(root_real):
        raise UnsafePathError("Path escapes storage root (symbolic link or traversal)")
    return Path(target_real)


def category_for(name: str) -> tuple[str, str]:
    ext = name.rsplit(".", 1)[-1].lower() if "." in name else ""
    return ext, EXT_TO_CATEGORY.get(ext, "other")


def is_ignored(name: str) -> bool:
    low = name.lower()
    return low in IGNORED_NAMES or low.startswith(IGNORED_PREFIXES) or low.endswith(IGNORED_SUFFIXES)


def detect_revision(name: str) -> str:
    stem = name.rsplit(".", 1)[0]
    for pat in REVISION_PATTERNS:
        m = pat.search(stem)
        if m:
            val = m.group(1).upper()
            return f"R{int(val):02d}" if val.isdigit() else val
    return ""


def revision_base(name: str) -> str:
    """Filename with revision token removed, used to group revisions of the same document."""
    stem = name.rsplit(".", 1)[0]
    for pat in REVISION_PATTERNS:
        stem = pat.sub("", stem)
    return stem.strip(" -_.").lower()


def normalize_text(s: str) -> str:
    s = unicodedata.normalize("NFKC", s).lower()
    s = re.sub(r"[_\-.()\[\]]+", " ", s)
    s = re.sub(r"\s+", " ", s).strip()
    return s
