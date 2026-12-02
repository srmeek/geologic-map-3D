"use strict";
/* ================= Units below the lowest mapped unit, from the published cross section ================= */
// Measured from cross section A-A' (Plate 2, UGS Map 275) where beds are nearly flat; colors are the section's print colors.
const SUBSURFACE = { ephraim: [
  {sym:'Kp',  name:'Price River Formation', color:'#cbd5ae'},
  {sym:'Kc',  name:'Castlegate Sandstone',  color:'#9bb496'},
  {sym:'Kb',  name:'Blackhawk Formation',   color:'#e4da7f'},
  {sym:'Ksp', name:'Star Point Sandstone',  color:'#bfe020'},
  {sym:'Km',  name:'Mancos Shale',          color:'#9ca17e'} ] };
function subsurfaceFor(G){ if (!G) return null; const c = state.mapConfig; if (c) return (c.subsurface && c.subsurface.units && c.subsurface.units.length) ? c.subsurface.units : null; return /ephraim/i.test(G.name) ? SUBSURFACE.ephraim : null; }
function applySubsurface(G){
  G.units = G.units.filter(u => !u.subsurface);
  if (G.subOn) for (const d of subsurfaceFor(G) || [])
    G.units.push({sym:d.sym, name:d.name, age:'Cretaceous', genesis:'', rank:null, polys:[], id:G.units.length+1, cover:false, subsurface:true, color:d.color});
}
const _applyColors3 = applyColors;
applyColors = function(){
  _applyColors3(); const G = state.gis; if (!G) return; const list = subsurfaceFor(G) || [];
  for (const u of G.units) if (u.subsurface && !(G.override && G.override.has(u.sym))){ const d = list.find(x => x.sym===u.sym); if (d) u.color = d.color; }
};
const _renderModelSettings = renderModelSettings;
renderModelSettings = function(){
  const G = state.gis;
  if (G && subsurfaceFor(G) && G.subOn===undefined){ G.subOn = true; applySubsurface(G); applyColors(); MSET.key = null; updateUnitsStep(); }
  _renderModelSettings();
  if (!G || !subsurfaceFor(G)) return;
  const det = $('#mset-info details'); if (!det) return;
  const box = document.createElement('div');
  const mapped = G.units.filter(u => !u.cover && !u.subsurface), lowest = mapped.length ? mapped[mapped.length-1].sym : 'the lowest mapped unit';
  const src = (state.mapConfig && state.mapConfig.subsurface && state.mapConfig.subsurface.source) || 'cross section A\u2013A\u2032';
  box.innerHTML = `<label class="check"><input type="checkbox" id="ms-sub"${G.subOn?' checked':''}> Include the units below ${esc(lowest)} from ${esc(src)} (${subsurfaceFor(G).map(d => esc(d.sym)).join(', ')})</label>
    <p class="hint" style="margin:2px 0 0">These aren\u2019t exposed in the map area. Their thicknesses come from the published section, which is the mappers\u2019 interpretation. They appear only when the spacing is set by thicknesses.</p>`;
  det.querySelector('summary').after(box);
  $('#ms-sub').addEventListener('change', e => {
    G.subOn = e.target.checked; applySubsurface(G); applyColors(); MSET.key = null; updateUnitsStep(); renderModelSettings();
    if (state.model) renderModelInfo('The unit list changed. Rebuild the model to apply it.');
  });
};
renderModelSettings();
