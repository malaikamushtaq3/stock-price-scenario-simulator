export function calibrate(rows) {
  if (rows.length < 3) throw new Error('At least three daily closes are required.');
  const returns = rows.slice(1).map((row, i) => Math.log(row.close / rows[i].close));
  const mean = returns.reduce((sum, value) => sum + value, 0) / returns.length;
  const variance = returns.reduce((sum, value) => sum + (value - mean) ** 2, 0) / (returns.length - 1);
  const sigma = Math.sqrt(252 * variance);
  return { mu: 252 * mean + 0.5 * sigma ** 2, sigma };
}

export function quantile(sorted, fraction) {
  const index = (sorted.length - 1) * fraction;
  const lower = Math.floor(index);
  return sorted[lower] + (index - lower) * (sorted[Math.ceil(index)] - sorted[lower]);
}

function normalGenerator(seed) {
  let state = seed ?? globalThis.crypto.getRandomValues(new Uint32Array(1))[0];
  function uniform() {
    state = (state + 0x6D2B79F5) | 0;
    let bits = Math.imul(state ^ (state >>> 15), state | 1);
    bits ^= bits + Math.imul(bits ^ (bits >>> 7), bits | 61);
    return ((bits ^ (bits >>> 14)) >>> 0) / 4294967296;
  }
  return () => Math.sqrt(-2 * Math.log(1 - uniform())) * Math.cos(2 * Math.PI * uniform());
}

export function simulate({ start, mu, sigma, days, paths, target, seed, option }) {
  const normal = normalGenerator(seed);
  const logDrift = (mu - 0.5 * sigma ** 2) / 252;
  const shock = sigma / Math.sqrt(252);
  let values = new Float64Array(paths).fill(start);
  const band = [{ low: start, mid: start, high: start }];
  const samples = Array.from({ length: Math.min(paths, 18) }, () => [start]);
  for (let day = 1; day <= days; day++) {
    for (let path = 0; path < paths; path++) {
      values[path] *= Math.exp(logDrift + shock * normal());
      if (values[path] <= 0 || !Number.isFinite(values[path])) {
        throw new Error('These inputs exceed the numeric price range. Try smaller drift or volatility values.');
      }
    }
    samples.forEach((sample, i) => sample.push(values[i]));
    const sorted = values.slice().sort();
    band.push({ low: quantile(sorted, .05), mid: quantile(sorted, .5), high: quantile(sorted, .95) });
  }
  values = values.sort();
  let below = 0, above = 0, payoffSum = 0, profitable = 0;
  for (const value of values) {
    below += value < start;
    above += value > target;
    if (option) {
      const payoff = Math.max(0, option.type === 'call' ? value - option.strike : option.strike - value);
      payoffSum += payoff;
      profitable += payoff > option.premium;
    }
  }
  const min = values[0], max = values[paths - 1];
  const width = (max - min) / 24;
  const bins = Array.from({ length: width ? 24 : 1 }, (_, i) => ({
    low: min + width * i, high: min + width * (i + 1), count: 0,
  }));
  for (const value of values) bins[width ? Math.min(23, Math.floor((value - min) / width)) : 0].count++;
  return {
    band, samples, bins, below: below / paths, above: above / paths,
    terminal: Object.fromEntries([5, 25, 50, 75, 95].map(p => [p, quantile(values, p / 100)])),
    options: option && { payoff: payoffSum / paths, profit: payoffSum / paths - option.premium, probability: profitable / paths },
  };
}

export function backtest(rows, windowSize, days, seed = 314159) {
  // Use the exact terminal GBM distribution conditional on each past window.
  const normal = normalGenerator(seed);
  const years = days / 252;
  const minWindow = Math.min(windowSize, 63);
  let covered = 0, tested = 0;
  // Step by the horizon to avoid overlap between realized return periods.
  for (let origin = rows.length - 1 - days; origin >= minWindow; origin -= days) {
    const window = rows.slice(Math.max(0, origin - windowSize), origin);
    const { mu, sigma } = calibrate(window);
    const start = rows[origin].close;
    const terminal = new Float64Array(5000);
    for (let i = 0; i < terminal.length; i++) {
      terminal[i] = start * Math.exp((mu - 0.5 * sigma ** 2) * years + sigma * Math.sqrt(years) * normal());
    }
    terminal.sort();
    const actual = rows[origin + days].close;
    covered += actual >= quantile(terminal, .05) && actual <= quantile(terminal, .95);
    tested++;
  }
  return { covered, tested };
}
