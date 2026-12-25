"""Loads the dummy seed data used to create missing Excel workbooks."""
import copy
import json
from functools import lru_cache
from pathlib import Path

SEED_FILE = Path(__file__).resolve().parents[1] / "seed_data.json"


@lru_cache(maxsize=1)
def _read_seed() -> dict:
    if not SEED_FILE.exists():
        return {}
    return json.loads(SEED_FILE.read_text(encoding="utf-8"))


def load_seed() -> dict:
    return _read_seed()


def seed_copy() -> dict:
    return copy.deepcopy(_read_seed())
