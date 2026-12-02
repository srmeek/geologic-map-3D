"use strict";
/* ================= Unit colors: published palettes, editing, legend picking, color tables ================= */
// Exact print colors from the correlation chart on Plate 2 of UGS Map 275 (Ephraim quadrangle)
const PUBLISHED = { ephraim: {"Kp": "#cbd5ae", "Kc": "#9bb496", "Kb": "#e4da7f", "Ksp": "#bfe020", "Km": "#9ca17e", "Qac": "#f1f6b2", "Qal": "#fdfde4", "Qafy": "#fef5c3", "Qafc": "#faf563", "Qabc": "#f1f6b2", "Qmsh": "#f8f683", "Qms": "#faf9a3", "Qmsc": "#f8f683", "Qmt": "#f1e7b3", "Qms(g)": "#faf9a3", "Qms(nh)": "#faf9a3", "Tch": "#fbc669", "Tgu": "#fcd586", "Tgl": "#e4ba6a", "Tc": "#fbe764", "Tf": "#f9a937", "TKnh": "#e3f1a1", "Qms(c)": "#faf9a3", "Qms(f)": "#faf9a3", "Tg": "#f0c878"} };
function publishedPalette(G){ if (!G) return null; const c = state.mapConfig; if (c) return c.colors || null; if (/ephraim/i.test(G.name)) return PUBLISHED.ephraim; return null; }
function colorMode(){
  const G = state.gis, pub = publishedPalette(G), c = GISOPT.colors;
  if (c==='published' && pub) return 'published';
  if (c==='auto' && pub) return 'published';
  if ((c==='plate' || c==='auto') && state.plate) return 'plate';
  return 'palette';
}
const _applyColors = applyColors;
applyColors = function(){
  const G = state.gis; if (!G) return;
  if (colorMode()==='published'){
    const pub = publishedPalette(G); paletteColors(G.units); let n = 0;
    for (const u of G.units) if (pub[u.sym]){ u.color = pub[u.sym]; n++; }
    G.colorNote = `Published map colors for ${n} of ${G.units.length} units` + (n<G.units.length ? '; the rest use the standard palette.' : '.');
  } else _applyColors();
  if (G.override && G.override.size){ for (const u of G.units) if (G.override.has(u.sym)) u.color = G.override.get(u.sym); G.colorNote += ` ${G.override.size} set by you.`; }
};
function recolorGis(){ const G = state.gis; applyColors(); drawGis(); refreshTexture(); renderGisInfo(); updateUnitsStep();
  if (state.model) renderModelInfo('Unit colors changed. Rebuild the model to recolor the block and sections.'); }
function setUnitColor(sym, hex){ const G = state.gis; if (!G.override) G.override = new Map(); G.override.set(sym, hex); }

/* unit list with editable colors */
const _gisUnitsHTML = gisUnitsHTML;
gisUnitsHTML = function(){
  const G = state.gis;
  return `<p class="msg">${G.units.length} units from the GIS data, youngest at the top. Click a color to change it.</p>
    <details open><summary>Unit list</summary><div class="gunits">${G.units.map(u =>
      `<input type="color" class="ucol" data-sym="${esc(u.sym)}" value="${u.color}" aria-label="Color for ${esc(u.sym)}" style="width:22px;height:22px;padding:0;border:1px solid var(--line);border-radius:4px;background:none;cursor:pointer">
       <span><strong>${esc(u.sym)}</strong> ${esc(u.name)}${u.cover?' <em>surficial</em>':''}${u.subsurface?' <em>below the surface only</em>':''}</span>`).join('')}</div>
    <div class="row">${state.plate ? '<button class="btn ghost" id="col-pick">Pick colors from the map legend</button>' : ''}
      <label class="file" style="padding:5px 10px">Load color table<input type="file" id="col-load" accept=".csv,.txt,.json"></label></div>
    <div class="row"><button class="link" id="col-copy">Show color table to copy</button>${G.override && G.override.size ? '<button class="link" id="col-reset">Undo my color changes</button>' : ''}</div>
    <div id="col-msg"></div></details>`;
};
const _updateUnitsStep2 = updateUnitsStep;
updateUnitsStep = function(){
  _updateUnitsStep2();
  const m = state.map, G = state.gis; if (!(m && m.isGis && G)) return;
  document.querySelectorAll('#units-info .ucol').forEach(inp => inp.addEventListener('change', () => { setUnitColor(inp.dataset.sym, inp.value); recolorGis(); }));
  const pk = $('#col-pick'); if (pk) pk.addEventListener('click', openPicker);
  $('#col-load').addEventListener('change', async e => { const f = e.target.files[0]; e.target.value = ''; if (f) loadColorTable(await f.text()); });
  $('#col-copy').addEventListener('click', () => {
    const t = G.units.map(u => `${u.sym},${u.color}`).join('\n');
    $('#col-msg').innerHTML = `<textarea readonly rows="${Math.min(12, G.units.length)}" style="width:100%;margin-top:6px;font:12px ui-monospace,monospace;background:var(--bg);color:var(--ink);border:1px solid var(--line);border-radius:5px">${esc(t)}</textarea><p class="hint">Copy this and save it as a .csv file to reuse these colors.</p>`;
    const ta = $('#col-msg textarea'); ta.focus(); ta.select(); });
  const rs = $('#col-reset'); if (rs) rs.addEventListener('click', () => { G.override = new Map(); recolorGis(); });
};
function loadColorTable(text){
  const G = state.gis, map = new Map();
  try { const o = JSON.parse(text); for (const [k,v] of Object.entries(o)) map.set(String(k).trim(), String(v)); }
  catch(e){
    for (const line of text.split(/\r?\n/)){
      const m = line.match(/^\s*"?([^,\t;"]+)"?\s*[,\t;]\s*(#?[0-9a-f]{6}\b|\d{1,3}\s*[,\t; ]\s*\d{1,3}\s*[,\t; ]\s*\d{1,3})/i); if (!m) continue;
      let v = m[2].trim();
      if (/^\d/.test(v) && !/^#?[0-9a-f]{6}$/i.test(v)){ const n = v.split(/[^\d]+/).map(Number); v = hex(...n.map(x => Math.max(0, Math.min(255, x)))); }
      map.set(m[1].trim(), v[0]==='#' ? v : '#'+v);
    }
  }
  let n = 0; for (const u of G.units) if (map.has(u.sym)){ setUnitColor(u.sym, map.get(u.sym).toLowerCase()); n++; }
  recolorGis();
  $('#col-msg').innerHTML = `<p class="msg ${n ? 'ok' : 'err'}">${n ? `Applied colors for ${n} of ${G.units.length} units.` : 'No unit symbols in that file matched this map. Each line should read like: Tf,#f9a937'}</p>`;
}

/* picking colors from legend swatches on the map image */
const pkm = document.createElement('div'); pkm.className = 'modal'; pkm.id = 'pick-modal';
pkm.innerHTML = `<div class="stage" id="pk-stage"><canvas id="pk-canvas"></canvas><div class="tip">Select a unit at right, then click its swatch in the legend. Scroll to zoom, drag to pan.</div></div>
  <div class="gpanel"><h2>Pick colors from the map legend</h2><p class="hint">Clicking samples the middle color of a small patch, ignoring dark lettering, so you can click right on a swatch label.</p>
  <div class="ulist" id="pk-list"></div><div class="foot"><button class="btn" id="pk-done">Done</button></div></div>`;
document.body.appendChild(pkm);
const pk = {s:1, tx:0, ty:0, sel:0, drag:null}, pkc = $('#pk-canvas'), pks = $('#pk-stage'), pkx = pkc.getContext('2d');
function openPicker(){ pkm.classList.add('open'); pk.sel = 0; requestAnimationFrame(() => { pkFit(); pkList(); }); }
function pkSize(){ const r = pks.getBoundingClientRect(), dpr = window.devicePixelRatio||1; pkc.width = Math.round(r.width*dpr); pkc.height = Math.round(r.height*dpr); return r; }
function pkFit(){ const c = state.plate.canvas, r = pkSize(); pk.s = Math.min(r.width/c.width, r.height/c.height)*0.95; pk.tx = (r.width-c.width*pk.s)/2; pk.ty = (r.height-c.height*pk.s)/2; pkDraw(); }
function pkDraw(){ const c = state.plate && state.plate.canvas; if (!c) return; const dpr = window.devicePixelRatio||1;
  pkx.setTransform(1,0,0,1,0,0); pkx.clearRect(0,0,pkc.width,pkc.height); pkx.setTransform(dpr*pk.s,0,0,dpr*pk.s,dpr*pk.tx,dpr*pk.ty);
  pkx.imageSmoothingEnabled = pk.s<2; pkx.drawImage(c,0,0); }
function pkList(){
  const G = state.gis;
  $('#pk-list').innerHTML = G.units.map((u,i) => `<div class="unit${i===pk.sel?' sel':''}" data-i="${i}" style="grid-template-columns:26px 1fr"><span class="sw" style="background:${u.color}"></span><span><strong>${esc(u.sym)}</strong> <span style="color:var(--muted)">${esc(u.name)}</span></span></div>`).join('');
  document.querySelectorAll('#pk-list .unit').forEach(el => el.addEventListener('click', () => { pk.sel = +el.dataset.i; pkList(); }));
  const s = document.querySelector('#pk-list .unit.sel'); if (s) s.scrollIntoView({block:'nearest'});
}
function pkSample(px, py){
  const c = state.plate.canvas, R = 4, x0 = Math.max(0, Math.round(px)-R), y0 = Math.max(0, Math.round(py)-R);
  const d = c.getContext('2d').getImageData(x0, y0, 2*R+1, 2*R+1).data, ch = [[],[],[]];
  for (let i=0;i<d.length;i+=4){ if ((d[i]+d[i+1]+d[i+2])/3 < 95) continue; ch[0].push(d[i]); ch[1].push(d[i+1]); ch[2].push(d[i+2]); }
  if (!ch[0].length) return null; return hex(...ch.map(a => { a.sort((p,q)=>p-q); return a[a.length>>1]; }));
}
pks.addEventListener('wheel', e => { e.preventDefault(); const r = pks.getBoundingClientRect(), mx = e.clientX-r.left, my = e.clientY-r.top;
  const ns = Math.min(40, Math.max(0.02, pk.s*Math.exp(-e.deltaY*0.0015))); pk.tx = mx-(mx-pk.tx)*ns/pk.s; pk.ty = my-(my-pk.ty)*ns/pk.s; pk.s = ns; pkDraw(); }, {passive:false});
pks.addEventListener('pointerdown', e => { pks.setPointerCapture(e.pointerId); pk.drag = {x:e.clientX, y:e.clientY, tx:pk.tx, ty:pk.ty, moved:false}; });
pks.addEventListener('pointermove', e => { const d = pk.drag; if (!d) return; const dx = e.clientX-d.x, dy = e.clientY-d.y;
  if (Math.hypot(dx,dy)>4) d.moved = true; if (d.moved){ pk.tx = d.tx+dx; pk.ty = d.ty+dy; pkDraw(); } });
pks.addEventListener('pointerup', e => { const d = pk.drag; pk.drag = null; if (!d || d.moved) return;
  const r = pks.getBoundingClientRect(), x = (e.clientX-r.left-pk.tx)/pk.s, y = (e.clientY-r.top-pk.ty)/pk.s, G = state.gis, u = G.units[pk.sel];
  const c = state.plate.canvas; if (!u || x<0 || y<0 || x>=c.width || y>=c.height) return;
  const col = pkSample(x, y); if (!col) return; setUnitColor(u.sym, col); u.color = col;
  pk.sel = Math.min(G.units.length-1, pk.sel+1); pkList(); });
window.addEventListener('resize', () => { if (pkm.classList.contains('open')){ pkSize(); pkDraw(); } });
$('#pk-done').addEventListener('click', () => { pkm.classList.remove('open'); recolorGis(); });
