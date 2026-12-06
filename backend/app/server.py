"""Server entry point with a single-instance lock on the data directory.

    python -m app.server            # from backend/
    DialogueStudioOS-Server.exe     # packaged
"""
from __future__ import annotations

import argparse
import os
import sys

from .config import APP_VERSION, get_settings


class InstanceLock:
    """OS-level exclusive lock: prevents two servers from using the same database simultaneously."""

    def __init__(self, path):
        self.path = path
        self.fh = None

    def acquire(self) -> bool:
        self.fh = open(self.path, "a+")
        try:
            if os.name == "nt":
                import msvcrt

                self.fh.seek(0)
                msvcrt.locking(self.fh.fileno(), msvcrt.LK_NBLCK, 1)
            else:
                import fcntl

                fcntl.flock(self.fh.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError:
            self.fh.close()
            self.fh = None
            return False
        self.fh.seek(0)
        self.fh.truncate()
        self.fh.write(str(os.getpid()))
        self.fh.flush()
        return True


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description="Dialogue Studio OS server")
    ap.add_argument("--port", type=int)
    ap.add_argument("--version", action="store_true")
    ap.add_argument("--migrate-only", action="store_true", help="Run database migrations (with pre-update backup) and exit")
    args = ap.parse_args(argv)
    if args.version:
        print(APP_VERSION)
        return 0
    s = get_settings()
    if args.migrate_only:
        from .services.bootstrap import migrate, seed_reference_data

        print(migrate())
        seed_reference_data()
        return 0
    lock = InstanceLock(s.data_dir / "server.lock")
    if not lock.acquire():
        print("Another Dialogue Studio OS server is already using this data folder:", s.data_dir, file=sys.stderr)
        return 3
    import uvicorn

    from .main import create_app

    port = args.port or s.file.port
    kw = {}
    if s.file.tls_cert and s.file.tls_key:
        kw = {"ssl_certfile": s.file.tls_cert, "ssl_keyfile": s.file.tls_key}
    print(f"Dialogue Studio OS {APP_VERSION} — data: {s.data_dir}")
    print(f"Listening on {s.bind_host}:{port} ({'office network' if s.file.lan_enabled else 'this computer only'})")
    uvicorn.run(create_app(), host=s.bind_host, port=port, log_level="warning", proxy_headers=False, **kw)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
