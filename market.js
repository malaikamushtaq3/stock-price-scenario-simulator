import { readFile } from 'node:fs/promises';
import { companies } from './public/companies.js';
import { createCapitalStake, karachiDay, positiveSetting } from './capital-stake.js';

const symbols = Object.keys(companies);
const quoteKinds = { live: 'Live', delayed: 'Delayed' };
const dayPattern = /^\d{4}-\d{2}-\d{2}$/;
const demo = await readFile(new URL('./data/demo.csv', import.meta.url), 'utf8');
const demoStocks = Object.fromEntries(symbols.map(symbol => [symbol, { history: [] }]));
for (const line of demo.trim().split(/\r?\n/).slice(1)) {
  const [symbol, date, close, volume] = line.split(',');
  demoStocks[symbol].history.push({ date, close: Number(close), volume: Number(volume) });
}
for (const stock of Object.values(demoStocks)) {
  const last = stock.history.at(-1);
  stock.adjustment = 'Synthetic series with no corporate actions';
  stock.quote = {
    price: last.close, volume: last.volume, timestamp: `${last.date}T15:30:00+05:00`,
    changePct: 100 * (last.close / stock.history.at(-2).close - 1), status: 'Last Close',
  };
}

export function createMarket(env = process.env, request = fetch) {
  const configured = Boolean(env.PSX_API_KEY?.trim());
  const provider = createCapitalStake(env, request);
  const refreshMs = positiveSetting(env.PSX_REFRESH_SECONDS, 60) * 1000;
  const liveMaxAge = positiveSetting(env.PSX_LIVE_MAX_AGE_SECONDS, 120) * 1000;
  const delayedMaxAge = positiveSetting(env.PSX_DELAYED_MAX_AGE_SECONDS, 1800) * 1000;

  function normalizeQuote(raw, failed) {
    const timestamp = typeof raw?.timestamp === 'string' && /(?:Z|[+-]\d\d:\d\d)$/.test(raw.timestamp)
      ? Date.parse(raw.timestamp) : NaN;
    const age = Date.now() - timestamp;
    const thresholds = { live: liveMaxAge, delayed: delayedMaxAge };
    const known = Object.hasOwn(quoteKinds, raw?.kind);
    const quote = Number.isFinite(raw?.price) && raw.price > 0 && known && Number.isFinite(age) && age >= -60000
      ? {
        price: raw.price,
        changePct: Number.isFinite(raw.changePct) ? raw.changePct : null,
        volume: Number.isFinite(raw.volume) && raw.volume >= 0 ? raw.volume : null,
        timestamp: new Date(timestamp).toISOString(),
        status: failed || age > thresholds[raw.kind] ? 'Stale' : quoteKinds[raw.kind],
      }
      : { status: 'Unavailable' };
    return quote;
  }

  return async function market(mode, selected) {
    if (mode === 'demo' || !configured) {
      return {
        mode: 'demo', configured, source: 'Bundled synthetic demo CSV', refreshMs,
        quotes: symbols.map(symbol => ({ symbol, ...demoStocks[symbol].quote })),
        history: demoStocks[selected].history, adjustment: demoStocks[selected].adjustment,
      };
    }

    const feed = await provider(selected);
    const quotes = symbols.map(symbol => ({ symbol, ...normalizeQuote(feed.quotes[symbol], feed.quoteError) }));
    const cutoff = karachiDay(new Date());
    const dateMap = new Map();
    for (const row of feed.history) {
      if (dayPattern.test(row.date) && row.date <= cutoff && Number.isFinite(row.close) && row.close > 0) {
        dateMap.set(row.date, row);
      }
    }
    return {
      mode: 'feed', configured, source: 'Capital Stake', refreshMs,
      feedError: Boolean(feed.quoteError || feed.historyError), quotes,
      history: [...dateMap.values()].sort((a, b) => a.date.localeCompare(b.date)),
      adjustment: feed.adjustment,
    };
  };
}
