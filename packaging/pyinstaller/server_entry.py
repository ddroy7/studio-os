"""Frozen entry point for DialogueStudioOS-Server(.exe)."""
import multiprocessing
import sys

from app.server import main

if __name__ == "__main__":
    multiprocessing.freeze_support()
    sys.exit(main())
