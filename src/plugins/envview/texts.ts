import type { Board, Item } from './board';

/** 'none' = EnvView doesn't check it, or the check hasn't come in yet */
export type Tone = 'ok' | 'warn' | 'bad' | 'none';

/** EnvView checks it, so it counts in "All 12 online" */
export const isChecked = (i: Item) => i.statusCheck && !!i.url;

export function toneOf(b: Board, i: Item): Tone {
  const p = b.live[i.id]?.problem;
  if (p) return p.level;
  const s = isChecked(i) ? b.statuses[i.id] : undefined;
  // an EnvView older than 1.5.22 only says online or offline
  return s === 'offline' ? 'bad' : s === 'online' ? 'ok' : 'none';
}

/** "19 h", or "19 hours" when written out */
export function since(iso: string, long = false): string {
  const min = Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 60_000));
  const [n, short, word] =
    min < 60
      ? [min, 'min', 'minute']
      : min < 48 * 60
        ? [Math.floor(min / 60), 'h', 'hour']
        : [Math.floor(min / 1440), 'd', 'day'];
  return long ? `${n} ${word}${n === 1 ? '' : 's'}` : `${n} ${short}`;
}

export const TYPE_TEXT: Record<string, string> = {
  container: 'Container',
  app: 'App',
  server: 'Server',
  device: 'Device',
  vm: 'Virtual machine',
  category: 'Group',
};

/** its state in words, for the details */
export function statusText(b: Board, i: Item): string {
  const l = b.live[i.id] ?? {};
  if (l.problem) return l.problem.text;
  const s = isChecked(i) ? b.statuses[i.id] : undefined;
  if (s) return s === 'online' ? 'Online' : 'Offline';
  if (l.container && l.container.state !== 'running') return 'Stopped';
  return isChecked(i) ? 'Checking…' : 'Status not checked';
}

/** the line under a tile's name */
export function lineOf(b: Board, i: Item): string {
  const l = b.live[i.id] ?? {};
  if (!l.problem && l.container?.state === 'running' && l.container.startedAt) {
    const version = l.version?.split('.').slice(0, 3).join('.');
    return `Up ${since(l.container.startedAt)}${version ? ` · ${version}` : ''}`;
  }
  const text = statusText(b, i);
  if (text === 'Online' && l.ms !== undefined) return `Online · ${l.ms} ms`;
  if (text === 'Status not checked') return i.description ?? TYPE_TEXT[i.type] ?? '';
  return text;
}

/** `unit`: the one Home Assistant uses for the weather */
export function degrees(celsius: number, unit: unknown): string {
  return unit === '°F' ? `${Math.round(celsius * 1.8 + 32)}°F` : `${Math.round(celsius)}°C`;
}

/** bytes per second, in the bits per second internet speeds are sold in */
export function speed(bytes: number): string {
  const mbit = (bytes * 8) / 1e6;
  if (mbit >= 1000) return `${(mbit / 1000).toFixed(1)} Gbps`;
  return mbit >= 10 ? `${Math.round(mbit)} Mbps` : `${mbit.toFixed(1)} Mbps`;
}

/** neighbouring half hours that went the same way, as one piece */
export function runsOf(history: string): { kind: string; n: number }[] {
  const runs: { kind: string; n: number }[] = [];
  for (const kind of history) {
    const prev = runs[runs.length - 1];
    if (prev?.kind === kind) prev.n++;
    else runs.push({ kind, n: 1 });
  }
  return runs;
}
