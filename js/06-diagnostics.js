"use strict";
/* ================= Model diagnostics ================= */
const DOPT = { points:false, surface:'map' };
let diagGroup = null;
const SURF_COLORS = ['#e6194b','#3cb44b','#4363d8','#f58231','#911eb4','#42d4f4','#f032e6','#bfef45','#469990','#9a6324'];
function clearDiag(){
  if (!diagGroup) return; group.remove(diagGroup);
  diagGroup.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); }); diagGroup = null;
}
function drawDiag(){
  clearDiag(); const M = state.model, g = state.grid; if (!M || !g || !DOPT.points) return;
  diagGroup = new THREE.Group(); const D = M.D, pos = [], col = [];
  D.raw.forEach((a,k) => { const c = new THREE.Color(SURF_COLORS[k%SURF_COLORS.length]);
    for (const p of a){ pos.push(p[0]*1000, p[2]*1000-g.base+4, -p[1]*1000); col.push(c.r, c.g, c.b); } });
  const pg = new THREE.BufferGeometry(); pg.setAttribute('position', new THREE.Float32BufferAttribute(pos,3)); pg.setAttribute('color', new THREE.Float32BufferAttribute(col,3));
  const pts = new THREE.Points(pg, new THREE.PointsMaterial({size:6, sizeAttenuation:false, vertexColors:true, depthTest:false}));
  pts.renderOrder = 10; diagGroup.add(pts);
  const span = Math.max(g.xm[g.nx-1]-g.xm[0], g.ym[0]-g.ym[g.ny-1]), r = span/110;
  for (const o of D.grads){
    const n = new THREE.Vector3(o.g[0], o.g[2], -o.g[1]).normalize();
    const disk = new THREE.Mesh(new THREE.CircleGeometry(r, 28), new THREE.MeshBasicMaterial({color:0x1a1a1a, transparent:true, opacity:0.8, side:THREE.DoubleSide, depthTest:false}));
    disk.quaternion.setFromUnitVectors(new THREE.Vector3(0,0,1), n);
    disk.position.set(o.o[0]*1000, o.o[2]*1000-g.base+r*0.3, -o.o[1]*1000); disk.renderOrder = 11; diagGroup.add(disk);
    const lg = new THREE.BufferGeometry().setFromPoints([disk.position.clone(), disk.position.clone().addScaledVector(n, r*1.6)]);
    const ln = new THREE.Line(lg, new THREE.LineBasicMaterial({color:0xffffff, depthTest:false})); ln.renderOrder = 12; diagGroup.add(ln);
  }
  group.add(diagGroup);
}
/* modeled bedrock at the land surface, and where it disagrees with the map */
async function computeSurface(M){
  const G = state.gis, g = state.grid, d = state.dem, base = G.canvas;
  const sc = Math.min(1, 420/Math.max(base.width, base.height)), W = Math.max(1, Math.round(base.width*sc)), H = Math.max(1, Math.round(base.height*sc));
  const t = transformer(G.crs, d.crs), X0=g.xm[0], X1=g.xm[g.nx-1], YN=g.ym[0], YS=g.ym[g.ny-1];
  const P = M.D.pos;
  const mc = document.createElement('canvas'); mc.width = W; mc.height = H; const mx = mc.getContext('2d'), mi = mx.createImageData(W,H);
  const fc = document.createElement('canvas'); fc.width = W; fc.height = H; const fx = fc.getContext('2d'), fi = fx.createImageData(W,H);
  let tot = 0, bad = 0; const perUnit = new Map();
  for (let j=0;j<H;j++){
    for (let i=0;i<W;i++){
      const x = G.bbox[0]+(i+0.5)/sc*G.px, y = G.bbox[3]-(j+0.5)/sc*G.px, m = g.fwd(...t([x,y]));
      if (m[0]<X0 || m[0]>X1 || m[1]>YN || m[1]<YS) continue;
      const u = modelUnitAt(M, m[0], m[1], terrainZ(g, m[0], m[1])), c = M.colors.get(u.id) || [200,200,200], k = 4*(j*W+i);
      mi.data[k]=c[0]; mi.data[k+1]=c[1]; mi.data[k+2]=c[2]; mi.data[k+3]=255;
      const id = unitIdAt(x,y); if (!P.has(id)) continue; tot++;
      const s = perUnit.get(id) || [0,0]; s[0]++;
      if (P.get(u.id)!==P.get(id)){ bad++; s[1]++; fi.data[k]=225; fi.data[k+1]=30; fi.data[k+2]=40; fi.data[k+3]=215; }
      perUnit.set(id, s);
    }
    if (j%15===14){ setBusy(`Checking the model against the map\u2026 ${Math.round(100*j/H)}%`); await tick(); }
  }
  mx.putImageData(mi,0,0); fx.putImageData(fi,0,0);
  const comp = (over, fade) => { const o = document.createElement('canvas'); o.width = base.width; o.height = base.height; const c = o.getContext('2d');
    c.drawImage(base,0,0); if (fade){ c.fillStyle = 'rgba(255,255,255,.55)'; c.fillRect(0,0,o.width,o.height); }
    c.imageSmoothingEnabled = false; c.drawImage(over, 0, 0, o.width, o.height); return o; };
  M.surf = {model:comp(mc,false), misfit:comp(fc,true), pct: tot ? 1-bad/tot : null, perUnit};
}
async function setSurface(v){
  DOPT.surface = v; const M = state.model;
  if (v!=='map' && M && !M.surf){ setBusy('Checking the model against the map\u2026'); await tick(); try { await computeSurface(M); } catch(e){} setBusy(''); }
  refreshTexture(); renderDiag();
}
function renderDiag(){
  let el = $('#diag-info');
  if (!el){ el = document.createElement('div'); el.id = 'diag-info'; $('#model-info').after(el); }
  const M = state.model; if (!M){ el.innerHTML = ''; return; }
  const D = M.D, known = M.known, sv = M.sv;
  const rows = known.map((k,i) => {
    const thick = i ? (sv[known[i-1]]-sv[k])*1000 : null, bad = thick!=null && thick<=0 && !D.values;
    const a = D.above[k] || D.stack[k], b = D.below[k] || D.stack[k+1];
    return `<span><span class="sw" style="display:inline-block;width:10px;height:10px;border-radius:50%;background:${SURF_COLORS[k%SURF_COLORS.length]};margin-right:6px"></span>Base of ${esc(a.sym)} on ${esc(b.sym)}</span>
      <span${bad ? ' style="color:var(--err);font-weight:600"' : ''}>${D.ifaces[k].length} pts${thick==null ? '' : bad ? ', out of order' : `, ${fmt(thick)} m below`}</span>`;
  }).join('');
  const big = M.S.gam.filter(([,gm]) => Math.abs(gm)>0.3).map(([fi,gm]) => `Fault ${D.faults[fi].id} (about ${fmt(Math.abs(gm)*1000)} m)`);
  const pu = M.surf ? [...M.surf.perUnit.entries()].filter(([,s]) => s[0]>30).map(([id,s]) => [state.gis.units.find(u => u.id===id), 1-s[1]/s[0]]).sort((p,q) => p[1]-q[1]) : [];
  el.innerHTML = `<details open style="margin-top:12px"><summary>Diagnostics</summary>
    <label class="check"><input type="checkbox" id="d-pts"${DOPT.points?' checked':''}> Show the input data in 3D: contact points by surface, bedding as disks with a white pole</label>
    <div class="clist">${rows}</div>
    <p class="hint" style="margin-top:6px">Distances are the modeled stratigraphic spacing to the surface above. A surface marked out of order sits above one that should be younger, which is what scrambles the model.</p>
    <div class="field"><label for="d-surf">Show on the terrain</label><select id="d-surf">
      <option value="map">Mapped geology</option><option value="model">Modeled bedrock (surficial cover removed)</option><option value="misfit">Where the model disagrees with the map (red)</option></select></div>
    ${pu.length ? `<p class="hint" style="margin:6px 0 2px">Match by mapped unit, worst first:</p><div class="clist">${pu.map(([u,p]) => `<span>${esc(u ? u.sym : '?')}</span><span>${Math.round(p*100)}%</span>`).join('')}</div>` : ''}
    ${big.length ? `<p class="msg err">Unusually large fault offsets, which can mean a fault is absorbing misfit from elsewhere: ${big.join(', ')}.</p>` : ''}
  </details>`;
  $('#d-surf').value = DOPT.surface;
  $('#d-pts').addEventListener('change', e => { DOPT.points = e.target.checked; drawDiag(); });
  $('#d-surf').addEventListener('change', e => setSurface(e.target.value));
}
/* hooks */
const _renderModelInfo = renderModelInfo;
renderModelInfo = function(err){ _renderModelInfo(err); renderDiag(); };
const _showModel = showModel;
showModel = function(){ _showModel(); drawDiag(); };
const _buildMesh3 = buildMesh;
buildMesh = function(g, refit){ diagGroup = null; _buildMesh3(g, refit); if (!state.model) clearDiag(); };
const _displayCanvas2 = displayCanvas;
displayCanvas = function(){ const m = state.map, M = state.model;
  if (m && m.isGis && M && M.surf && DOPT.surface!=='map') return DOPT.surface==='model' ? M.surf.model : M.surf.misfit;
  return _displayCanvas2(); };
const _buildModel = buildModel;
buildModel = async function(){ await _buildModel(); const M = state.model; if (M && DOPT.surface!=='map'){ await computeSurface(M); setBusy(''); refreshTexture(); renderDiag(); } };
renderDiag();
