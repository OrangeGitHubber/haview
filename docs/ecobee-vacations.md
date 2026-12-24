# ecobee vacations

The thermostat popup can show an ecobee's vacations and add, change or end them, the same ones the
ecobee app shows. The Thermostats card says "Vacation from Dec 26" in the week before one and
"Vacation until Jan 2" while it runs.

HomeKit knows no vacations, and Home Assistant's own ecobee integration can create one but doesn't
show which ones exist. So this needs two things in Home Assistant:

1. **Home Assistant's ecobee integration**, for the sign-in (Settings → Devices & services → ecobee).
   Use your ecobee.com email and password and leave the API key empty (Home Assistant 2026.3 or newer).
2. **The small add-on in [ecobee-vacations/custom_components](ecobee-vacations/custom_components/ecobee_vacations)**.
   Copy the folder `ecobee_vacations` to `/config/custom_components/`, add this line to
   `configuration.yaml`, and restart Home Assistant:

```yaml
ecobee_vacations:
```

It makes one sensor per thermostat, such as `sensor.downstairs_vacations` (`none`, `planned` or
`running`). haview finds them by itself. Without them the popup has no Vacation tab.

## Thermostats that are already there over HomeKit

They can stay. The add-on finds them by their serial number, so the vacations appear in the popup of
the HomeKit thermostat. The ecobee integration also adds a second copy of every thermostat and
sensor; turn those entities off (the ecobee device → entity → ⚙ → Enabled). The vacations keep working.

## Good to know

- A new vacation goes to every ecobee: all are ticked under **For**. Untick one to leave it out.
- Times are the thermostat's own local time.
- ecobee can't change a vacation, only delete and add one. The add-on does that for you. If ecobee
  refuses the new one, it puts the old one back and says so.
- A change made in the ecobee app shows up within 3 minutes.
- **Resume schedule** ends a hold. To end a running vacation, tap it and pick **End now**.
- In automations: the actions `ecobee_vacations.save` and `ecobee_vacations.delete`.
- The add-on reads the ecobee integration's data from the inside, so a Home Assistant update can
  break it. Vacations then read "ecobee is not answering"; the rest of the thermostat keeps working.
