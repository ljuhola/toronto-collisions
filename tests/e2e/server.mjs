// Static server for e2e: serves frontend/ and applies vercel.json headers so CSP is really enforced.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../../frontend/', import.meta.url));
const cfg = JSON.parse(await readFile(join(ROOT, 'vercel.json'), 'utf8'));
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.png': 'image/png', '.txt': 'text/plain; charset=utf-8' };   // as Vercel serves them
const headersFor = (path) => {
  const out = {};
  for (const rule of cfg.headers) {
    const re = new RegExp('^' + rule.source.replace(/\(\.\*\)/g, '.*').replace(/\(js\|css\)/, '(js|css)') + '$');
    if (re.test(path)) for (const h of rule.headers) out[h.key] = h.value;
  }
  return out;
};
http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/_vercel/insights/script.js') {          // stand-in for Vercel's script (it only exists on Vercel): applies the queued beforeSend and posts a page view to /_vercel/insights/view
    res.writeHead(200, { 'Content-Type': 'text/javascript', ...headersFor(url.pathname) });
    res.end(`(() => { let send = (e) => e; for (const a of window.vaq || []) if (a[0] === 'beforeSend') send = a[1];
      const ev = send({ type: 'pageview', url: location.href }); if (ev) fetch('/_vercel/insights/view', { method: 'POST', body: JSON.stringify(ev) }); })();`);
    return;
  }
  if (url.pathname.startsWith('/_vercel/insights/')) { res.writeHead(204); res.end(); return; }
  let p = normalize(decodeURIComponent(url.pathname)).replace(/^(\.\.[/\\])+/, '');
  if (p.endsWith('/')) p += 'index.html';
  try {
    const body = await readFile(join(ROOT, p));
    res.writeHead(200, { 'Content-Type': TYPES[extname(p)] ?? 'application/octet-stream', ...headersFor(url.pathname) });
    res.end(body);
  } catch { res.writeHead(404); res.end('not found'); }
}).listen(8123, '127.0.0.1', () => console.log('e2e server on 8123'));
