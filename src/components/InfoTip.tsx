import { useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import s from './infoTip.module.css';

/**
 * The ⓘ next to a setting's name. Explanations stay hidden until it is tapped,
 * so settings screens show names and controls only. Tap works on phones and
 * the kiosk (no hover needed); tapping again closes it.
 */
export function useInfo(): [boolean, () => void] {
  const [open, setOpen] = useState(false);
  return [open, () => setOpen((o) => !o)];
}

export function InfoButton({
  open,
  onToggle,
  about,
}: {
  open: boolean;
  onToggle: () => void;
  about: string;
}) {
  return (
    <button
      type="button"
      class={`${s.btn}${open ? ` ${s.open}` : ''}`}
      aria-expanded={open}
      aria-label={`${open ? 'Hide' : 'About'}: ${about}`}
      title={open ? 'Hide explanation' : 'What is this?'}
      onClick={(e) => {
        e.preventDefault(); // inside a <label>: don't flip its checkbox
        e.stopPropagation();
        onToggle();
      }}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path
          fill="currentColor"
          d="M11 9h2V7h-2m1 13c-4.41 0-8-3.59-8-8s3.59-8 8-8 8 3.59 8 8-3.59 8-8 8m0-18A10 10 0 0 0 2 12a10 10 0 0 0 10 10 10 10 0 0 0 10-10A10 10 0 0 0 12 2m-1 15h2v-6h-2v6z"
        />
      </svg>
    </button>
  );
}

export function InfoText({ children, class: cls }: { children: ComponentChildren; class?: string }) {
  return <div class={`${s.text}${cls ? ` ${cls}` : ''}`}>{children}</div>;
}

/** a heading (or any line) with an ⓘ that opens its explanation under it */
export function WithInfo({
  head,
  about,
  info,
  class: cls,
}: {
  head: ComponentChildren;
  about: string;
  info?: ComponentChildren;
  class?: string;
}) {
  const [open, toggle] = useInfo();
  if (!info) return <>{head}</>;
  return (
    <div class={`${s.wrap}${cls ? ` ${cls}` : ''}`}>
      <div class={s.line}>
        {head}
        <InfoButton open={open} onToggle={toggle} about={about} />
      </div>
      {open && <InfoText>{info}</InfoText>}
    </div>
  );
}
