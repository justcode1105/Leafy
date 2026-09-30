"""Durable garden and profile storage for the Leafy API.

This replaces the two module-level dicts that `main.py` used to keep gardens
and profiles in, which meant every restart silently discarded whatever the
frontend had synced.

The store is a single SQLite file. That is deliberate: SQLite is an embedded
library, not a service, so this needs no database server, no network round
trips, and no credentials, and it works with the process offline. The trade-off
is that the file is per-host, so running several API instances would need a
shared volume.

Only the standard library `sqlite3` module is used, so this adds no dependency.
"""

from __future__ import annotations

import json
import os
import sqlite3
import threading
import time
from contextlib import contextmanager
from pathlib import Path
from typing import Any, Dict, Iterator, List, Optional

# Mirrors ADMIN_CONFIG_PATH in main.py: the database lives beside the service
# unless GARDEN_DB_PATH says otherwise.
DEFAULT_DB_PATH = Path(__file__).with_name("leafy.db")

MAX_GARDENS_PER_USER = 25
MAX_PLANTS_PER_GARDEN = 500

SCHEMA_VERSION = 1

# One connection per thread. sqlite3 connections are not safe to share across
# threads, and uvicorn runs sync work in a threadpool.
_local = threading.local()


def database_path() -> Path:
    """Resolve the database location, creating its parent directory."""
    configured = os.environ.get("GARDEN_DB_PATH", "").strip()
    path = Path(configured) if configured else DEFAULT_DB_PATH
    path.parent.mkdir(parents=True, exist_ok=True)
    return path


def _connect() -> sqlite3.Connection:
    connection = sqlite3.connect(
        database_path(),
        timeout=10.0,
        isolation_level=None,  # autocommit; transactions are explicit below
    )
    connection.row_factory = sqlite3.Row
    # WAL lets readers proceed during a write, and busy_timeout makes a
    # concurrent writer wait instead of raising "database is locked".
    connection.execute("PRAGMA journal_mode=WAL")
    connection.execute("PRAGMA synchronous=NORMAL")
    connection.execute("PRAGMA busy_timeout=10000")
    connection.execute("PRAGMA foreign_keys=ON")
    return connection


@contextmanager
def _session() -> Iterator[sqlite3.Connection]:
    """Yield a migrated connection, committing on success and rolling back on error."""
    connection = getattr(_local, "connection", None)
    if connection is None:
        connection = _connect()
        _local.connection = connection
        _migrate(connection)

    try:
        yield connection
    except Exception:
        try:
            connection.rollback()
        except sqlite3.Error:
            pass
        raise


def _migrate(connection: sqlite3.Connection) -> None:
    """Create or upgrade the schema. Safe to call on every connection."""
    current = connection.execute("PRAGMA user_version").fetchone()[0]
    if current >= SCHEMA_VERSION:
        return

    connection.executescript(
        """
        CREATE TABLE IF NOT EXISTS gardens (
            user_key   TEXT NOT NULL,
            garden_id  TEXT NOT NULL,
            position   INTEGER NOT NULL,
            payload    TEXT NOT NULL,
            updated_at REAL NOT NULL,
            PRIMARY KEY (user_key, garden_id)
        );

        CREATE INDEX IF NOT EXISTS gardens_by_user
            ON gardens (user_key, position);

        CREATE TABLE IF NOT EXISTS user_profiles (
            user_key   TEXT PRIMARY KEY,
            payload    TEXT NOT NULL,
            updated_at REAL NOT NULL
        );
        """
    )
    connection.execute(f"PRAGMA user_version = {SCHEMA_VERSION}")


def _loads(raw: Optional[str]) -> Any:
    if raw is None:
        return None
    try:
        return json.loads(raw)
    except (TypeError, ValueError):
        return None


def _dumps(value: Any) -> str:
    return json.dumps(value, separators=(",", ":"), default=str)


def reset_connection() -> None:
    """Drop the thread-local connection. Used by tests and after a fork."""
    connection = getattr(_local, "connection", None)
    if connection is not None:
        try:
            connection.close()
        finally:
            _local.connection = None


# ============================== gardens ==============================
# The behaviour below deliberately mirrors what the old dict-backed routes did:
# gardens are ordered, merging is by garden id, and the per-user and per-garden
# caps are enforced here rather than in the request layer.


class GardenLimitError(Exception):
    """Raised when a caller already owns the maximum number of gardens."""

    def __init__(self, limit: int):
        super().__init__(f"You can keep at most {limit} gardens.")
        self.limit = limit


class PlantLimitError(Exception):
    """Raised when a garden already holds the maximum number of plants."""

    def __init__(self, limit: int):
        super().__init__(f"A garden can hold at most {limit} plants.")
        self.limit = limit


def list_gardens(user_key: str) -> List[dict]:
    """Every garden owned by this caller, in the order they were added."""
    with _session() as connection:
        rows = connection.execute(
            "SELECT payload FROM gardens WHERE user_key = ? ORDER BY position",
            (user_key,),
        ).fetchall()
    return [g for g in (_loads(row["payload"]) for row in rows) if g is not None]


def get_garden(user_key: str, garden_id: str) -> Optional[dict]:
    with _session() as connection:
        row = connection.execute(
            "SELECT payload FROM gardens WHERE user_key = ? AND garden_id = ?",
            (user_key, garden_id),
        ).fetchone()
    return _loads(row["payload"]) if row else None


def save_gardens(user_key: str, gardens: List[dict]) -> List[dict]:
    """Create or merge gardens for this caller and return the full set.

    Existing gardens are merged field by field so a partial update does not
    discard unrelated fields, and the id column is always preserved.
    """
    now = time.time()
    with _session() as connection:
        connection.execute("BEGIN IMMEDIATE")
        owned = list_gardens(user_key)
        by_id = {garden.get("id"): garden for garden in owned}
        positions = {garden.get("id"): index for index, garden in enumerate(owned)}

        for garden in gardens:
            garden_id = garden.get("id")
            if garden_id in by_id:
                merged = {**by_id[garden_id], **garden, "id": garden_id}
                by_id[garden_id] = merged
                owned[positions[garden_id]] = merged
            else:
                if len(owned) >= MAX_GARDENS_PER_USER:
                    raise GardenLimitError(MAX_GARDENS_PER_USER)
                merged = dict(garden)
                by_id[garden_id] = merged
                positions[garden_id] = len(owned)
                owned.append(merged)

            connection.execute(
                """
                INSERT INTO gardens (user_key, garden_id, position, payload, updated_at)
                VALUES (?, ?, ?, ?, ?)
                ON CONFLICT (user_key, garden_id)
                DO UPDATE SET payload = excluded.payload, updated_at = excluded.updated_at
                """,
                (user_key, garden_id, positions[garden_id], _dumps(merged), now),
            )
        connection.commit()

    return owned


def update_garden(user_key: str, garden_id: str, garden_data: dict) -> Optional[dict]:
    """Merge a partial update into one garden. Returns None when it is unknown."""
    with _session() as connection:
        connection.execute("BEGIN IMMEDIATE")
        existing = get_garden(user_key, garden_id)
        if existing is None:
            connection.rollback()
            return None

        merged = {**existing, **garden_data, "id": garden_id}
        position = connection.execute(
            "SELECT position FROM gardens WHERE user_key = ? AND garden_id = ?",
            (user_key, garden_id),
        ).fetchone()["position"]
        connection.execute(
            "UPDATE gardens SET payload = ?, updated_at = ? WHERE user_key = ? AND garden_id = ?",
            (_dumps(merged), time.time(), user_key, garden_id),
        )
        connection.commit()
    return merged


def add_plant(user_key: str, garden_id: str, plant: dict) -> Optional[dict]:
    """Append a plant to a garden, minting an id when the caller omitted one."""
    with _session() as connection:
        connection.execute("BEGIN IMMEDIATE")
        garden = get_garden(user_key, garden_id)
        if garden is None:
            connection.rollback()
            return None

        plant = dict(plant)
        if not plant.get("id"):
            plant["id"] = f"plant-{len(garden.get('plants') or []) + 1}-{int(time.time())}"

        plants = list(garden.get("plants") or [])
        if len(plants) >= MAX_PLANTS_PER_GARDEN:
            connection.rollback()
            raise PlantLimitError(MAX_PLANTS_PER_GARDEN)
        plants.append(plant)

        garden["plants"] = plants
        connection.execute(
            "UPDATE gardens SET payload = ?, updated_at = ? WHERE user_key = ? AND garden_id = ?",
            (_dumps(garden), time.time(), user_key, garden_id),
        )
        connection.commit()

    return plant


def delete_garden(user_key: str, garden_id: str) -> bool:
    with _session() as connection:
        cursor = connection.execute(
            "DELETE FROM gardens WHERE user_key = ? AND garden_id = ?",
            (user_key, garden_id),
        )
        return cursor.rowcount > 0


# ============================== profiles ==============================


def get_profile(user_key: str) -> Dict[str, Any]:
    with _session() as connection:
        row = connection.execute(
            "SELECT payload FROM user_profiles WHERE user_key = ?", (user_key,)
        ).fetchone()
    profile = _loads(row["payload"]) if row else None
    return profile if isinstance(profile, dict) else {}


def update_profile(user_key: str, profile_data: dict) -> Dict[str, Any]:
    """Merge into the stored profile, so a partial update keeps other fields."""
    with _session() as connection:
        connection.execute("BEGIN IMMEDIATE")
        merged = {**get_profile(user_key), **profile_data}
        connection.execute(
            """
            INSERT INTO user_profiles (user_key, payload, updated_at)
            VALUES (?, ?, ?)
            ON CONFLICT (user_key) DO UPDATE
                SET payload = excluded.payload, updated_at = excluded.updated_at
            """,
            (user_key, _dumps(merged), time.time()),
        )
        connection.commit()
    return merged


def purge_user(user_key: str) -> None:
    """Remove every trace of a caller. Used when an account is deleted."""
    with _session() as connection:
        connection.execute("BEGIN IMMEDIATE")
        connection.execute("DELETE FROM gardens WHERE user_key = ?", (user_key,))
        connection.execute("DELETE FROM user_profiles WHERE user_key = ?", (user_key,))
        connection.commit()
