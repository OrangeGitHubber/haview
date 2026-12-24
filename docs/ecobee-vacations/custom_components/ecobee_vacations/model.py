"""ecobee's own vacation data, turned into plain dates and temperatures.

No Home Assistant imports here, so it can be tested on its own.
"""

from __future__ import annotations

from datetime import datetime
from typing import Any

STAMP = "%Y-%m-%d %H:%M:%S"


def _time(day: Any, clock: Any) -> datetime | None:
    try:
        return datetime.strptime(f"{day} {clock}", STAMP)
    except ValueError:
        return None


def _temp(tenths: Any) -> float | None:
    """ecobee sends temperatures as tenths of a degree Fahrenheit."""
    return tenths / 10 if isinstance(tenths, (int, float)) else None


def now_at(thermostat: dict[str, Any]) -> datetime | None:
    """The thermostat's own clock: its vacations are in that time."""
    try:
        return datetime.strptime(thermostat.get("thermostatTime") or "", STAMP)
    except ValueError:
        return None


def vacations_of(thermostat: dict[str, Any]) -> list[dict[str, Any]]:
    """Running and planned vacations, first one first. Temperatures in °F."""
    now = now_at(thermostat)
    found = []
    for event in thermostat.get("events") or []:
        if event.get("type") != "vacation":
            continue
        start = _time(event.get("startDate"), event.get("startTime"))
        end = _time(event.get("endDate"), event.get("endTime"))
        if start is None or end is None:
            continue
        running = bool(event.get("running"))
        if now and end <= now and not running:
            continue
        found.append(
            {
                "name": event.get("name") or "",
                "start": start,
                "end": end,
                "heat_temp": _temp(event.get("heatHoldTemp")),
                "cool_temp": _temp(event.get("coolHoldTemp")),
                "fan": event.get("fan") or "auto",
                "fan_min_on_time": event.get("fanMinOnTime") or 0,
                "running": running,
            }
        )
    return sorted(found, key=lambda v: v["start"])


def find(vacations: list[dict[str, Any]], name: str) -> dict[str, Any] | None:
    """A vacation by its name; ecobee knows them by name only."""
    wanted = name.strip().casefold()
    return next((v for v in vacations if v["name"].strip().casefold() == wanted), None)


def limits_of(thermostat: dict[str, Any]) -> dict[str, float | None]:
    """What this thermostat accepts, in °F."""
    s = thermostat.get("settings") or {}
    return {
        "heat_min": _temp(s.get("heatRangeLow")),
        "heat_max": _temp(s.get("heatRangeHigh")),
        "cool_min": _temp(s.get("coolRangeLow")),
        "cool_max": _temp(s.get("coolRangeHigh")),
        "gap": _temp(s.get("heatCoolMinDelta")),
    }
