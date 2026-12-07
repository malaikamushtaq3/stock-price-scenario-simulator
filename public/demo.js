import { companies } from './companies.js';

const symbols = Object.keys(companies);

export function parseDemo(csv) {
  const stocks = Object.fromEntries(symbols.map(symbol => [symbol, []]));
  for (const line of csv.trim().split(/\r?\n/).slice(1)) {
    const [symbol, date, close, volume] = line.split(',');
    if (Object.hasOwn(stocks, symbol)) {
      stocks[symbol].push({ date, close: Number(close), volume: Number(volume) });
    }
  }
  const quotes = symbols.map(symbol => {
    const history = stocks[symbol];
    const last = history.at(-1);
    const previous = history.at(-2);
    return last ? {
      symbol, price: last.close, volume: last.volume,
      timestamp: `${last.date}T15:30:00+05:00`, status: 'Last Close',
      changePct: previous ? 100 * (last.close / previous.close - 1) : null,
    } : { symbol, status: 'Unavailable' };
  });
  return (symbol, configured = false) => ({
    mode: 'demo', configured, source: 'Bundled synthetic demo CSV', quotes,
    history: stocks[symbol], adjustment: 'Synthetic series with no corporate actions',
  });
}
