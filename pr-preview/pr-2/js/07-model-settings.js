"use strict";
/* ================= Model settings: lumping, thicknesses, cleanup, weighting ================= */
const MSET = { lump:new Set(), thick:new Map(), mode:'free', clean:true, bedW:'normal', key:null };
// Plate 2 stratigraphic column, Ephraim quadrangle (meters). "total" applies when an undivided unit is lumped with its members.
const EPH_THICK = { alone:{Tch:15, Tg:200, Tgu:50, Tgl:150, Tc:370, Tcg:60, Tf:225, TKnh:439, Kp:213, Kc:87, Kb:298, Ksp:151}, total:{Tg:200, Tc:430} };
const normName = s => (s||'').toLowerCase().replace(/[^a-z ]/g,' ').replace(/\s+/g,' ').trim();
function parentIn(members){ return members.find(p => { const pn = normName(p.name); return pn.length>5 && members.every(c => c===p || normName(c.name).includes(pn)); }); }
function modelGroups(G){
  const st = modelStack(G), groups = [];
  for (const u of st){ if (groups.length && MSET.lump.has(u.id)) groups[groups.length-1].members.push(u); else groups.push({members:[u]}); }
  for (const gr of groups){ gr.rep = parentIn(gr.members) || gr.members[0]; gr.key = gr.members[0].id; }
  return groups;
}
function defaultThick(gr){
  const TT = thickTable(); if (!TT) return null;
  const p = gr.members.length>1 ? parentIn(gr.members) : null;
  if (p && TT.total && TT.total[p.sym]!=null) return TT.total[p.sym];
  let s = 0; for (const u of gr.members){ const t = (TT.alone||{})[u.sym]; if (t==null) return null; s += t; } return s;
}
function thickTable(){ const c = state.mapConfig; if (c) return c.thickness || null; return state.gis && /ephraim/i.test(state.gis.name) ? EPH_THICK : null; }
function modelValues(groups){
  if (MSET.mode!=='thick') return null;
  const v = []; let z = 0;
  for (let k=0;k<groups.length-1;k++){ const t = MSET.thick.get(groups[k].key); if (!(t>0)) return null; z -= t/1000; v.push(z); }
  return v;
}
function initModelSettings(){
  const G = state.gis; if (!G){ MSET.key = null; return; }
  const key = G.name+'|'+G.units.map(u => u.sym).join(','); if (MSET.key===key) return;
  MSET.key = key; MSET.lump = new Set(); MSET.thick = new Map();
  // lump units with the group above when the names show they belong together (members and their undivided formation)
  const st = modelStack(G); let cur = [];
  for (const u of st){
    const un = normName(u.name);
    const joins = cur.length && cur.some(c => { const cn = normName(c.name); return (cn.length>5 && un.includes(cn)) || (un.length>5 && cn.includes(un)); });
    if (joins){ MSET.lump.add(u.id); cur.push(u); } else cur = [u];
  }
  fillThickDefaults();
  const gs = modelGroups(G); MSET.mode = gs.slice(0,-1).every(gr => MSET.thick.get(gr.key)>0) ? 'thick' : 'free';
}
function fillThickDefaults(){ for (const gr of modelGroups(state.gis)) if (!MSET.thick.has(gr.key)){ const t = defaultThick(gr); if (t!=null) MSET.thick.set(gr.key, t); } }
function renderModelSettings(){
  let el = $('#mset-info');
  if (!el){ el = document.createElement('div'); el.id = 'mset-info'; $('#model-info').before(el); }
  const G = state.gis; if (!G){ el.innerHTML = ''; return; }
  initModelSettings();
  const wasOpen = el.querySelector('details') ? el.querySelector('details').open : !state.model;
  const st = modelStack(G), gs = modelGroups(G), firstOf = new Set(gs.map(gr => gr.key)), last = gs[gs.length-1];
  const missing = gs.slice(0,-1).some(gr => !(MSET.thick.get(gr.key)>0));
  el.innerHTML = `<details${wasOpen ? ' open' : ''} style="margin-bottom:10px"><summary>Model settings</summary>
    <p class="hint" style="margin-top:6px">Join units that should be modeled as one (members with their undivided formation), and give each unit or group a typical thickness. Youngest at the top.</p>
    <div class="mtab">${st.map((u,i) => {
      const gr = gs.find(x => x.members.includes(u)), first = firstOf.has(u.id), isLast = gr===last;
      return `<label class="mj" title="Join with the unit above"><input type="checkbox" data-lump="${u.id}"${MSET.lump.has(u.id)?' checked':''}${i===0?' disabled':''}>${i===0?'':'join'}</label>
        <span${first?'':' style="padding-left:14px"'}><strong>${esc(u.sym)}</strong> <span style="color:var(--muted)">${esc(u.name)}</span></span>
        <span>${first ? (isLast ? '<em style="color:var(--muted);font-style:normal">base not modeled</em>' : `<input type="text" inputmode="numeric" data-thick="${gr.key}" value="${MSET.thick.get(gr.key) ?? ''}" placeholder="m" aria-label="Thickness in meters" style="width:64px"> m`) : ''}</span>`;
    }).join('')}</div>
    <div class="field"><label for="ms-mode">Spacing between surfaces</label><select id="ms-mode">
      <option value="thick">Set by the thicknesses above (keeps surfaces in order)</option><option value="free">Solved freely from the contacts</option></select></div>
    ${MSET.mode==='thick' && missing ? '<p class="msg err">Fill in every thickness, or the model will solve the spacing freely.</p>' : ''}
    <label class="check"><input type="checkbox" id="ms-clean"${MSET.clean?' checked':''}> Leave out contact points within 100 m of faults or 60 m of surficial deposits</label>
    <div class="field"><label for="ms-bed">Weight on bedding measurements</label><select id="ms-bed">
      <option value="strong">Strong</option><option value="normal">Normal</option><option value="weak">Weak (contacts matter more)</option></select></div>
    ${state.mapConfig ? (state.mapConfig.thicknessNote ? `<p class="hint">${esc(state.mapConfig.thicknessNote)}</p>` : '') : /ephraim/i.test(G.name) ? '<p class="hint">Default thicknesses come from the stratigraphic column on Plate 2: Crazy Hollow about 15 m, upper Green River 37\u201367 m, lower Green River 120+ m, Colton 430+ m, Flagstaff 150\u2013300 m.</p>' : ''}
    ${state.model ? '<p class="hint">Changes take effect when you rebuild the model.</p>' : ''}
  </details>`;
  $('#ms-mode').value = MSET.mode; $('#ms-bed').value = MSET.bedW;
  el.querySelectorAll('[data-lump]').forEach(cb => cb.addEventListener('change', () => {
    const id = +cb.dataset.lump; if (cb.checked) MSET.lump.add(id); else MSET.lump.delete(id);
    const keep = new Map(modelGroups(G).filter(gr => gr.members.length===1 && MSET.thick.has(gr.key)).map(gr => [gr.key, MSET.thick.get(gr.key)]));
    MSET.thick = keep; fillThickDefaults(); renderModelSettings(); }));
  el.querySelectorAll('[data-thick]').forEach(inp => inp.addEventListener('change', () => {
    const v = parseFloat(inp.value); if (v>0) MSET.thick.set(+inp.dataset.thick, v); else MSET.thick.delete(+inp.dataset.thick); renderModelSettings(); }));
  $('#ms-mode').addEventListener('change', e => { MSET.mode = e.target.value; renderModelSettings(); });
  $('#ms-clean').addEventListener('change', e => { MSET.clean = e.target.checked; });
  $('#ms-bed').addEventListener('change', e => { MSET.bedW = e.target.value; });
}
const _renderModelInfo2 = renderModelInfo;
renderModelInfo = function(err){ _renderModelInfo2(err); renderModelSettings(); };
renderModelSettings();
