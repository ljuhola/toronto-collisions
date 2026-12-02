// Pitch-aware camera fit. MapLibre's fitBounds ignores pitch, so search for the zoom
// whose projected screen bbox fits inside the padded viewport.

/** Pixels of the map covered by the mobile bottom sheet (0 on desktop). */
export function mobilePanelOverlapPx() {
  const sheet = document.getElementById('sheet');
  if (!sheet || !window.matchMedia('(max-width: 800px)').matches) return 0;
  if (document.body.dataset.nav === '2') return Math.round(window.innerHeight - sheet.getBoundingClientRect().top);   // NAV_V2: the sheet stands on the bottom bar, which covers the map too
  return Math.round(sheet.getBoundingClientRect().height);
}

/** Pixels of the map covered by the mobile header (0 on desktop, where the header is its own grid row). */
export function mobileHeaderOverlapPx() {
  const bar = document.getElementById(document.body.dataset.nav === '2' ? 'nav2-search' : 'topbar');   // NAV_V2 phone: the search block floats over the map, there is no header
  if (!bar || !window.matchMedia('(max-width: 800px)').matches) return 0;
  return Math.round(bar.getBoundingClientRect().bottom);
}

/** How many screen pixels a vertical rise of h metres at lat covers at this zoom, looking along the camera: h * pixels-per-metre * sin(pitch) (MapLibre: 512 px tiles). */
export function liftPx(h, lat, zoom, pitch) {
  return (h * 512 * 2 ** zoom * Math.sin((pitch * Math.PI) / 180)) / (40075016.686 * Math.cos((lat * Math.PI) / 180));
}

/** `bars` = [{c: [lng, lat], h: metres}] (3D): their tops count in the fit, so a tall bar is not cut off at the top of the screen.
 *  `extra(zoom)` = pixels to keep free on every side on top of the padding (2D: the radius of the biggest bubble at that zoom). */
export function fitPitchedToCoords(map, coords, { pitch = 0, bearing = 0, padding = {}, maxZoom = 17, animate = true, bars = null, extra = null } = {}) {
  const pad = { top: 16, right: 16, bottom: 16, left: 16, ...padding };
  const el = map.getContainer();
  const w = el.clientWidth, h = el.clientHeight;
  const start = { center: map.getCenter(), zoom: map.getZoom(), pitch: map.getPitch(), bearing: map.getBearing() };
  let [minX, minY, maxX, maxY] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of coords) { minX = Math.min(minX, x); minY = Math.min(minY, y); maxX = Math.max(maxX, x); maxY = Math.max(maxY, y); }
  let center = [(minX + maxX) / 2, (minY + maxY) / 2];
  const areaW = w - pad.left - pad.right, areaH = h - pad.top - pad.bottom;
  if (areaW <= 0 || areaH <= 0) return;

  const screenBox = () => {
    let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
    for (const c of coords) { const p = map.project(c); x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y); }
    if (bars && pitch > 0) {
      const z = map.getZoom();
      for (const b of bars) { const p = map.project(b.c), top = p.y - liftPx(b.h, b.c[1], z, pitch); x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, top); y1 = Math.max(y1, p.y); }
    }
    return [x0, y0, x1, y1];
  };
  const fits = (zoom) => {
    map.jumpTo({ center, zoom, pitch, bearing });
    const [x0, y0, x1, y1] = screenBox();
    const e = extra ? extra(zoom) : 0;
    return x1 - x0 <= areaW - 2 * e && y1 - y0 <= areaH - 2 * e;
  };
  let zoom = maxZoom;
  for (let pass = 0; pass < 3; pass++) {
    let lo = 8, hi = maxZoom;
    for (let k = 0; k < 14; k++) { const mid = (lo + hi) / 2; if (fits(mid)) lo = mid; else hi = mid; }
    zoom = lo;
    map.jumpTo({ center, zoom, pitch, bearing });
    const [x0, y0, x1, y1] = screenBox();
    // move the bbox centre onto the centre of the padded area
    const dx = (x0 + x1) / 2 - (pad.left + areaW / 2), dy = (y0 + y1) / 2 - (pad.top + areaH / 2);
    const c = map.unproject([w / 2 + dx, h / 2 + dy]);
    center = [c.lng, c.lat];
  }
  zoom -= 0.05; // small safety margin
  map.jumpTo(start);
  const target = { center, zoom, pitch, bearing };
  if (animate) map.easeTo({ ...target, duration: 700 }); else map.jumpTo(target);
}

/** The map centre that puts `lonlat` in the middle of the VISIBLE area (the container minus padding: the mobile header and bottom sheet), at the given zoom. */
export function centreForVisibleArea(map, lonlat, zoom, padding = {}) {
  const pad = { top: 0, right: 0, bottom: 0, left: 0, ...padding };
  const el = map.getContainer(), w = el.clientWidth, h = el.clientHeight;
  const start = { center: map.getCenter(), zoom: map.getZoom(), pitch: map.getPitch(), bearing: map.getBearing() };
  map.jumpTo({ center: lonlat, zoom, pitch: 0, bearing: 0 });
  const p = map.project(lonlat);                                  // the container centre
  const wantX = pad.left + (w - pad.left - pad.right) / 2, wantY = pad.top + (h - pad.top - pad.bottom) / 2;
  const c = map.unproject([w / 2 + (p.x - wantX), h / 2 + (p.y - wantY)]);
  map.jumpTo(start);
  return [c.lng, c.lat];
}
