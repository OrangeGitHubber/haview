# School assignments (Infinite Campus) widget

One column per student: **missing** work first (red, with its due date), then what is due **today**, **tomorrow** and the next days (default a week; setting: today only to 2 weeks). Work that already has a score drops off (setting: keep it); turned-in work is shown faded with ✓. Tap a row for details (course, due/assigned dates, score, status). The Students setting limits it to some first names (comma separated); empty = everyone on the parent account.

## Setup (optional)

Open **Settings → Connections → Infinite Campus**, fill it in and press **Check and save**
([Connections](connections.md)). The page explains each field.

Or, as before, on the haview container (Unraid → Docker → haview → Edit); container
variables win over Settings:

| Variable | Example | Notes |
|---|---|---|
| `CAMPUS_URL` | `https://campus.example.org` | the district's Infinite Campus address |
| `CAMPUS_DISTRICT` | `mydistrict` | the name in the login page address: `…/campus/portal/parents/mydistrict.jsp` |
| `CAMPUS_USERNAME` | parent username | |
| `CAMPUS_PASSWORD` | parent password | or `CAMPUS_PASSWORD_FILE` |

## How it works (`server/campus.mjs`)

Infinite Campus has no public API. The server logs in the way the Campus Parent page does (`POST /campus/verify.jsp?nonBrowser=true` with the login form's fields), keeps the session cookies, and reads `/campus/api/portal/students` and `/campus/api/portal/assignment/listView?personID=…` (the same calls as the open-source `ic-parent-api`). Results are cached 15 minutes for all screens. It keeps work due in the last 21 days plus anything marked missing.

- An expired session gets one fresh login.
- **A refused login stops every attempt for an hour** (so a wrong password can't lock the parent account); the widget shows the reason and the retry time.
- The password stays on the server; screens only call `/campus/assignments`.

If Infinite Campus changes its login page or data, this is where to fix it.


## Tabs: Due, Grades, Recent (2026-12-10)

- **Due**: missing work, then what's due in the next days (as before).
- **Grades**: each course's current grade for this term (from
  `/campus/resources/portal/grades`: the term today falls in; per course the
  grading task built from assignments, e.g. "Quarter Average", then a
  final/term grade, then any scored task). Colour: A ≥ 90 green, B ≥ 80 blue,
  C ≥ 70 yellow, lower red. The chip is the plain average of the course
  percents. Tap a course for its points, teacher and scores from the last 3 weeks.
- **Recent**: work whose score changed in the last N days (`scoreModifiedDate`),
  newest first, grouped by day. Setting "Days back (Recent)": 1–21, default 7.
- Setting "Open on" picks the first tab; tapping a tab switches until reload.
- The server now also keeps assignments scored in the last 21 days, not only
  ones due in that window. Campus Parent doesn't report submissions
  (`turnedIn` was never set in the district this was tested with), so "recent" means recently graded.
