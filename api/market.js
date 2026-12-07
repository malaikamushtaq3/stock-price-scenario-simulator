import { companies } from '../public/companies.js';
import { createMarket } from '../market.js';

const market = createMarket();

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    res.writeHead(405, { Allow: 'GET' }).end();
    return;
  }
  const url = new URL(req.url, 'http://localhost');
  const symbol = url.searchParams.get('symbol') || 'OGDC';
  const mode = url.searchParams.get('mode') || 'feed';
  if (!Object.hasOwn(companies, symbol) || !['feed', 'demo'].includes(mode)) {
    res.writeHead(400).end('Invalid symbol or mode');
    return;
  }
  try {
    const data = await market(mode, symbol);
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(data));
  } catch {
    res.writeHead(500).end('Unable to load market data');
  }
}
