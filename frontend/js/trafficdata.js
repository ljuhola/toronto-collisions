// Loads data/traffic.json (about 80 KB gzipped) the first time "Relative to traffic" is switched on. Cached; a failure is not cached.
let cached = null;
export function loadTraffic() {
  cached ??= fetch('data/traffic.json').then((r) => {
    if (!r.ok) throw new Error(`The traffic counts could not be loaded (HTTP ${r.status}).`);
    return r.json();
  }).then((j) => {
    if (!j || j.v !== 1 || typeof j.counts !== 'object') throw new Error('The traffic count file is not in the expected format.');
    return j;
  }).catch((e) => { cached = null; throw e; });
  return cached;
}
