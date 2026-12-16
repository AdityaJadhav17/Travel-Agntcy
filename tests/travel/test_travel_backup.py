import sqlite3
from contextlib import closing

import pytest

from agents.supervisors.travel.conversations import ConversationStore, ConversationConflict
from scripts.travel_backup import restore, snapshot


def test_restore_preserves_accounts_quota_and_tombstones(tmp_path):
    live, recovered = tmp_path / "live", tmp_path / "restore"
    repository = ConversationStore(live / "conversations.sqlite3")
    repository.save("sam:one", repository.load("sam:one"), "turn", "trip",
                    {"response": "ok", "trip_state": {"destination": "SEA"}})
    repository.delete("two")
    with closing(sqlite3.connect(live / "security.sqlite3")) as db, db:
        db.execute("CREATE TABLE daily_prompt_quota(day TEXT PRIMARY KEY, used INTEGER)")
        db.execute("INSERT INTO daily_prompt_quota VALUES ('sam:day', 7)")
    backup = snapshot(live, tmp_path / "backups")
    repository.delete("sam:one")
    restore(backup, recovered)
    restored = ConversationStore(recovered / "conversations.sqlite3")
    assert restored.load("sam:one")["trip"]["destination"] == "SEA"
    with pytest.raises(ConversationConflict):
        restored.load("two")
    with closing(sqlite3.connect(recovered / "security.sqlite3")) as db:
        assert db.execute("SELECT used FROM daily_prompt_quota").fetchone() == (7,)
    with pytest.raises(ValueError, match="empty"):
        restore(backup, live)
    (backup / "security.sqlite3").write_bytes(b"broken")
    with pytest.raises(ValueError, match="Checksum"):
        restore(backup, tmp_path / "damaged")
    assert not (tmp_path / "damaged").exists()
