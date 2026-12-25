"""Excel-backed data store used by each microservice as its dummy database.

One workbook per service. Each table is one worksheet. Lists and dicts are
stored as JSON text, so the workbook stays easy to read and edit in Excel.
"""
import copy
import json
import os
import threading
from pathlib import Path
from typing import Any

from openpyxl import Workbook, load_workbook

from .seed import load_seed


def _cell_to_value(value: Any) -> Any:
    if isinstance(value, str):
        text = value.strip()
        if (text.startswith("[") and text.endswith("]")) or (text.startswith("{") and text.endswith("}")):
            try:
                return json.loads(text)
            except Exception:  # noqa: BLE001
                return value
    return value


def _value_to_cell(value: Any) -> Any:
    if isinstance(value, (list, dict)):
        return json.dumps(value, ensure_ascii=False)
    if isinstance(value, (bool, int, float, str)) or value is None:
        return value
    return str(value)


class XlsxStore:
    def __init__(self, service_dir: Path, filename: str, tables: list[str]):
        self.path = Path(service_dir) / "data" / filename
        self.tables = tables
        self.lock = threading.RLock()
        self.data: dict[str, list[dict]] = {t: [] for t in tables}
        self._load()

    def _load(self) -> None:
        if self.path.exists():
            try:
                wb = load_workbook(self.path, read_only=True, data_only=True)
                for table in self.tables:
                    if table not in wb.sheetnames:
                        self.data[table] = []
                        continue
                    rows = wb[table].iter_rows(values_only=True)
                    headers: list[str] | None = None
                    records: list[dict] = []
                    for row in rows:
                        if headers is None:
                            headers = [str(h) if h is not None else "" for h in (row or [])]
                            continue
                        if row is None or all(cell is None for cell in row):
                            continue
                        record: dict = {}
                        for idx, header in enumerate(headers):
                            if not header:
                                continue
                            raw = row[idx] if idx < len(row) else None
                            record[header] = _cell_to_value(raw)
                        records.append(record)
                    self.data[table] = records
                wb.close()
                return
            except Exception as exc:  # noqa: BLE001
                print(f"[xlsx] could not read {self.path}: {exc!r}. Recreating from seed.", flush=True)
        self._seed()
        self.save()

    def _seed(self) -> None:
        seed = load_seed()
        for table in self.tables:
            self.data[table] = copy.deepcopy(seed.get(table, []))

    def reset(self) -> None:
        with self.lock:
            self._seed()
            self.save()

    def table(self, name: str) -> list[dict]:
        return self.data.setdefault(name, [])

    def save(self) -> None:
        with self.lock:
            self.path.parent.mkdir(parents=True, exist_ok=True)
            wb = Workbook()
            wb.remove(wb.active)
            for table in self.tables:
                ws = wb.create_sheet(title=table)
                rows = self.data.get(table, [])
                headers: list[str] = []
                for row in rows:
                    for key in row.keys():
                        if key not in headers:
                            headers.append(key)
                if headers:
                    ws.append(headers)
                    for row in rows:
                        ws.append([_value_to_cell(row.get(h)) for h in headers])
            tmp = self.path.with_name(self.path.stem + ".tmp.xlsx")
            wb.save(tmp)
            wb.close()
            os.replace(tmp, self.path)
