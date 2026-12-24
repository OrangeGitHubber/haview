import type { FunctionComponent } from 'preact';
import {
  settings,
  updateFloorOptions,
  updateHeader,
  updateSettings,
  type AppSettings,
} from '../../lib/settings';
import type { SettingsRowProps as RowProps } from '../../plugins/types';
import styles from './settings.module.css';

type Choice<T extends string> = readonly (readonly [T, string])[];

function Seg<T extends string>({
  value,
  choices,
  onPick,
}: {
  value: T;
  choices: Choice<T>;
  onPick: (v: T) => void;
}) {
  return (
    <div class={styles.modeRow}>
      {choices.map(([v, label]) => (
        <button
          key={v}
          class={`${styles.modeBtn}${value === v ? ` ${styles.modeActive}` : ''}`}
          onClick={() => onPick(v)}
          aria-pressed={value === v}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

const floorIds = () => settings.peek().pages.flatMap((p) => (p.floorId ? [p.floorId] : []));

export type StyleId = 'haview' | 'round' | 'envview';

/**
 * The styles (Settings → Look → Style). A style is only shapes and
 * layout: it never changes the colours (Look → Colours does that).
 */
export function applyStyle(id: StyleId): void {
  const env = id === 'envview';
  updateSettings({
    shapes: env ? 'flat' : id,
    cardLayout: env ? 'row' : 'classic',
    historyStrip: env ? 'cards' : 'off',
    iconStyle: id === 'round' ? 'outline' : 'filled',
    devicePopup: env ? 'details' : 'card',
  });
  updateHeader({ alertStyle: env ? 'bar' : 'pills' });
  const all = settings.peek().floorOptions;
  for (const f of floorIds())
    if (env) updateFloorOptions(f, { style: 'groups' });
    else if (all[f]?.style === 'groups') updateFloorOptions(f, { style: 'rooms' });
}

/** which style the profile has: one of them, or a mix of their parts */
export function styleOf(s: AppSettings): StyleId | 'custom' {
  const floors = s.pages.flatMap((p) => (p.floorId ? [p.floorId] : []));
  const grouped = floors.filter((f) => s.floorOptions[f]?.style === 'groups').length;
  if (
    s.shapes !== 'flat' &&
    s.iconStyle === (s.shapes === 'round' ? 'outline' : 'filled') &&
    s.cardLayout === 'classic' &&
    s.historyStrip === 'off' &&
    s.devicePopup === 'card' &&
    s.header.alertStyle === 'pills' &&
    grouped === 0
  )
    return s.shapes;
  if (
    s.shapes === 'flat' &&
    s.iconStyle === 'filled' &&
    s.cardLayout === 'row' &&
    s.historyStrip === 'cards' &&
    s.devicePopup === 'details' &&
    s.header.alertStyle === 'bar' &&
    grouped === floors.length
  )
    return 'envview';
  return 'custom';
}

/**
 * Settings → Look → Style → Fine-tune: the parts a style is made of, each
 * its own choice. Part of the profile, like the rest of Look.
 */
export function StylePartsRows({ Row }: { Row: FunctionComponent<RowProps> }) {
  const s = settings.value;
  const floors = floorIds();
  const grouped = floors.filter((id) => s.floorOptions[id]?.style === 'groups').length;

  return (
    <>
      <Row
        label="Shapes"
        hint="Flat: EnvView's flat panels with a thin line and no glow or shadow, plain bordered pills and buttons, dialogs on a plain dark overlay (no blur, which is also lighter work for a Raspberry Pi). Rounded is haview's own. Round has bigger corners, a thin line, larger numbers and a pill in the navigation. Colours don't change: they are under Colours."
      >
        <Seg
          value={s.shapes}
          choices={
            [
              ['haview', 'Rounded'],
              ['round', 'Round'],
              ['flat', 'Flat'],
            ] as const
          }
          onPick={(v) => updateSettings({ shapes: v })}
        />
      </Row>
      <Row
        label="Cards"
        hint="Rows: every device card becomes an EnvView tile, an icon square with the name and one status line (On · 80 %, Locked, Open 14 min). It takes the state colour itself; State colours (under Cards) then only changes the tiles. A small square tile puts the icon above the text."
      >
        <Seg
          value={s.cardLayout}
          choices={
            [
              ['classic', 'Tiles'],
              ['row', 'Rows'],
            ] as const
          }
          onPick={(v) => updateSettings({ cardLayout: v })}
        />
      </Row>
      <Row
        label="Icons"
        hint="Outline: thin line drawings, everywhere in haview. A device icon that has no line drawing uses Home Assistant's own outline version, or stays filled."
      >
        <Seg
          value={s.iconStyle}
          choices={
            [
              ['filled', 'Filled'],
              ['outline', 'Outline'],
            ] as const
          }
          onPick={(v) => updateSettings({ iconStyle: v })}
        />
      </Row>
      <Row
        label="24-hour strip"
        hint="The last 24 hours as small blocks: lit while a light was on, yellow while a door was open or unlocked, green while there was motion, red for leaks and alarms. In the popup: in the device popup (Details) only. Cards + popup: also along the bottom of every row card. Readings such as temperatures have no strip. All strips share one request to Home Assistant, every 10 minutes."
      >
        <Seg
          value={s.historyStrip}
          choices={
            [
              ['off', 'Off'],
              ['popup', 'In the popup'],
              ['cards', 'Cards + popup'],
            ] as const
          }
          onPick={(v) => updateSettings({ historyStrip: v })}
        />
      </Row>
      <Row
        label="Device popup"
        hint="What opens when you tap a header pill, an alert or a device in a list. Big card: the device's own card, big. Details: EnvView's details, the status in words, the main button (Turn off, Lock, Close…), the extra controls, the last 24 hours and a few facts (room, how long it was on today)."
      >
        <Seg
          value={s.devicePopup}
          choices={
            [
              ['card', 'Big card'],
              ['details', 'Details'],
            ] as const
          }
          onPick={(v) => updateSettings({ devicePopup: v })}
        />
      </Row>
      <Row
        label="Alerts in the header"
        hint="Pills: each alert rule that holds is a pill beside the house pills. Attention bar: one bar under the header, '2 need a look', with the names and why, and a button that puts each right (Lock, Close, Turn off; closing a garage asks for a second tap). Needs the page header on (Header)."
      >
        <Seg
          value={s.header.alertStyle}
          choices={
            [
              ['pills', 'Pills'],
              ['bar', 'Attention bar'],
            ] as const
          }
          onPick={(v) => updateHeader({ alertStyle: v })}
        />
      </Row>
      {floors.length > 0 && (
        <Row
          label="Floor tabs"
          note={`${grouped} of ${floors.length} as groups`}
          hint="Groups: each area of the floor is an EnvView group, its name with what is going on at the right ('2 lights on · 1 open', red when something is open), and its cards inside. Set per floor with the ⚙ on the floor tab; these buttons set every floor at once."
        >
          <div class={styles.modeRow}>
            <button
              class={`${styles.modeBtn}${grouped === floors.length ? ` ${styles.modeActive}` : ''}`}
              onClick={() => floors.forEach((id) => updateFloorOptions(id, { style: 'groups' }))}
            >
              All as groups
            </button>
            <button
              class={`${styles.modeBtn}${grouped === 0 ? ` ${styles.modeActive}` : ''}`}
              onClick={() =>
                floors.forEach(
                  (id) =>
                    s.floorOptions[id]?.style === 'groups' &&
                    updateFloorOptions(id, { style: 'rooms' }),
                )
              }
            >
              Room cards
            </button>
          </div>
        </Row>
      )}
    </>
  );
}
