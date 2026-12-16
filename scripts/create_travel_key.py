"""Issue one random account key to an exclusive local file. Print only its configuration hash."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import secrets


def create(name, directory):
    if name == "owner" or not re.fullmatch(r"[a-z][a-z0-9_-]{0,31}", name):
        raise ValueError("Use a new lowercase account name other than owner")
    directory.mkdir(mode=0o700, parents=True, exist_ok=True)
    path = directory / f"{name}.key"
    key = secrets.token_urlsafe(32)
    with os.fdopen(os.open(path, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600), "w") as file:
        file.write(key + "\n")
    return {name: hashlib.sha256(key.encode()).hexdigest()}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("account")
    args = parser.parse_args()
    print(json.dumps(create(args.account, Path(__file__).resolve().parents[1] / ".runtime" / "accounts")))
