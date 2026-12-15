import { useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';

/** pictures that failed to load once (offline, blocked): not tried again this visit */
const broken = new Set<string>();

/**
 * A device's picture from UniFi's catalogue (loaded from Ubiquiti's site), or
 * `fallback` (the type symbol) when there is none or it won't load.
 */
export function DevicePicture({
  src,
  class: cls,
  fallback,
}: {
  src?: string;
  class?: string;
  fallback: ComponentChildren;
}) {
  const [, redraw] = useState(0);
  if (!src || broken.has(src)) return <>{fallback}</>;
  return (
    <img
      class={cls}
      src={src}
      alt=""
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      draggable={false}
      onError={() => {
        broken.add(src);
        redraw((n) => n + 1);
      }}
    />
  );
}
