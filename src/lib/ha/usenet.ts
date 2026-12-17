import { useEntity } from './entities';

/**
 * The prepaid Usenet block (NewsDemon), from Home Assistant: the template
 * sensor sensor.usenet_gb_left works out what is left of SABnzbd's server
 * quota, and script.usenet_new_block raises that quota when a new block is
 * bought. Both are set up in HA (docs/usenet-block.md); haview only reads the
 * sensor and runs the script. Running the script, from haview or by hand in
 * HA, is what makes the pill (and HA's daily Slack post) go away.
 */
export const USENET_SENSOR = 'sensor.usenet_gb_left';
export const USENET_SCRIPT = 'script.usenet_new_block';
/** HA's sensor carries its own warn_below_gb; this is only the fallback */
const DEFAULT_WARN_GB = 5;

const num = (v: unknown): number | null => {
  const n = typeof v === 'number' ? v : Number.parseFloat(String(v));
  return Number.isFinite(n) ? n : null;
};

export interface UsenetBlock {
  /** GB left of the block (null while HA can't read SABnzbd) */
  left: number | null;
  /** the whole current limit and what was used of it, in GB */
  quota: number | null;
  used: number | null;
  warnBelow: number;
  /** SABnzbd stops the server once the quota is used up */
  serverOn: boolean;
  /** below the warning level: the pill shows */
  low: boolean;
  /** HA has the script the buttons run */
  canAdd: boolean;
}

export function useUsenetBlock(): UsenetBlock | null {
  const s = useEntity(USENET_SENSOR).value;
  const script = useEntity(USENET_SCRIPT).value;
  if (!s) return null;
  const a = s.attributes;
  const left = num(s.state);
  const warnBelow = num(a.warn_below_gb) ?? DEFAULT_WARN_GB;
  const serverOn = a.server_enabled !== false && a.server_enabled !== 'false';
  return {
    left,
    quota: num(a.quota_gb),
    used: num(a.used_gb),
    warnBelow,
    serverOn,
    low: (left !== null && left < warnBelow) || !serverOn,
    canAdd: !!script && script.state !== 'unavailable',
  };
}

export function fmtGb(v: number | null): string {
  if (v === null) return '?';
  return `${Math.max(0, v) < 10 ? Math.max(0, v).toFixed(1) : Math.round(Math.max(0, v))}\u00a0GB`;
}
