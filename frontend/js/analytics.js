// Vercel Web Analytics, plain-HTML setup (no npm package, no inject()): this file creates the call queue the analytics script reads when it loads
// (it must run BEFORE <script defer src="/_vercel/insights/script.js">), and strips the query string AND the #hash from every page view, so the map position (?pos=),
// the years (?years=), the street / intersection and the route points (#route/…) are never sent. Same-origin, so the CSP (script-src 'self', connect-src 'self') needs no change.
window.va = window.va || function () { (window.vaq = window.vaq || []).push(arguments); };
window.va('beforeSend', (event) => {
  try { const u = new URL(event.url); u.search = ''; u.hash = ''; return { ...event, url: u.toString() }; } catch { return event; }
});
