import type { FunctionComponent } from 'preact';
import {
  settings,
  updateFloorOptions,
  updateHeader,
  updateSettings,
  type AppSettings,
  type HeaderOptions,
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

/** everything EnvView, in one go (each part stays its own choice below) */
function applyAll(): void {
  const s: Partial<AppSettings> = {
    look: 'envview',
    lookBg: 'flat',
    accentColor: '',
    titleColor: '',
    shapes: 'flat',
    cardLayout: 'row',
    historyStrip: 'cards',
    devicePopup: 'details',
  };
  updateSettings(s);
  updateHeader({ alertStyle: 'bar' } satisfies Partial<HeaderOptions>);
  for (const id of floorIds()) updateFloorOptions(id, { style: 'groups' });
}

/** the original haview look again (the Classic look, room cards on floors) */
function backToHaview(): void {
  updateSettings({
    look: 'classic',
    shapes: 'haview',
    cardLayout: 'classic',
    historyStrip: 'off',
    devicePopup: 'card',
  });
  updateHeader({ alertStyle: 'pills' });
  const all = settings.peek().floorOptions;
  for (const id of floorIds())
    if (all[id]?.style === 'groups') updateFloorOptions(id, { style: 'rooms' });
}

/**
 * Settings → Look → EnvView style: EnvView's building blocks, each its own
 * choice, all off by default. Part of the profile, like the rest of Look.
 */
export function EnvViewStyleRows({ Row }: { Row: FunctionComponent<RowProps> }) {
  const s = settings.value;
  const floors = floorIds();
  const grouped = floors.filter((id) => s.floorOptions[id]?.style === 'groups').length;
  const allOn =
    s.look === 'envview' &&
    s.shapes === 'flat' &&
    s.cardLayout === 'row' &&
    s.historyStrip === 'cards' &&
    s.devicePopup === 'details' &&
    s.header.alertStyle === 'bar' &&
    grouped === floors.length;
  const allOff =
    s.shapes === 'haview' &&
    s.cardLayout === 'classic' &&
    s.historyStrip === 'off' &&
    s.devicePopup === 'card' &&
    s.header.alertStyle === 'pills' &&
    grouped === 0;

  return (
    <>
      <Row
        label="All of it"
        hint="One tap for every part below: the EnvView look (navy and indigo), flat shapes, row cards with their 24-hour strip, the details popup, the attention bar in the header and groups on every floor tab. Back to haview puts the original look back (the Classic look, room cards on the floor tabs). Each part can still be changed on its own."
      >
        <div class={styles.modeRow}>
          <button
            class={`${styles.modeBtn}${allOn ? ` ${styles.modeActive}` : ''}`}
            onClick={applyAll}
          >
            Use EnvView style
          </button>
          <button
            class={`${styles.modeBtn}${allOff ? ` ${styles.modeActive}` : ''}`}
            onClick={backToHaview}
          >
            Back to haview
          </button>
        </div>
      </Row>
      <Row
        label="Shapes"
        hint="Flat: EnvView's flat panels with a thin line and no glow or shadow, plain bordered pills and buttons, dialogs on a plain dark overlay (no blur, which is also lighter work for a Raspberry Pi). The colours stay the look's: pick the EnvView look above for EnvView's own."
      >
        <Seg
          value={s.shapes}
          choices={
            [
              ['haview', 'haview'],
              ['flat', 'Flat (EnvView)'],
            ] as const
          }
          onPick={(v) => updateSettings({ shapes: v })}
        />
      </Row>
      <Row
        label="Card layout"
        hint="Row: every device card becomes an EnvView tile, an icon square with the name and one status line (On · 80 %, Locked, Open 14 min). It takes the state colour itself; State colours above then only changes the classic cards. A small square tile puts the icon above the text."
      >
        <Seg
          value={s.cardLayout}
          choices={
            [
              ['classic', 'Classic'],
              ['row', 'Row (EnvView)'],
            ] as const
          }
          onPick={(v) => updateSettings({ cardLayout: v })}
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
              ['details', 'Details (EnvView)'],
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
