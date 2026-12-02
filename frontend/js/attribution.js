// The map's credit ("OpenFreeMap © OpenMapTiles Data from OpenStreetMap"). MapLibre draws it as a small "i" button in a corner of the map.
// - Where: bottom-right on large screens. On phones the bottom of the map is behind the bottom sheet and the bottom navigation bar, so there it sits top-left
//   (under the search bar; the zoom buttons stay top-right). It moves when the window crosses the phone breakpoint.
// - Compact: MapLibre's compact control starts expanded (the full credit) and shrinks to the "i" button. Its own rule shrinks it when the map is dragged; on phones we
//   also shrink it at the first zoom, pinch or tap on the map (the OpenStreetMap Foundation's attribution guidelines allow the credit to collapse on map interaction,
//   as long as the licence information stays findable behind the "i" button). A tap on the "i" expands it again.
// - Its links come from the tile server's attribution text; MapLibre gives them target="_blank" and no rel. We add rel="noopener noreferrer" (external links always carry it) as soon
//   as they render and every time MapLibre redraws them.

/** Make every link inside `root` open safely. Idempotent; changes nothing that is already right. */
export function hardenLinks(root) {
  for (const a of root.querySelectorAll('a[href]')) {
    if (a.getAttribute('rel') !== 'noopener noreferrer') a.setAttribute('rel', 'noopener noreferrer');
  }
}

/** @param map a maplibregl.Map created with attributionControl: false   @param phone a MediaQueryList that matches on phone-sized screens */
export function mountAttribution(map, phone) {
  let control = null, observer = null, off = [];
  const place = () => {
    observer?.disconnect(); off.forEach((f) => f()); off = [];
    if (control) map.removeControl(control);
    control = new maplibregl.AttributionControl({ compact: true });
    map.addControl(control, phone.matches ? 'top-left' : 'bottom-right');
    const el = map.getContainer().querySelector('.maplibregl-ctrl-attrib');
    if (!el) return;
    hardenLinks(el);
    observer = new MutationObserver(() => hardenLinks(el));
    observer.observe(el, { childList: true, subtree: true });
    if (phone.matches) {
      const collapse = () => el.classList.remove('maplibregl-compact-show');
      const onMove = (e) => { if (e.originalEvent) collapse(); };                    // a drag, wheel, pinch or control button of the visitor; not our own camera fits
      map.on('movestart', onMove); map.on('click', collapse);
      off.push(() => map.off('movestart', onMove), () => map.off('click', collapse));
    }
  };
  place();
  phone.addEventListener('change', place);
}
