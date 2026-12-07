import { companies } from './public/companies.js';

const isoDay = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Karachi', year: 'numeric', month: '2-digit', day: '2-digit',
});
export const karachiDay = date => isoDay.format(date);

export function positiveSetting(value, fallback) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : fallback;
}

export function createCapitalStake(env, request = fetch) {
  const refreshMs = positiveSetting(env.PSX_REFRESH_SECONDS, 60) * 1000;
  const historyMs = positiveSetting(env.PSX_HISTORY_REFRESH_SECONDS, 3600) * 1000;
  const spacingMs = positiveSetting(env.PSX_REQUEST_SPACING_SECONDS, 2) * 1000;
  const kind = env.PSX_QUOTE_KIND === 'live' ? 'live' : 'delayed';
  const adjusted = env.PSX_HISTORY_BASIS !== 'unadjusted';
  const historyCache = new Map();
  const quotes = {};
  let queue = Promise.resolve(), nextRequest = 0, blockedUntil = 0;

  function get(path, parameters) {
    const work = queue.then(async () => {
      if (Date.now() < blockedUntil) throw new Error('Provider request cooldown');
      while (Date.now() < nextRequest) {
        await new Promise(resolve => setTimeout(resolve, nextRequest - Date.now()));
      }
      nextRequest = Date.now() + spacingMs;
      const url = new URL('/3.0/market/' + path, 'https://csapis.com');
      url.search = new URLSearchParams(parameters);
      const response = await request(url, {
        redirect: 'error', signal: AbortSignal.timeout(12000),
        headers: { Authorization: `Bearer ${env.PSX_API_KEY}`, Accept: 'application/json' },
      });
      const retry = response.headers.get('retry-after');
      if (retry) {
        const deadline = /^\d+$/.test(retry) ? Date.now() + Number(retry) * 1000 : Date.parse(retry);
        if (Number.isFinite(deadline)) blockedUntil = Math.max(blockedUntil, deadline);
      } else if (response.status === 429) {
        blockedUntil = Math.max(blockedUntil, Date.now() + refreshMs);
      }
      if (!response.ok) throw new Error('Provider request failed');
      const payload = await response.json();
      if (payload.status !== 'ok' || !Array.isArray(payload.data)) throw new Error('Invalid provider response');
      return payload.data;
    });
    queue = work.catch(() => {});
    return work;
  }

  async function cached(entry, ttl, load) {
    if (!entry.pending && Date.now() >= (entry.until || 0)) {
      entry.pending = load().then(data => {
        entry.data = data;
        entry.error = false;
        entry.until = Date.now() + ttl;
      }, () => {
        entry.error = true;
        entry.until = Date.now() + refreshMs;
      }).finally(() => { entry.pending = null; });
    }
    await entry.pending;
    return entry;
  }

  async function loadQuotes() {
    const rows = await get('quotes', { symbol: Object.keys(companies).join(',') });
    return Object.fromEntries(rows.filter(row => Object.hasOwn(companies, row.symbol)).map(row => {
      const previous = row.close - row.change;
      const timestamp = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(row.date)
        ? row.date.replace(' ', 'T') + '+05:00' : row.date;
      return [row.symbol, {
        price: row.close, volume: row.volume, timestamp, kind,
        changePct: Number.isFinite(previous) && previous > 0 ? 100 * row.change / previous : null,
      }];
    }));
  }

  async function loadHistory(symbol) {
    const now = new Date();
    const start = new Date(now);
    start.setUTCFullYear(start.getUTCFullYear() - 5);
    const query = { symbol, date_from: karachiDay(start), date_to: karachiDay(now) };
    const rows = await get(adjusted ? 'eod-adj' : 'eod', query);
    return rows.filter(row => Number.isFinite(row.time) && Number.isFinite(row.time * 1000)
      && Number.isFinite(+new Date(row.time * 1000))).map(row => ({
      date: karachiDay(new Date(row.time * 1000)), close: row.close,
    }));
  }

  return async symbol => {
    if (!historyCache.has(symbol)) historyCache.set(symbol, {});
    const [quoteResult, historyResult] = await Promise.all([
      cached(quotes, refreshMs, loadQuotes),
      cached(historyCache.get(symbol), historyMs, () => loadHistory(symbol)),
    ]);
    return {
      quotes: quoteResult.data || {}, history: historyResult.data || [],
      quoteError: quoteResult.error, historyError: historyResult.error,
      adjustment: adjusted
        ? 'Capital Stake adjusted closes (dividends and splits documented; confirm bonus treatment with provider)'
        : 'Capital Stake unadjusted closes (corporate actions can affect returns)',
    };
  };
}
