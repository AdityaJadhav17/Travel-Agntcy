"""A strong branch score must never hide a line regression or vice versa."""

import pytest

from scripts.ci.check_coverage import check


@pytest.mark.parametrize(("lines", "branches"), [(9899, 10000), (10000, 9899)])
def test_exact_thresholds(lines, branches):
    with pytest.raises(SystemExit, match="99%"):
        check(dict(covered_lines=lines, num_statements=10000, covered_branches=branches, num_branches=10000), 99)


def test_boundary_passes_and_empty_data_fails():
    check(dict(covered_lines=99, num_statements=100, covered_branches=99, num_branches=100), 99)
    with pytest.raises(ValueError):
        check(dict(covered_lines=100, num_statements=100, covered_branches=0, num_branches=0), 99)
