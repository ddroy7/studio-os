"""Suggest project <-> folder associations. Suggestions only: an administrator approves them."""
from __future__ import annotations

import re
from dataclasses import dataclass
from difflib import SequenceMatcher

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import FileRecord, MappingHistory, Project, ProjectAlias, ProjectFolderMapping, utcnow
from .paths import normalize_text

YEAR_RE = re.compile(r"^(19|20)\d{2}$")


@dataclass
class Suggestion:
    project_id: int | None
    confidence: float
    reason: str


def _strip_noise(name: str) -> str:
    n = normalize_text(name)
    tokens = [t for t in n.split(" ") if not YEAR_RE.match(t)]
    return " ".join(tokens)


def _compact(s: str) -> str:
    return re.sub(r"[^0-9a-zঀ-৿]", "", s.lower())


def suggest_for_folder(folder_name: str, projects: list[Project], aliases: dict[int, list[str]],
                       parent_hint: str = "") -> Suggestion:
    folder_n = _strip_noise(folder_name)
    folder_c = _compact(folder_name)
    best = Suggestion(None, 0.0, "No similar project name, alias or code found.")
    for p in projects:
        cands: list[tuple[float, str]] = []
        code_c = _compact(p.code)
        if code_c and len(code_c) >= 5 and code_c in folder_c:
            cands.append((0.98, f"Project code {p.code} appears in the folder name."))
        name_n = _strip_noise(p.name)
        if name_n and name_n == folder_n:
            cands.append((0.95, "Exact normalized project name match."))
        for al in aliases.get(p.id, []):
            al_n = _strip_noise(al)
            if al_n and al_n == folder_n:
                cands.append((0.92, f"Exact match with project alias '{al}'."))
            elif al_n and len(al_n) >= 4 and (al_n in folder_n):
                cands.append((0.82, f"Project alias '{al}' appears in the folder name."))
        if name_n:
            nt, ft = set(name_n.split()), set(folder_n.split())
            if nt and nt <= ft:
                cands.append((0.85, "All words of the project name appear in the folder name."))
            ratio = SequenceMatcher(None, name_n, folder_n).ratio()
            if ratio >= 0.6:
                cands.append((round(ratio * 0.85, 2), f"Text similarity {int(ratio * 100)}% with project name."))
        if parent_hint and cands:
            cands = [(c, r + f" (inside '{parent_hint}')") for c, r in cands]
        for conf, reason in cands:
            if conf > best.confidence:
                best = Suggestion(p.id, conf, reason)
    return best


def candidate_folders(db: Session, root_id: int) -> list[tuple[str, str, str]]:
    """Top-level folders (and children of year folders like '2025/'). Returns (rel_path, name, parent_hint)."""
    top = db.execute(select(FileRecord.rel_path, FileRecord.name).where(
        FileRecord.storage_root_id == root_id, FileRecord.is_dir.is_(True), FileRecord.parent_path == "",
        FileRecord.status == "active")).all()
    out = []
    for rel, name in top:
        if YEAR_RE.match(name.strip()):
            kids = db.execute(select(FileRecord.rel_path, FileRecord.name).where(
                FileRecord.storage_root_id == root_id, FileRecord.is_dir.is_(True), FileRecord.parent_path == rel,
                FileRecord.status == "active")).all()
            out.extend((r, n, name) for r, n in kids)
        else:
            out.append((rel, name, ""))
    return out


def refresh_suggestions(db: Session, root_id: int) -> int:
    """Create/refresh pending suggestions. Approved/rejected/excluded mappings are left untouched."""
    projects = list(db.execute(select(Project).where(Project.status != "archived")).scalars())
    aliases: dict[int, list[str]] = {}
    for a in db.execute(select(ProjectAlias)).scalars():
        aliases.setdefault(a.project_id, []).append(a.alias)
    existing = {m.rel_path: m for m in db.execute(
        select(ProjectFolderMapping).where(ProjectFolderMapping.storage_root_id == root_id)).scalars()}
    n = 0
    for rel, name, hint in candidate_folders(db, root_id):
        m = existing.get(rel)
        if m and m.status in {"approved", "rejected", "excluded"}:
            continue
        s = suggest_for_folder(name, projects, aliases, hint)
        if m is None:
            m = ProjectFolderMapping(storage_root_id=root_id, rel_path=rel)
            db.add(m)
            n += 1
        m.suggested_project_id = s.project_id
        m.confidence = s.confidence
        m.reason = s.reason
        m.status = "suggested" if s.project_id and s.confidence >= 0.5 else "pending"
    db.flush()
    return n


def apply_mapping(db: Session, mapping: ProjectFolderMapping, project_id: int | None, user_id: int | None,
                  action: str = "approved", note: str = "") -> None:
    old = mapping.project_id
    mapping.project_id = project_id if action == "approved" else None
    mapping.status = action
    mapping.decided_by = user_id
    mapping.decided_at = utcnow()
    db.add(MappingHistory(mapping_id=mapping.id, user_id=user_id, action=action, old_project_id=old,
                          new_project_id=mapping.project_id, note=note))
    db.flush()
    assign_projects_for_root(db, mapping.storage_root_id)


def assign_projects_for_root(db: Session, root_id: int) -> None:
    """Set file_records.project_id from the longest approved mapping prefix."""
    maps = sorted(db.execute(select(ProjectFolderMapping).where(
        ProjectFolderMapping.storage_root_id == root_id, ProjectFolderMapping.status == "approved")).scalars(),
        key=lambda m: -len(m.rel_path))
    for f in db.execute(select(FileRecord).where(FileRecord.storage_root_id == root_id)).scalars():
        pid = None
        for m in maps:
            if f.rel_path == m.rel_path or f.rel_path.startswith(m.rel_path + "/"):
                pid = m.project_id
                break
        if f.project_id != pid:
            f.project_id = pid
    db.flush()
