import { useState } from 'preact/hooks';
import type { ComponentChildren, FunctionComponent } from 'preact';
import { settings, updateSettings } from '../../lib/settings';
import { LOOKS, LOOK_FAMILIES, weatherLook, type LookId } from '../../lib/looks';
import { InfoButton, InfoText, useInfo } from '../../components/InfoTip';
import { StylePartsRows, applyStyle, styleOf, type StyleId } from './EnvViewStyleSettings';
import { WeatherMapRows, lookName, moodLabel, useWeatherNow } from './WeatherLookSettings';
import type { SettingsRowProps as RowProps } from '../../plugins/types';
import styles from './settings.module.css';

/** a numbered question heading: "① Style", "② Colours" */
function Step({ n, title, about }: { n: number; title: string; about: ComponentChildren }) {
  const [open, toggle] = useInfo();
  return (
    <div class={styles.step}>
      <div class={styles.stepHead}>
        <span class={styles.stepNo}>{n}</span>
        <h2 class={styles.stepTitle}>{title}</h2>
        <InfoButton open={open} onToggle={toggle} about={title} />
      </div>
      {open && <InfoText>{about}</InfoText>}
    </div>
  );
}

const STYLES: { id: StyleId; name: string; tag?: string; text: string }[] = [
  {
    id: 'haview',
    name: 'haview',
    tag: 'original',
    text: 'Rounded cards with a soft glow and big state colours; room cards with photos.',
  },
  {
    id: 'round',
    name: 'Round',
    text: 'Big round corners, a thin line and no glow, large numbers, thin icons, a pill in the navigation. Made for the Graphite colours.',
  },
  {
    id: 'envview',
    name: 'EnvView',
    text: 'Flat panels, row tiles with a 24-hour strip, a details popup, an attention bar, rooms as groups.',
  },
];

/** a small drawing of the style's shapes, in the current look's colours */
function StylePreview({ id }: { id: StyleId }) {
  return (
    <span
      class={`${styles.stylePrev} ${id === 'envview' ? styles.prevEv : styles.prevHv}${id === 'round' ? ` ${styles.prevRound}` : ''}`}
      aria-hidden="true"
    >
      {[true, false, false, true].map((on, i) => (
        <span key={i} class={on ? styles.prevOn : undefined}>
          <i />
          <b />
          <em />
        </span>
      ))}
    </span>
  );
}

/** ① Style: haview, Round or EnvView (shapes and layout only), and its parts */
export function StyleChooser({ Row }: { Row: FunctionComponent<RowProps> }) {
  const current = styleOf(settings.value);
  const [fine, setFine] = useState(current === 'custom');
  return (
    <>
      <Step
        n={1}
        title="Style"
        about="How cards, panels and popups are shaped and laid out. A style never changes the colours, so any style works with any look below. Fine-tune changes one part at a time; a mix shows as Custom."
      />
      <div class={styles.styleCards}>
        {STYLES.map((st) => {
          const on = current === st.id;
          return (
            <button
              key={st.id}
              type="button"
              class={`${styles.styleCard}${on ? ` ${styles.styleOn}` : ''}`}
              onClick={() => applyStyle(st.id)}
              aria-pressed={on}
            >
              <StylePreview id={st.id} />
              <span class={styles.styleName}>
                {st.name}
                <span class={styles.styleTag}>{on ? '✓ in use' : (st.tag ?? '')}</span>
              </span>
              <span class={styles.styleText}>{st.text}</span>
            </button>
          );
        })}
      </div>
      <button
        type="button"
        class={styles.fineToggle}
        onClick={() => setFine(!fine)}
        aria-expanded={fine}
      >
        {fine ? '▾' : '▸'} Fine-tune the style (7 parts)
        {current === 'custom' && <span class={styles.customTag}>Custom</span>}
      </button>
      {fine && (
        <div class={styles.fineBox}>
          <StylePartsRows Row={Row} />
        </div>
      )}
    </>
  );
}

function LookButton({ id, on, pick }: { id: LookId; on: boolean; pick: (id: LookId) => void }) {
  const l = LOOKS.find((x) => x.id === id)!;
  return (
    <button
      class={`${styles.lookBtn}${on ? ` ${styles.lookActive}` : ''}`}
      onClick={() => pick(l.id)}
      aria-pressed={on}
    >
      <span class={styles.lookPreview} style={{ background: l.bg }} aria-hidden="true">
        <span class={styles.lookCard} style={{ background: l.card }} />
        <span class={styles.lookDot} style={{ background: l.accent }} />
      </span>
      {l.name}
    </button>
  );
}

/** ② Colours: one look all day, or a look per kind of weather */
export function ColourChooser({ Row }: { Row: FunctionComponent<RowProps> }) {
  const s = settings.value;
  const follow = s.weatherLook.on;
  const setFollow = (on: boolean) =>
    updateSettings({ weatherLook: { ...settings.peek().weatherLook, on } });

  const pickLook = (id: LookId) => {
    const def = LOOKS.find((l) => l.id === id)!;
    // the preset's own accent and titles; the background follows its suggestion
    updateSettings({ look: id, lookBg: def.suggestBg, accentColor: '', titleColor: '' });
  };

  const swatches = (ids: LookId[]) => (
    <span class={styles.modeSwatches} aria-hidden="true">
      {ids.map((id) => {
        const l = LOOKS.find((x) => x.id === id)!;
        return <i key={id} style={{ background: l.bg, borderColor: l.accent }} />;
      })}
    </span>
  );

  return (
    <>
      <Step
        n={2}
        title="Colours"
        about="One look: the same colours all day. Follow the weather: the look changes with the current weather (sunny, rain, snow, a clear night…), from a starting set you can change line by line. A change waits 5 minutes, so the screen doesn't flicker. Photos and weather effects are under Background & weather."
      />
      <div class={styles.styleCards}>
        <button
          type="button"
          class={`${styles.modeCard}${!follow ? ` ${styles.styleOn}` : ''}`}
          onClick={() => setFollow(false)}
          aria-pressed={!follow}
        >
          <span class={styles.styleName}>
            One look
            <span class={styles.styleTag}>{!follow ? '✓ in use' : ''}</span>
          </span>
          <span class={styles.styleText}>The same colours all day.</span>
          {swatches([s.look])}
        </button>
        <button
          type="button"
          class={`${styles.modeCard}${follow ? ` ${styles.styleOn}` : ''}`}
          onClick={() => setFollow(true)}
          aria-pressed={follow}
        >
          <span class={styles.styleName}>
            Follow the weather
            <span class={styles.styleTag}>{follow ? '✓ in use' : ''}</span>
          </span>
          <span class={styles.styleText}>Sunny, rain, snow, night… each its own look.</span>
          {swatches(['sunny', 'rain', 'storm', 'frost', 'midnight'])}
        </button>
      </div>

      {!follow &&
        LOOK_FAMILIES.map((f) => (
          <div key={f.id} class={styles.lookFamily}>
            <div class={styles.familyHead}>
              {f.name}
              {f.note && <span class={styles.familyNote}>{f.note}</span>}
            </div>
            <div class={styles.lookRow}>
              {LOOKS.filter((l) => l.family === f.id).map((l) => (
                <LookButton key={l.id} id={l.id} on={s.look === l.id} pick={pickLook} />
              ))}
            </div>
          </div>
        ))}
      {follow && (
        <div class={styles.fineBox}>
          <WeatherMapRows Row={Row} />
          <Row
            label="While the weather is unknown"
            hint="Shown until Home Assistant reports the weather (for example right after start)."
          >
            <select
              class={styles.select}
              value={s.look}
              onChange={(e) => pickLook((e.target as HTMLSelectElement).value as LookId)}
            >
              {LOOK_FAMILIES.map((f) => (
                <optgroup key={f.id} label={f.name}>
                  {LOOKS.filter((l) => l.family === f.id).map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.name}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </Row>
        </div>
      )}
    </>
  );
}

/** "Now showing: EnvView style · weather is ☁️ Cloudy → Overcast look" */
export function NowShowing() {
  const s = settings.value;
  const st = styleOf(s);
  const now = useWeatherNow();
  const styleName =
    st === 'custom' ? 'a custom style' : `${STYLES.find((x) => x.id === st)?.name} style`;
  const lookNow = s.weatherLook.on ? (weatherLook.value ?? now.look) : s.look;
  return (
    <p class={styles.nowShowing} role="status">
      Now showing: <strong>{styleName}</strong>
      {s.weatherLook.on ? (
        now.mood ? (
          <>
            {' '}
            · weather is <strong>{moodLabel(now.mood)}</strong> →{' '}
            <strong>{lookName(now.preview ? now.look : lookNow)}</strong> look
            {now.preview ? ' (preview)' : ''}
          </>
        ) : (
          <>
            {' '}
            · weather not known yet → <strong>{lookName(s.look)}</strong> look
          </>
        )
      ) : (
        <>
          {' '}
          with the <strong>{lookName(s.look)}</strong> look
        </>
      )}
      {s.accentColor ? ' (own accent colour)' : ''}.
    </p>
  );
}
