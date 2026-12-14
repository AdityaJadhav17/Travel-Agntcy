"""Enforce the line, branch and combined floors without rounding."""

import configparser
import json
from pathlib import Path
import sys


def check(totals, minimum):
    lines = totals["covered_lines"]
    statements = totals["num_statements"]
    branches = totals["covered_branches"]
    possible = totals["num_branches"]
    if not statements or not possible:
        raise ValueError("Expected both line and branch measurements")
    print("### Travel unit and integration coverage")
    print(f"- Lines {lines}/{statements} ({lines / statements:.2%})")
    print(f"- Branches {branches}/{possible} ({branches / possible:.2%})")
    print(f"- Combined {lines + branches}/{statements + possible} "
          f"({(lines + branches) / (statements + possible):.2%})")
    if (100 * lines < minimum * statements or
            100 * branches < minimum * possible or
            100 * (lines + branches) < minimum * (statements + possible)):
        raise SystemExit(f"Line, branch and combined coverage must each reach {minimum}%")


if __name__ == "__main__":
    config = configparser.ConfigParser()
    config.read(".coveragerc")
    report = json.loads(Path(sys.argv[1]).read_text(encoding="utf-8"))
    check(report["totals"], config.getint("report", "fail_under"))
