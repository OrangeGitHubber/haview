import { useEffect, useState } from 'preact/hooks';
import { OptionsDialog, Section, Field, WideField, CheckItem } from '../components/OptionsDialog';
import { updateElementOptions } from '../lib/settings';
import { fontScaleOf } from '../lib/fontSizePresets';
import { TextSizeRow } from './TextSizeRow';
import type { EditorProps } from './domainOptionsEditor';
import { feedResults, loadFeed, type FeedResult } from './NewsTicker';
import {
  CATALOG,
  DEFAULT_CATEGORIES,
  DEFAULT_MAX_AGE,
  DEFAULT_PER_SOURCE,
  DEFAULT_REFRESH,
  DEFAULT_SPEED,
  KIND_LABEL,
  KIND_SHORT,
  REGIONS,
  categoriesOf,
  clampNum,
  fromPreset,
  missingOf,
  newId,
  sourcePath,
  sourcesOf,
  type NewsCategory,
  type NewsKind,
  type NewsSource,
  type NewsTickerOptions,
} from './newsCatalog';
import opt from '../components/options.module.css';
import styles from './newsTickerOptions.module.css';

const REFRESH = [5, 10, 15, 30, 60];
const AGES: { h: number; label: string }[] = [
  { h: 6, label: '6 h' },
  { h: 12, label: '12 h' },
  { h: 24, label: '1 day' },
  { h: 48, label: '2 days' },
  { h: 168, label: '1 week' },
  { h: 0, label: 'Any age' },
];
const PER = [2, 3, 5, 8, 12];
const COLORS = [
  '#4f8cff',
  '#f59e0b',
  '#22b573',
  '#9b6bff',
  '#14b8a6',
  '#ec4899',
  '#ef4444',
  '#64748b',
];

function Seg<T extends string | number>({
  value,
  options,
  onPick,
}: {
  value: T;
  options: { id: T; label: string }[];
  onPick: (v: T) => void;
}) {
  return (
    <div class={opt.seg}>
      {options.map((x) => (
        <button
          key={String(x.id)}
          type="button"
          class={`${opt.segBtn}${value === x.id ? ` ${opt.segActive}` : ''}`}
          onClick={() => onPick(x.id)}
        >
          {x.label}
        </button>
      ))}
    </div>
  );
}

/** status of one source from the last fetch (any ticker's, or a test here) */
function useStatus(path: string | null): FeedResult | undefined {
  const [, bump] = useState(0);
  useEffect(() => {
    if (!path) return;
    if (!feedResults.has(path)) loadFeed(path).then(() => bump((n) => n + 1));
  }, [path]);
  return path ? feedResults.get(path) : undefined;
}

function Status({ s, refresh }: { s: NewsSource; refresh: number }) {
  const path = sourcePath(s, refresh);
  const r = useStatus(s.enabled === false ? null : path);
  const missing = missingOf(s);
  if (missing) return <span class={styles.warnTag}>{missing}</span>;
  if (s.enabled === false) return <span class={styles.dimTag}>Off</span>;
  if (!r) return <span class={styles.dimTag}>Checking…</span>;
  if (r.error && !r.items.length)
    return (
      <span class={styles.warnTag} title={r.error}>
        ⚠ {r.error}
      </span>
    );
  return (
    <span class={styles.okTag} title={r.items[0]?.title}>
      ✓ {r.items.length} {r.items.length === 1 ? 'item' : 'items'}
      {r.error ? ' (old copy)' : ''}
    </span>
  );
}

/** the fields that tell one kind of source where to look */
function KindFields({
  s,
  onChange,
}: {
  s: NewsSource;
  onChange: (p: Partial<NewsSource>) => void;
}) {
  const text = (label: string, key: keyof NewsSource, placeholder: string, hint?: string) => (
    <WideField label={label}>
      <input
        type="text"
        value={(s[key] as string | undefined) ?? ''}
        placeholder={placeholder}
        spellcheck={false}
        onChange={(e) => onChange({ [key]: (e.target as HTMLInputElement).value.trim() })}
      />
      {hint && <span class={styles.hint}>{hint}</span>}
    </WideField>
  );
  const region = (
    <Field label="Edition">
      <Seg
        value={s.region ?? 'US'}
        options={REGIONS.map((r) => ({ id: r.id, label: r.label }))}
        onPick={(v) => onChange({ region: v })}
      />
    </Field>
  );
  switch (s.kind) {
    case 'rss':
      return text(
        'Feed address',
        'url',
        'https://example.com/feed.xml',
        "Any RSS or Atom feed, a podcast feed, or a blog/news site's feed link.",
      );
    case 'gnews':
      return (
        <>
          {text(
            'Search words',
            'query',
            'Springboks OR Proteas',
            'Google News search: site:apnews.com, OR, "exact words". Only the last 2 days unless you add when:7d.',
          )}
          {region}
        </>
      );
    case 'local':
      return (
        <>
          {text('Town or city', 'town', 'Boston')}
          {region}
        </>
      );
    case 'github':
      return text(
        'Repository',
        'repo',
        'owner/repo',
        'Or paste the GitHub link. Shows new releases.',
      );
    case 'youtube':
      return text(
        'Channel',
        'channel',
        '@channelhandle',
        'A channel link, @handle or channel id (UC…). Shows new videos.',
      );
    case 'fx':
      return (
        <>
          {text('From currency', 'base', 'USD')}
          {text(
            'To currencies',
            'symbols',
            'ZAR,EUR,GBP',
            '3-letter codes, comma separated. European Central Bank rates, once a working day.',
          )}
        </>
      );
    case 'crypto':
      return (
        <>
          {text(
            'Coins',
            'coins',
            'bitcoin,ethereum',
            "CoinGecko ids, comma separated (the name in the coin's CoinGecko link).",
          )}
          {text('Priced in', 'vs', 'usd')}
        </>
      );
    case 'nws':
      return text(
        'Location',
        'point',
        'Home (from Home Assistant)',
        'Latitude,longitude, like 40.71,-74.00. Leave empty for the home location. US only.',
      );
  }
}

function SourceEditor({
  s,
  cats,
  onChange,
}: {
  s: NewsSource;
  cats: NewsCategory[];
  onChange: (p: Partial<NewsSource>) => void;
}) {
  return (
    <div class={styles.editBox}>
      <WideField label="Name">
        <input
          type="text"
          value={s.name}
          onChange={(e) =>
            onChange({ name: (e.target as HTMLInputElement).value.trim() || s.name })
          }
        />
      </WideField>
      <Field label="Category">
        <select
          value={s.category}
          onChange={(e) => onChange({ category: (e.target as HTMLSelectElement).value })}
        >
          {cats.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </Field>
      <KindFields s={s} onChange={onChange} />
      <Field label="Headlines from it" info="Empty uses the tile's setting under Filters.">
        <input
          class={opt.num}
          type="number"
          min={1}
          max={30}
          value={s.maxItems ?? ''}
          placeholder="Tile"
          onChange={(e) => {
            const v = (e.target as HTMLInputElement).value;
            onChange({ maxItems: v ? clampNum(v, 1, 30, DEFAULT_PER_SOURCE) : undefined });
          }}
        />
      </Field>
      <Field
        label="Keep headlines for (hours)"
        info="Empty uses the tile's setting. Release notes and blogs post rarely, so give them longer (168 = a week). 0 = any age."
      >
        <input
          class={opt.num}
          type="number"
          min={0}
          max={8760}
          value={s.maxAgeHours ?? ''}
          placeholder="Tile"
          onChange={(e) => {
            const v = (e.target as HTMLInputElement).value;
            onChange({ maxAgeHours: v ? clampNum(v, 0, 8760, DEFAULT_MAX_AGE) : undefined });
          }}
        />
      </Field>
    </div>
  );
}

const ADD_KINDS: NewsKind[] = ['rss', 'gnews', 'local', 'github', 'youtube', 'fx', 'crypto', 'nws'];

function blankSource(kind: NewsKind, category: string): NewsSource {
  const base = { id: newId('s'), kind, name: '', category, enabled: true };
  if (kind === 'fx') return { ...base, base: 'USD' };
  if (kind === 'crypto') return { ...base, vs: 'usd' };
  if (kind === 'gnews' || kind === 'local') return { ...base, region: 'US' };
  return base;
}

function defaultName(s: NewsSource, fetched?: FeedResult): string {
  if (s.name.trim()) return s.name.trim();
  const t = fetched?.title?.replace(/\s*[-–|:].*$/, '').trim();
  switch (s.kind) {
    case 'gnews':
      return s.query?.replace(/\bwhen:\S+/, '').trim() || 'Google News';
    case 'local':
      return s.town ? `${s.town} news` : 'Local news';
    case 'github':
      return s.repo?.split('/').pop() || 'GitHub releases';
    case 'fx':
      return 'Exchange rates';
    case 'crypto':
      return 'Crypto';
    case 'nws':
      return 'Weather alerts';
    case 'youtube':
      return fetched?.title || 'YouTube';
    default:
      return t || 'Feed';
  }
}

function AddOwn({
  cats,
  refresh,
  onAdd,
}: {
  cats: NewsCategory[];
  refresh: number;
  onAdd: (s: NewsSource) => void;
}) {
  const [s, setS] = useState<NewsSource>(() => blankSource('rss', cats[0]?.id ?? 'news'));
  const [test, setTest] = useState<FeedResult | null>(null);
  const [busy, setBusy] = useState(false);
  const patch = (p: Partial<NewsSource>) => {
    setS({ ...s, ...p });
    setTest(null);
  };
  const path = sourcePath(s, refresh);
  const run = async () => {
    if (!path) return;
    setBusy(true);
    const r = await loadFeed(path);
    setBusy(false);
    setTest(r);
    return r;
  };
  const add = async () => {
    const r = test ?? (await run());
    if (!r || (r.error && !r.items.length)) return;
    onAdd({ ...s, name: defaultName(s, r) });
    setS(blankSource(s.kind, s.category));
    setTest(null);
  };
  return (
    <div class={styles.editBox}>
      <Field label="Type">
        <select
          value={s.kind}
          onChange={(e) =>
            setS(blankSource((e.target as HTMLSelectElement).value as NewsKind, s.category))
          }
        >
          {ADD_KINDS.map((k) => (
            <option key={k} value={k}>
              {KIND_LABEL[k]}
            </option>
          ))}
        </select>
      </Field>
      <KindFields s={s} onChange={patch} />
      <WideField label="Name (optional)">
        <input
          type="text"
          value={s.name}
          placeholder="Taken from the feed"
          onInput={(e) => setS({ ...s, name: (e.target as HTMLInputElement).value })}
        />
      </WideField>
      <Field label="Category">
        <select
          value={s.category}
          onChange={(e) => patch({ category: (e.target as HTMLSelectElement).value })}
        >
          {cats.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </Field>
      {test &&
        (test.error && !test.items.length ? (
          <p class={opt.warn}>{test.error}</p>
        ) : (
          <p class={styles.testOk}>
            ✓ {test.items.length} {test.items.length === 1 ? 'item' : 'items'}
            {test.title ? ` from "${test.title}"` : ''}
            {test.items[0] ? `. Latest: ${test.items[0].title}` : '. Nothing right now.'}
          </p>
        ))}
      <div class={styles.btnRow}>
        <button type="button" class={styles.btn} disabled={!path || busy} onClick={run}>
          {busy ? 'Checking…' : 'Test'}
        </button>
        <button
          type="button"
          class={`${styles.btn} ${styles.btnPrimary}`}
          disabled={!path || busy || !!(test?.error && !test.items.length)}
          onClick={add}
        >
          Add source
        </button>
      </div>
    </div>
  );
}

export default function NewsTickerOptionsEditor({ pageId, element, onClose }: EditorProps) {
  const o = (element.options ?? {}) as NewsTickerOptions;
  const set = (patch: Partial<NewsTickerOptions>) =>
    updateElementOptions(pageId, element.id, patch);
  const cats = categoriesOf(o);
  const sources = sourcesOf(o);
  const refresh = clampNum(o.refreshMin, 5, 180, DEFAULT_REFRESH);
  const hidden = new Set(o.hiddenCategories ?? []);
  const [editing, setEditing] = useState<string | null>(null);
  const [catalogOpen, setCatalogOpen] = useState<string | null>(null);

  const setSources = (next: NewsSource[]) => set({ sources: next });
  const patchSource = (id: string, p: Partial<NewsSource>) =>
    setSources(sources.map((s) => (s.id === id ? { ...s, ...p } : s)));
  const removeSource = (id: string) => setSources(sources.filter((s) => s.id !== id));
  const moveSource = (id: string, d: -1 | 1) => {
    const i = sources.findIndex((s) => s.id === id);
    const j = i + d;
    if (i < 0 || j < 0 || j >= sources.length) return;
    const next = [...sources];
    [next[i], next[j]] = [next[j], next[i]];
    setSources(next);
  };

  const setCats = (next: NewsCategory[]) => set({ categories: next });
  const patchCat = (id: string, p: Partial<NewsCategory>) =>
    setCats(cats.map((c) => (c.id === id ? { ...c, ...p } : c)));
  const addCat = () => {
    const c: NewsCategory = {
      id: newId('c'),
      name: 'New category',
      color: COLORS[cats.length % COLORS.length],
    };
    setCats([...cats, c]);
  };
  const removeCat = (c: NewsCategory) => {
    const rest = cats.filter((x) => x.id !== c.id);
    if (!rest.length) return;
    const n = sources.filter((s) => s.category === c.id).length;
    if (
      n &&
      !confirm(
        `Remove "${c.name}"? Its ${n} ${n === 1 ? 'source moves' : 'sources move'} to "${rest[0].name}".`,
      )
    )
      return;
    set({
      categories: rest,
      sources: sources.map((s) => (s.category === c.id ? { ...s, category: rest[0].id } : s)),
      hiddenCategories: (o.hiddenCategories ?? []).filter((id) => id !== c.id),
    });
  };
  const toggleCatShown = (id: string, show: boolean) =>
    set({
      hiddenCategories: show
        ? (o.hiddenCategories ?? []).filter((x) => x !== id)
        : [...(o.hiddenCategories ?? []), id],
    });

  const presetOn = (preset: string) => sources.find((s) => s.preset === preset);
  const togglePreset = (preset: string, on: boolean) => {
    if (!on) return setSources(sources.filter((s) => s.preset !== preset));
    const p = CATALOG.find((x) => x.preset === preset);
    if (!p) return;
    const src = fromPreset(p);
    if (!cats.some((c) => c.id === src.category)) {
      // its category was removed or renamed away: put it back, or use the first
      const dflt = DEFAULT_CATEGORIES.find((c) => c.id === src.category);
      if (dflt && !cats.some((c) => c.name === dflt.name)) {
        set({ categories: [...cats, dflt], sources: [...sources, src] });
        if (missingOf(src)) setEditing(src.id);
        return;
      }
      src.category = cats.find((c) => c.name === dflt?.name)?.id ?? cats[0].id;
    }
    setSources([...sources, src]);
    if (missingOf(src)) setEditing(src.id);
  };

  const groups = DEFAULT_CATEGORIES.map((c) => ({
    cat: c,
    presets: CATALOG.filter((p) => p.category === c.id),
  }));

  return (
    <OptionsDialog
      title="News ticker settings"
      pageId={pageId}
      element={element}
      onClose={onClose}
      maxWidth={620}
    >
      <Section title="Scrolling">
        <WideField label={`Speed: ${clampNum(o.speed, 10, 400, DEFAULT_SPEED)} pixels a second`}>
          <div class={styles.sliderRow}>
            <span class={styles.hint}>Slow</span>
            <input
              type="range"
              min={15}
              max={300}
              step={5}
              value={clampNum(o.speed, 10, 400, DEFAULT_SPEED)}
              onInput={(e) => set({ speed: Number((e.target as HTMLInputElement).value) })}
            />
            <span class={styles.hint}>Fast</span>
          </div>
        </WideField>
        <Field label="Direction">
          <Seg
            value={o.direction ?? 'left'}
            options={[
              { id: 'left', label: '← Right to left' },
              { id: 'right', label: 'Left to right →' },
            ]}
            onPick={(v) => set({ direction: v })}
          />
        </Field>
        <Field
          label="Order"
          info="Mix takes one headline from each source in turn. By category plays each category's sources together, in the category order below. Newest first ignores sources."
        >
          <Seg
            value={o.order ?? 'mix'}
            options={[
              { id: 'mix', label: 'Mix sources' },
              { id: 'category', label: 'By category' },
              { id: 'newest', label: 'Newest first' },
            ]}
            onPick={(v) => set({ order: v })}
          />
        </Field>
        <CheckItem
          checked={o.pauseOnHover !== false}
          onChange={(v) => set({ pauseOnHover: v })}
          label="Stop while the mouse is over it"
          info="Tapping a headline always stops the ticker and opens the story."
        />
      </Section>

      <Section title="Show">
        <Field label="Label before each headline">
          <Seg
            value={o.label ?? 'source'}
            options={[
              { id: 'source', label: 'Source' },
              { id: 'logo', label: 'Logo only' },
              { id: 'category', label: 'Category' },
              { id: 'both', label: 'Both' },
              { id: 'none', label: 'None' },
            ]}
            onPick={(v) => set({ label: v })}
          />
        </Field>
        {(o.label ?? 'source') !== 'logo' && (o.label ?? 'source') !== 'category' && (o.label ?? 'source') !== 'none' && (
          <CheckItem
            checked={o.logos !== false}
            onChange={(v) => set({ logos: v })}
            label="Show each source's logo"
            info="The site's own icon (ESPN's red E, BBC's blocks…), fetched once a week by the haview server. A site without one shows its first letter."
          />
        )}
        <CheckItem
          checked={o.showTime !== false}
          onChange={(v) => set({ showTime: v })}
          label="How long ago (12m, 3h)"
        />
        <WideField label="Title">
          <input
            type="text"
            value={o.title ?? ''}
            placeholder="News"
            onInput={(e) => set({ title: (e.target as HTMLInputElement).value })}
          />
        </WideField>
        <TextSizeRow
          scale={Math.round(fontScaleOf(o.fontScale) * 100)}
          onChange={(pct) => set({ fontScale: pct })}
        />
      </Section>

      <Section title="Filters">
        <Field label="Check for news every">
          <Seg
            value={refresh}
            options={REFRESH.map((m) => ({ id: m, label: `${m} min` }))}
            onPick={(v) => set({ refreshMin: v })}
          />
        </Field>
        <Field
          label="Leave out headlines older than"
          info="Prices and weather alerts always show. A source can have its own limit (✎ on the source)."
        >
          <Seg
            value={clampNum(o.maxAgeHours, 0, 720, DEFAULT_MAX_AGE)}
            options={AGES.map((a) => ({ id: a.h, label: a.label }))}
            onPick={(v) => set({ maxAgeHours: v })}
          />
        </Field>
        <Field label="Headlines per source">
          <Seg
            value={clampNum(o.perSource, 1, 30, DEFAULT_PER_SOURCE)}
            options={PER.map((n) => ({ id: n, label: String(n) }))}
            onPick={(v) => set({ perSource: v })}
          />
        </Field>
        <WideField label="Hide headlines with these words">
          <input
            type="text"
            value={o.hideWords ?? ''}
            placeholder="comma separated, like: horoscope, celebrity"
            onChange={(e) => set({ hideWords: (e.target as HTMLInputElement).value })}
          />
        </WideField>
      </Section>

      <Section
        title="Categories"
        info="Categories group sources and give them a colour. Untick one to leave it off this tile without removing its sources."
      >
        <ul class={styles.list}>
          {cats.map((c, i) => {
            const n = sources.filter((s) => s.category === c.id).length;
            return (
              <li key={c.id} class={styles.catRow}>
                <input
                  type="checkbox"
                  class={styles.check}
                  checked={!hidden.has(c.id)}
                  aria-label={`Show ${c.name}`}
                  onChange={(e) => toggleCatShown(c.id, (e.target as HTMLInputElement).checked)}
                />
                <input
                  type="color"
                  class={styles.color}
                  value={c.color}
                  aria-label={`${c.name} colour`}
                  onChange={(e) => patchCat(c.id, { color: (e.target as HTMLInputElement).value })}
                />
                <input
                  type="text"
                  class={styles.catName}
                  value={c.name}
                  aria-label="Category name"
                  onChange={(e) =>
                    patchCat(c.id, { name: (e.target as HTMLInputElement).value.trim() || c.name })
                  }
                />
                <span class={styles.count}>{n}</span>
                <button
                  type="button"
                  class={styles.iconBtn}
                  disabled={i === 0}
                  aria-label={`Move ${c.name} up`}
                  onClick={() => {
                    const next = [...cats];
                    [next[i - 1], next[i]] = [next[i], next[i - 1]];
                    setCats(next);
                  }}
                >
                  ↑
                </button>
                <button
                  type="button"
                  class={styles.iconBtn}
                  disabled={cats.length < 2}
                  aria-label={`Remove ${c.name}`}
                  onClick={() => removeCat(c)}
                >
                  ✕
                </button>
              </li>
            );
          })}
        </ul>
        <button type="button" class={opt.linkBtn} onClick={addCat}>
          + Add a category
        </button>
      </Section>

      <Section
        title={`Sources on this tile (${sources.length})`}
        info="Untick to pause a source. ✎ changes its name, category and address. ↑ sets the order when mixing."
      >
        {sources.length === 0 && <p class={opt.dim}>None yet: pick some below.</p>}
        <ul class={styles.list}>
          {cats.flatMap((c) =>
            sources
              .filter(
                (s) =>
                  s.category === c.id || (c === cats[0] && !cats.some((x) => x.id === s.category)),
              )
              .map((s) => (
                <li key={s.id} class={styles.srcItem}>
                  <div class={styles.srcRow}>
                    <input
                      type="checkbox"
                      class={styles.check}
                      checked={s.enabled !== false}
                      aria-label={`Show ${s.name}`}
                      onChange={(e) =>
                        patchSource(s.id, { enabled: (e.target as HTMLInputElement).checked })
                      }
                    />
                    <span class={styles.dot} style={{ background: c.color }} title={c.name} />
                    <span class={styles.srcName}>
                      {s.name}
                      <span class={styles.kind}>{KIND_SHORT[s.kind]}</span>
                    </span>
                    <Status s={s} refresh={refresh} />
                    <button
                      type="button"
                      class={styles.iconBtn}
                      aria-label={`Move ${s.name} up`}
                      onClick={() => moveSource(s.id, -1)}
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      class={`${styles.iconBtn}${editing === s.id ? ` ${styles.iconBtnOn}` : ''}`}
                      aria-label={`Edit ${s.name}`}
                      aria-expanded={editing === s.id}
                      onClick={() => setEditing(editing === s.id ? null : s.id)}
                    >
                      ✎
                    </button>
                    <button
                      type="button"
                      class={styles.iconBtn}
                      aria-label={`Remove ${s.name}`}
                      onClick={() => removeSource(s.id)}
                    >
                      ✕
                    </button>
                  </div>
                  {editing === s.id && (
                    <SourceEditor s={s} cats={cats} onChange={(p) => patchSource(s.id, p)} />
                  )}
                </li>
              )),
          )}
        </ul>
      </Section>

      <Section
        title="Add ready-made sources"
        info="Tick to add, untick to remove. All of these were checked to work."
      >
        {groups.map(({ cat, presets }) => {
          const on = presets.filter((p) => presetOn(p.preset)).length;
          const open = catalogOpen === cat.id;
          return (
            <div key={cat.id}>
              <button
                type="button"
                class={opt.disclosure}
                aria-expanded={open}
                onClick={() => setCatalogOpen(open ? null : cat.id)}
              >
                <span>
                  <span class={`${opt.caret}${open ? ` ${opt.caretOpen}` : ''}`} aria-hidden="true">
                    ▸
                  </span>
                  {cat.name}
                </span>
                <span class={opt.disclosureState}>
                  {on ? `${on} of ${presets.length} on` : `${presets.length}`}
                </span>
              </button>
              {open && (
                <div class={styles.catalog}>
                  {presets.map((p) => (
                    <CheckItem
                      key={p.preset}
                      checked={!!presetOn(p.preset)}
                      onChange={(v) => togglePreset(p.preset, v)}
                      label={p.name}
                      info={p.about}
                    />
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </Section>

      <Section
        title="Add your own source"
        info="Any RSS or Atom feed (most news sites, blogs and podcasts have one), a Google News search on any topic, a town's local news, a GitHub project's releases, a YouTube channel, exchange rates, crypto prices or US weather alerts."
      >
        <AddOwn
          cats={cats}
          refresh={refresh}
          onAdd={(s) => {
            setSources([...sources, s]);
          }}
        />
      </Section>
    </OptionsDialog>
  );
}
