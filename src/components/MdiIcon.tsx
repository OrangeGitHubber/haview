import { useEffect, useState } from 'preact/hooks';
import { settings } from '../lib/settings';
import { lineIcon } from '../lib/lineIcons';
import { LinePath } from './Glyph';
import { ensureMdi, mdiReady, mdiPath } from '../lib/mdi';

/**
 * Renders the first resolvable mdi: name from `names`; falls back to
 * `fallbackPath` (raw path data) until the mdi chunk has loaded or when
 * no name matches.
 */
export function MdiIcon({
  names,
  fallbackPath,
  class: cls,
  style,
}: {
  names: string[];
  fallbackPath?: string;
  class?: string;
  style?: Record<string, string>;
}) {
  const [, setReady] = useState(mdiReady());

  useEffect(() => {
    let alive = true;
    ensureMdi().then(() => {
      if (alive) setReady(true);
    });
    return () => {
      alive = false;
    };
  }, []);

  // outline icons: a thin drawing for the first name that has one, else mdi's
  // own outline version of the icon, else the filled one
  const outline = settings.value.iconStyle === 'outline';
  let line: string | undefined;
  let d: string | undefined;
  for (const n of names) {
    if (outline) line = lineIcon(n);
    if (line) break;
    d = (outline && mdiPath(`${n}-outline`)) || mdiPath(n);
    if (d) break;
  }
  d = d ?? fallbackPath;
  if (!d && !line) return null;

  return (
    <svg class={cls} style={style} viewBox="0 0 24 24" aria-hidden="true">
      {line ? <LinePath d={line} /> : <path d={d} fill="currentColor" />}
    </svg>
  );
}
