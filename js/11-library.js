"use strict";
/* ================= Map library (hosted version): maps/library.json + maps/<id>/config.json ================= */
let LIB = null;
async function initLibrary(){
  try { const r = await fetch('maps/library.json', {cache:'no-cache'}); if (!r.ok) return; LIB = await r.json(); } catch(e){ return; }
  if (!LIB || !Array.isArray(LIB.maps) || !LIB.maps.length) return;
  $('#lib-sel').innerHTML = LIB.maps.map((m,i) => `<option value="${i}">${esc(m.title || m.id)}</option>`).join('');
  $('#lib-box').hidden = false;
  const want = new URLSearchParams(location.search).get('map');
  if (want){ const i = LIB.maps.findIndex(m => m.id===want); if (i>=0){ $('#lib-sel').value = i; loadFromLibrary(LIB.maps[i]); } }
}
async function loadFromLibrary(entry){
  const msg = $('#lib-msg'), btn = $('#lib-load'); msg.className = 'msg'; msg.textContent = 'Loading\u2026'; btn.disabled = true;
  const base = (entry.path || `maps/${entry.id}/`).replace(/\/?$/, '/'), missing = [];
  try {
    const cr = await fetch(base+'config.json', {cache:'no-cache'});
    if (!cr.ok) throw new Error(`Couldn\u2019t read ${base}config.json (error ${cr.status}).`);
    const cfg = await cr.json();
    const get = async name => {
      setBusy(`Downloading ${name}\u2026`);
      const r = await fetch(base+name); if (!r.ok){ missing.push(name); return null; }
      const b = await r.blob(); return new File([b], name.split('/').pop(), {type:b.type || ''});
    };
    // start fresh
    state.dem = null; state.map = null; showDemInfo(); showMapInfo(); onMapChanged();
    state.mapConfig = cfg; libraryLoading = true; GISOPT.colors = 'auto'; MSET.key = null;
    for (const k of ['n','s','w','e']){ $('#b-'+k).value = ''; } readBounds();
    if (cfg.border){ const b = cfg.border; $('#b-n').value = dms(b.n,true); $('#b-s').value = dms(b.s,true); $('#b-w').value = dms(b.w,false); $('#b-e').value = dms(b.e,false); readBounds(); }
    const F = cfg.files || {};
    if (F.dem){ const dems = (await Promise.all([].concat(F.dem).map(get))).filter(Boolean); if (dems.length) await loadDEMFiles(dems); }
    if (F.plate){ const pf = await get(F.plate); if (pf) await loadMapFile(pf); }
    if (F.gis){ const gf = await get(F.gis); if (gf) await loadGISFiles([gf]); }
    if (cfg.terrainArea){ const a = $('#area'); a.value = cfg.terrainArea; a.dispatchEvent(new Event('change')); }
    msg.className = missing.length ? 'msg err' : 'msg ok';
    msg.textContent = (missing.length ? `Loaded, but these files aren\u2019t in ${base} yet: ${missing.join(', ')}. ` : `Loaded ${entry.title || entry.id}. `) + (cfg.credit || '');
  } catch(e){ msg.className = 'msg err'; msg.textContent = e.message; }
  libraryLoading = false; setBusy(''); btn.disabled = false;
}
$('#lib-load').addEventListener('click', () => { if (LIB) loadFromLibrary(LIB.maps[+$('#lib-sel').value]); });
initLibrary();
