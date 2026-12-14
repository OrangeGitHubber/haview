import { useState } from 'preact/hooks';
import { settings } from '../../lib/settings';
import { fmtTime } from '../../lib/datetime';
import { navigate } from '../../lib/router';
import { useLongPress } from '../../lib/useLongPress';
import { EmptyState } from '../../components/EmptyState';
import { Modal } from '../../components/Modal';
import { Spinner } from '../../components/Spinner';
import opt from '../../components/options.module.css';
import { buildTree, flatten, pathOf, useBoard, type Board, type Item, type Node } from './board';
import { envviewOptions, linksTrap } from './options';
import styles from './envview.module.css';

/** 'unknown' = its check hasn't come in yet; null = EnvView doesn't check it */
type Shown = 'online' | 'offline' | 'unknown' | null;
const statusOf = (b: Board, i: Item): Shown =>
  i.statusCheck && i.url ? (b.statuses[i.id] ?? 'unknown') : null;
const STATUS_TEXT = { online: 'Online', offline: 'Offline', unknown: 'Checking…' };

const TYPE_TEXT: Record<string, string> = {
  container: 'Container',
  app: 'App',
  server: 'Server',
  device: 'Device',
  vm: 'Virtual machine',
  category: 'Group',
};

/** The board of an EnvView server: its groups as panels, its services as
    tiles with a status dot. The layout flows to fit the screen; the order is
    the one in EnvView, where everything is edited. */
export default function EnvViewPage({ pageId }: { pageId: string }) {
  const s = useBoard();
  const [detail, setDetail] = useState<string | null>(null);
  const o = envviewOptions();
  const tap = linksTrap() ? 'details' : o.tap;

  if (s.state === 'loading')
    return (
      <div class="view-loading">
        <Spinner />
      </div>
    );
  if (s.state === 'setup')
    return (
      <EmptyState message="EnvView isn't connected yet. Enter its address and access key in Settings → Plugins.">
        <button onClick={() => navigate('settings')}>Open settings</button>
      </EmptyState>
    );
  if (s.state === 'error') return <EmptyState message={s.error} />;

  const { board } = s;
  const tree = buildTree(board.items);
  const groups = tree.filter((n) => n.children.length > 0);
  const loose = tree.filter((n) => n.children.length === 0);
  const checked = board.items.filter((i) => statusOf(board, i) !== null);
  const offline = checked.filter((i) => board.statuses[i.id] === 'offline');
  const known = checked.some((i) => board.statuses[i.id]);
  const shown = detail ? board.items.find((i) => i.id === detail) : undefined;

  // the page header above (Settings → Header) already shows the title
  const st = settings.value;
  const page = st.pages.find((p) => p.id === pageId);
  const headed =
    st.pageHeader === 'all' || (st.pageHeader === 'main' && st.pages[0]?.id === pageId);
  const ctx: Ctx = { board, tap, onDetail: setDetail };

  return (
    <div class={styles.page} data-size={o.size}>
      <header class={styles.head}>
        {!headed && <h1 class={styles.title}>{page?.title ?? board.title}</h1>}
        {known && (
          <span class={styles.sum} data-bad={offline.length > 0 ? '' : undefined}>
            {offline.length > 0
              ? `${offline.length} of ${checked.length} offline`
              : `All ${checked.length} online`}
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

      {o.offlineFirst && offline.length > 0 && (
        <div class={styles.offline}>
          <span>Offline</span>
          {offline.map((i) => (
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
          <section class={styles.group} style={widthFor(loose.length)}>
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
          canOpen={tap === 'open'}
          onClose={() => setDetail(null)}
        />
      )}
    </div>
  );
}

interface Ctx {
  board: Board;
  tap: 'open' | 'details';
  onDetail: (id: string) => void;
}

/** a group asks for room by how many tiles it holds, up to a full row of 6 */
const widthFor = (n: number) => ({ '--n': String(Math.min(Math.max(n, 2), 6)) });

function Group({ node, ctx }: { node: Node; ctx: Ctx }) {
  const { item, children } = node;
  const tiles = children.filter((c) => c.children.length === 0);
  const groups = children.filter((c) => c.children.length > 0);
  const inside = flatten(node).filter((i) => statusOf(ctx.board, i) !== null);
  const down = inside.filter((i) => ctx.board.statuses[i.id] === 'offline').length;
  const allUp = inside.length > 0 && inside.every((i) => ctx.board.statuses[i.id] === 'online');
  const size = groups.length > 0 ? flatten(node).length - 1 : tiles.length;

  return (
    <section class={styles.group} style={widthFor(size)} aria-label={item.name}>
      <Pressable item={item} ctx={ctx} class={styles.groupHead}>
        <Icon item={item} />
        <span class={styles.groupName}>{item.name}</span>
        <Dot status={statusOf(ctx.board, item)} />
        {(down > 0 || allUp) && (
          <span class={styles.count} data-bad={down > 0 ? '' : undefined}>
            {down > 0 ? `${down} offline` : 'all online'}
          </span>
        )}
      </Pressable>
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

function Tiles({ nodes, ctx }: { nodes: Node[]; ctx: Ctx }) {
  return (
    <div class={styles.tiles}>
      {nodes.map(({ item }) => {
        const status = statusOf(ctx.board, item);
        return (
          <Pressable key={item.id} item={item} ctx={ctx} class={styles.tile} status={status}>
            <Dot status={status} />
            <Icon item={item} />
            <span class={styles.name}>{item.name}</span>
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
  status,
  children,
}: {
  item: Item;
  ctx: Ctx;
  class: string;
  status?: Shown;
  children: preact.ComponentChildren;
}) {
  const details = () => ctx.onDetail(item.id);
  const hold = useLongPress(details);
  const common = {
    class: cls,
    'data-status': status ?? undefined,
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

function Dot({ status }: { status: Shown }) {
  if (!status) return null;
  return (
    <span class={styles.dot} data-status={status} role="img" aria-label={STATUS_TEXT[status]} />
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
  const status = statusOf(board, item);
  const path = pathOf(item, board.items);
  const inside = board.items.filter((i) => i.parent === item.id).length;
  return (
    <Modal onClose={onClose} maxWidth={420} label={item.name}>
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
            <div class={styles.detailType}>{TYPE_TEXT[item.type] ?? 'Other'}</div>
            <div class={styles.detailStatus}>
              <Dot status={status} />
              {status ? STATUS_TEXT[status] : 'Status not checked'}
            </div>
          </div>
        </div>
        {item.description && <p>{item.description}</p>}
        <dl>
          {path.length > 0 && (
            <>
              <dt>In</dt>
              <dd>{path.join(' › ')}</dd>
            </>
          )}
          {inside > 0 && (
            <>
              <dt>Holds</dt>
              <dd>
                {inside} {inside === 1 ? 'item' : 'items'}
              </dd>
            </>
          )}
          {item.url && (
            <>
              <dt>Address</dt>
              <dd>{item.url}</dd>
            </>
          )}
        </dl>
        {canOpen && item.url && (
          <a class={styles.open} href={item.url} target="_blank" rel="noopener noreferrer">
            Open ↗
          </a>
        )}
      </div>
    </Modal>
  );
}
