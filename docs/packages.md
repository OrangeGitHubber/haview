# Packages on the way

A header pill with the packages that are coming to the house: **"1 late · 1 today · 3 on the way"**.
Tap it for the list: shop, contents or order number, who it is for, the promised day and hours,
**Track** (the carrier's own page; a kiosk shows a QR code for it instead, because it cannot close a new tab) and **Hide** (takes it off the list on every screen).
There is no pill while nothing is on the way.

![Packages](images/popup-packages.png)

## How it works

1. A small **Google Apps Script** runs in each person's own Gmail, every 10 minutes, with
   **read-only** access. It reads the shipping emails of the last 21 days, puts the emails about one
   package together (shipped, out for delivery, delivered) and sends the whole list to Home Assistant.
   Only shop, contents, status, dates, name and tracking number leave Gmail, never the email.
2. **Home Assistant** keeps one list per person, merges them and decides what is late, due today or
   too old to show (`sensor.packages_on_the_way`).
3. **haview** shows that sensor. It never sees an email.

The status is as fresh as the last email: there is no live "5 stops away".

| What | How it is handled |
| --- | --- |
| Amazon | "Shipped" and "Delivered" are matched by the shipment id. A box with several orders can have other ids in the two emails: then the same contents plus a shared order number count. Amazon names only categories |
| UPS, USPS, FedEx, Amazon Logistics numbers | Recognised in any shop's email, so the carrier's own emails join the shop's order |
| Other shops | Shop name, order number and promised day when the email has them |
| Promised day passed | *Late* for 5 days, then dropped |
| No promised day and no news | Dropped after 10 days |
| Delivered | Shown for the rest of that day |
| A mailbox silent for 3 hours | The popup says so |

## Set up

Home Assistant must be reachable over https from the internet, because Google's servers send the list.

1. **Webhook ids**: make a long random id per person (`openssl rand -hex 32`) and put them in
   `secrets.yaml` as `packages_webhook_<name>`. The id is the only password, so keep it secret.
2. **Home Assistant**: copy [packages/packages.yaml](packages/packages.yaml) to `/config/packages/`,
   change the names (Alex, Sam) to yours, add
   `packages: !include packages/packages.yaml` under `homeassistant: packages:`, check the
   configuration and reload *Template entities* and *Scripts*.
3. **Gmail**, signed in as that person: [script.google.com](https://script.google.com) → New project.
   - Project Settings → *Show "appsscript.json" manifest file in editor*.
   - Paste [packages/Code.gs](packages/Code.gs) over `Code.gs` and
     [packages/appsscript.json](packages/appsscript.json) over `appsscript.json` (set your time zone).
   - Project Settings → Script properties → `WEBHOOK_URL` =
     `https://<home assistant>/api/webhook/<that person's id>`.
   - Run `preview` and approve the access. Google warns that the app is not verified: it is your own
     script. The log shows the packages; nothing is sent yet.
   - Run `setup`. It sends the list and repeats every 10 minutes.

Give each person their own copy of the script: whoever can edit a script decides what it does in
the mailbox it runs in.

The pill is off until you turn it on under **Settings → Header → House pills → Packages on the way**.

## When something is off

- **Nothing arrives**: Home Assistant answers "OK" even to a wrong webhook id. Compare the id with
  `secrets.yaml` and look at the time in `sensor.packages_feed_<name>`.
- **An email is missed or read wrong**: run `preview`. After changing `parse()` raise `VERSION`, so
  the emails are read again.
- **Stop**: run `stop`, or remove the project's access under
  [Google Account → Third-party connections](https://myaccount.google.com/connections).
