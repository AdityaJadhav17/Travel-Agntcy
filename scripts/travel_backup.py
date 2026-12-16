"""Snapshot live SQLite files and restore only to an empty directory."""
import argparse
from contextlib import closing
from datetime import datetime, timezone
import hashlib
import json
import os
from pathlib import Path
import sqlite3
import tempfile
import time

TABLES = {
    "conversations.sqlite3": {"conversations", "deleted_conversations", "conversation_recommendations",
                              "conversation_partial_searches"},
    "security.sqlite3": {"daily_prompt_quota"},
}


def digest(path):
    with path.open("rb") as file:
        return hashlib.file_digest(file, "sha256").hexdigest()


def verify(path):
    with closing(sqlite3.connect(path.as_uri() + "?mode=ro", uri=True)) as db:
        tables = {row[0] for row in db.execute("SELECT name FROM sqlite_master WHERE type='table'")}
        if not TABLES[path.name] <= tables or db.execute("PRAGMA integrity_check").fetchall() != [("ok",)]:
            raise ValueError("Incomplete or damaged database")


def copy_database(source, target):
    with closing(sqlite3.connect(source.as_uri() + "?mode=ro", uri=True)) as db:
        with closing(sqlite3.connect(target)) as output:
            db.backup(output, pages=256)
    verify(target)


def restore(snapshot, destination):
    if destination.exists() and any(destination.iterdir()):
        raise ValueError("Restore requires an empty destination")
    manifest = json.loads((snapshot / "manifest.json").read_text())
    if set(manifest) != set(TABLES):
        raise ValueError("Missing database")
    for name in TABLES:
        if digest(snapshot / name) != manifest[name]:
            raise ValueError("Checksum mismatch")
        verify(snapshot / name)
    destination.mkdir(mode=0o700, parents=True, exist_ok=True)
    for name in TABLES:
        target = destination / name
        target.touch(mode=0o600, exist_ok=False)
        copy_database(snapshot / name, target)


def snapshot(source, root):
    root.mkdir(mode=0o700, parents=True, exist_ok=True)
    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%S%fZ")
    with tempfile.TemporaryDirectory(dir=root) as tmp:
        staging = Path(tmp).resolve() / "snapshot"
        staging.mkdir(mode=0o700)
        for name in TABLES:
            copy_database(source / name, staging / name)
        manifest = {name: digest(staging / name) for name in TABLES}
        (staging / "manifest.json").write_text(json.dumps(manifest))
        restore(staging, staging.parent / "rehearsal")
        staging.rename(root / stamp)
    return root / stamp


if __name__ == "__main__":
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=["snapshot", "restore", "daily"])
    parser.add_argument("source", type=Path)
    parser.add_argument("target", type=Path)
    args = parser.parse_args()
    source, target = args.source.resolve(), args.target.resolve()
    if args.action == "restore":
        restore(source, target)
        print("Restored and verified both databases.")
    else:
        while True:
            try:
                print("Verified snapshot", snapshot(source, target).name, flush=True)
            except (OSError, sqlite3.Error, ValueError) as error:
                if args.action != "daily":
                    raise
                print("Snapshot unavailable, retrying in five minutes", type(error).__name__, flush=True)
                time.sleep(300)
                continue
            if args.action != "daily":
                break
            time.sleep(86400)
