"""Regression tests for the repository's Vulture policy."""

from scripts.ci.check_dead_code import check


def test_private_helper_must_have_a_caller(tmp_path, capsys):
    module = tmp_path / "sample.py"
    module.write_text("def _unused():\n    return 1\n", encoding="utf-8")
    assert check([str(module)]) == 1
    assert "_unused" in capsys.readouterr().out
    module.write_text("def _used():\n    return 1\n\ndef public():\n    return _used()\n", encoding="utf-8")
    assert check([str(module)]) == 0


def test_unreachable_statements_fail_the_check(tmp_path):
    module = tmp_path / "sample.py"
    module.write_text("def public():\n    return 1\n    print('never')\n", encoding="utf-8")
    assert check([str(module)]) == 1
