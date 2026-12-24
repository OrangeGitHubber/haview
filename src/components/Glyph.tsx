import { settings } from '../lib/settings';
import { iconPath } from '../lib/icons';
import { lineIcon } from '../lib/lineIcons';

/**
 * The drawing inside an icon's <svg viewBox="0 0 24 24">: filled, or a thin
 * outline (Settings → Look → Fine-tune → Icons). `name` is the icon's name in
 * lib/lineIcons.ts: one of haview's own, or an mdi: name. Without an outline
 * drawing the filled `d` stays; without `d` the page icon of that name.
 */
export function Glyph({ name, d }: { name?: string; d?: string }) {
  const line = settings.value.iconStyle === 'outline' && name ? lineIcon(name) : undefined;
  return line ? <LinePath d={line} /> : <path d={d ?? iconPath(name ?? 'home')} fill="currentColor" />;
}

export function LinePath({ d }: { d: string }) {
  return (
    <path
      d={d}
      fill="none"
      stroke="currentColor"
      stroke-width="1.75"
      stroke-linecap="round"
      stroke-linejoin="round"
    />
  );
}
