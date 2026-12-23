import type { ForecastItem } from './ha/forecast';
import { addDays, fmtDate, startOfDay } from './datetime';

/**
 * "Freeze today 30°, Thu 27°": the days from today to the day after tomorrow
 * whose forecast drops to freezing. Part of the weather, not an alert: it
 * needs no clearing and goes away with the forecast.
 */

export interface FreezeDay {
  label: string;
  low: number;
}

const DAYS = 3;

/** the freezing point in the weather entity's unit ("°F", "°C") */
export const freezingAt = (unit: string): number => (unit.includes('F') ? 32 : 0);

export function freezingDays(
  daily: ForecastItem[],
  hourly: ForecastItem[],
  unit: string,
  now = new Date(),
): FreezeDay[] {
  const limit = freezingAt(unit);
  const out: FreezeDay[] = [];
  for (let i = 0; i < DAYS; i++) {
    const from = addDays(now, i).getTime();
    const to = addDays(now, i + 1).getTime();
    const inDay = (f: ForecastItem) => {
      const t = Date.parse(f.datetime);
      return t >= from && t < to;
    };
    let low: number | undefined;
    // today's low may be this morning's: only the hours still to come count
    if (i === 0) {
      const left = hourly.filter(inDay).flatMap((h) => h.temperature ?? []);
      if (left.length) low = Math.min(...left);
    } else low = daily.find(inDay)?.templow;
    if (low === undefined || low > limit) continue;
    out.push({
      label: i === 0 ? 'today' : fmtDate(startOfDay(new Date(from)), { weekday: 'short' }),
      low,
    });
  }
  return out;
}

export function freezeText(days: FreezeDay[]): string | null {
  if (!days.length) return null;
  return `Freeze ${days.map((d) => `${d.label} ${Math.round(d.low)}°`).join(', ')}`;
}
