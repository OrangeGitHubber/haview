import { Glyph } from '../../components/Glyph';
import { useMemo, useState } from 'preact/hooks';
import { encode } from 'uqr';
import { settings } from '../../lib/settings';
import { fmtTime } from '../../lib/datetime';
import { useEntitiesByDomain } from '../../lib/ha/entities';
import { openSettings } from '../../views/settings/openSettings';
import { useLongPress } from '../../lib/useLongPress';
import { EmptyState } from '../../components/EmptyState';
import { Modal } from '../../components/Modal';
import { Spinner } from '../../components/Spinner';
import opt from '../../components/options.module.css';
import {
  buildTree,
  flatten,
  pathOf,
  useBoard,
  useDevices,
  type Board,
  type Device,
  type Host,
  type Item,
  type Network,
  type Node,
  type Router,
} from './board';
import { KIND_ICONS } from './kinds';
import { envviewOptions, linksTrap } from './options';
import {
  degrees,
  isChecked,
  lineOf,
  runsOf,
  since,
  speed,
  statusText,
  toneOf,
  TYPE_TEXT,
} from './texts';
import styles from './envview.module.css';

/** The board of an EnvView server: its groups as panels, its services as
    tiles with their uptime, version and last 24 hours. The layout flows to fit
    the screen; the order is the one in EnvView, where everything is edited. */
export default function EnvViewPage({ pageId }: { pageId: string }) {
  // a second EnvView has a page of its own; its id names the connection
  const conn = settings.value.pages.find((p) => p.id === pageId)?.pluginConn;
  const s = useBoard(conn);
  const [detail, setDetail] = useState<string | null>(null);
  const [network, setNetwork] = useState<Network | null>(null);
  const o = envviewOptions();
  const trapped = linksTrap();
  const tap = trapped ? 'details' : o.tap;

  if (s.state === 'loading')
    return (
      <div class="view-loading">
        <Spinner />
      </div>
    );
  if (s.state === 'setup')
    return (
      <EmptyState
        message={
          conn
            ? 'This EnvView was removed from Settings → Connections. Add it again there, or hide this page in Settings → Plugins.'
            : "EnvView isn't connected yet. Add it in Settings → Connections."
        }
      >
        <button onClick={() => openSettings('connections')}>Open Connections</button>
      </EmptyState>
    );
  if (s.state === 'error') return <EmptyState message={s.error} />;

  const { board } = s;
  const tree = buildTree(board.items);
  const groups = tree.filter((n) => isPanel(n, board));
  const loose = tree.filter((n) => !isPanel(n, board));
  const watched = board.items.filter((i) => toneOf(board, i) !== 'none');
  const bad = watched.filter((i) => toneOf(board, i) !== 'ok');
  const updates = board.items.filter((i) => board.live[i.id]?.update).length;
  const shown = detail ? board.items.find((i) => i.id === detail) : undefined;

  // the page header above (Settings → Header) already shows the title
  const st = settings.value;
  const page = st.pages.find((p) => p.id === pageId);
  const headed =
    st.pageHeader === 'all' || (st.pageHeader === 'main' && st.pages[0]?.id === pageId);
  const ctx: Ctx = { board, tap, onDetail: setDetail, onNetwork: setNetwork };

  return (
    <div class={styles.page} data-size={o.size}>
      <header class={styles.head}>
        {!headed && <h1 class={styles.title}>{page?.title ?? board.title}</h1>}
        {watched.length > 0 && (
          <span class={styles.sum} data-bad={bad.length > 0 ? '' : undefined}>
            {bad.length > 0
              ? `${bad.length} of ${watched.length} need${bad.length === 1 ? 's' : ''} a look`
              : `All ${watched.length} online`}
          </span>
        )}
        {updates > 0 && (
          <span class={styles.updates}>
            {updates} {updates === 1 ? 'update' : 'updates'}
          </span>
        )}
        {board.checkedAt && (
          <span class={styles.when}>
            checked {fmtTime(new Date(board.checkedAt), { hour: 'numeric', minute: '2-digit' })}
          </span>
        )}
        {tap === 'open' && (
          <a class={styles.edit} href={board.url} target="_blank" rel="noopener noreferrer">
            Edit in EnvView ↗
          </a>
        )}
      </header>

      {board.stale && <p class={styles.stale}>Showing the last known board. {board.stale}</p>}

      {o.offlineFirst && bad.length > 0 && (
        <div class={styles.offline}>
          <span>Needs a look</span>
          {bad.map((i) => (
            <button key={i.id} onClick={() => setDetail(i.id)}>
              {i.name}
            </button>
          ))}
        </div>
      )}

      {tree.length === 0 && <EmptyState message="Nothing on the EnvView board yet." />}
      <div class={styles.groups}>
        {groups.map((n) => (
          <Group key={n.item.id} node={n} ctx={ctx} />
        ))}
        {loose.length > 0 && (
          <section class={styles.group}>
            {groups.length > 0 && (
              <div class={styles.groupHead}>
                <span class={styles.groupName}>Not in a group</span>
              </div>
            )}
            <Tiles nodes={loose} ctx={ctx} />
          </section>
        )}
      </div>

      {shown && (
        <Details
          item={shown}
          board={board}
          canOpen={!trapped && (o.openButton || tap === 'open')}
          onClose={() => setDetail(null)}
        />
      )}
      {network && <NetworkDetails conn={conn} network={network} onClose={() => setNetwork(null)} />}
    </div>
  );
}

interface Ctx {
  board: Board;
  tap: 'open' | 'details';
  onDetail: (id: string) => void;
  onNetwork: (n: Network) => void;
}

/** drawn as a panel: anything with something in it, and the router with its networks */
const isPanel = (n: Node, board: Board) =>
  n.children.length > 0 || board.router?.itemId === n.item.id;

function Group({ node, ctx }: { node: Node; ctx: Ctx }) {
  const { item, children } = node;
  const { board } = ctx;
  const tiles = children.filter((c) => !isPanel(c, board));
  const groups = children.filter((c) => isPanel(c, board));
  const inside = flatten(node).filter((i) => i !== item);
  const tones = inside.filter((i) => isChecked(i) || toneOf(board, i) !== 'none');
  const bad = tones.filter((i) => ['bad', 'warn'].includes(toneOf(board, i))).length;
  const allUp = tones.length > 0 && tones.every((i) => toneOf(board, i) === 'ok');
  const host = board.host?.itemId === item.id ? board.host : null;
  const router = board.router?.itemId === item.id ? board.router : null;
  const own = toneOf(board, item);
  const summary = host
    ? [host.os, host.running !== undefined && `${host.running} containers running`]
        .filter(Boolean)
        .join(' · ')
    : router
      ? [
          router.version && `Network ${router.version}`,
          router.clients !== undefined && `${router.clients} devices`,
        ]
          .filter(Boolean)
          .join(' · ')
      : bad > 0
        ? `${bad} need${bad === 1 ? 's' : ''} a look`
        : allUp
          ? 'all online'
          : '';

  return (
    <section
      class={styles.group}
      style={{ flexGrow: Math.min(Math.max(tiles.length, 1), 6) }}
      aria-label={item.name}
    >
      <Pressable item={item} ctx={ctx} class={styles.groupHead}>
        <Icon item={item} />
        <span class={styles.groupName}>{item.name}</span>
        {(own === 'bad' || own === 'warn') && (
          <span class={styles.own} data-tone={own}>
            {statusText(board, item)}
          </span>
        )}
        {summary && (
          <span class={styles.count} data-bad={!host && !router && bad > 0 ? '' : undefined}>
            {summary}
          </span>
        )}
        {router?.update && <span class={styles.badge}>Update</span>}
      </Pressable>
      {host && <HostStrip host={host} />}
      {router && <RouterPanel router={router} ctx={ctx} />}
      {tiles.length > 0 && <Tiles nodes={tiles} ctx={ctx} />}
      {groups.length > 0 && (
        <div class={styles.groups}>
          {groups.map((g) => (
            <Group key={g.item.id} node={g} ctx={ctx} />
          ))}
        </div>
      )}
    </section>
  );
}

type Fact = [label: string, value: string, bad?: boolean];

/** numbers of a machine: percentages with a bar, the rest below; a single one fits beside the bars */
function Strip({ meters, facts }: { meters: [string, number | undefined][]; facts: Fact[] }) {
  return (
    <>
      <dl class={styles.host}>
        {meters.map(
          ([label, v]) =>
            v !== undefined && (
              <div key={label} data-high={v >= 90 ? '' : undefined}>
                <dt>{label}</dt>
                <dd>{Math.round(v)}%</dd>
                <span class={styles.meter} aria-hidden="true">
                  <span style={{ width: `${v}%` }} />
                </span>
              </div>
            ),
        )}
        {facts.length === 1 && (
          <div>
            <dt>{facts[0][0]}</dt>
            <dd>{facts[0][1]}</dd>
          </div>
        )}
      </dl>
      {facts.length > 1 && (
        <dl class={styles.numbers}>
          {facts.map(([label, value, bad]) => (
            <div key={label} data-bad={bad ? '' : undefined}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      )}
    </>
  );
}

/** the weather's unit is the one people here read temperatures in */
const useUnit = () =>
  useEntitiesByDomain('weather').value[0]?.attributes.temperature_unit as unknown;

function HostStrip({ host }: { host: Host }) {
  const unit = useUnit();
  return (
    <Strip
      meters={[
        ['CPU', host.cpu],
        ['Memory', host.memory],
        [host.running === undefined ? 'Disk' : 'Docker disk', host.disk],
      ]}
      facts={
        host.temperature ? [[host.temperature.label, degrees(host.temperature.celsius, unit)]] : []
      }
    />
  );
}

function RouterPanel({ router: r, ctx }: { router: Router; ctx: Ctx }) {
  const unit = useUnit();
  if (!r.networks)
    return (
      <p class={styles.note}>
        {r.error ? `No numbers from UniFi: ${r.error}` : 'Asking UniFi for its numbers…'}
      </p>
    );
  const facts: Fact[] = [];
  if (r.temperature) facts.push([r.temperature.label, degrees(r.temperature.celsius, unit)]);
  if (r.internet) {
    const { online, isp, ms } = r.internet;
    facts.push([
      isp ?? 'Internet',
      !online ? 'Offline' : ms === undefined ? 'Online' : `Online · ${ms} ms`,
      !online,
    ]);
  }
  if (r.down !== undefined) facts.push(['Download', speed(r.down)]);
  if (r.up !== undefined) facts.push(['Upload', speed(r.up)]);
  if (r.gear && r.gear.total > 0) {
    const off = r.gear.offline.length;
    facts.push(['APs and switches', `${r.gear.total - off} of ${r.gear.total} online`, off > 0]);
  }
  if (r.vpn !== undefined) facts.push(['VPN', r.vpn === 0 ? 'Nobody' : `${r.vpn} connected`]);
  return (
    <>
      <Strip
        meters={[
          ['CPU', r.cpu],
          ['Memory', r.memory],
        ]}
        facts={facts}
      />
      <div class={styles.networks}>
        {r.networks.map((n) => (
          <button
            key={n.id}
            type="button"
            aria-label={`${n.name}, ${n.devices} connected`}
            onClick={() => ctx.onNetwork(n)}
          >
            <span>{n.name}</span>
            <strong>{n.devices}</strong>
          </button>
        ))}
      </div>
    </>
  );
}

const VIA = { wifi: 'Wi-Fi', cable: 'Cable', gear: 'UniFi' };

/** 192.168.1.9 comes before 192.168.1.10, and no address comes last */
const ipOrder = (ip?: string) =>
  ip && /^\d+(\.\d+){3}$/.test(ip)
    ? ip.split('.').reduce((n, part) => n * 256 + Number(part), 0)
    : Infinity;

/** the picture chosen in EnvView, or a symbol for the kind of device */
function DeviceIcon({ device: d }: { device: Device }) {
  const [broken, setBroken] = useState<string | null>(null);
  return (
    <span class={styles.deviceIcon} aria-hidden="true">
      {d.icon && d.icon !== broken ? (
        <img
          src={d.icon}
          alt=""
          draggable={false}
          loading="lazy"
          referrerpolicy="no-referrer"
          onError={() => setBroken(d.icon!)}
        />
      ) : (
        <svg viewBox="0 0 24 24">
          <Glyph name={d.kind ?? 'other'} d={KIND_ICONS[d.kind ?? 'other'] ?? KIND_ICONS.other} />
        </svg>
      )}
    </span>
  );
}

/** who is on one of the router's networks right now */
function NetworkDetails({
  network,
  conn,
  onClose,
}: {
  network: Network;
  conn?: string;
  onClose: () => void;
}) {
  const { devices, failed } = useDevices(network.id, conn);
  const [sort, setSort] = useState<'name' | 'ip'>('name');
  // an EnvView older than 1.5.25 doesn't send addresses
  const withIp = devices?.some((d) => d.ip);
  const sorted =
    devices &&
    [...devices].sort(
      (a, b) =>
        (sort === 'ip' ? ipOrder(a.ip) - ipOrder(b.ip) || 0 : 0) || a.name.localeCompare(b.name),
    );
  const heading = (by: 'name' | 'ip', label: string) => (
    <th scope="col" aria-sort={sort === by ? 'ascending' : undefined}>
      <button type="button" onClick={() => setSort(by)}>
        {label}
        <span aria-hidden="true"> {sort === by ? '▴' : '▾'}</span>
      </button>
    </th>
  );
  return (
    <Modal onClose={onClose} maxWidth={720} label={network.name}>
      <header class={opt.header}>
        <span>{network.name}</span>
        <button class={opt.close} onClick={onClose} aria-label="Close">
          ✕
        </button>
      </header>
      <div class={styles.detail}>
        <div class={styles.detailStatus} data-tone={failed ? 'bad' : undefined}>
          {failed
            ? "Couldn't load the devices"
            : devices
              ? `${devices.length} ${devices.length === 1 ? 'device' : 'devices'} connected`
              : 'Loading…'}
        </div>
        {sorted && sorted.length > 0 && (
          <table class={styles.devices}>
            <thead>
              <tr>
                <th scope="col" aria-label="Icon" />
                {heading('name', 'Name')}
                {withIp ? heading('ip', 'IP address') : null}
                <th scope="col" class={styles.roomy}>
                  Via
                </th>
                <th scope="col" class={styles.roomy}>
                  Connected
                </th>
              </tr>
            </thead>
            <tbody>
              {sorted.map((d, i) => (
                <tr key={`${d.name} ${d.ip ?? i}`}>
                  <td>
                    <DeviceIcon device={d} />
                  </td>
                  <td class={styles.deviceName}>{d.name}</td>
                  {withIp && <td class={styles.ip}>{d.ip ?? '–'}</td>}
                  <td class={styles.roomy}>
                    {VIA[d.via]}
                    {d.signal !== undefined && ` ${d.signal} dBm`}
                  </td>
                  <td class={styles.roomy}>{d.connectedAt && since(d.connectedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </Modal>
  );
}

function Tiles({ nodes, ctx }: { nodes: Node[]; ctx: Ctx }) {
  const { board } = ctx;
  return (
    <div class={styles.tiles}>
      {nodes.map(({ item }) => {
        const tone = toneOf(board, item);
        const live = board.live[item.id];
        return (
          <Pressable key={item.id} item={item} ctx={ctx} class={styles.tile} tone={tone}>
            <Icon item={item} />
            <span class={styles.text}>
              <span class={styles.name}>{item.name}</span>
              <span class={styles.line}>{lineOf(board, item)}</span>
            </span>
            {live?.update && <span class={styles.badge}>Update</span>}
            {(tone === 'bad' || tone === 'warn') && (
              <svg class={styles.alert} viewBox="0 0 24 24" aria-hidden="true">
                <path d="M12 9v5M12 17v.1M12 3.5 2.5 20h19z" />
              </svg>
            )}
            {live?.history && (
              <span class={styles.history} aria-hidden="true">
                {runsOf(live.history).map((r, i) => (
                  <span key={i} data-kind={r.kind} style={{ flexGrow: r.n }} />
                ))}
              </span>
            )}
          </Pressable>
        );
      })}
    </div>
  );
}

/** a link when a tap opens the service, else a button for its details;
    holding it shows the details either way */
function Pressable({
  item,
  ctx,
  class: cls,
  tone,
  children,
}: {
  item: Item;
  ctx: Ctx;
  class: string;
  tone?: string;
  children: preact.ComponentChildren;
}) {
  const details = () => ctx.onDetail(item.id);
  const hold = useLongPress(details);
  const common = {
    class: cls,
    'data-tone': tone,
    title: item.description ?? item.name,
    ...hold,
  };
  return ctx.tap === 'open' && item.url ? (
    <a {...common} href={item.url} target="_blank" rel="noopener noreferrer" draggable={false}>
      {children}
    </a>
  ) : (
    <button {...common} type="button" onClick={details}>
      {children}
    </button>
  );
}

/** EnvView's icon, or the first letter when there is none or it won't load */
function Icon({ item }: { item: Item }) {
  const [broken, setBroken] = useState<string | null>(null);
  return (
    <span class={styles.icon} aria-hidden="true">
      {item.icon && broken !== item.icon ? (
        <img
          src={item.icon}
          alt=""
          draggable={false}
          loading="lazy"
          referrerpolicy="no-referrer"
          onError={() => setBroken(item.icon!)}
        />
      ) : (
        (/[\p{L}\p{N}]/u.exec(item.name)?.[0] ?? '?').toUpperCase()
      )}
    </span>
  );
}

function Details({
  item,
  board,
  canOpen,
  onClose,
}: {
  item: Item;
  board: Board;
  canOpen: boolean;
  onClose: () => void;
}) {
  const live = board.live[item.id] ?? {};
  const c = live.container;
  const router = board.router?.itemId === item.id ? board.router : null;
  const started = c?.state === 'running' ? c.startedAt : router?.startedAt;
  const path = pathOf(item, board.items);
  const inside = board.items.filter((i) => i.parent === item.id).length;
  const health = { healthy: 'Healthy', unhealthy: 'Failing', starting: 'Starting' };
  const rows: [string, string | undefined | false][] = [
    ['Kind', TYPE_TEXT[item.type] ?? 'Other'],
    ['In', path.join(' › ')],
    ['Holds', inside > 0 && `${inside} ${inside === 1 ? 'item' : 'items'}`],
    ['Container', c?.name !== item.name && c?.name],
    ['Health', c?.state === 'running' && (c.health ? health[c.health] : 'No health check')],
    ['Up for', started && since(started, true)],
    [
      'Version',
      live.version
        ? `${live.version}${live.update ? ', an update is ready' : ''}`
        : live.update && 'An update is ready',
    ],
    [
      'UniFi Network',
      router?.version && `${router.version}${router.update ? ', an update is ready' : ''}`,
    ],
    ['Offline', router?.gear?.offline.join(', ')],
    ['Answers in', live.ms !== undefined && `${live.ms} ms`],
    ['Last 24 hours', live.uptime !== undefined && `${live.uptime}% online`],
  ];
  return (
    <Modal onClose={onClose} maxWidth={560} label={item.name}>
      <header class={opt.header}>
        <span>{item.name}</span>
        <button class={opt.close} onClick={onClose} aria-label="Close">
          ✕
        </button>
      </header>
      <div class={styles.detail}>
        <div class={styles.detailTop}>
          <Icon item={item} />
          <div>
            <div class={styles.detailStatus} data-tone={toneOf(board, item)}>
              {item.type === 'category' ? 'Group' : statusText(board, item)}
            </div>
            {item.description && <p>{item.description}</p>}
          </div>
        </div>
        {live.history && (
          <div>
            <div
              class={styles.hours}
              role="img"
              aria-label={`Last 24 hours: ${live.uptime}% online`}
            >
              {[...live.history].map((k, i) => (
                <span key={i} data-kind={k} />
              ))}
            </div>
            <div class={styles.legend}>
              <span>24 hours ago</span>
              <span>now</span>
            </div>
          </div>
        )}
        <div class={styles.facts}>
          <dl>
            {rows.map(
              ([k, v]) =>
                v && (
                  <>
                    <dt>{k}</dt>
                    <dd>{v}</dd>
                  </>
                ),
            )}
          </dl>
          {item.url && (
            <figure data-phone={canOpen ? 'hide' : undefined}>
              <QrCode text={item.url} />
              <figcaption>
                {canOpen ? 'Or scan to open it on your phone' : 'Scan to open it on your phone'}
              </figcaption>
            </figure>
          )}
        </div>
        {item.url && <span class={styles.url}>{item.url}</span>}
        {canOpen && item.url && (
          <a class={styles.open} href={item.url} target="_blank" rel="noopener noreferrer">
            Open ↗
          </a>
        )}
      </div>
    </Modal>
  );
}

/** drawn here, so no address leaves the house */
function QrCode({ text }: { text: string }) {
  const qr = useMemo(() => {
    const { data, size } = encode(text, { border: 2 });
    let d = '';
    data.forEach((row, y) => row.forEach((on, x) => on && (d += `M${x} ${y}h1v1h-1z`)));
    return { d, size };
  }, [text]);
  return (
    <svg
      role="img"
      aria-label="QR code"
      viewBox={`0 0 ${qr.size} ${qr.size}`}
      shape-rendering="crispEdges"
    >
      <path d={qr.d} />
    </svg>
  );
}
