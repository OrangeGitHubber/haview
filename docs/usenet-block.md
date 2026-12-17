# Usenet block: pill, daily Slack post and "new block" button

What haview needs from Home Assistant: `sensor.usenet_gb_left` (state = GB left, attributes
`warn_below_gb` and `quota_gb`) and `script.usenet_new_block` (fields `size_gb`, `price`). The
package below makes both from SABnzbd. Any other source works too, as long as it makes these two.

A prepaid Usenet block (for example 50 GB from your Usenet provider) runs out. SABnzbd stops the server
when its **quota** is used up; this setup warns early and makes buying a new
block a single button press.

- **Home Assistant** reads SABnzbd every 5 minutes and works out
  `sensor.usenet_gb_left`.
- While less than **5 GB** is left, HA posts to Slack **every day** (and once
  right when it drops below 5 GB), and haview shows a **"Usenet: 4.3 GB left"**
  header pill on every profile that has the pill on (Settings → Header →
  House pills → Usenet data low).
- Tapping the pill opens a form: **50 GB / 100 GB / other**, an optional price,
  then **Add the block** (needs the PIN). That runs HA's
  `script.usenet_new_block`. You can also run that script by hand in HA
  (Settings → Automations & scenes → Scripts → *Usenet: new block*).
- The script sets SABnzbd's quota to **what is left + the new block** and
  turns the server back on. SABnzbd restarts its own count whenever the quota
  changes, so there is no counter to reset. The pill and the daily posts stop
  by themselves once more than 5 GB is left.

Sizes are decimal GB (1 GB = 1,000,000,000 bytes), and the quota is set in
bytes, because SABnzbd reads "50G" as 50 × 1024³ bytes (about 53.7 GB).
Your provider measures use on its side, so its number can differ a little; the
5 GB margin covers that.

## 1. secrets.yaml

The SABnzbd API key goes in `secrets.yaml` only (SABnzbd → Config → General →
Security → API Key). Requests send it in the POST body, so it never shows up in
an address or a log.

```yaml
sabnzbd_api_url: "http://192.168.1.20:8080/api"   # your SABnzbd address
sabnzbd_api_body_stats: "output=json&mode=server_stats&apikey=PASTE_THE_SABNZBD_API_KEY"
sabnzbd_api_body_servers: "output=json&mode=get_config&section=servers&apikey=PASTE_THE_SABNZBD_API_KEY"
sabnzbd_api_key_param: "apikey=PASTE_THE_SABNZBD_API_KEY"
```

## 2. packages/usenet.yaml

Load it as a package in `configuration.yaml` (or use
`!include_dir_named packages` if you already load the whole folder):

```yaml
homeassistant:
  packages:
    usenet: !include packages/usenet.yaml
```

Then create `/config/packages/usenet.yaml`. Before you paste it, change:

- `news.example.com` (five times) to the **server name of your block exactly as SABnzbd shows it**
  in Config → Servers;
- `notify.slack_alerts` and `#alerts` to your own notify action and channel (any notify action
  works, also the mobile app's), or delete the automation if you only want the haview pill.

Restart Home Assistant (a full restart: `rest` and `rest_command` need it).

```yaml
rest:
  - resource: !secret sabnzbd_api_url
    method: POST
    headers:
      Content-Type: application/x-www-form-urlencoded
    payload: !secret sabnzbd_api_body_servers
    scan_interval: 300
    sensor:
      - name: "SABnzbd block server"
        unique_id: sabnzbd_block_server
        icon: mdi:server-network
        value_template: >-
          {% set s = value_json.config.servers
               | selectattr('name', 'eq', 'news.example.com') | list %}
          {{ (s[0].quota | string) if s else 'missing' }}
        json_attributes_path: "$.config.servers[0]"
        json_attributes:
          - name
          - quota
          - usage_at_start
          - enable
  - resource: !secret sabnzbd_api_url
    method: POST
    headers:
      Content-Type: application/x-www-form-urlencoded
    payload: !secret sabnzbd_api_body_stats
    scan_interval: 300
    sensor:
      - name: "SABnzbd block downloaded"
        unique_id: sabnzbd_block_downloaded
        icon: mdi:download-network-outline
        unit_of_measurement: B
        state_class: total_increasing
        value_template: >-
          {{ value_json.servers['news.example.com'].total
             if 'news.example.com' in value_json.servers else 0 }}

template:
  - sensor:
      - name: "Usenet GB left"
        unique_id: usenet_gb_left
        icon: mdi:download-network-outline
        unit_of_measurement: GB
        state_class: measurement
        availability: >-
          {{ states('sensor.sabnzbd_block_downloaded') | is_number
             and state_attr('sensor.sabnzbd_block_server', 'quota') not in [none, '', '0', 0] }}
        state: >-
          {% set q = state_attr('sensor.sabnzbd_block_server', 'quota') | string | upper | trim %}
          {% set units = {'K': 1, 'M': 2, 'G': 3, 'T': 4, 'P': 5} %}
          {% set last = q[-1:] %}
          {% set qb = (q[:-1] | float(0)) * (1024 ** units[last]) if last in units else q | float(0) %}
          {% set used = states('sensor.sabnzbd_block_downloaded') | float(0)
                        - state_attr('sensor.sabnzbd_block_server', 'usage_at_start') | float(0) %}
          {{ ((qb - used) / 1e9) | round(2) }}
        attributes:
          warn_below_gb: 5
          quota_gb: >-
            {% set q = state_attr('sensor.sabnzbd_block_server', 'quota') | string | upper | trim %}
            {% set units = {'K': 1, 'M': 2, 'G': 3, 'T': 4, 'P': 5} %}
            {% set last = q[-1:] %}
            {{ ((((q[:-1] | float(0)) * (1024 ** units[last])) if last in units else q | float(0)) / 1e9) | round(2) }}
          used_gb: >-
            {{ ((states('sensor.sabnzbd_block_downloaded') | float(0)
                 - state_attr('sensor.sabnzbd_block_server', 'usage_at_start') | float(0)) / 1e9) | round(2) }}
          server_enabled: >-
            {{ state_attr('sensor.sabnzbd_block_server', 'enable') | int(1) == 1 }}

rest_command:
  sabnzbd_set_quota:
    url: !secret sabnzbd_api_url
    method: POST
    content_type: application/x-www-form-urlencoded
    payload: >-
      output=json&mode=set_config&section=servers&name=news.example.com&enable=1&quota={{ quota_bytes | int }}&{{ key }}

script:
  usenet_new_block:
    alias: "Usenet: new block"
    description: >-
      You bought a new Usenet block: sets SABnzbd's limit to what is left plus
      the new block and turns the server back on. Stops the daily Slack post and
      the haview pill.
    icon: mdi:download-network-outline
    mode: single
    fields:
      size_gb:
        name: Size (GB)
        description: How big the new block is.
        required: true
        default: 50
        selector:
          number:
            min: 1
            max: 10000
            unit_of_measurement: GB
            mode: box
      price:
        name: Price (optional)
        description: What it cost, for the logbook.
        selector:
          text:
    sequence:
      - action: homeassistant.update_entity
        target:
          entity_id:
            - sensor.sabnzbd_block_server
            - sensor.sabnzbd_block_downloaded
      - delay: 3
      - variables:
          left_gb: "{{ [states('sensor.usenet_gb_left') | float(0), 0] | max }}"
          new_gb: "{{ (left_gb + size_gb | float(0)) | round(2) }}"
      - action: rest_command.sabnzbd_set_quota
        data:
          quota_bytes: "{{ (new_gb * 1e9) | int }}"
          key: !secret sabnzbd_api_key_param
        response_variable: sab
      - if: "{{ sab.status != 200 }}"
        then:
          - stop: "SABnzbd refused the new quota"
            error: true
      - action: homeassistant.update_entity
        target:
          entity_id:
            - sensor.sabnzbd_block_server
            - sensor.sabnzbd_block_downloaded
      - action: logbook.log
        data:
          name: Usenet
          message: >-
            New block: {{ size_gb }} GB{{ (' for ' ~ price) if price else '' }}.
            Limit now {{ new_gb }} GB ({{ left_gb | round(1) }} GB were left).
          entity_id: sensor.usenet_gb_left

automation:
  - id: usenet_block_low_slack
    alias: "Usenet block low: Slack every day"
    description: >-
      While less than 5 GB of the Usenet block is left: posts once when it drops
      below, then every day at 10:13, until a new block is added (haview pill
      button or script "Usenet: new block").
    mode: single
    triggers:
      - trigger: numeric_state
        entity_id: sensor.usenet_gb_left
        below: 5
      - trigger: time
        at: "10:13:00"
    conditions:
      - condition: numeric_state
        entity_id: sensor.usenet_gb_left
        below: 5
    actions:
      - action: notify.slack_alerts
        data:
          target: "#alerts"
          message: >-
            📰 Usenet block low: {{ states('sensor.usenet_gb_left') | float(0) | round(1) }} GB
            left of {{ state_attr('sensor.usenet_gb_left', 'quota_gb') }} GB.
            Bought a new block? Tap the "Usenet" pill in haview, or run the
            "Usenet: new block" script in Home Assistant.
            {% if not state_attr('sensor.usenet_gb_left', 'server_enabled') %}SABnzbd has stopped downloading from this server.{% endif %}
```

## 3. Check it

- Developer tools → States: `sensor.usenet_gb_left` shows the GB left.
- To see the pill and the Slack post without using data: temporarily set
  `warn_below_gb` and both `below: 5` to something above the current value,
  reload, then put them back.
- Running the script by hand with a size adds that much to SABnzbd's limit.
  Check it in SABnzbd → Config → Servers (the quota is shown in bytes).

## Undo

Delete `packages/usenet.yaml`, the `usenet:` package line in
`configuration.yaml` and the four `sabnzbd_*` lines in `secrets.yaml`, restart
HA. Turn the pill off in Settings → Header. SABnzbd
keeps its last quota; change it in SABnzbd → Config → Servers.
