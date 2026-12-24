"""One sensor per ecobee thermostat: its vacations."""

from __future__ import annotations

from typing import Any

from homeassistant.components.climate import DOMAIN as CLIMATE
from homeassistant.components.sensor import SensorDeviceClass, SensorEntity
from homeassistant.const import UnitOfTemperature
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers import device_registry as dr, entity_registry as er
from homeassistant.helpers.entity_platform import AddEntitiesCallback
from homeassistant.helpers.typing import ConfigType, DiscoveryInfoType
from homeassistant.helpers.update_coordinator import CoordinatorEntity
from homeassistant.util.unit_conversion import TemperatureConverter

from . import DOMAIN, VacationCoordinator
from .model import limits_of, vacations_of


async def async_setup_platform(
    hass: HomeAssistant,
    config: ConfigType,
    async_add_entities: AddEntitiesCallback,
    discovery_info: DiscoveryInfoType | None = None,
) -> None:
    """Add a sensor for every thermostat, also ones that show up later."""
    coordinator: VacationCoordinator = hass.data[DOMAIN]
    known: set[str] = set()

    @callback
    def add_new() -> None:
        new = [s for s in coordinator.data or {} if s not in known]
        known.update(new)
        if new:
            async_add_entities(VacationSensor(coordinator, s) for s in new)

    coordinator.async_add_listener(add_new)
    await coordinator.async_refresh()


class VacationSensor(CoordinatorEntity[VacationCoordinator], SensorEntity):
    """running / planned / none, with the list in the attributes."""

    _attr_device_class = SensorDeviceClass.ENUM
    _attr_options = ["running", "planned", "none"]
    _attr_icon = "mdi:palm-tree"

    def __init__(self, coordinator: VacationCoordinator, serial: str) -> None:
        """Remember which thermostat this is."""
        super().__init__(coordinator)
        self._serial = serial
        self._attr_unique_id = f"{serial}_vacations"
        self._attr_name = f"{coordinator.data[serial].get('name') or 'ecobee'} vacations"

    async def async_added_to_hass(self) -> None:
        """Let the save and delete actions find this thermostat."""
        await super().async_added_to_hass()
        self.coordinator.serials[self.entity_id] = self._serial

    async def async_will_remove_from_hass(self) -> None:
        """Forget it again."""
        self.coordinator.serials.pop(self.entity_id, None)

    @property
    def available(self) -> bool:
        """Only while ecobee answers and lists the thermostat."""
        return super().available and self._serial in (self.coordinator.data or {})

    @property
    def native_value(self) -> str:
        """The first word on it."""
        found = vacations_of(self.coordinator.data[self._serial])
        if any(v["running"] for v in found):
            return "running"
        return "planned" if found else "none"

    def _climates(self) -> list[str]:
        """The climate entities of this thermostat, also those of another
        integration (HomeKit): matched by the thermostat's serial number."""
        entities = er.async_get(self.hass)
        found = []
        for device in dr.async_get(self.hass).devices:
            if device.serial_number == self._serial or ("ecobee", self._serial) in device.identifiers:
                found += [
                    e.entity_id
                    for e in er.async_entries_for_device(entities, device.id)
                    if e.domain == CLIMATE and not e.disabled_by
                ]
        return sorted(found)

    @property
    def extra_state_attributes(self) -> dict[str, Any]:
        """The vacations in the thermostat's own time, in Home Assistant's unit."""
        thermostat = self.coordinator.data[self._serial]
        unit = self.hass.config.units.temperature_unit

        def temp(value: float | None) -> float | None:
            if value is None:
                return None
            return round(TemperatureConverter.convert(value, UnitOfTemperature.FAHRENHEIT, unit), 1)

        limits = limits_of(thermostat)
        gap = limits.pop("gap")
        if gap is not None and unit == UnitOfTemperature.CELSIUS:
            gap = round(gap * 5 / 9, 1)
        return {
            "climates": self._climates(),
            "vacations": [
                {
                    "name": v["name"],
                    "start": v["start"].isoformat(),
                    "end": v["end"].isoformat(),
                    "heat_temp": temp(v["heat_temp"]),
                    "cool_temp": temp(v["cool_temp"]),
                    "fan": v["fan"],
                    "running": v["running"],
                }
                for v in vacations_of(thermostat)
            ],
            "limits": {**{k: temp(v) for k, v in limits.items()}, "gap": gap},
        }
