# Page switches: what is kept

Switching pages (also the automatic return to the main page) unmounts the old page and builds the new one. To make a page come back complete, these keep their last content in memory (module-level maps, gone after a reload) and refresh in the background:

- **Cameras** (`src/views/cameras/useSnapshot.ts`): last frame per camera, as a blob URL. All first frames are fetched at once; only the later refreshes (every 10 s) are spread over the cameras. A kept frame older than 60 s carries the "stale" mark until a new one arrives.
- **Calendars** (`src/views/main/useCalendarEvents.ts`): last answer per set of calendars, number of days and time zone. Not reused after midnight, because the window has moved.
- **Recently added** (`src/elements/RecentlyAdded.tsx`): last list per window.
