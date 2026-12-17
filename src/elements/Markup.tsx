import { h, type ComponentChildren } from 'preact';
import styles from './markup.module.css';

/*
 * Light chat markup, Slack style, as System alerts keep it: *bold* _italic_
 * ~strike~ `code`, ```code blocks``` and "> " quotes. Built as elements, never
 * as HTML, so a message can't inject anything.
 */

const INLINE = /`([^`\n]+)`|(^|[\s(])([*_~])(?=\S)([^\n]*?\S)\3(?=[\s).,!?:;'"]|$)/;
const TAG = { '*': 'strong', _: 'em', '~': 's' } as const;

function inline(s: string, key: string): ComponentChildren[] {
  const out: ComponentChildren[] = [];
  let rest = s;
  let n = 0;
  while (rest) {
    const m = INLINE.exec(rest);
    if (!m) {
      out.push(rest);
      break;
    }
    const before = rest.slice(0, m.index) + (m[2] ?? '');
    if (before) out.push(before);
    const k = `${key}.${n++}`;
    if (m[1] !== undefined)
      out.push(
        <code key={k} class={styles.code}>
          {m[1]}
        </code>,
      );
    else out.push(h(TAG[m[3] as keyof typeof TAG], { key: k }, inline(m[4], k)));
    rest = rest.slice(m.index + m[0].length);
  }
  return out;
}

const BULLET = /^(\s*)([•◦▪‣*-]|\d+[.)])\s+(.*)$/;

/** a whole message: one block per line, bullets with a hanging indent like Slack */
function blockLines(s: string, key: string): ComponentChildren[] {
  return s.split('\n').map((line, i) => {
    const k = `${key}-${i}`;
    const q = /^> ?(.*)$/.exec(line);
    if (q)
      return (
        <span key={k} class={`${styles.line} ${styles.quote}`}>
          {inline(q[1], k) || '\u00a0'}
        </span>
      );
    const b = BULLET.exec(line);
    if (b)
      return (
        <span key={k} class={styles.bullet} style={{ marginLeft: `${b[1].length * 0.5}em` }}>
          <span class={styles.mark}>{b[2] === '*' || b[2] === '-' ? '•' : b[2]}</span>
          <span>{inline(b[3], k)}</span>
        </span>
      );
    return (
      <span key={k} class={styles.line}>
        {line ? inline(line, k) : '\u00a0'}
      </span>
    );
  });
}

/** a preview: lines run inline so the card can clamp them */
function lines(s: string, key: string): ComponentChildren[] {
  return s.split('\n').map((line, i) => {
    const k = `${key}-${i}`;
    const nl = i ? '\n' : '';
    const q = /^> ?(.*)$/.exec(line);
    if (q)
      return [
        nl,
        <span key={k} class={styles.quote}>
          {inline(q[1], k)}
        </span>,
      ];
    return [nl, ...inline(line, k)];
  });
}

/** text with chat formatting; plain text when there is no markup. block: a full
 *  message (one block per line), else a preview that can be line-clamped */
export function Markup({ md, text, block }: { md?: string; text: string; block?: boolean }) {
  if (!md) return <>{text}</>;
  const parts = md.split(/```\n?([\s\S]*?)\n?```/);
  return (
    <>
      {parts.map((p, i) =>
        i % 2 ? (
          <pre key={i} class={styles.pre}>
            {p}
          </pre>
        ) : block ? (
          blockLines(p.replace(/^\n|\n$/g, ''), String(i))
        ) : (
          lines(p, String(i))
        ),
      )}
    </>
  );
}
