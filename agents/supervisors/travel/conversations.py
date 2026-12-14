"""Durable local conversation turns, with atomic optimistic concurrency checks."""

import asyncio
import json
import os
import sqlite3
from contextlib import asynccontextmanager, contextmanager
from dataclasses import dataclass, field
from pathlib import Path
from threading import Lock


class ConversationConflict(Exception):
    pass


@dataclass
class _TurnQueue:
    lock: asyncio.Lock = field(default_factory=asyncio.Lock)
    users: int = 0


class ConversationTurns:
    """Serialize turns per chat in one API event loop, including retry lookups.

    Independent chats run concurrently. Entries include waiters and are removed
    on completion/cancellation. SQLite revision checks still protect writes from
    other processes; this is not a distributed lock or exactly-once execution.
    """

    def __init__(self):
        self._active: dict[str, _TurnQueue] = {}

    @asynccontextmanager
    async def acquire(self, conversation_id: str):
        entry = self._active.setdefault(conversation_id, _TurnQueue())
        entry.users += 1
        try:
            async with entry.lock:
                yield
        finally:
            entry.users -= 1
            if not entry.users:
                del self._active[conversation_id]


class ConversationStore:
    def __init__(self, path=None):
        self.path = Path(path or os.getenv("TRAVEL_CONVERSATION_DB", ".runtime/conversations.sqlite3"))
        self._schema_lock = Lock()
        # SQLite admits one writer. Queue local writes before SQLite's busy
        # retries while still allowing reads and independent graph work.
        self._writer = Lock()
        self._initialized = False

    @staticmethod
    def _initialize(db):
        db.execute("""CREATE TABLE IF NOT EXISTS conversations (
            id TEXT PRIMARY KEY, revision INTEGER NOT NULL,
            messages TEXT NOT NULL, trip TEXT NOT NULL, requests TEXT NOT NULL
        )""")
        db.execute("CREATE TABLE IF NOT EXISTS deleted_conversations (id TEXT PRIMARY KEY)")
        db.execute("CREATE TABLE IF NOT EXISTS conversation_recommendations (id TEXT PRIMARY KEY, facts TEXT NOT NULL)")
        db.execute("CREATE TABLE IF NOT EXISTS conversation_partial_searches (id TEXT PRIMARY KEY, facts TEXT NOT NULL)")

    @contextmanager
    def connect(self):
        if not self._initialized:
            self.path.parent.mkdir(parents=True, exist_ok=True)
        db = sqlite3.connect(self.path, timeout=10)
        try:
            with self._schema_lock:
                if not self._initialized:
                    self._initialize(db)
                    self._initialized = True
            with db:
                yield db
        finally:
            db.close()

    def load(self, conversation_id):
        with self.connect() as db:
            # Read all tables from one snapshot without acquiring a writer lock.
            db.execute("BEGIN")
            if db.execute("SELECT 1 FROM deleted_conversations WHERE id = ?", (conversation_id,)).fetchone():
                raise ConversationConflict("This conversation was deleted. Start a new chat.")
            row = db.execute("SELECT revision, messages, trip, requests FROM conversations WHERE id = ?", (conversation_id,)).fetchone()
            if row is None:
                return {"revision": 0, "messages": [], "trip": {}, "requests": {},
                        "recommendation": None, "partial_search": None}
            recommendation = db.execute("SELECT facts FROM conversation_recommendations WHERE id = ?", (conversation_id,)).fetchone()
            partial_search = db.execute("SELECT facts FROM conversation_partial_searches WHERE id = ?", (conversation_id,)).fetchone()
        return {"revision": row[0], "messages": json.loads(row[1]), "trip": json.loads(row[2]), "requests": json.loads(row[3]),
                "recommendation": json.loads(recommendation[0]) if recommendation else None,
                "partial_search": json.loads(partial_search[0]) if partial_search else None}

    def save(self, conversation_id, snapshot, request_id, prompt, result):
        messages = (snapshot["messages"] + [
            {"role": "user", "content": prompt},
            {"role": "assistant", "content": result["response"]},
        ])[-40:]
        requests = {**snapshot["requests"], request_id: {"prompt": prompt, "result": result}}
        requests = dict(list(requests.items())[-10:])
        payload = (json.dumps(messages), json.dumps(result["trip_state"]), json.dumps(requests))
        with self._writer, self.connect() as db:
            # Create on first save, in the same transaction as the revision check.
            # A concurrent deletion must never resurrect a conversation.
            if snapshot["revision"] == 0:
                db.execute(
                    "INSERT OR IGNORE INTO conversations SELECT ?, 0, '[]', '{}', '{}' "
                    "WHERE NOT EXISTS (SELECT 1 FROM deleted_conversations WHERE id = ?)",
                    (conversation_id, conversation_id),
                )
            changed = db.execute(
                "UPDATE conversations SET revision = revision + 1, messages = ?, trip = ?, requests = ? WHERE id = ? AND revision = ?",
                (*payload, conversation_id, snapshot["revision"]),
            ).rowcount
            if not changed:
                raise ConversationConflict("Conversation changed during this request. Please send your message again.")
            recommendation = result.get("recommendation", snapshot.get("recommendation"))
            if recommendation is None:
                db.execute("DELETE FROM conversation_recommendations WHERE id = ?", (conversation_id,))
            else:
                db.execute("INSERT OR REPLACE INTO conversation_recommendations VALUES (?, ?)", (conversation_id, json.dumps(recommendation)))
            partial_search = result.get("partial_search", snapshot.get("partial_search"))
            if partial_search is None:
                db.execute("DELETE FROM conversation_partial_searches WHERE id = ?", (conversation_id,))
            else:
                db.execute("INSERT OR REPLACE INTO conversation_partial_searches VALUES (?, ?)", (conversation_id, json.dumps(partial_search)))

    def delete(self, conversation_id):
        with self._writer, self.connect() as db:
            db.execute("INSERT OR IGNORE INTO deleted_conversations VALUES (?)", (conversation_id,))
            db.execute("DELETE FROM conversations WHERE id = ?", (conversation_id,))
            db.execute("DELETE FROM conversation_recommendations WHERE id = ?", (conversation_id,))
            db.execute("DELETE FROM conversation_partial_searches WHERE id = ?", (conversation_id,))
