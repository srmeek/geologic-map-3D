"use strict";
/* ================= Stage 3a: fault surfaces ================= */
state.faults = null;
const FOPT = { show:true, edges:true, opacity:0.6, terrainOpacity:1, sel:null };
const D2R = Math.PI/180;
let faultGroup = null;
renderer.localClippingEnabled = true;

function unitIdAt(x, y){
  const G = state.gis; if (!G || !G.ids) return 0;
  const c = Math.floor((x-G.bbox[0])/G.px), r = Math.floor((G.bbox[3]-y)/G.px);
  return (c<0 || r<0 || c>=G.cw || r>=G.ch) ? 0 : G.ids[r*G.cw+c];
}
function compass(az){ return ['north','northeast','east','southeast','south','southwest','west','northwest'][Math.round((((az%360)+360)%360)/45)%8]; }

/* join mapped segments into faults: segments meeting end to end continue the same fault;
   at junctions, the straightest pair continues and the rest end there */
function joinFaults(G){
  const segs = [];
  for (const l of G.lines) if (l.kind==='fault') for (const a of l.parts) if (a.length>=4) segs.push({a, cert:l.cert});
  const tol = 20, nodes = [];
  const node = (x,y) => { for (let i=0;i<nodes.length;i++) if (Math.hypot(nodes[i].x-x, nodes[i].y-y)<tol) return i; nodes.push({x, y, ends:[]}); return nodes.length-1; };
  segs.forEach((s,i) => { const a=s.a, n=a.length; nodes[node(a[0],a[1])].ends.push([i,0]); nodes[node(a[n-2],a[n-1])].ends.push([i,1]); });
  const into = (s,e) => { // unit vector from the end point into the segment, over up to ~60 m
    const a = segs[s].a, n = a.length/2, k = e===0 ? 0 : n-1, dir = e===0 ? 1 : -1;
    let m = k, L = 0; while (m+dir>=0 && m+dir<n && L<60){ m += dir; L = Math.hypot(a[2*m]-a[2*k], a[2*m+1]-a[2*k+1]); }
    const dx = a[2*m]-a[2*k], dy = a[2*m+1]-a[2*k+1], d = Math.hypot(dx,dy) || 1; return [dx/d, dy/d];
  };
  const link = new Map();
  for (const nd of nodes){
    const E = nd.ends; if (E.length<2) continue;
    const pairs = [];
    for (let i=0;i<E.length;i++) for (let j=i+1;j<E.length;j++){
      if (E[i][0]===E[j][0]) continue;
      const u = into(...E[i]), v = into(...E[j]), dot = u[0]*v[0]+u[1]*v[1];
      if (dot < (E.length===2 ? 0.5 : -0.5)) pairs.push([dot, E[i], E[j]]);
    }
    pairs.sort((p,q) => p[0]-q[0]); const used = new Set();
    for (const [,p,q] of pairs){ const kp=p.join(), kq=q.join(); if (used.has(kp) || used.has(kq)) continue; used.add(kp); used.add(kq); link.set(kp, q); link.set(kq, p); }
  }
  const done = new Uint8Array(segs.length), out = [];
  for (let i=0;i<segs.length;i++){
    if (done[i]) continue;
    let s = i, e = 0, guard = 0;
    while (link.has(`${s},${e}`) && guard++<segs.length){ const [s2,e2] = link.get(`${s},${e}`); if (s2===i) break; s = s2; e = 1-e2; }
    const pts = []; let len = 0; const cert = {located:0, approx:0, concealed:0};
    let cs = s, ce = e;
    while (true){
      done[cs] = 1; const a = segs[cs].a, n = a.length/2;
      const idx = ce===0 ? [...Array(n).keys()] : [...Array(n).keys()].reverse();
      let segLen = 0;
      idx.forEach((k,m) => { if (m===0 && pts.length) return; const x=a[2*k], y=a[2*k+1];
        if (pts.length){ segLen += Math.hypot(x-pts[pts.length-2], y-pts[pts.length-1]); } pts.push(x, y); });
      len += segLen; cert[segs[cs].cert] += segLen;
      const nx = link.get(`${cs},${1-ce}`); if (!nx || done[nx[0]]) break;
      cs = nx[0]; ce = nx[1];
    }
    if (len>=30) out.push({pts:new Float64Array(pts), length:len, cert});
  }
  return {list:out.sort((p,q) => q.length-p.length).map((f,i) => Object.assign(f, {id:i+1})), nSeg:segs.length};
}
function eachStep(f, step, fn){ // walk along a fault every `step` meters: fn(x, y, tx, ty)
  const a = f.pts; let carry = 0;
  for (let i=2;i<a.length;i+=2){
    const x0=a[i-2], y0=a[i-1], dx=a[i]-x0, dy=a[i+1]-y0, L=Math.hypot(dx,dy); if (!L) continue;
    let t = step-carry; while (t<=L){ fn(x0+dx*t/L, y0+dy*t/L, dx/L, dy/L); t += step; }
    carry = L-(t-step);
  }
}
function assignSides(F, G){
  for (const f of F){
    f.ball = 0; f.strata = [0,0]; let nx = 0, ny = 0;
    eachStep(f, 25, (x,y,tx,ty) => { nx -= ty; ny += tx; });
    f.leftAz = Math.atan2(nx, ny)/D2R;
    eachStep(f, 80, (x,y,tx,ty) => {
      const lx=-ty, ly=tx, uL = unitIdAt(x+lx*50, y+ly*50), uR = unitIdAt(x-lx*50, y-ly*50);
      if (!uL || !uR || uL===uR) return; const A = G.units[uL-1], B = G.units[uR-1];
      if (!A || !B || A.cover || B.cover) return; f.strata[uL<uR ? 0 : 1]++;
    });
  }
  for (const b of G.balls || []){
    let best = null;
    for (const f of F){ const a = f.pts;
      for (let i=2;i<a.length;i+=2){
        const x0=a[i-2], y0=a[i-1], dx=a[i]-x0, dy=a[i+1]-y0, L2=dx*dx+dy*dy; if (!L2) continue;
        let t = ((b.x-x0)*dx+(b.y-y0)*dy)/L2; t = Math.max(0, Math.min(1, t));
        const d = Math.hypot(x0+t*dx-b.x, y0+t*dy-b.y), L = Math.sqrt(L2);
        if (!best || d<best.d) best = {d, f, tx:dx/L, ty:dy/L};
      } }
    if (best && best.d<40){ const bx = Math.sin(b.az*D2R), by = Math.cos(b.az*D2R); best.f.ball += (bx*(-best.ty) + by*best.tx) > 0 ? 1 : -1; }
  }
  for (const f of F){
    const [l, r] = f.strata, tot = l+r;
    if (f.ball){ f.side = Math.sign(f.ball); f.sideSrc = 'ball'; }
    else if (tot>=2 && Math.abs(l-r)/tot>=0.5){ f.side = l>r ? 1 : -1; f.sideSrc = 'strata'; }
    else { f.side = 0; f.sideSrc = 'none'; }
    f.dip = null;
  }
}
/* Faults mapped to the edge of the quadrangle usually stop a few meters short of the boundary line.
   Extend those ends straight outward so the fault reaches (and is clipped by) the block sides. */
function extendToBorder(F, G){
  const B = []; for (const l of G.lines) if (l.kind==='boundary') for (const a of l.parts) B.push(a);
  const [bx0,by0,bx1,by1] = G.bbox;
  const distB = (x,y) => {
    if (!B.length) return Math.min(x-bx0, bx1-x, y-by0, by1-y);
    let best = Infinity;
    for (const a of B) for (let i=2;i<a.length;i+=2){
      const x0=a[i-2], y0=a[i-1], dx=a[i]-x0, dy=a[i+1]-y0, L2=dx*dx+dy*dy; if (!L2) continue;
      let t = ((x-x0)*dx+(y-y0)*dy)/L2; t = Math.max(0, Math.min(1, t));
      best = Math.min(best, Math.hypot(x0+t*dx-x, y0+t*dy-y));
    }
    return best;
  };
  for (const f of F){
    const a = Array.from(f.pts); f.extended = 0;
    for (const atEnd of [false, true]){
      const n = a.length/2, k = atEnd ? n-1 : 0, step = atEnd ? -1 : 1;
      const ex = a[2*k], ey = a[2*k+1]; if (distB(ex, ey) > 60) continue;
      let m = k, L = 0; while (m+step>=0 && m+step<n && L<80){ m += step; L = Math.hypot(a[2*m]-ex, a[2*m+1]-ey); }
      const dx = ex-a[2*m], dy = ey-a[2*m+1], d = Math.hypot(dx,dy); if (!d) continue;
      const nx = ex+dx/d*400, ny = ey+dy/d*400;
      if (atEnd) a.push(nx, ny); else a.unshift(nx, ny);
      f.extended++;
    }
    if (f.extended) f.pts = new Float64Array(a);
  }
}
function buildFaultModel(){
  const G = state.gis;
  if (!G){ state.faults = null; clearFaults3D(); renderFaultsInfo(); return; }
  const {list, nSeg} = joinFaults(G);
  assignSides(list, G);
  extendToBorder(list, G);
  const cfg = state.mapConfig, eph = !cfg && /ephraim/i.test(G.name);
  state.faults = {list, nSeg, dip: (cfg && cfg.faultDip) || (eph ? 83 : 60),
    dipNote: (cfg && cfg.faultDipNote) || (eph ? 'Set to 83°, the dip of every fault drawn in this map’s cross section A–A′.' : 'Set to 60°, a typical dip for normal faults. Adjust it if the map’s cross sections show otherwise.')};
  FOPT.sel = null; renderFaultsInfo();
}

/* ---- 3D fault surfaces ---- */
function clearFaults3D(){
  if (!faultGroup) return; group.remove(faultGroup);
  faultGroup.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); });
  faultGroup = null;
}
function terrainZ(g, xm, ym){
  const fx = (xm-g.xm[0])/(g.xm[g.nx-1]-g.xm[0])*(g.nx-1), fy = (g.ym[0]-ym)/(g.ym[0]-g.ym[g.ny-1])*(g.ny-1);
  const i = Math.max(0, Math.min(g.nx-2, Math.floor(fx))), j = Math.max(0, Math.min(g.ny-2, Math.floor(fy)));
  const tx = Math.max(0, Math.min(1, fx-i)), ty = Math.max(0, Math.min(1, fy-j)), H = g.h, n = g.nx;
  return (H[j*n+i]*(1-tx) + H[j*n+i+1]*tx)*(1-ty) + (H[(j+1)*n+i]*(1-tx) + H[(j+1)*n+i+1]*tx)*ty;
}
function faultColor(f){ return f.id===FOPT.sel ? '#f2b33d' : f.side ? '#161616' : '#5e5e5e'; }
function drawFaults3D(){
  clearFaults3D();
  const F = state.faults, g = state.grid, d = state.dem, G = state.gis;
  if (!F || !g || !g.fwd || !d || !d.crs || !G) return;
  let toDem; try { toDem = transformer(G.crs, d.crs); } catch(e){ return; }
  const x0 = g.xm[0], x1 = g.xm[g.nx-1], yN = g.ym[0], yS = g.ym[g.ny-1];
  const planes = [new THREE.Plane(new THREE.Vector3(1,0,0), -x0), new THREE.Plane(new THREE.Vector3(-1,0,0), x1),
    new THREE.Plane(new THREE.Vector3(0,0,1), yN), new THREE.Plane(new THREE.Vector3(0,0,-1), -yS)];
  faultGroup = new THREE.Group();
  const span = Math.max(x1-x0, yN-yS), hw = span/650, eps = hw*0.4, mg = hw*3;
  const edgePlanes = [new THREE.Plane(new THREE.Vector3(1,0,0), -x0+mg), new THREE.Plane(new THREE.Vector3(-1,0,0), x1+mg),
    new THREE.Plane(new THREE.Vector3(0,0,1), yN+mg), new THREE.Plane(new THREE.Vector3(0,0,-1), -yS+mg)];
  const faces = [{axis:0, v:x0, out:-1}, {axis:0, v:x1, out:1}, {axis:2, v:-yN, out:-1}, {axis:2, v:-yS, out:1}];
  for (const f of F.list){
    const P = [];
    P.push(g.fwd(...toDem([f.pts[0], f.pts[1]])));
    eachStep(f, 25, (x,y) => P.push(g.fwd(...toDem([x,y]))));
    const n0 = f.pts.length; P.push(g.fwd(...toDem([f.pts[n0-2], f.pts[n0-1]])));
    const n = P.length; if (n<2) continue;
    const dip = (f.dip ?? F.dip)*D2R, cot = f.side && dip<89.9*D2R ? 1/Math.tan(dip) : 0;
    const pos = new Float32Array(n*6);
    for (let k=0;k<n;k++){
      const a = P[Math.max(0,k-1)], b = P[Math.min(n-1,k+1)], tx = b[0]-a[0], ty = b[1]-a[1], tl = Math.hypot(tx,ty) || 1;
      const hx = f.side*(-ty/tl), hy = f.side*(tx/tl);
      const [xm, ym] = P[k], zTop = terrainZ(g, xm, ym) - g.base + 3, off = zTop*cot;
      pos.set([xm, zTop, -ym, xm+hx*off, 0, -(ym+hy*off)], k*6);
    }
    const idx = [];
    for (let k=0;k<n-1;k++){ const a=2*k, b=a+1, c=a+2, e=a+3; idx.push(a,b,c, c,b,e); }
    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(pos,3)); geom.setIndex(idx); geom.computeVertexNormals();
    const mesh = new THREE.Mesh(geom, new THREE.MeshLambertMaterial({color:new THREE.Color(faultColor(f)), transparent:true,
      opacity: f.id===FOPT.sel ? Math.min(1, FOPT.opacity+0.25) : FOPT.opacity, side:THREE.DoubleSide, depthWrite:false, clippingPlanes:planes}));
    mesh.userData.fault = f; mesh.userData.kind = 'surface'; mesh.renderOrder = 2; mesh.visible = FOPT.show; faultGroup.add(mesh);
    // where the fault cuts the block: the four sides and the base, drawn as thin ribbons
    const V = i => [pos[3*i], pos[3*i+1], pos[3*i+2]], rib = [];
    for (const S of faces) for (let k=0;k<n-1;k++){
      const a=2*k, tris = [[a,a+1,a+2],[a+2,a+1,a+3]];
      for (const t of tris){
        const P3 = t.map(V), dd = P3.map(p => p[S.axis]-S.v), hit = [];
        for (let q=0;q<3;q++){ const r=(q+1)%3; if ((dd[q]<0)!==(dd[r]<0)){ const s = dd[q]/(dd[q]-dd[r]); hit.push(P3[q].map((x,ii) => x+(P3[r][ii]-x)*s)); } }
        if (hit.length===2) rib.push([hit[0], hit[1], S.axis, S.out]);
      }
    }
    for (let k=0;k<n-1;k++) rib.push([V(2*k+1), V(2*k+3), 1, -1]);
    const ep = [];
    for (const [A,B,axis,out] of rib){
      const nv = [0,0,0]; nv[axis] = out;
      const u = [B[0]-A[0], B[1]-A[1], B[2]-A[2]], w = [u[1]*nv[2]-u[2]*nv[1], u[2]*nv[0]-u[0]*nv[2], u[0]*nv[1]-u[1]*nv[0]];
      const wl = Math.hypot(...w); if (!wl) continue;
      const o = q => [q[0]+nv[0]*eps, q[1]+nv[1]*eps, q[2]+nv[2]*eps], W = w.map(c => c/wl*hw);
      const A1 = o(A).map((c,i)=>c+W[i]), A2 = o(A).map((c,i)=>c-W[i]), B1 = o(B).map((c,i)=>c+W[i]), B2 = o(B).map((c,i)=>c-W[i]);
      ep.push(...A1, ...A2, ...B1, ...B1, ...A2, ...B2);
    }
    if (ep.length){
      const eg = new THREE.BufferGeometry(); eg.setAttribute('position', new THREE.Float32BufferAttribute(ep,3));
      const em = new THREE.Mesh(eg, new THREE.MeshBasicMaterial({color:new THREE.Color(faultColor(f)), side:THREE.DoubleSide, clippingPlanes:edgePlanes,
        polygonOffset:true, polygonOffsetFactor:-2, polygonOffsetUnits:-2}));
      em.userData.fault = f; em.userData.kind = 'edge'; em.renderOrder = 3; em.visible = FOPT.edges && state.sides; faultGroup.add(em);
    }
  }
  group.add(faultGroup);
}
let faultRedrawPending = false;
const redrawFaultsSoon = () => { if (!faultRedrawPending){ faultRedrawPending = true; requestAnimationFrame(() => { faultRedrawPending = false; drawFaults3D(); }); } };
function recolorFaults(){
  if (!faultGroup) return;
  for (const m of faultGroup.children){ const f = m.userData.fault; m.material.color.set(faultColor(f));
    if (m.userData.kind==='surface') m.material.opacity = f.id===FOPT.sel ? Math.min(1, FOPT.opacity+0.25) : FOPT.opacity; }
}
function faultVisibility(){
  if (!faultGroup) return;
  for (const m of faultGroup.children) m.visible = m.userData.kind==='surface' ? FOPT.show : (FOPT.edges && state.sides);
}

/* ---- picking a fault in the 3D view ---- */
const fdown = {x:0, y:0};
renderer.domElement.addEventListener('pointerdown', e => { fdown.x = e.clientX; fdown.y = e.clientY; });
renderer.domElement.addEventListener('pointerup', e => {
  if (!faultGroup || !state.grid || Math.hypot(e.clientX-fdown.x, e.clientY-fdown.y) > 5) return;
  const r = renderer.domElement.getBoundingClientRect(), g = state.grid;
  mouse.set(((e.clientX-r.left)/r.width)*2-1, -((e.clientY-r.top)/r.height)*2+1); ray.setFromCamera(mouse, camera);
  const tHit = FOPT.terrainOpacity>0.95 && terrainMesh ? ray.intersectObject(terrainMesh)[0] : null;
  const inBox = p => p.x>=g.xm[0] && p.x<=g.xm[g.nx-1] && -p.z<=g.ym[0] && -p.z>=g.ym[g.ny-1];
  const hit = ray.intersectObjects(faultGroup.children.filter(o => o.userData.kind==='surface' && o.visible)).find(h => inBox(h.point) && (!tHit || h.distance < tHit.distance+5));
  const id = hit ? hit.object.userData.fault.id : null;
  if (id===FOPT.sel && !hit) return;
  FOPT.sel = id; recolorFaults(); renderFaultsInfo();
});

/* ---- terrain see-through ---- */
function applyTerrainOpacity(){
  const o = FOPT.terrainOpacity, tr = o<0.999;
  const set = m => { m.transparent = tr; m.opacity = o; m.depthWrite = !tr; m.needsUpdate = true; };
  if (terrainMesh) [].concat(terrainMesh.material).forEach(set);
  if (sideMesh) set(sideMesh.material);
}
$('#t-op').addEventListener('input', e => { FOPT.terrainOpacity = +e.target.value; $('#t-op-out').textContent = Math.round(FOPT.terrainOpacity*100)+'%'; applyTerrainOpacity(); });

/* ---- panel ---- */
function renderFaultsInfo(){
  const el = $('#faults-info'), F = state.faults;
  if (!F || !F.list.length){
    $('#step-faults').classList.remove('done');
    el.innerHTML = `<p class="hint" style="margin:0">${F ? 'The GIS data has no faults.' : 'Load GIS data with faults in step 2.'}</p>`; return;
  }
  $('#step-faults').classList.add('done');
  const cnt = k => F.list.filter(f => f.sideSrc===k).length, sel = F.list.find(f => f.id===FOPT.sel);
  let card = '<p class="hint" style="margin-top:10px">Click a fault in the 3D view to check its downthrown side or give it its own dip. Lower the terrain opacity in step 6 to see the faults underground.</p>';
  if (sel){
    const src = {ball:'from the ball-and-bar symbols on the map', strata:'inferred from the younger rock on that side', you:'set by you', none:''}[sel.sideSrc];
    const sideTxt = sel.side ? `Down to the ${compass(sel.side>0 ? sel.leftAz : sel.leftAz+180)}, ${src}.` : 'Downthrown side unknown, so it’s drawn vertical. Use “Flip downthrown side” to choose one.';
    const tot = sel.length || 1, pc = k => Math.round(100*sel.cert[k]/tot);
    card = `<div class="fault-card"><strong>Fault ${sel.id}</strong>, ${fmt(sel.length/1000,1)} km long
      <p class="hint" style="margin:4px 0">${sideTxt} Mapped ${pc('located')}% well located, ${pc('approx')}% approximate, ${pc('concealed')}% concealed.</p>
      <div class="row" style="margin-top:6px"><button class="btn ghost" id="f-flip">Flip downthrown side</button></div>
      <label class="check"><input type="checkbox" id="f-own"${sel.dip!=null?' checked':''}> Give this fault its own dip</label>
      <div class="range" id="f-own-wrap"${sel.dip==null?' hidden':''}><span>Dip</span><output id="f-sdip-out">${sel.dip ?? F.dip}°</output>
        <input type="range" id="f-sdip" min="40" max="90" step="1" value="${sel.dip ?? F.dip}"></div>
      <div class="row"><button class="link" id="f-desel">Deselect</button></div></div>`;
  }
  el.innerHTML = `<p class="msg">${F.list.length} faults joined from ${F.nSeg} mapped segments. Downthrown side: ${cnt('ball')} from ball-and-bar symbols, ${cnt('strata')} from which side has the younger rock, ${cnt('none')} unknown (drawn vertical in dark gray)${cnt('you') ? `, ${cnt('you')} set by you` : ''}.</p>
    <div class="range"><span>Fault dip</span><output id="f-dip-out">${F.dip}°</output><input type="range" id="f-dip" min="40" max="90" step="1" value="${F.dip}"></div>
    <p class="hint" style="margin:4px 0 0">${esc(F.dipNote)}</p>
    <label class="check"><input type="checkbox" id="f-show"${FOPT.show?' checked':''}> Show fault surfaces</label>
    <label class="check"><input type="checkbox" id="f-edges"${FOPT.edges?' checked':''}> Show faults on the block sides and base</label>
    <div class="range"><span>Fault opacity</span><output id="f-op-out">${Math.round(FOPT.opacity*100)}%</output><input type="range" id="f-op" min="0.1" max="1" step="0.05" value="${FOPT.opacity}"></div>
    ${card}`;
  $('#f-dip').addEventListener('input', e => { F.dip = +e.target.value; $('#f-dip-out').textContent = F.dip+'°'; redrawFaultsSoon(); });
  $('#f-show').addEventListener('change', e => { FOPT.show = e.target.checked; faultVisibility(); });
  $('#f-edges').addEventListener('change', e => { FOPT.edges = e.target.checked; faultVisibility(); });
  $('#f-op').addEventListener('input', e => { FOPT.opacity = +e.target.value; $('#f-op-out').textContent = Math.round(FOPT.opacity*100)+'%'; recolorFaults(); });
  if (sel){
    $('#f-flip').addEventListener('click', () => { sel.side = sel.side ? -sel.side : 1; sel.sideSrc = 'you'; drawFaults3D(); renderFaultsInfo(); });
    $('#f-own').addEventListener('change', e => { sel.dip = e.target.checked ? F.dip : null; drawFaults3D(); renderFaultsInfo(); });
    const sd = $('#f-sdip'); sd.addEventListener('input', () => { sel.dip = +sd.value; $('#f-sdip-out').textContent = sel.dip+'°'; redrawFaultsSoon(); });
    $('#f-desel').addEventListener('click', () => { FOPT.sel = null; recolorFaults(); renderFaultsInfo(); });
  }
}

/* ---- hooks ---- */
const _buildMesh = buildMesh;
buildMesh = function(g, refit){ _buildMesh(g, refit); faultGroup = null; drawFaults3D(); applyTerrainOpacity(); };
const _terrainMaterial = terrainMaterial;
terrainMaterial = function(){ const m = _terrainMaterial(); if (FOPT.terrainOpacity<0.999){ m.transparent = true; m.opacity = FOPT.terrainOpacity; m.depthWrite = false; } return m; };
const _makeGisMap = makeGisMap;
makeGisMap = function(){ _makeGisMap(); buildFaultModel(); };
const _onMapChanged2 = onMapChanged;
onMapChanged = function(){ _onMapChanged2(); if (!state.gis && state.faults){ state.faults = null; clearFaults3D(); renderFaultsInfo(); } };
$('#sides').addEventListener('change', faultVisibility);
