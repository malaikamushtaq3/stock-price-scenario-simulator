import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { companies } from './public/companies.js';
import { createMarket } from './market.js';

const market = createMarket();
const files = {
  '/': ['index.html', 'text/html'],
  '/style.css': ['style.css', 'text/css'],
  ...Object.fromEntries(['app', 'charts', 'companies', 'model', 'worker'].map(name =>
    [`/${name}.js`, [`${name}.js`, 'text/javascript']])),
};
const server = http.createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Security-Policy', "default-src 'self'; base-uri 'none'; frame-ancestors 'none'");
  try {
    const url = new URL(req.url, 'http://localhost');
    if (req.method !== 'GET') {
      res.writeHead(405, { Allow: 'GET' }).end();
    } else if (url.pathname === '/api/market') {
      const symbol = url.searchParams.get('symbol') || 'OGDC';
      const mode = url.searchParams.get('mode') || 'feed';
      if (!Object.hasOwn(companies, symbol) || !['feed', 'demo'].includes(mode)) {
        res.writeHead(400).end('Invalid symbol or mode');
        return;
      }
      const data = await market(mode, symbol);
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(data));
    } else if (Object.hasOwn(files, url.pathname)) {
      const [file, contentType] = files[url.pathname];
      const body = await readFile(new URL(`./public/${file}`, import.meta.url));
      res.writeHead(200, { 'Content-Type': `${contentType}; charset=utf-8` }).end(body);
    } else {
      res.writeHead(404).end('Not found');
    }
  } catch {
    res.writeHead(500).end('Unable to serve the request');
  }
});
server.listen(process.env.PORT || 3000, () => {
  console.log(`PSX Stock Price Scenario Simulator listening on port ${server.address().port}`);
});
