/**
 * News ticker: the settings shape, the default categories and the catalog of
 * ready-made sources. Every catalog address was checked to answer as a feed
 * (2026-12-16). Sites without a feed of their own (AP, Reuters, News24, CISA)
 * come through a Google News search for that site.
 */

export type NewsKind = 'rss' | 'gnews' | 'local' | 'github' | 'youtube' | 'fx' | 'crypto' | 'nws';
export type NewsRegion = 'US' | 'ZA' | 'GB';

export interface NewsCategory {
  id: string;
  name: string;
  color: string;
}

export interface NewsSource {
  id: string;
  kind: NewsKind;
  name: string;
  /** category id */
  category: string;
  /** false = kept in the list but not shown */
  enabled?: boolean;
  /** the catalog entry it came from */
  preset?: string;
  /** rss: the feed address */
  url?: string;
  /** gnews: search words (Google News syntax: site:, OR, "quotes", when:7d) */
  query?: string;
  region?: NewsRegion;
  /** local: town or city */
  town?: string;
  /** github: owner/repo */
  repo?: string;
  /** youtube: channel link, @handle or UC… id */
  channel?: string;
  /** fx: base currency and the ones to show, comma separated */
  base?: string;
  symbols?: string;
  /** crypto: CoinGecko ids, comma separated, priced in `vs` */
  coins?: string;
  vs?: string;
  /** nws: "lat,lon"; empty = Home Assistant's home */
  point?: string;
  /** headlines from this source; empty = the tile's setting */
  maxItems?: number;
  /** hours a headline stays; empty = the tile's setting (0 = any age) */
  maxAgeHours?: number;
}

export type NewsOrder = 'mix' | 'category' | 'newest';
export type NewsLabel = 'source' | 'logo' | 'category' | 'both' | 'none';

export interface NewsTickerOptions {
  title?: string;
  /** pixels per second */
  speed?: number;
  direction?: 'left' | 'right';
  pauseOnHover?: boolean;
  order?: NewsOrder;
  label?: NewsLabel;
  /** the source's logo on the label (default true) */
  logos?: boolean;
  showTime?: boolean;
  /** minutes between fetches */
  refreshMin?: number;
  /** hours; 0 = any age */
  maxAgeHours?: number;
  /** headlines per source */
  perSource?: number;
  /** comma separated; a headline with one of these words is not shown */
  hideWords?: string;
  categories?: NewsCategory[];
  sources?: NewsSource[];
  /** category ids not shown on this tile */
  hiddenCategories?: string[];
  fontScale?: number;
}

export const DEFAULT_SPEED = 70;
export const DEFAULT_REFRESH = 15;
export const DEFAULT_MAX_AGE = 48;
export const DEFAULT_PER_SOURCE = 5;

export const DEFAULT_CATEGORIES: NewsCategory[] = [
  { id: 'news', name: 'News', color: '#4f8cff' },
  { id: 'weather', name: 'Weather', color: '#f59e0b' },
  { id: 'sports', name: 'Sports', color: '#22b573' },
  { id: 'tech', name: 'Tech & homelab', color: '#9b6bff' },
  { id: 'money', name: 'Money', color: '#14b8a6' },
  { id: 'fun', name: 'Fun & family', color: '#ec4899' },
];

export interface Preset extends Omit<NewsSource, 'id' | 'enabled' | 'preset'> {
  preset: string;
  about: string;
}

const gh = (preset: string, name: string, repo: string): Preset => ({
  preset,
  kind: 'github',
  name,
  repo,
  category: 'tech',
  maxAgeHours: 168,
  about: `New ${name} versions (GitHub releases of ${repo}).`,
});

export const CATALOG: Preset[] = [
  // news
  {
    preset: 'ap',
    kind: 'gnews',
    name: 'AP News',
    query: 'site:apnews.com',
    region: 'US',
    category: 'news',
    about: 'Associated Press wire headlines (through Google News: AP has no feed).',
  },
  {
    preset: 'reuters',
    kind: 'gnews',
    name: 'Reuters',
    query: 'site:reuters.com',
    region: 'US',
    category: 'news',
    about: 'Reuters wire headlines (through Google News: Reuters has no feed).',
  },
  {
    preset: 'gnews-top',
    kind: 'rss',
    name: 'Google News',
    url: 'https://news.google.com/rss?hl=en-US&gl=US&ceid=US:en',
    category: 'news',
    about: 'Top US stories from Google News, from many publishers.',
  },
  {
    preset: 'bbc-world',
    kind: 'rss',
    name: 'BBC World',
    url: 'https://feeds.bbci.co.uk/news/world/rss.xml',
    category: 'news',
    about: 'BBC News: world headlines.',
  },
  {
    preset: 'news24',
    kind: 'gnews',
    name: 'News24',
    query: 'site:news24.com',
    region: 'ZA',
    category: 'news',
    about: 'South African news from News24 (through Google News: News24 blocks feed readers).',
  },
  {
    preset: 'daily-maverick',
    kind: 'rss',
    name: 'Daily Maverick',
    url: 'https://www.dailymaverick.co.za/dmrss/',
    category: 'news',
    about: 'South African news and analysis.',
  },
  {
    preset: 'local',
    kind: 'local',
    name: 'Local news',
    town: '',
    region: 'US',
    category: 'news',
    about: 'Google News for your town or city. Enter the town after adding it.',
  },
  // weather
  {
    preset: 'nws',
    kind: 'nws',
    name: 'Weather alerts',
    point: '',
    category: 'weather',
    about:
      'Active National Weather Service alerts (US only) for the home location in Home Assistant, or a location you enter. Nothing shows when there are none.',
  },
  // sports
  {
    preset: 'espn-tennis',
    kind: 'rss',
    name: 'ESPN Tennis',
    url: 'https://www.espn.com/espn/rss/tennis/news',
    category: 'sports',
    about: 'Tennis news from ESPN.',
  },
  {
    preset: 'bbc-tennis',
    kind: 'rss',
    name: 'BBC Tennis',
    url: 'https://feeds.bbci.co.uk/sport/tennis/rss.xml',
    category: 'sports',
    about: 'Tennis news from BBC Sport.',
  },
  {
    preset: 'atp-wta',
    kind: 'gnews',
    name: 'ATP & WTA',
    query: 'tennis (ATP OR WTA)',
    region: 'US',
    category: 'sports',
    about: 'ATP and WTA tour news from many sites (Google News search; the tours have no feeds).',
  },
  {
    preset: 'swimswam',
    kind: 'rss',
    name: 'SwimSwam',
    url: 'https://swimswam.com/feed/',
    category: 'sports',
    about: 'Swimming news: meets, results, records, college and club swimming.',
  },
  {
    preset: 'espn-top',
    kind: 'rss',
    name: 'ESPN',
    url: 'https://www.espn.com/espn/rss/news',
    category: 'sports',
    about: 'ESPN top headlines, all sports.',
  },
  {
    preset: 'bbc-sport',
    kind: 'rss',
    name: 'BBC Sport',
    url: 'https://feeds.bbci.co.uk/sport/rss.xml',
    category: 'sports',
    about: 'BBC Sport top headlines.',
  },
  {
    preset: 'bbc-rugby',
    kind: 'rss',
    name: 'BBC Rugby',
    url: 'https://feeds.bbci.co.uk/sport/rugby-union/rss.xml',
    category: 'sports',
    about: 'Rugby union news from BBC Sport.',
  },
  {
    preset: 'cricinfo',
    kind: 'rss',
    name: 'ESPNcricinfo',
    url: 'https://www.espncricinfo.com/rss/content/story/feeds/0.xml',
    category: 'sports',
    about: 'Cricket news from ESPNcricinfo.',
  },
  {
    preset: 'sa-sport',
    kind: 'gnews',
    name: 'SA sport',
    query: 'Springboks OR Proteas OR "Bafana Bafana"',
    region: 'ZA',
    category: 'sports',
    about: 'Springboks, Proteas and Bafana Bafana news (Google News search, South Africa).',
  },
  // tech & homelab
  {
    preset: 'ha-blog',
    kind: 'rss',
    maxAgeHours: 168,
    name: 'Home Assistant',
    url: 'https://www.home-assistant.io/atom.xml',
    category: 'tech',
    about: 'The Home Assistant blog: release notes and news.',
  },
  {
    preset: 'unraid',
    kind: 'rss',
    maxAgeHours: 168,
    name: 'Unraid',
    url: 'https://forums.unraid.net/forum/7-announcements.xml/',
    category: 'tech',
    about: 'Unraid announcements (forum), including new versions.',
  },
  {
    preset: 'unifi-network',
    kind: 'rss',
    maxAgeHours: 168,
    name: 'UniFi Network',
    url: 'https://community.ui.com/rss/releases/UniFi-Network-Application/e6712595-81bb-4829-8e42-9e2630fabcfe',
    category: 'tech',
    about: 'New UniFi Network Application releases (Ubiquiti community).',
  },
  gh('gh-sonarr', 'Sonarr', 'Sonarr/Sonarr'),
  gh('gh-radarr', 'Radarr', 'Radarr/Radarr'),
  gh('gh-seerr', 'Seerr', 'seerr-team/seerr'),
  gh('gh-vaultwarden', 'Vaultwarden', 'dani-garcia/vaultwarden'),
  gh('gh-bookstack', 'BookStack', 'BookStackApp/BookStack'),
  gh('gh-vikunja', 'Vikunja', 'go-vikunja/vikunja'),
  {
    preset: 'hn',
    kind: 'rss',
    name: 'Hacker News',
    url: 'https://news.ycombinator.com/rss',
    category: 'tech',
    about: 'The Hacker News front page.',
  },
  {
    preset: 'ars',
    kind: 'rss',
    name: 'Ars Technica',
    url: 'https://feeds.arstechnica.com/arstechnica/index',
    category: 'tech',
    about: 'Ars Technica: tech, science and policy.',
  },
  {
    preset: 'verge',
    kind: 'rss',
    name: 'The Verge',
    url: 'https://www.theverge.com/rss/index.xml',
    category: 'tech',
    about: 'The Verge: tech and gadgets.',
  },
  {
    preset: 'cisa',
    kind: 'gnews',
    name: 'CISA',
    query: 'site:cisa.gov when:7d',
    region: 'US',
    category: 'tech',
    about:
      'US cybersecurity advisories and alerts from CISA (through Google News: CISA blocks feed readers).',
  },
  {
    preset: 'bleeping',
    kind: 'rss',
    name: 'BleepingComputer',
    url: 'https://www.bleepingcomputer.com/feed/',
    category: 'tech',
    about: 'Security news: breaches, malware, patches.',
  },
  // money
  {
    preset: 'marketwatch',
    kind: 'rss',
    name: 'MarketWatch',
    url: 'https://feeds.content.dowjones.io/public/rss/mw_topstories',
    category: 'money',
    about: 'MarketWatch top stories.',
  },
  {
    preset: 'cnbc',
    kind: 'rss',
    name: 'CNBC',
    url: 'https://www.cnbc.com/id/100003114/device/rss/rss.html',
    category: 'money',
    about: 'CNBC top news.',
  },
  {
    preset: 'fx',
    kind: 'fx',
    name: 'Exchange rates',
    base: 'USD',
    symbols: 'ZAR,EUR',
    category: 'money',
    about:
      'USD/ZAR and USD/EUR with the change since the day before (European Central Bank rates, updated once a working day). Change the currencies after adding it.',
  },
  {
    preset: 'crypto',
    kind: 'crypto',
    name: 'Crypto',
    coins: 'bitcoin,ethereum',
    vs: 'usd',
    category: 'money',
    about: 'Bitcoin and Ethereum prices with the 24-hour change (CoinGecko).',
  },
  // fun & family
  {
    preset: 'wiki-otd',
    kind: 'rss',
    name: 'On this day',
    url: 'https://en.wikipedia.org/w/api.php?action=featuredfeed&feed=onthisday&feedformat=atom',
    category: 'fun',
    about: "Wikipedia's On this day: what happened on today's date.",
  },
  {
    preset: 'nasa-iotd',
    kind: 'rss',
    name: 'NASA Image of the Day',
    url: 'https://www.nasa.gov/feeds/iotd-feed/',
    category: 'fun',
    about: "NASA's Image of the Day.",
  },
  {
    preset: 'apod',
    kind: 'rss',
    name: 'Astronomy Picture of the Day',
    url: 'https://apod.com/feed.rss',
    category: 'fun',
    about: "NASA's Astronomy Picture of the Day.",
  },
];

/** what a new ticker starts with */
export const DEFAULT_PRESETS = ['bbc-world', 'ap', 'espn-tennis', 'swimswam', 'ha-blog', 'fx'];

export const KIND_LABEL: Record<NewsKind, string> = {
  rss: 'Feed (RSS, Atom or podcast)',
  gnews: 'Google News search',
  local: 'Local news (town)',
  github: 'GitHub releases',
  youtube: 'YouTube channel',
  fx: 'Exchange rates',
  crypto: 'Crypto prices',
  nws: 'US weather alerts',
};

export const KIND_SHORT: Record<NewsKind, string> = {
  rss: 'Feed',
  gnews: 'Google News',
  local: 'Local',
  github: 'GitHub',
  youtube: 'YouTube',
  fx: 'Rates',
  crypto: 'Crypto',
  nws: 'Weather',
};

export const REGIONS: { id: NewsRegion; label: string }[] = [
  { id: 'US', label: 'US' },
  { id: 'ZA', label: 'South Africa' },
  { id: 'GB', label: 'UK' },
];

let seq = 0;
export function newId(prefix: string): string {
  return `${prefix}${Date.now().toString(36)}${(++seq).toString(36)}${Math.random().toString(36).slice(2, 5)}`;
}

export function fromPreset(p: Preset): NewsSource {
  const { about: _about, ...rest } = p;
  return { ...rest, id: newId('s'), enabled: true };
}

export function categoriesOf(o: NewsTickerOptions): NewsCategory[] {
  return Array.isArray(o.categories) && o.categories.length ? o.categories : DEFAULT_CATEGORIES;
}

export function sourcesOf(o: NewsTickerOptions): NewsSource[] {
  if (Array.isArray(o.sources)) return o.sources;
  return DEFAULT_PRESETS.map((id) => CATALOG.find((p) => p.preset === id))
    .filter((p): p is Preset => !!p)
    .map((p, i) => ({ ...fromPreset(p), id: `default-${i}-${p.preset}` }));
}

const GN: Record<NewsRegion, string> = {
  US: 'hl=en-US&gl=US&ceid=US:en',
  ZA: 'hl=en-ZA&gl=ZA&ceid=ZA:en',
  GB: 'hl=en-GB&gl=GB&ceid=GB:en',
};

/** "owner/repo" from what people paste (a repo or releases link works too) */
export function repoOf(raw: string | undefined): string | null {
  const s = (raw ?? '')
    .trim()
    .replace(/^https?:\/\/(www\.)?github\.com\//i, '')
    .replace(/\.git$/, '')
    .split(/[?#]/)[0];
  const m = s.match(/^([\w.-]+)\/([\w.-]+)/);
  return m ? `${m[1]}/${m[2]}` : null;
}

/** the haview server address that loads one source, or null while it's missing a setting */
export function sourcePath(s: NewsSource, refreshMin: number): string | null {
  const ttl = `ttl=${refreshMin}`;
  const enc = encodeURIComponent;
  switch (s.kind) {
    case 'rss': {
      const url = s.url?.trim();
      return url && /^https?:\/\//i.test(url) ? `/news/feed?url=${enc(url)}&${ttl}` : null;
    }
    case 'gnews': {
      let q = s.query?.trim();
      if (!q) return null;
      if (!/\bwhen:\d+[hdy]\b/.test(q)) q += ' when:2d';
      const url = `https://news.google.com/rss/search?q=${enc(q)}&${GN[s.region ?? 'US']}`;
      return `/news/feed?url=${enc(url)}&${ttl}`;
    }
    case 'local': {
      const town = s.town?.trim();
      if (!town) return null;
      const url = `https://news.google.com/rss/headlines/section/geo/${enc(town)}?${GN[s.region ?? 'US']}`;
      return `/news/feed?url=${enc(url)}&${ttl}`;
    }
    case 'github': {
      const repo = repoOf(s.repo);
      return repo
        ? `/news/feed?url=${enc(`https://github.com/${repo}/releases.atom`)}&${ttl}`
        : null;
    }
    case 'youtube': {
      const c = s.channel?.trim();
      return c ? `/news/youtube?channel=${enc(c)}&${ttl}` : null;
    }
    case 'fx': {
      const base = (s.base || 'USD').trim().toUpperCase();
      const sym = (s.symbols || '').replace(/\s+/g, '').toUpperCase();
      return sym ? `/news/fx?base=${enc(base)}&symbols=${enc(sym)}&${ttl}` : null;
    }
    case 'crypto': {
      const ids = (s.coins || '').replace(/\s+/g, '').toLowerCase();
      return ids
        ? `/news/crypto?ids=${enc(ids)}&vs=${enc((s.vs || 'usd').toLowerCase())}&${ttl}`
        : null;
    }
    case 'nws':
      return `/news/nws?point=${enc((s.point || '').trim())}&${ttl}`;
  }
  return null;
}

/** what a source still needs before it can load */
export function missingOf(s: NewsSource): string | null {
  if (sourcePath(s, DEFAULT_REFRESH)) return null;
  switch (s.kind) {
    case 'rss':
      return 'Enter the feed address';
    case 'gnews':
      return 'Enter search words';
    case 'local':
      return 'Enter a town or city';
    case 'github':
      return 'Enter owner/repo';
    case 'youtube':
      return 'Enter the channel';
    case 'fx':
      return 'Enter the currencies';
    case 'crypto':
      return 'Enter the coins';
    default:
      return 'Incomplete';
  }
}

export function clampNum(v: unknown, lo: number, hi: number, dflt: number): number {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(Math.max(n, lo), hi) : dflt;
}
