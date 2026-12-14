"""Fail on unreachable code and unreferenced private helpers, not public API names."""

from vulture import Vulture


def check(paths):
    scan = Vulture()
    scan.scavenge(paths)
    failed = bool(scan.exit_code)
    for item in scan.get_unused_code():
        private = item.typ in {"function", "method", "class"} and item.name.startswith("_")
        # Pydantic field validators receive the class even when checking just the value.
        if item.typ == "variable" and item.name == "cls":
            continue
        if item.confidence == 100 or private:
            print(item.get_report())
            failed = True
    return int(failed)


if __name__ == "__main__":
    raise SystemExit(check(["agents", "common", "config", "scripts", "services", "tests"]))
