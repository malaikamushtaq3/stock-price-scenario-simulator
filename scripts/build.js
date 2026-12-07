import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';

const demoOnly = process.argv.includes('--demo-only');
const root = new URL('../', import.meta.url);
const dist = new URL('dist/', root);

await rm(dist, { recursive: true, force: true });
await cp(new URL('public/', root), dist, { recursive: true });
if (demoOnly) {
  const index = new URL('index.html', dist);
  const html = await readFile(index, 'utf8');
  await writeFile(index, html.replace('<html lang="en">', '<html lang="en" data-market="demo">'));
  await mkdir(new URL('data/', dist));
  await cp(new URL('data/demo.csv', root), new URL('data/demo.csv', dist));
  await writeFile(new URL('.nojekyll', dist), '');
}

console.log(demoOnly ? 'Built static Historical Demo in dist/' : 'Built Vercel frontend in dist/');
