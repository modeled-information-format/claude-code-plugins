#!/usr/bin/env python3
"""Export tide tables. Usage: tides.py STATION [--units m|ft] [--out DIR]"""

from __future__ import annotations

import argparse
import json
from pathlib import Path

TABLE = {"harbor": [0.4, 3.1, 0.6], "cove": [0.2, 2.2, 0.3]}


def heights(station: str, units: str) -> list[float]:
    factor = 3.28084 if units == "ft" else 1.0
    return [round(value * factor, 2) for value in TABLE[station]]


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("station", choices=sorted(TABLE))
    parser.add_argument("--units", choices=["m", "ft"], default="m")
    parser.add_argument("--out", type=Path, default=Path("."))
    args = parser.parse_args()
    args.out.mkdir(parents=True, exist_ok=True)
    (args.out / f"{args.station}.json").write_text(json.dumps(heights(args.station, args.units)), encoding="utf-8")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
