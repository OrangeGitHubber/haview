import { Glyph } from '../components/Glyph';
import { pageIcons } from '../lib/icons';
import el from './elements.module.css';

/** small icon in front of a card title; `name` is one of the page icons */
export function TitleIcon({ name }: { name: string }) {
  const d = pageIcons[name];
  if (!d) return null;
  return (
    <svg class={el.titleIcon} viewBox="0 0 24 24" aria-hidden="true">
      <Glyph name={name} d={d} />
    </svg>
  );
}
