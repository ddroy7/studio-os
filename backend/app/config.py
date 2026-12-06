"""Runtime configuration.

Business data never lives in the source tree in production. Resolution order for the
data directory:

1. ``DSOS_DATA_DIR`` environment variable
2. Frozen (packaged) build with ``portable.flag`` next to the executable -> ``<exe dir>/data``
3. Frozen build on Windows -> ``%PROGRAMDATA%\\DialogueStudioOS``
4. Frozen build elsewhere -> ``~/.local/share/DialogueStudioOS``
5. Running from source -> ``<repo>/.data`` (git-ignored)
"""
from __future__ import annotations

import json
import os
import secrets
import sys
from dataclasses import asdict, dataclass, field
from pathlib import Path

APP_NAME = "Dialogue Studio OS"
APP_VERSION = "0.1.0"
DEFAULT_PORT = 8780

FROZEN = getattr(sys, "frozen", False)


def repo_root() -> Path:
    return Path(__file__).resolve().parents[2]


def bundle_root() -> Path:
    """Where bundled read-only resources (frontend build, brand assets, migrations) live."""
    if FROZEN:
        return Path(getattr(sys, "_MEIPASS", Path(sys.executable).parent))
    return repo_root()


def default_data_dir() -> Path:
    env = os.environ.get("DSOS_DATA_DIR")
    if env:
        return Path(env).expanduser().resolve()
    if FROZEN:
        exe_dir = Path(sys.executable).resolve().parent
        if (exe_dir / "portable.flag").exists():
            return exe_dir / "data"
        if os.name == "nt":
            return Path(os.environ.get("PROGRAMDATA", r"C:\ProgramData")) / "DialogueStudioOS"
        return Path.home() / ".local" / "share" / "DialogueStudioOS"
    return repo_root() / ".data"


@dataclass
class FileConfig:
    """Persisted in <data>/configuration/config.json. Edited by the setup wizard and settings."""

    host: str = "127.0.0.1"
    port: int = DEFAULT_PORT
    lan_enabled: bool = False
    database_path: str = ""  # empty -> <data>/database/dsos.sqlite3
    backup_dir: str = ""  # empty -> <data>/backups
    secret_key: str = field(default_factory=lambda: secrets.token_hex(32))
    session_hours: int = 12
    max_upload_mb: int = 512
    tls_cert: str = ""
    tls_key: str = ""


class Settings:
    def __init__(self, data_dir: Path | None = None):
        self.data_dir = Path(data_dir) if data_dir else default_data_dir()
        self.config_dir = self.data_dir / "configuration"
        self.config_file = self.config_dir / "config.json"
        for sub in ("database", "configuration", "uploads", "issued-documents", "backups", "logs", "tmp"):
            (self.data_dir / sub).mkdir(parents=True, exist_ok=True)
        self.file = self._load()

    def _load(self) -> FileConfig:
        if self.config_file.exists():
            raw = json.loads(self.config_file.read_text("utf-8"))
            known = {k: v for k, v in raw.items() if k in FileConfig.__dataclass_fields__}
            cfg = FileConfig(**known)
        else:
            cfg = FileConfig()
            self.config_file.write_text(json.dumps(asdict(cfg), indent=2), "utf-8")
        return cfg

    def save(self) -> None:
        self.config_file.write_text(json.dumps(asdict(self.file), indent=2), "utf-8")

    # Derived paths -------------------------------------------------------
    @property
    def database_path(self) -> Path:
        return Path(self.file.database_path) if self.file.database_path else self.data_dir / "database" / "dsos.sqlite3"

    @property
    def database_url(self) -> str:
        return f"sqlite:///{self.database_path.as_posix()}"

    @property
    def backup_dir(self) -> Path:
        p = Path(self.file.backup_dir) if self.file.backup_dir else self.data_dir / "backups"
        p.mkdir(parents=True, exist_ok=True)
        return p

    @property
    def uploads_dir(self) -> Path:
        return self.data_dir / "uploads"

    @property
    def issued_dir(self) -> Path:
        return self.data_dir / "issued-documents"

    @property
    def logs_dir(self) -> Path:
        return self.data_dir / "logs"

    @property
    def tmp_dir(self) -> Path:
        return self.data_dir / "tmp"

    @property
    def bind_host(self) -> str:
        # LAN binding only after an explicit administrator action recorded in config.
        return "0.0.0.0" if self.file.lan_enabled else "127.0.0.1"

    @property
    def secure_cookies(self) -> bool:
        return bool(self.file.tls_cert and self.file.tls_key)


_settings: Settings | None = None


def get_settings() -> Settings:
    global _settings
    if _settings is None:
        _settings = Settings()
    return _settings


def set_settings(s: Settings) -> None:
    global _settings
    _settings = s
