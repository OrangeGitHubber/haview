# "New batteries?" pill (Battery Notes)

When Battery Notes sees a device's battery jump up by its increase threshold
(25 % by default, e.g. a door lock going 59 % → 97 %), haview shows a green
header pill: **"Back door lock: new batteries?"**. Tap it:

- **Yes, replaced** (PIN): haview presses that device's own Battery Notes
  **Battery replaced** button (`button.<device>_battery_replaced`), exactly as
  pressing it in HA. The replaced date becomes now. Entity-only battery notes
  (no device) use `battery_notes.set_battery_replaced` instead.
- **No** (PIN): runs `script.battery_replaced_dismiss`; only the question goes.
- **✕**: decide later; the pill stays.

The list lives in HA, so answering on one screen clears every screen. Pressing
the Battery replaced button in HA yourself also clears it. No question is added
when the battery was already marked replaced in the last 6 hours.

Rechargeable batteries never get the question: when the device's Battery Notes
battery type contains "Rechargeable" (e.g. "Rechargeable", "Rechargeable
USB-C"), a jump just means it was charged, so HA leaves it off the list.

Settings → Header → House pills → **New batteries?** turns the pill off.

## Home Assistant side

Needs [Battery Notes](https://github.com/andrew-codechimp/HA-Battery-Notes) (HACS) with a note on
each device. Save the package below as `/config/packages/battery_replaced.yaml` and load it in
`configuration.yaml`:

```yaml
homeassistant:
  packages:
    battery_replaced: !include packages/battery_replaced.yaml
```

It makes `sensor.battery_replaced_questions` (state = number of open
questions, attribute `pending` = the list haview reads) and
`script.battery_replaced_dismiss`. After editing: `ha core check`, then
reload *Template entities* and *Scripts* (no restart needed).

Note: `this` is not set inside a trigger template's `actions:` block, so the
package reads its own list with `state_attr()`. Two jumps in the very same
instant could race (the last one wins); Battery Notes events don't come that
close in practice.

```yaml
# "Did you just replace this battery?" questions for haview.
#
# Battery Notes fires battery_notes_battery_increased when a device's battery
# jumps by its increase threshold (25 % by default). This sensor keeps a list
# of those devices in its `pending` attribute; haview shows a header pill
# from it. "Yes" in haview presses the device's own Battery Notes
# "Battery replaced" button; "No" runs script.battery_replaced_dismiss.
# A question goes away when:
#   - the Battery replaced button is pressed (haview or HA), or the
#     battery_notes.set_battery_replaced action runs (both fire
#     battery_notes_battery_replaced),
#   - or it is dismissed (event haview_battery_not_replaced).
# No question is added when the battery was already marked replaced in the
# last 6 hours (button pressed before the device reported its new level).
# No question for rechargeable batteries (Battery Notes battery type contains
# "Rechargeable", e.g. the UC remotes, "Rechargeable USB-C" buttons): a jump
# there just means it was charged (2026-12-20).
# Trigger-based template sensors restore their attributes after a restart.

template:
  - triggers:
      - trigger: event
        event_type: battery_notes_battery_increased
        id: add
      - trigger: event
        event_type: battery_notes_battery_replaced
        id: done
      - trigger: event
        event_type: haview_battery_not_replaced
        id: done
    actions:
      - variables:
          # `this` is not set inside a trigger template's actions: read our own state
          old: "{{ state_attr('sensor.battery_replaced_questions', 'pending') or [] }}"
          key: >-
            {%- set e = trigger.event.data -%}
            {{ e.key if e.key is defined
               else (e.device_id | default('') or e.source_entity_id | default('')) }}
          rest: "{{ old | rejectattr('key', 'eq', key) | list }}"
          replaced_recently: >-
            {%- set lr = trigger.event.data.battery_last_replaced | default(none) -%}
            {%- set t = as_datetime(lr, none) if lr is not none else none -%}
            {{ t is not none and (now() - t).total_seconds() < 6 * 3600 }}
          rechargeable: >-
            {%- set e = trigger.event.data -%}
            {{ 'rechargeable' in ((e.battery_type | default('')) ~ ' '
               ~ (e.battery_type_and_quantity | default(''))) | lower }}
          button: >-
            {%- set dev = trigger.event.data.device_id | default('') -%}
            {%- set ids = device_entities(dev) if dev else [] -%}
            {{ ids | select('match', 'button\\..*battery_replaced') | first | default('') }}
          pending: >-
            {%- set e = trigger.event.data -%}
            {%- if trigger.id == 'add' and key and not replaced_recently and not rechargeable -%}
            {{ rest + [{
                'key': key,
                'device_id': e.device_id | default(''),
                'source_entity_id': e.source_entity_id | default(''),
                'name': e.device_name | default(key),
                'area': e.area_name | default(''),
                'battery_type': e.battery_type_and_quantity | default(''),
                'level': e.battery_level | default(none),
                'previous': e.previous_battery_level | default(none),
                'button': button,
                'at': now().isoformat()
              }] }}
            {%- else -%}
            {{ rest }}
            {%- endif -%}
    sensor:
      - name: Battery replaced questions
        unique_id: battery_replaced_questions
        icon: mdi:battery-sync-outline
        state: "{{ pending | count }}"
        attributes:
          pending: "{{ pending }}"

script:
  battery_replaced_dismiss:
    alias: Battery replaced question - not replaced
    description: >-
      Removes a device from sensor.battery_replaced_questions without marking
      its battery replaced (haview's "No" button).
    icon: mdi:battery-remove-outline
    mode: queued
    fields:
      key:
        name: Key
        description: The question's key (device id, or entity id for entity notes).
        required: true
        selector:
          text:
    sequence:
      - event: haview_battery_not_replaced
        event_data:
          key: "{{ key }}"
```
