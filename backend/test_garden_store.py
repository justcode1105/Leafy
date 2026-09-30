"""Tests for the durable SQLite garden/profile store.

The headline case is `test_saved_gardens_survive_a_reconnect`: the old
dict-backed store lost everything on restart, so that is the behaviour these
tests exist to lock down.
"""

import importlib
import sys
import tempfile
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).parent))

import garden_store  # noqa: E402


@pytest.fixture(autouse=True)
def temp_database(monkeypatch):
    """Point the store at a throwaway file and close any cached connection."""
    with tempfile.TemporaryDirectory() as directory:
        path = Path(directory) / "leafy-test.db"
        monkeypatch.setenv("GARDEN_DB_PATH", str(path))
        garden_store.reset_connection()
        yield path
        garden_store.reset_connection()


def test_saved_gardens_survive_a_reconnect():
    garden_store.save_gardens("user-a", [{"id": "g1", "name": "Home Plot", "plants": []}])

    # Simulate a process restart: nothing is cached in memory any more.
    garden_store.reset_connection()

    assert garden_store.list_gardens("user-a") == [
        {"id": "g1", "name": "Home Plot", "plants": []}
    ]


def test_profiles_survive_a_reconnect():
    garden_store.update_profile("user-a", {"name": "Tendai"})

    garden_store.reset_connection()

    assert garden_store.get_profile("user-a") == {"name": "Tendai"}


def test_unknown_user_has_no_gardens_or_profile():
    assert garden_store.list_gardens("nobody") == []
    assert garden_store.get_profile("nobody") == {}


def test_gardens_are_scoped_per_user():
    garden_store.save_gardens("user-a", [{"id": "g1", "name": "A"}])
    garden_store.save_gardens("user-b", [{"id": "g2", "name": "B"}])

    assert [g["id"] for g in garden_store.list_gardens("user-a")] == ["g1"]
    assert [g["id"] for g in garden_store.list_gardens("user-b")] == ["g2"]


def test_one_user_cannot_read_another_users_garden():
    garden_store.save_gardens("user-a", [{"id": "g1", "name": "Private"}])

    assert garden_store.get_garden("user-b", "g1") is None
    assert garden_store.get_garden("user-a", "g1")["name"] == "Private"


def test_gardens_keep_their_original_order():
    garden_store.save_gardens("user-a", [{"id": "g1"}, {"id": "g2"}, {"id": "g3"}])

    assert [g["id"] for g in garden_store.list_gardens("user-a")] == ["g1", "g2", "g3"]


def test_saving_an_existing_garden_merges_rather_than_replaces():
    garden_store.save_gardens("user-a", [{"id": "g1", "name": "Home Plot", "rows": 3}])
    garden_store.save_gardens("user-a", [{"id": "g1", "cols": 5}])

    garden = garden_store.get_garden("user-a", "g1")
    assert garden == {"id": "g1", "name": "Home Plot", "rows": 3, "cols": 5}


def test_saving_an_existing_garden_does_not_consume_a_new_slot():
    for _ in range(3):
        garden_store.save_gardens("user-a", [{"id": "g1", "name": "Renamed"}])

    assert len(garden_store.list_gardens("user-a")) == 1



def test_add_plant_mints_an_id_when_one_is_missing():
    garden_store.save_gardens("user-a", [{"id": "g1", "plants": []}])

    plant = garden_store.add_plant("user-a", "g1", {"name": "Mint"})

    assert plant["id"]
    assert plant["name"] == "Mint"
    assert garden_store.get_garden("user-a", "g1")["plants"][0]["id"] == plant["id"]


def test_add_plant_keeps_a_supplied_id():
    garden_store.save_gardens("user-a", [{"id": "g1", "plants": []}])

    plant = garden_store.add_plant("user-a", "g1", {"id": "plant-1", "name": "Basil"})

    assert plant["id"] == "plant-1"


def test_add_plant_to_an_unknown_garden_returns_none():
    assert garden_store.add_plant("user-a", "missing", {"name": "Mint"}) is None


def test_plant_count_is_capped():
    limit = garden_store.MAX_PLANTS_PER_GARDEN
    garden_store.save_gardens("user-a", [{"id": "g1", "plants": [{"id": i} for i in range(limit)]}])

    with pytest.raises(garden_store.PlantLimitError):
        garden_store.add_plant("user-a", "g1", {"id": "one-too-many"})

    assert len(garden_store.get_garden("user-a", "g1")["plants"]) == limit


def test_profile_updates_merge():
    garden_store.update_profile("user-a", {"name": "Tendai"})
    profile = garden_store.update_profile("user-a", {"region": "Harare"})

    assert profile == {"name": "Tendai", "region": "Harare"}


def test_profile_is_scoped_per_user():
    garden_store.update_profile("user-a", {"name": "Tendai"})
    garden_store.update_profile("user-b", {"name": "Rudo"})

    assert garden_store.get_profile("user-a") == {"name": "Tendai"}
    assert garden_store.get_profile("user-b") == {"name": "Rudo"}


def test_purge_user_removes_gardens_and_profile():
    garden_store.save_gardens("user-a", [{"id": "g1"}])
    garden_store.update_profile("user-a", {"name": "Tendai"})

    garden_store.purge_user("user-a")

    assert garden_store.list_gardens("user-a") == []
    assert garden_store.get_profile("user-a") == {}


def test_corrupt_payload_is_skipped_rather_than_crashing():
    garden_store.save_gardens("user-a", [{"id": "g1"}])
    garden_store.reset_connection()

    with garden_store._session() as connection:
        connection.execute(
            "UPDATE gardens SET payload = 'not json' WHERE garden_id = 'g1'")

    assert garden_store.list_gardens("user-a") == []


def test_main_imports_the_store_and_keeps_the_route_contract():
    """The API surface must stay identical so the frontend needs no change."""
    main = importlib.import_module("main")

    assert main.MAX_GARDENS_PER_USER == garden_store.MAX_GARDENS_PER_USER
    assert main.MAX_PLANTS_PER_GARDEN == garden_store.MAX_PLANTS_PER_GARDEN
    assert not hasattr(main, "GARDENS_BY_USER"), "in-memory dict must be gone"
    assert not hasattr(main, "USER_PROFILE_BY_USER"), "in-memory dict must be gone"

    routes = {
        (method, route.path)
        for route in main.app.routes
        for method in getattr(route, "methods", set())
    }
    for method, path in [
        ("GET", "/garden"),
        ("POST", "/garden"),
        ("GET", "/garden/{garden_id}"),
        ("PUT", "/garden/{garden_id}"),
        ("POST", "/garden/{garden_id}/plants"),
        ("GET", "/user/profile"),
        ("PUT", "/user/profile"),
    ]:
        assert (method, path) in routes, f"{method} {path} disappeared"


def test_garden_count_is_capped():
    limit = garden_store.MAX_GARDENS_PER_USER
    garden_store.save_gardens("user-a", [{"id": f"g{i}"} for i in range(limit)])

    with pytest.raises(garden_store.GardenLimitError):
        garden_store.save_gardens("user-a", [{"id": "one-too-many"}])

    assert len(garden_store.list_gardens("user-a")) == limit


def test_update_merges_and_preserves_the_id():
    garden_store.save_gardens("user-a", [{"id": "g1", "name": "Home Plot"}])

    updated = garden_store.update_garden("user-a", "g1", {"name": "Backyard", "id": "hijack"})

    assert updated == {"id": "g1", "name": "Backyard"}


def test_update_of_an_unknown_garden_returns_none():
    assert garden_store.update_garden("user-a", "missing", {"name": "x"}) is None
