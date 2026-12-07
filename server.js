import http from 'node:http';
import { readFile } from 'node:fs/promises';
import marketHandler from './api/market.js';

const files = {
  '/': ['index.html', 'text/html'],
  '/style.css': ['style.css', 'text/css'],
  ...Object.fromEntries(['app', 'charts', 'companies', 'demo', 'model', 'worker'].map(name =>
    [`/${name}.js`, [`${name}.js`, 'text/javascript']])),
};
const server = http.createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Security-Policy', "default-src 'self'; base-uri 'none'; frame-ancestors 'none'");
  try {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname === '/api/market') {
      await marketHandler(req, res);
    } else if (req.method !== 'GET') {
      res.writeHead(405, { Allow: 'GET' }).end();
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
