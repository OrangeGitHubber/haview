"""ecobee vacations: see, add, change and delete them from Home Assistant.

Home Assistant's own ecobee integration can create and delete a vacation, but
it doesn't show which ones exist and it doesn't notice when ecobee refuses one.
This add-on uses that integration's sign-in and data. It has no sign-in of its
own and stores nothing.
"""

from __future__ import annotations

import asyncio
from datetime import datetime, timedelta
import logging
from typing import Any

import voluptuous as vol

from homeassistant.const import CONF_NAME, UnitOfTemperature
from homeassistant.core import HomeAssistant, ServiceCall
from homeassistant.exceptions import (
    ConfigEntryAuthFailed,
    HomeAssistantError,
    ServiceValidationError,
)
from homeassistant.helpers import config_validation as cv, discovery
from homeassistant.helpers.typing import ConfigType
from homeassistant.helpers.update_coordinator import DataUpdateCoordinator, UpdateFailed
from homeassistant.util import dt as dt_util
from homeassistant.util.unit_conversion import TemperatureConverter

from .model import find, limits_of, now_at, vacations_of

_LOGGER = logging.getLogger(__name__)

DOMAIN = "ecobee_vacations"
CONFIG_SCHEMA = cv.empty_config_schema(DOMAIN)

EVERY = timedelta(minutes=3)
# ecobee can need a moment before a change shows in its own list
CHECKS = 4
CHECK_WAIT = 2

SAVE_SCHEMA = vol.Schema(
    {
        vol.Required("entity_id"): cv.entity_ids,
        vol.Required(CONF_NAME): vol.All(cv.string, vol.Strip, vol.Length(min=1, max=60)),
        vol.Required("start"): cv.datetime,
        vol.Required("end"): cv.datetime,
        vol.Required("heat_temp"): vol.Coerce(float),
        vol.Required("cool_temp"): vol.Coerce(float),
        vol.Optional("fan", default="auto"): vol.In(["auto", "on"]),
        vol.Optional("replace"): cv.string,
    }
)
DELETE_SCHEMA = vol.Schema(
    {vol.Required("entity_id"): cv.entity_ids, vol.Required(CONF_NAME): cv.string}
)


class VacationCoordinator(DataUpdateCoordinator[dict[str, dict[str, Any]]]):
    """Reads the thermostats through the ecobee integration, keyed by serial number."""

    def __init__(self, hass: HomeAssistant) -> None:
        """Set up the 3-minute refresh."""
        super().__init__(
            hass, _LOGGER, config_entry=None, name="ecobee vacations", update_interval=EVERY
        )
        self.lock = asyncio.Lock()
        # sensor entity_id -> serial number, filled in by the sensors
        self.serials: dict[str, str] = {}

    def _source(self):
        entries = self.hass.config_entries.async_loaded_entries("ecobee")
        if not entries:
            raise UpdateFailed("The ecobee integration is not set up or not signed in")
        return entries[0]

    async def _async_update_data(self) -> dict[str, dict[str, Any]]:
        entry = self._source()
        source = entry.runtime_data
        before = source.ecobee.thermostats
        try:
            await source.update(no_throttle=True)
        except ConfigEntryAuthFailed as err:
            entry.async_start_reauth(self.hass)
            raise UpdateFailed("ecobee wants you to sign in again") from err
        except Exception as err:  # the library raises its own mix of errors
            raise UpdateFailed(f"No answer from ecobee: {err}") from err
        # a failed request leaves the old list in place without an error
        if source.ecobee.thermostats is before:
            raise UpdateFailed("No answer from ecobee")
        return {t["identifier"]: t for t in source.ecobee.thermostats or []}

    async def _call(self, serial: str, method: str, *args: Any, **kwargs: Any) -> None:
        ecobee = self._source().runtime_data.ecobee
        index = next(
            (i for i, t in enumerate(ecobee.thermostats or []) if t["identifier"] == serial), None
        )
        if index is None:
            raise HomeAssistantError("ecobee no longer lists this thermostat")
        try:
            await self.hass.async_add_executor_job(
                lambda: getattr(ecobee, method)(index, *args, **kwargs)
            )
        except Exception as err:
            raise HomeAssistantError(f"ecobee did not take the change: {err}") from err

    async def _settled(self, serial: str, name: str, there: bool) -> bool:
        """Read ecobee's list again until the vacation is there (or gone)."""
        for attempt in range(CHECKS):
            if attempt:
                await asyncio.sleep(CHECK_WAIT)
            await self.async_refresh()
            if self.last_update_success and serial in self.data:
                if (find(vacations_of(self.data[serial]), name) is not None) is there:
                    return True
        return False

    async def _create(self, serial: str, v: dict[str, Any]) -> bool:
        # ecobee plans ahead: a start that has passed becomes "now"
        now = now_at(self.data[serial]) or dt_util.now().replace(tzinfo=None)
        start = max(v["start"], now)
        await self._call(
            serial,
            "create_vacation",
            v["name"],
            v["cool_temp"],
            v["heat_temp"],
            start_date=start.strftime("%Y-%m-%d"),
            start_time=start.strftime("%H:%M:%S"),
            end_date=v["end"].strftime("%Y-%m-%d"),
            end_time=v["end"].strftime("%H:%M:%S"),
            fan_mode=v["fan"],
            fan_min_on_time=v["fan_min_on_time"],
        )
        return await self._settled(serial, v["name"], True)

    async def _delete(self, serial: str, name: str) -> bool:
        await self._call(serial, "delete_vacation", name)
        return await self._settled(serial, name, False)

    def _check(self, serial: str, v: dict[str, Any], old: dict[str, Any] | None) -> None:
        """Refuse what ecobee would refuse, before anything is changed."""
        thermostat = self.data[serial]
        where = thermostat.get("name", serial)
        now = now_at(thermostat)
        if v["end"] <= v["start"] or (now and v["end"] <= now):
            raise ServiceValidationError("The vacation ends before it starts, or has already ended")
        same = find(vacations_of(thermostat), v["name"])
        if same and (old is None or same["name"] != old["name"]):
            raise ServiceValidationError(f'{where} already has a vacation called "{v["name"]}"')
        lim = limits_of(thermostat)
        gap = lim["gap"] or 0
        if v["cool_temp"] - v["heat_temp"] < gap:
            raise ServiceValidationError(f"{where} needs heat and cool at least {gap:g}°F apart")
        for what in ("heat", "cool"):
            low, high, temp = lim[f"{what}_min"], lim[f"{what}_max"], v[f"{what}_temp"]
            if (low is not None and temp < low) or (high is not None and temp > high):
                raise ServiceValidationError(f"{where} takes {what} from {low:g} to {high:g}°F")

    def _targets(self, call: ServiceCall) -> list[str]:
        unknown = [e for e in call.data["entity_id"] if e not in self.serials]
        if unknown:
            raise ServiceValidationError(f"Not an ecobee vacations sensor: {', '.join(unknown)}")
        return [self.serials[e] for e in call.data["entity_id"]]

    async def _fresh(self, serials: list[str]) -> None:
        await self.async_refresh()
        if not self.last_update_success or any(s not in self.data for s in serials):
            raise HomeAssistantError("No answer from ecobee, nothing was changed")

    async def save(self, call: ServiceCall) -> None:
        """Add a vacation, or replace the one called `replace`."""
        unit = self.hass.config.units.temperature_unit

        def to_f(value: float) -> float:
            return round(TemperatureConverter.convert(value, unit, UnitOfTemperature.FAHRENHEIT), 1)

        want = {
            "name": call.data[CONF_NAME],
            "start": _plain(call.data["start"]),
            "end": _plain(call.data["end"]),
            "heat_temp": to_f(call.data["heat_temp"]),
            "cool_temp": to_f(call.data["cool_temp"]),
            "fan": call.data["fan"],
            "fan_min_on_time": 0,
        }
        async with self.lock:
            serials = self._targets(call)
            await self._fresh(serials)
            jobs = []
            for serial in serials:
                old = None
                if replace := call.data.get("replace"):
                    old = find(vacations_of(self.data[serial]), replace)
                v = {**want, "fan_min_on_time": old["fan_min_on_time"] if old else 0}
                self._check(serial, v, old)
                jobs.append((serial, v, old))
            failed = []
            for serial, v, old in jobs:
                if problem := await self._replace(serial, v, old):
                    failed.append(f"{self.data[serial].get('name', serial)}: {problem}")
            if failed:
                raise HomeAssistantError(". ".join(failed))

    async def _replace(self, serial: str, v: dict[str, Any], old: dict[str, Any] | None) -> str | None:
        """ecobee can't edit a vacation: delete the old one, then add the new one."""
        try:
            if old and not await self._delete(serial, old["name"]):
                return "ecobee kept the old vacation, nothing was changed"
            if await self._create(serial, v):
                return None
            problem = "ecobee did not save the vacation"
        except HomeAssistantError as err:
            problem = str(err)
        if not old or (
            self.data and find(vacations_of(self.data[serial]), old["name"]) is not None
        ):
            return problem
        try:
            back = await self._create(serial, old)
        except HomeAssistantError:
            back = False
        return f"{problem}, " + (
            "the old one was put back" if back else "and the old one is gone: check the ecobee app"
        )

    async def delete(self, call: ServiceCall) -> None:
        """Delete a vacation; a running one ends at once."""
        name = call.data[CONF_NAME]
        async with self.lock:
            serials = self._targets(call)
            await self._fresh(serials)
            failed = []
            for serial in serials:
                there = find(vacations_of(self.data[serial]), name)
                if there and not await self._delete(serial, there["name"]):
                    failed.append(self.data[serial].get("name", serial))
            if failed:
                raise HomeAssistantError(f"ecobee did not delete it on {', '.join(failed)}")


def _plain(value: datetime) -> datetime:
    """Vacations are in the thermostat's wall-clock time, without a time zone."""
    return dt_util.as_local(value).replace(tzinfo=None) if value.tzinfo else value


async def async_setup(hass: HomeAssistant, config: ConfigType) -> bool:
    """Set up from `ecobee_vacations:` in the YAML configuration."""
    coordinator = VacationCoordinator(hass)
    await coordinator.async_register_shutdown()
    hass.data[DOMAIN] = coordinator
    hass.services.async_register(DOMAIN, "save", coordinator.save, SAVE_SCHEMA)
    hass.services.async_register(DOMAIN, "delete", coordinator.delete, DELETE_SCHEMA)
    hass.async_create_task(
        discovery.async_load_platform(hass, "sensor", DOMAIN, {}, config), eager_start=True
    )
    return True
