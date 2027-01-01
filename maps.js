// Maps: find a place (OpenStreetMap), show it, and open the satellite view in Google Maps. Needs internet.
export const mapUrl = (lat, lon, span) => 'https://www.openstreetmap.org/export/embed.html?' +
  new URLSearchParams({ bbox: [lon - span, lat - span, lon + span, lat + span].map(n => n.toFixed(5)).join(','), layer: 'mapnik', marker: `${lat},${lon}` });
export const satelliteUrl = (lat, lon) => `https://www.google.com/maps/@?api=1&map_action=map&center=${lat},${lon}&zoom=17&basemap=satellite`;
/** A typed "lat, lon" pair, or null. */
export function asPoint(text) {
  const m = /^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/.exec(text);
  return m && Math.abs(+m[1]) <= 90 && Math.abs(+m[2]) <= 180 ? { lat: +m[1], lon: +m[2] } : null;
}

export function mapsUi({ say }) {
  const $ = id => document.getElementById(id);
  const make = (tag, props) => Object.assign(document.createElement(tag), props);
  let last = 0;
  function show(p, span = 0.01) {
    $('pmap').hidden = false; $('pframe').src = mapUrl(p.lat, p.lon, span);
    $('psat').href = satelliteUrl(p.lat, p.lon); $('psat').hidden = false;
  }
  async function find() {
    const words = $('pwords').value.trim();
    if (!words) return say('Type a place name.');
    $('plist').replaceChildren();
    const point = asPoint(words);
    if (point) return show(point);
    if (Date.now() - last < 1100) return say('Wait a moment, then search again.'); // the free service allows one a second
    last = Date.now(); say('Finding…');
    let places;
    try {
      const r = await fetch('https://nominatim.openstreetmap.org/search?' + new URLSearchParams({ format: 'jsonv2', limit: '6', q: words }));
      if (!r.ok) throw new Error();
      places = (await r.json()).map(p => ({ name: String(p.display_name), lat: +p.lat, lon: +p.lon, box: p.boundingbox?.map(Number) }))
        .filter(p => Number.isFinite(p.lat) && Number.isFinite(p.lon));
    } catch { return say('Could not search. Maps need internet.'); }
    if (!places.length) return say('Place not found. Add the district or country.');
    const open = p => show(p, p.box ? Math.min(20, Math.max(0.005, (p.box[3] - p.box[2]) / 2)) : 0.01);
    $('plist').replaceChildren(...places.map(p => { const b = make('button', { className: 'hit', textContent: p.name }); b.onclick = () => { open(p); say(p.name); }; return b; }));
    open(places[0]); say(places[0].name);
  }
  $('pfind').onclick = find;
  $('pwords').onkeydown = e => { if (e.key === 'Enter') find(); };
  $('phere').onclick = () => {
    if (!navigator.geolocation) return say('This device cannot tell its location.');
    say('Finding you…');
    navigator.geolocation.getCurrentPosition(g => { show({ lat: g.coords.latitude, lon: g.coords.longitude }); say('This is about where you are.'); },
      () => say('Location was not allowed or not found.'), { timeout: 15000 });
  };
}
