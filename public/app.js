import { companies } from './companies.js';
import { parseDemo } from './demo.js';
import { calibrate } from './model.js';
import { historyChart, scenarioCharts } from './charts.js';

const $ = id => document.getElementById(id);
const set = (id, text) => { $(id).textContent = text; };
const number = new Intl.NumberFormat('en-PK', { maximumFractionDigits: 2 });
const quoteTime = new Intl.DateTimeFormat('en-PK', { timeZone: 'Asia/Karachi', dateStyle: 'medium', timeStyle: 'short' });
const exchangeDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi', year: 'numeric', month: '2-digit', day: '2-digit' });
const money = value => 'PKR ' + number.format(value);
const pct = value => number.format(value * 100) + '%';
const value = id => $(id).valueAsNumber;
const addOption = (select, val, label) => select.add(new Option(label, val));

let market, marketRequest, poll, activeWorker, workerReject, saved, anchor, calibration = [];
let started = performance.now(), elapsed = null;
let contextId = 0, backtestId = 0, runningBacktest = null;
for (const [symbol, name] of Object.entries(companies)) addOption($('company'), symbol, `${symbol} · ${name}`);

const builtDemo = document.documentElement.dataset.market === 'demo';
const branchDemo = new URLSearchParams(location.search).get('demo') === '1';
const demoCsv = new URL(builtDemo ? './data/demo.csv' : '../data/demo.csv', import.meta.url);
let readDemo;
async function marketData(symbol, mode, signal) {
  if (builtDemo || branchDemo) {
    readDemo ??= fetch(demoCsv).then(async response => {
      if (!response.ok) throw new Error('Demo CSV could not be loaded.');
      return parseDemo(await response.text());
    }).catch(error => {
      readDemo = undefined;
      throw error;
    });
    return (await readDemo)(symbol);
  }
  const endpoint = new URL('./api/market', import.meta.url);
  endpoint.search = new URLSearchParams({ symbol, mode });
  const response = await fetch(endpoint, { signal });
  if (!response.ok) throw new Error('Market data could not be loaded.');
  return response.json();
}

function watchlist() {
  $('quotes').replaceChildren(...market.quotes.map(quote => {
    const row = document.createElement('tr');
    for (const content of [
      quote.symbol, quote.price == null ? '—' : number.format(quote.price),
      quote.changePct == null ? '—' : pct(quote.changePct / 100),
      quote.volume == null ? '—' : number.format(quote.volume),
      quote.timestamp ? quoteTime.format(new Date(quote.timestamp)) : '—', quote.status,
    ]) row.insertCell().textContent = content;
    const company = document.createElement('button');
    company.type = 'button';
    company.textContent = quote.symbol;
    company.setAttribute('aria-pressed', String($('company').value === quote.symbol));
    company.onclick = () => {
      if ($('company').value === quote.symbol) return;
      $('company').value = quote.symbol;
      loadMarket(true);
    };
    const name = document.createElement('small');
    name.textContent = companies[quote.symbol];
    row.cells[0].replaceChildren(company, name);
    const badge = document.createElement('span');
    badge.className = 'status';
    badge.dataset.status = quote.status;
    badge.textContent = quote.status;
    row.cells[5].replaceChildren(badge);
    return row;
  }));
}

function setEstimates() {
  const estimates = calibration.length >= 3 ? calibrate(calibration) : null;
  for (const variable of ['mu', 'sigma']) {
    const input = $(variable);
    input.readOnly = $(variable + '-source').value === 'historical';
    if (input.readOnly) input.value = estimates ? String(estimates[variable] * 100) : '';
  }
}

function updateInputs({ changingAnchor = false } = {}) {
  const selected = $('closeDate').value;
  const quote = market.quotes.find(item => item.symbol === $('company').value);
  const close = market.history.find(row => row.date === selected);
  const latest = market.history.at(-1);
  const quoteDay = quote.timestamp && exchangeDay.format(new Date(quote.timestamp));
  const historical = close || (latest && (!quoteDay || latest.date > quoteDay) && latest);
  anchor = historical
    ? { price: historical.close, date: historical.date, status: 'Last Close', timestamp: historical.date }
    : { price: quote.price, timestamp: quote.timestamp, status: quote.status };
  const eligible = market.history.filter(row => row.date <= (historical?.date || quoteDay || '9999'));
  calibration = eligible.slice(-Number($('window').value));
  const available = calibration.length >= 3 && Boolean(anchor.price);
  $('run').disabled = !available || Boolean(activeWorker);
  $('backtest').disabled = eligible.length < 4 || runningBacktest === backtestId;
  set('anchor', anchor.price ? `Starting price ${money(anchor.price)} · ${anchor.status}${anchor.date ? ' · ' + anchor.date : ''}` : 'Starting price unavailable');
  set('range', calibration.length ? `${calibration[0].date} to ${calibration.at(-1).date} · ${calibration.length} closes` : 'Calibration history unavailable.');
  set('history-caption', market.adjustment || 'Adjustment basis unavailable.');
  historyChart(calibration);
  setEstimates();
  if (anchor.price && changingAnchor) $('target').value = (anchor.price * 1.05).toFixed(2);
}

function clearScenario() {
  activeWorker?.terminate();
  workerReject?.(new Error('Scenario canceled.'));
  activeWorker = null;
  workerReject = null;
  saved = undefined;
  $('export').disabled = true;
  $('option-result').hidden = true;
  for (const id of ['median', 'below', 'above']) set(id, '—');
  set('scenario-summary', 'Run a scenario to see the range of hypothetical future prices.');
  set('coverage', 'Coverage target 90%');
  scenarioCharts();
}

async function loadMarket(reset = false) {
  clearTimeout(poll);
  marketRequest?.abort();
  const request = new AbortController();
  marketRequest = request;
  if (reset) {
    contextId++;
    backtestId++;
    clearScenario();
    started = performance.now();
    elapsed = null;
    renderTiming();
    market = undefined;
    $('quotes').replaceChildren();
    $('run').disabled = true;
    $('backtest').disabled = true;
    $('closeDate').disabled = true;
    set('message', 'Loading market data…');
  }
  const symbol = $('company').value;
  const mode = $('mode').value;
  set('selected-name', `${symbol} · ${companies[symbol]}`);
  try {
    const data = await marketData(symbol, mode, request.signal);
    if (request.signal.aborted) return;
    const first = !market;
    market = data;
    $('mode').value = market.mode;
    $('mode').options[0].disabled = !market.configured;
    const quote = market.quotes.find(item => item.symbol === symbol);
    set('source', [
      market.source,
      quote.timestamp && quoteTime.format(new Date(quote.timestamp)),
      market.feedError && 'Feed refresh failed. Historical Demo is available.',
    ].filter(Boolean).join(' · '));
    watchlist();
    const previous = $('closeDate').value;
    $('closeDate').replaceChildren();
    addOption($('closeDate'), '', 'Latest available');
    [...market.history].reverse().forEach(row => addOption($('closeDate'), row.date, row.date));
    $('closeDate').value = market.history.some(row => row.date === previous) && !first ? previous : '';
    $('closeDate').disabled = !market.history.length;
    updateInputs({ changingAnchor: first });
    if (first) set('message', calibration.length < 3 ? 'Try Historical Demo for an available series.' : '');
  } catch (error) {
    if (request.signal.aborted) return;
    set('source', error.message);
    set('message', 'Market data unavailable. Retrying shortly.');
  } finally {
    if (!request.signal.aborted && market?.mode !== 'demo') {
      poll = setTimeout(() => loadMarket(), market?.refreshMs ?? 60000);
    }
  }
}

function compute(data, scenario = false) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
    if (scenario) {
      activeWorker = worker;
      workerReject = reject;
    }
    function finish() {
      worker.terminate();
      if (activeWorker === worker) {
        activeWorker = null;
        workerReject = null;
      }
    }
    worker.onmessage = ({ data }) => {
      finish();
      if (data.error) reject(new Error(data.error));
      else resolve(data.result);
    };
    worker.onerror = () => { finish(); reject(new Error('The calculation could not complete.')); };
    worker.postMessage(data);
  });
}

$('company').onchange = $('mode').onchange = () => loadMarket(true);
for (const id of ['window', 'closeDate']) {
  $(id).onchange = () => {
    if (!market) return;
    backtestId++;
    set('coverage', 'Coverage target 90%');
    updateInputs({ changingAnchor: id === 'closeDate' });
  };
}
for (const variable of ['mu', 'sigma']) {
  $(variable + '-source').onchange = () => {
    setEstimates();
    if (!$(variable).readOnly) $(variable).focus();
  };
}
$('days').oninput = () => {
  backtestId++;
  if (market) $('backtest').disabled = market.history.length < 4;
  set('coverage', 'Coverage target 90%');
};
$('optionType').onchange = () => {
  for (const id of ['strike', 'premium']) {
    $(id).disabled = !$('optionType').value;
    $(id).required = Boolean($('optionType').value);
  }
};

$('inputs').onsubmit = async event => {
  event.preventDefault();
  if (!market || !anchor?.price || calibration.length < 3 || activeWorker) return;
  const runContext = contextId;
  const inputs = {
    start: anchor.price, mu: value('mu') / 100, sigma: value('sigma') / 100,
    days: value('days'), paths: value('paths'), target: value('target'), seed: value('seed'),
  };
  if (!Number.isFinite(inputs.seed)) delete inputs.seed;
  if (!Number.isFinite(inputs.mu) || !Number.isFinite(inputs.sigma)) {
    set('message', 'Enter a valid annual drift and volatility.');
    return;
  }
  if ($('optionType').value) {
    inputs.option = { type: $('optionType').value, strike: value('strike'), premium: value('premium') };
  }
  const quote = market.quotes.find(item => item.symbol === $('company').value);
  const snapshot = {
    symbol: $('company').value, mode: market.mode, source: market.source,
    quote_timestamp: quote.timestamp, quote_status: quote.status,
    starting_observation: anchor.timestamp, starting_status: anchor.status,
    calibration_start: calibration[0].date, calibration_end: calibration.at(-1).date,
    calibration_closes: calibration.length, adjustment: market.adjustment,
    drift_source: $('mu-source').value, volatility_source: $('sigma-source').value,
  };
  $('run').disabled = true;
  $('export').disabled = true;
  set('message', 'Simulating paths…');
  try {
    const result = await compute({ inputs }, true);
    if (runContext !== contextId) return;
    elapsed ??= (performance.now() - started) / 1000;
    saved = { inputs, result, snapshot };
    renderTiming();
    set('median', money(result.terminal[50]));
    set('below', pct(result.below));
    set('above', pct(result.above));
    set('scenario-summary', `${snapshot.symbol} · ${number.format(inputs.paths)} paths over ${inputs.days} trading days · from ${money(inputs.start)} · target ${money(inputs.target)} · drift ${pct(inputs.mu)} · volatility ${pct(inputs.sigma)}`);
    scenarioCharts(result);
    $('option-result').hidden = !result.options;
    if (result.options) {
      set('payoff', money(result.options.payoff));
      set('profit', money(result.options.profit));
      set('pop', pct(result.options.probability));
    }
    set('message', 'Simulation complete.');
  } catch (error) {
    if (runContext === contextId) set('message', error.message);
  } finally {
    if (runContext === contextId) {
      $('run').disabled = !anchor?.price || calibration.length < 3;
      $('export').disabled = !saved;
    }
  }
};

$('backtest').onclick = async () => {
  const days = value('days');
  if (!$('days').reportValidity()) return;
  const run = ++backtestId;
  runningBacktest = run;
  const selected = $('closeDate').value;
  const history = selected ? market.history.filter(row => row.date <= selected) : market.history;
  $('backtest').disabled = true;
  set('coverage', 'Running historical backtest…');
  try {
    const { covered, tested } = await compute({ history, windowSize: Number($('window').value), days });
    if (run !== backtestId) return;
    set('coverage', tested
      ? `${pct(covered / tested)} observed (${covered} of ${tested}) · 90% target · ${days} trading days`
      : 'Insufficient history for this horizon · 90% target');
  } catch (error) {
    if (run === backtestId) set('coverage', error.message);
  } finally {
    if (runningBacktest === run) runningBacktest = null;
    if (run === backtestId) $('backtest').disabled = false;
  }
};

function renderTiming() {
  const baseline = value('baseline');
  set('timing', elapsed == null ? 'Run a simulation to measure elapsed time.'
    : `Preparation time ${number.format(elapsed)} s` + (Number.isFinite(baseline) && baseline >= 0
      ? ` · ${number.format(Math.abs(baseline - elapsed))} s ${baseline >= elapsed ? 'saved' : 'slower than baseline'}` : ''));
}
$('baseline').oninput = renderTiming;

$('export').onclick = () => {
  if (!saved) return;
  const { inputs, snapshot, result } = saved;
  const baseline = value('baseline');
  const row = {
    ...snapshot, start_pkr: inputs.start, annual_drift: inputs.mu, annual_volatility: inputs.sigma,
    trading_days: inputs.days, paths: inputs.paths, target_pkr: inputs.target, seed: inputs.seed,
    ...Object.fromEntries(Object.entries(result.terminal).map(([p, n]) => [`terminal_p${p}_pkr`, n])),
    probability_below_start: result.below, probability_above_target: result.above,
    option_type: inputs.option?.type, strike_pkr: inputs.option?.strike, premium_pkr: inputs.option?.premium,
    average_payoff_pkr: result.options?.payoff, average_profit_pkr: result.options?.profit,
    probability_of_profit: result.options?.probability, preparation_seconds: elapsed,
    manual_baseline_seconds: baseline >= 0 ? baseline : undefined,
    seconds_saved: baseline >= 0 ? baseline - elapsed : undefined,
  };
  const csvField = field => {
    if (field == null) return '';
    const text = typeof field === 'string' && /^[\s]*[=+@-]/.test(field) ? "'" + field : String(field);
    return '"' + text.replaceAll('"', '""') + '"';
  };
  const csv = [Object.keys(row), Object.values(row)].map(fields => fields.map(csvField).join(',')).join('\r\n') + '\r\n';
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `${snapshot.symbol}-scenario.csv`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};
loadMarket(true);
