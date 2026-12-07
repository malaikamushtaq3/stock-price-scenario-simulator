import test from 'node:test';
import assert from 'node:assert/strict';
import { createMarket } from '../market.js';
import { companies } from '../public/companies.js';
import { backtest, calibrate, simulate } from '../public/model.js';

const inputs = { start: 100, mu: .08, sigma: .2, target: 106, paths: 5000, days: 30, seed: 0 };
test('fixed seeds reproduce results, and both inputs affect distributions', () => {
  const result = simulate(inputs);
  assert.deepEqual(simulate(inputs), result);
  assert.ok(simulate({ ...inputs, mu: .3 }).terminal[50] > result.terminal[50]);
  assert.ok(simulate({ ...inputs, sigma: .4 }).terminal[5] < result.terminal[5]);
  assert.equal(result.bins.reduce((sum, bin) => sum + bin.count, 0), inputs.paths);
  assert.equal(result.samples.length, 18);
});

test('maximum path count and zero-volatility option payoff', () => {
  const result = simulate({
    ...inputs, mu: 0, sigma: 0, paths: 20000, days: 1,
    option: { type: 'put', premium: 1, strike: 110 },
  });
  assert.equal(result.terminal[95], 100);
  assert.equal(result.above, 0);
  assert.equal(result.below, 0);
  assert.deepEqual(result.options, { payoff: 10, profit: 9, probability: 1 });
  assert.equal(result.bins[0].count, 20000);
});

test('credential-free CSV serves all ten symbols and supports calibration and backtests', async () => {
  const market = createMarket({});
  for (const symbol of Object.keys(companies)) {
    const data = await market('feed', symbol);
    assert.equal(data.mode, 'demo');
    assert.equal(data.quotes.length, 10);
    const quote = data.quotes.find(quote => quote.symbol === symbol);
    assert.equal(quote.status, 'Last Close');
    assert.equal(quote.price, data.history.at(-1).close);
    assert.ok(calibrate(data.history.slice(-252)).sigma > 0);
  }
  const { history } = await market('demo', 'OGDC');
  const result = backtest(history, 252, 30);
  assert.ok(result.tested > 0 && result.covered <= result.tested);
  assert.deepEqual(backtest(history, 252, 30), result);
});

test('Capital Stake contract maps payload, caches overlapping calls and labels quote freshness', async () => {
  const now = new Date();
  const requests = [];
  const market = createMarket({
    PSX_API_KEY: 'test-token', PSX_QUOTE_KIND: 'live', PSX_REQUEST_SPACING_SECONDS: '.001',
  }, async (url, options) => {
    assert.equal(url.hostname, 'csapis.com');
    assert.equal(options.headers.Authorization, 'Bearer test-token');
    requests.push(url.pathname);
    if (url.pathname.endsWith('/quotes')) {
      return Response.json({ status: 'ok', data: [
        { symbol: 'OGDC', date: now.toISOString(), close: 102, change: 2, volume: 500 },
        { symbol: 'PPL', date: '2022-01-01 11:00:00', close: 100, change: 1 },
      ] });
    }
    assert.equal(url.searchParams.get('symbol'), 'OGDC');
    return Response.json({ status: 'ok', data: [
      { time: (now.getTime() - 172800000) / 1000, close: 100 },
      { time: (now.getTime() - 86400000) / 1000, close: 101 },
    ] });
  });
  const [data, duplicate] = await Promise.all([market('feed', 'OGDC'), market('feed', 'OGDC')]);
  assert.deepEqual(data, duplicate);
  assert.deepEqual(requests, ['/3.0/market/quotes', '/3.0/market/eod-adj']);
  assert.equal(data.quotes[0].changePct, 2);
  assert.equal(data.quotes[0].status, 'Live');
  assert.equal(data.quotes[1].status, 'Stale');
  assert.equal(data.quotes[2].status, 'Unavailable');
  assert.equal(data.history.length, 2);
});

test('provider failure exposes unavailable feed and leaves demo selectable', async () => {
  const market = createMarket({ PSX_API_KEY: 'test', PSX_REQUEST_SPACING_SECONDS: '.001' },
    async () => new Response(null, { status: 429, headers: { 'Retry-After': '60' } }));
  const data = await market('feed', 'OGDC');
  assert.equal(data.feedError, true);
  assert.equal(data.quotes[0].status, 'Unavailable');
  assert.equal((await market('demo', 'OGDC')).quotes[0].status, 'Last Close');
});
