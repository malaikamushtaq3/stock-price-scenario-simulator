import { simulate, backtest } from './model.js';

self.onmessage = ({ data }) => {
  try {
    const result = data.history
      ? backtest(data.history, data.windowSize, data.days)
      : simulate(data.inputs);
    self.postMessage({ result });
  } catch (error) {
    self.postMessage({ error: error.message });
  }
};
