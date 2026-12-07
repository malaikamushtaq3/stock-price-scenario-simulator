const accent = '#66e2bc';
const muted = '#a9bad0';
const number = new Intl.NumberFormat('en-PK', { maximumFractionDigits: 2 });
const charts = new Map();
const observer = new ResizeObserver(entries => entries.forEach(({ target }) => charts.get(target)?.draw()));

function chart(id, config) {
  const canvas = document.getElementById(id);
  const tip = document.getElementById(id + '-tip');
  const state = charts.get(canvas) || { index: null };
  state.index = null;

  state.draw = () => {
    const { clientWidth: width, clientHeight: height } = canvas;
    if (!width || !height) return;
    const ratio = devicePixelRatio || 1;
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    const ctx = canvas.getContext('2d');
    ctx.scale(ratio, ratio);
    if (!config) {
      tip.textContent = '';
      return;
    }
    const left = 58, right = width - 15, top = 12, bottom = height - 27;
    const x = i => left + (right - left) * i / Math.max(1, config.points - 1);
    const spread = config.max - config.min;
    const min = config.min - (config.bars ? 0 : spread * .06 || Math.abs(config.min) * .02 || 1);
    const max = config.max + (spread * .06 || Math.abs(config.max) * .02 || 1);
    const y = v => bottom - (bottom - top) * (v - min) / (max - min);
    ctx.font = '11px system-ui';
    ctx.fillStyle = muted;
    ctx.textAlign = 'right';
    for (let i = 0; i <= 4; i++) {
      const value = min + (max - min) * i / 4;
      const level = y(value);
      ctx.strokeStyle = '#31445c';
      ctx.beginPath();
      ctx.moveTo(left, level);
      ctx.lineTo(right, level);
      ctx.stroke();
      ctx.fillText(number.format(value), left - 5, level + 4, left - 9);
    }
    ctx.textAlign = 'left';
    ctx.fillText(config.first, left, height - 7);
    ctx.textAlign = 'right';
    ctx.fillText(config.last, right, height - 7);
    const line = (values, color, weight) => {
      ctx.beginPath();
      values.forEach((value, i) => i ? ctx.lineTo(x(i), y(value)) : ctx.moveTo(x(i), y(value)));
      ctx.strokeStyle = color;
      ctx.lineWidth = weight;
      ctx.stroke();
    };
    if (config.band) {
      ctx.beginPath();
      config.band.forEach((point, i) => i ? ctx.lineTo(x(i), y(point.high)) : ctx.moveTo(x(i), y(point.high)));
      for (let i = config.band.length - 1; i >= 0; i--) ctx.lineTo(x(i), y(config.band[i].low));
      ctx.closePath();
      ctx.fillStyle = '#66e2bc32';
      ctx.fill();
    }
    config.samples?.forEach(path => line(path, '#8dbdff38', 1));
    if (config.line) line(config.line, accent, 2);
    if (config.bars) {
      const barWidth = (right - left) / config.points;
      config.bars.forEach((bar, i) => {
        ctx.fillStyle = state.index === i ? '#c2fff0' : '#69b9d4';
        ctx.fillRect(left + i * barWidth, y(bar.count), Math.max(1, barWidth - 1), bottom - y(bar.count));
      });
    } else if (state.index !== null) {
      ctx.strokeStyle = '#b9d0e9';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x(state.index), top);
      ctx.lineTo(x(state.index), bottom);
      ctx.stroke();
    }
    tip.textContent = state.index === null ? config.hint : config.describe(state.index);
  };
  canvas.tabIndex = config ? 0 : -1;
  canvas.onpointermove = event => {
    if (!config) return;
    const fraction = (event.clientX - canvas.getBoundingClientRect().left - 58) / Math.max(1, canvas.clientWidth - 73);
    const index = config.bars ? Math.floor(fraction * config.points) : Math.round(fraction * (config.points - 1));
    state.index = Math.min(config.points - 1, Math.max(0, index));
    state.draw();
  };
  canvas.onkeydown = event => {
    if (!config || !['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
    event.preventDefault();
    state.index = Math.max(0, Math.min(config.points - 1, (state.index ?? 0) + (event.key === 'ArrowRight' ? 1 : -1)));
    state.draw();
  };
  canvas.onpointerleave = () => { state.index = null; state.draw(); };
  if (!charts.has(canvas)) observer.observe(canvas);
  charts.set(canvas, state);
  state.draw();
}

export function historyChart(rows) {
  chart('history', rows.length && {
    points: rows.length, first: rows[0].date, last: rows.at(-1).date,
    line: rows.map(row => row.close), min: Math.min(...rows.map(row => row.close)),
    max: Math.max(...rows.map(row => row.close)), hint: 'Hover or use the arrow keys to inspect closes.',
    describe: i => `${rows[i].date} · PKR ${number.format(rows[i].close)}`,
  });
}

export function scenarioCharts(result) {
  const band = result?.band;
  chart('simulation', band && {
    points: band.length, first: 'Day 0', last: `Day ${band.length - 1}`, band, samples: result.samples,
    min: Math.min(...band.map(row => row.low), ...result.samples.map(path => Math.min(...path))),
    max: Math.max(...band.map(row => row.high), ...result.samples.map(path => Math.max(...path))),
    line: band.map(row => row.mid),
    hint: 'Green line: median · green shading: 5th–95th percentile · blue lines: sampled paths',
    describe: i => `Day ${i} · median PKR ${number.format(band[i].mid)} · 90% band ${number.format(band[i].low)}–${number.format(band[i].high)}`,
  });
  const bins = result?.bins;
  chart('histogram', bins && {
    points: bins.length, bars: bins, min: 0, max: Math.max(...bins.map(bin => bin.count)),
    first: number.format(bins[0].low), last: number.format(bins.at(-1).high),
    hint: 'Hover or use the arrow keys to inspect a price range.',
    describe: i => `PKR ${number.format(bins[i].low)}–${number.format(bins[i].high)} · ${bins[i].count} paths`,
  });
}
