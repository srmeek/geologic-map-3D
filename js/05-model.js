"use strict";
/* ================= Stage 3b: stratigraphic model around the faults ================= */
controls.maxPolarAngle = Math.PI;
state.model = null;
const MOPT = { sides:true, section:'off', angle:90, pos:0.5, cut:true, flat:false };
let modelGroup = null;
/* ---- core interpolator: Hermite RBF with r^3 kernel, linear drift, and one step drift per fault ---- */
function gaussSolve(M, b, N){
  let mxAll = 0; for (let i=0;i<M.length;i++) mxAll = Math.max(mxAll, Math.abs(M[i]));
  for (let c=0;c<N;c++){
    let p=c, mx=Math.abs(M[c*N+c]);
    for (let r=c+1;r<N;r++){ const v=Math.abs(M[r*N+c]); if (v>mx){ mx=v; p=r; } }
    if (mx < 1e-13*mxAll) throw new Error('The model equations are singular. Usually that means too few contacts or bedding measurements.');
    if (p!==c){ for (let k=0;k<N;k++){ const t=M[c*N+k]; M[c*N+k]=M[p*N+k]; M[p*N+k]=t; } const t=b[c]; b[c]=b[p]; b[p]=t; }
    const piv = M[c*N+c];
    for (let r=c+1;r<N;r++){ const f = M[r*N+c]/piv; if (!f) continue; const ro=r*N, co=c*N; for (let k=c;k<N;k++) M[ro+k] -= f*M[co+k]; b[r] -= f*b[c]; }
  }
  const x = new Float64Array(N);
  for (let r=N-1;r>=0;r--){ let s=b[r]; for (let k=r+1;k<N;k++) s -= M[r*N+k]*x[k]; x[r] = s/M[r*N+r]; }
  return x;
}
function solveField(ifaces, grads, faultFns, opt){
  opt = opt || {};
  const nugD = opt.nugD ?? 1e-4, nugG = opt.nugG ?? 1e-2;
  const L = [];
  const vals = opt.values || null;
  ifaces.forEach((pts,k) => {
    if (!pts || !pts.length) return;
    if (vals && vals[k]!=null){ for (const p of pts) L.push({t:2, p, val:vals[k], k}); return; }
    if (pts.length<2) return; const q=pts[0]; for (let i=1;i<pts.length;i++) L.push({t:0, p:pts[i], q, k});
  });
  grads.forEach(o => { for (let a=0;a<3;a++) L.push({t:1, o:o.o, a, val:o.g[a]}); });
  const n = L.length;
  const fcols = [], fidx = [];
  faultFns.forEach((fn,fi) => {
    const col = L.map(l => l.t===0 ? fn(l.p[0],l.p[1],l.p[2]) - fn(l.q[0],l.q[1],l.q[2]) : l.t===2 ? fn(l.p[0],l.p[1],l.p[2]) : 0);
    if (col.some(v => Math.abs(v)>1e-6)){ fcols.push(col); fidx.push(fi); }
  });
  const hasV = L.some(l => l.t===2), np = hasV ? 4 : 3;
  const nf = fcols.length, N = n+np+nf, M = new Float64Array(N*N), rhs = new Float64Array(N);
  const r3 = (a,b) => { const dx=a[0]-b[0], dy=a[1]-b[1], dz=a[2]-b[2], r=Math.sqrt(dx*dx+dy*dy+dz*dz); return r*r*r; };
  const g3 = (a,b,c) => { const dx=a[0]-b[0], dy=a[1]-b[1], dz=a[2]-b[2], r=Math.sqrt(dx*dx+dy*dy+dz*dz); return 3*r*(c===0?dx:c===1?dy:dz); };
  const hs = (a,b,i,j) => { const d=[a[0]-b[0],a[1]-b[1],a[2]-b[2]], r=Math.sqrt(d[0]*d[0]+d[1]*d[1]+d[2]*d[2]); return r<1e-12 ? 0 : 3*((i===j?r:0)+d[i]*d[j]/r); };
  const ev = (x,l) => l.t===0 ? r3(x,l.p)-r3(x,l.q) : r3(x,l.p);
  const K = (li,lj) => {
    if (li.t===1 && lj.t===1) return -hs(li.o,lj.o,li.a,lj.a);
    if (li.t===1) return lj.t===0 ? g3(li.o,lj.p,li.a)-g3(li.o,lj.q,li.a) : g3(li.o,lj.p,li.a);
    if (lj.t===1) return li.t===0 ? -g3(li.p,lj.o,lj.a)+g3(li.q,lj.o,lj.a) : -g3(li.p,lj.o,lj.a);
    return li.t===0 ? ev(li.p,lj)-ev(li.q,lj) : ev(li.p,lj);
  };
  for (let i=0;i<n;i++){
    for (let j=i;j<n;j++){ const v=K(L[i],L[j]); M[i*N+j]=v; M[j*N+i]=v; }
    M[i*N+i] += L[i].t===1 ? nugG : nugD;
    for (let c=0;c<3;c++){ const li=L[i], v = li.t===0 ? li.p[c]-li.q[c] : li.t===2 ? li.p[c] : (li.a===c ? 1 : 0); M[i*N+n+c]=v; M[(n+c)*N+i]=v; }
    if (hasV){ const v = L[i].t===2 ? 1 : 0; M[i*N+n+3]=v; M[(n+3)*N+i]=v; }
    for (let f=0;f<nf;f++){ const v=fcols[f][i]; M[i*N+n+np+f]=v; M[(n+np+f)*N+i]=v; }
    rhs[i] = L[i].t===0 ? 0 : L[i].val;
  }
  const x = gaussSolve(M, rhs, N);
  const PT = [], qmap = new Map(), GT = new Map();
  L.forEach((l,i) => {
    if (l.t===2) PT.push([l.p[0],l.p[1],l.p[2],x[i]]);
    else if (l.t===0){ PT.push([l.p[0],l.p[1],l.p[2],x[i]]); qmap.set(l.q, (qmap.get(l.q)||0) - x[i]); }
    else { let g = GT.get(l.o); if (!g){ g=[l.o[0],l.o[1],l.o[2],0,0,0]; GT.set(l.o,g); } g[3+l.a] = x[i]; }
  });
  for (const [q,c] of qmap) PT.push([q[0],q[1],q[2],c]);
  const pt = Float64Array.from(PT.flat()), gt = Float64Array.from([...GT.values()].flat());
  const b0=x[n], b1=x[n+1], b2=x[n+2], b3 = hasV ? x[n+3] : 0, gam = fidx.map((fi,j) => [fi, x[n+np+j]]);
  const f = (X,Y,Z) => {
    let v = b0*X+b1*Y+b2*Z+b3;
    for (let i=0;i<pt.length;i+=4){ const dx=X-pt[i], dy=Y-pt[i+1], dz=Z-pt[i+2], r=Math.sqrt(dx*dx+dy*dy+dz*dz); v += pt[i+3]*r*r*r; }
    for (let i=0;i<gt.length;i+=6){ const dx=X-gt[i], dy=Y-gt[i+1], dz=Z-gt[i+2], r=Math.sqrt(dx*dx+dy*dy+dz*dz); v -= 3*r*(dx*gt[i+3]+dy*gt[i+4]+dz*gt[i+5]); }
    for (const [fi,g] of gam) v += g*faultFns[fi](X,Y,Z);
    return v;
  };
  return {f, gam, n, N};
}
/* ---- turning the map into model inputs (all model coordinates in km of the terrain frame) ---- */
function modelStack(G){ return G.units.filter(u => !u.cover); }
function collectModelData(){
  const G = state.gis, g = state.grid, d = state.dem, F = state.faults;
  if (!G) throw new Error('Load GIS data in step 2 first.');
  if (!g || !g.fwd || !d || !d.crs) throw new Error('Load a DEM in step 1 so the contacts have elevations.');
  const t = transformer(G.crs, d.crs), toM = (x,y) => g.fwd(...t([x,y]));
  const X0=g.xm[0], X1=g.xm[g.nx-1], YN=g.ym[0], YS=g.ym[g.ny-1];
  const inBlock = m => m[0]>=X0 && m[0]<=X1 && m[1]<=YN && m[1]>=YS;
  const groups = modelGroups(G), stack = groups.map(gr => gr.rep);
  if (stack.length<2) throw new Error('The model needs at least two bedrock units (or unit groups).');
  const pos = new Map(); groups.forEach((gr,i) => gr.members.forEach(u => pos.set(u.id, i)));
  const fsegs = []; if (MSET.clean && F) for (const f of F.list){ const a=f.pts; for (let i=2;i<a.length;i+=2) fsegs.push(a[i-2],a[i-1],a[i],a[i+1]); }
  const nearFault = (x,y) => { for (let i=0;i<fsegs.length;i+=4){ const x0=fsegs[i], y0=fsegs[i+1], dx=fsegs[i+2]-x0, dy=fsegs[i+3]-y0, L2=dx*dx+dy*dy; if (!L2) continue;
      let t=((x-x0)*dx+(y-y0)*dy)/L2; t=t<0?0:t>1?1:t; if (Math.hypot(x0+t*dx-x, y0+t*dy-y)<100) return true; } return false; };
  const nearCover = (x,y) => { for (let a=0;a<8;a++){ const id = unitIdAt(x+60*Math.cos(a*Math.PI/4), y+60*Math.sin(a*Math.PI/4)); const u = id && G.units[id-1]; if (u && u.cover) return true; } return false; };
  let dropped = 0;
  const raw = stack.slice(0,-1).map(() => []), yc = raw.map(() => new Map()), oc = raw.map(() => new Map());
  for (const l of G.lines) if (l.kind==='contact') for (const a of l.parts){
    eachStep({pts:a}, 60, (x,y,tx,ty) => {
      const lx=-ty, ly=tx, uL=unitIdAt(x+lx*25, y+ly*25), uR=unitIdAt(x-lx*25, y-ly*25);
      if (!uL || !uR || uL===uR || !pos.has(uL) || !pos.has(uR) || pos.get(uL)===pos.get(uR)) return;
      const k = Math.max(pos.get(uL), pos.get(uR)) - 1;   // contact = top of the older unit
      const m = toM(x,y); if (!inBlock(m)) return;
      if (MSET.clean && (nearFault(x,y) || nearCover(x,y))){ dropped++; return; }
      const yu = stack[Math.min(pos.get(uL), pos.get(uR))].id, ou = stack[Math.max(pos.get(uL), pos.get(uR))].id;
      yc[k].set(yu, (yc[k].get(yu)||0)+1); oc[k].set(ou, (oc[k].get(ou)||0)+1);
      raw[k].push([m[0]/1000, m[1]/1000, terrainZ(g, m[0], m[1])/1000]);
    });
  }
  const total = raw.reduce((s,a) => s+a.length, 0), cap = 260, stride = Math.max(1, Math.ceil(total/cap));
  const values = modelValues(groups);
  const ifaces = raw.map(a => { if (a.length<2) return values ? a.slice() : []; let keep = a.filter((_,i) => i%stride===0); if (keep.length<2) keep = [a[0], a[a.length-1]]; return keep; });
  const grads = [];
  for (const b of G.beds){
    const m = toM(b.x, b.y); if (!inBlock(m)) continue;
    const dp = b.dip*D2R, az = b.az*D2R;
    grads.push({o:[m[0]/1000, m[1]/1000, terrainZ(g, m[0], m[1])/1000], g:[Math.sin(dp)*Math.sin(az), Math.sin(dp)*Math.cos(az), Math.cos(dp)]});
  }
  if (!ifaces.some(a => a.length >= (values ? 1 : 2))) throw new Error('No contacts between bedrock units were found inside the block.');
  if (!grads.length) throw new Error('No bedding measurements fall inside the block, so the model has no orientation data.');
  const faults = F ? F.list : [], fns = faults.map(f => faultFunction(f, F, toM, g));
  const top = m => { let b=null, n=0; for (const [id,c] of m) if (c>n){ n=c; b=id; } return b==null ? null : G.units.find(u => u.id===b); };
  const above = yc.map(top), below = oc.map(top);
  return {stack, groups, pos, values, dropped, ifaces, raw, grads, faults, fns, above, below, yc, oc, frame:frameSig(g)};
}
function frameSig(g){ return [g.xm[0], g.xm[g.nx-1], g.ym[0], g.ym[g.ny-1], g.base].map(v => Math.round(v)).join(','); }
function faultFunction(f, F, toM, g){
  // value +0.5 on the hanging-wall side, -0.5 on the footwall side, tapering to 0 beyond the fault tips
  const P = [toM(f.pts[0], f.pts[1])];
  eachStep(f, 200, (x,y) => P.push(toM(x,y)));
  const n0 = f.pts.length; P.push(toM(f.pts[n0-2], f.pts[n0-1]));
  const px = P.map(p => p[0]/1000), py = P.map(p => p[1]/1000);
  const zref = P.reduce((s,p) => s+terrainZ(g, p[0], p[1]), 0)/P.length/1000;
  const sg = f.side || 1, dip = (f.dip ?? F.dip)*D2R, cot = f.side && dip<89.9*D2R ? 1/Math.tan(dip) : 0;
  const la = f.leftAz*D2R, hx = sg*Math.sin(la), hy = sg*Math.cos(la);
  const D = Math.max(0.5, 0.3*f.length/1000), m = px.length;
  return (X,Y,Z) => {
    const sh = (zref-Z)*cot, qx = X-hx*sh, qy = Y-hy*sh;
    let best = Infinity, bs = 1, e = 0;
    for (let i=1;i<m;i++){
      const ax=px[i-1], ay=py[i-1], dx=px[i]-ax, dy=py[i]-ay, L2=dx*dx+dy*dy; if (!L2) continue;
      const tr = ((qx-ax)*dx+(qy-ay)*dy)/L2, t = tr<0 ? 0 : tr>1 ? 1 : tr;
      const ex = ax+t*dx-qx, ey = ay+t*dy-qy, d2 = ex*ex+ey*ey;
      if (d2<best){ best = d2; bs = (dx*(qy-ay) - dy*(qx-ax)) > 0 ? 1 : -1;
        const Ls = Math.sqrt(L2); e = (i===1 && tr<0) ? -tr*Ls : (i===m-1 && tr>1) ? (tr-1)*Ls : 0; }
    }
    const w = e>0 ? Math.max(0, 1-e/D) : 1;
    return 0.5*bs*sg*w;
  };
}

/* ---- building and drawing the model ---- */
async function buildModel(){
  const out = $('#m-msg'); out.className = 'msg'; out.textContent = 'Building the model\u2026';
  setBusy('Fitting the stratigraphy\u2026'); await tick();
  try {
    const D = collectModelData();
    const S = solveField(D.ifaces, D.grads, D.fns, {values:D.values, nugG:{strong:2e-3, normal:1e-2, weak:5e-2}[MSET.bedW]});
    const sv = D.values ? D.values.slice() : D.ifaces.map(a => a.length>=2 ? a.reduce((s,p) => s+S.f(p[0],p[1],p[2]), 0)/a.length : null);
    const known = sv.map((v,k) => v==null ? -1 : k).filter(k => k>=0);
    let order = true; for (let i=1;i<known.length;i++) if (sv[known[i]] >= sv[known[i-1]]) order = false;
    const stack = D.stack, last = known.length ? known[known.length-1] : -1;
    // each interval between fitted surfaces is labeled with the unit actually seen there in contacts
    const pick = (m, cands) => { let b = cands[0], n = -1; for (const u of cands){ const c = m.get(u.id)||0; if (c>n){ n=c; b=u; } } return b; };
    const lab = D.values ? known.map(k => stack[k]) : known.map((k,i) => pick(D.yc[k], stack.slice(i ? known[i-1]+1 : 0, k+1).reverse()));
    const bottom = D.values ? stack[stack.length-1] : last>=0 ? pick(D.oc[last], stack.slice(last+1)) : stack[stack.length-1];
    const classify = v => { for (let i=0;i<known.length;i++) if (v >= sv[known[i]]) return lab[i]; return bottom; };
    const model = {D, S, sv, known, order, classify, bottom, colors:new Map(stack.map(u => [u.id, unhex(u.color)])), faultSig:faultSig()};
    state.model = model;
    await drawModelFaces(model);
    model.agree = surfaceAgreement(model);
    showModel(); renderModelInfo();
  } catch(err){ state.model = null; clearModel3D(); renderModelInfo(err.message); }
  setBusy('');
}
function faultSig(){ const F = state.faults; return F ? F.dip+'|'+F.list.map(f => (f.side||0)+':'+(f.dip ?? '')).join(',') : ''; }
function modelUnitAt(model, xm, ym, z){ return model.classify(model.S.f(xm/1000, ym/1000, z/1000)); }
async function verticalCanvas(model, A, B, nH, nV, ztop){
  const g = state.grid, c = document.createElement('canvas'); c.width = nH; c.height = nV;
  const ctx = c.getContext('2d'), im = ctx.createImageData(nH, nV), dd = im.data;
  for (let i=0;i<nH;i++){
    const t = (i+0.5)/nH, xm = A[0]+(B[0]-A[0])*t, ym = A[1]+(B[1]-A[1])*t, zt = terrainZ(g, xm, ym);
    for (let j=0;j<nV;j++){
      const z = g.base + (ztop-g.base)*(1-(j+0.5)/nV); if (z>zt+(ztop-g.base)/nV) continue;
      const u = modelUnitAt(model, xm, ym, z), col = model.colors.get(u.id) || [200,200,200], k = 4*(j*nH+i);
      dd[k]=col[0]; dd[k+1]=col[1]; dd[k+2]=col[2]; dd[k+3]=255;
    }
    if (i%40===39) await tick();
  }
  ctx.putImageData(im,0,0); return c;
}
async function drawModelFaces(model){
  const g = state.grid, X0=g.xm[0], X1=g.xm[g.nx-1], YN=g.ym[0], YS=g.ym[g.ny-1];
  let ztop = g.base; for (let i=0;i<g.nx;i++) for (const j of [0, g.ny-1]) ztop = Math.max(ztop, g.h[j*g.nx+i]);
  for (let j=0;j<g.ny;j++) for (const i of [0, g.nx-1]) ztop = Math.max(ztop, g.h[j*g.nx+i]);
  const span = Math.max(X1-X0, YN-YS), res = span/170;
  const nV = 80, nX = Math.max(20, Math.round((X1-X0)/res)), nY = Math.max(20, Math.round((YN-YS)/res));
  const faces = [
    {A:[X0,YS], B:[X1,YS], n:nX, out:[0,0,1]},   // south
    {A:[X1,YS], B:[X1,YN], n:nY, out:[1,0,0]},   // east
    {A:[X1,YN], B:[X0,YN], n:nX, out:[0,0,-1]},  // north
    {A:[X0,YN], B:[X0,YS], n:nY, out:[-1,0,0]},  // west
  ];
  let done = 0;
  for (const f of faces){ setBusy(`Drawing the block sides\u2026 ${Math.round(100*done/5)}%`); f.canvas = await verticalCanvas(model, f.A, f.B, f.n, nV, ztop); done++; }
  setBusy('Drawing the base\u2026 80%');
  const bc = document.createElement('canvas'); bc.width = nX; bc.height = nY;
  const bx = bc.getContext('2d'), im = bx.createImageData(nX, nY);
  for (let j=0;j<nY;j++){ const ym = YN-(YN-YS)*(j+0.5)/nY;
    for (let i=0;i<nX;i++){ const xm = X0+(X1-X0)*(i+0.5)/nX, u = modelUnitAt(model, xm, ym, g.base), col = model.colors.get(u.id) || [200,200,200], k = 4*(j*nX+i);
      im.data[k]=col[0]; im.data[k+1]=col[1]; im.data[k+2]=col[2]; im.data[k+3]=255; }
    if (j%30===29) await tick(); }
  bx.putImageData(im,0,0);
  model.faces = faces; model.base = {canvas:bc}; model.ztop = ztop; model.section = null;
}
function surfaceAgreement(model){
  const g = state.grid, G = state.gis, d = state.dem, t = transformer(d.crs, G.crs);
  const P = model.D.pos;
  let tot = 0, ok = 0;
  for (let j=1;j<g.ny-1;j+=4) for (let i=1;i<g.nx-1;i+=4){
    const xm = g.xm[i], ym = g.ym[j], gp = t(g.inv(xm, ym)), id = unitIdAt(gp[0], gp[1]);
    if (!P.has(id)) continue; tot++;
    if (P.get(modelUnitAt(model, xm, ym, g.h[j*g.nx+i]).id)===P.get(id)) ok++;
  }
  return tot ? ok/tot : null;
}
function clearModel3D(){
  renderer.clippingPlanes = [];
  if (!modelGroup) return; group.remove(modelGroup);
  modelGroup.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material){ if (o.material.map) o.material.map.dispose(); o.material.dispose(); } });
  modelGroup = null;
}
function texturedQuad(canvas, corners, extra){
  const tex = new THREE.CanvasTexture(canvas); tex.encoding = THREE.sRGBEncoding; tex.generateMipmaps = false; tex.minFilter = THREE.LinearFilter;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(corners.flat(), 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute([0,0, 1,0, 0,1, 1,1], 2));
  geo.setIndex([0,1,2, 2,1,3]); geo.computeVertexNormals();
  return new THREE.Mesh(geo, new THREE.MeshLambertMaterial(Object.assign({map:tex, side:THREE.DoubleSide, alphaTest:0.5}, extra||{})));
}
function blockPlanes(g, mg){
  const X0=g.xm[0], X1=g.xm[g.nx-1], YN=g.ym[0], YS=g.ym[g.ny-1];
  return [new THREE.Plane(new THREE.Vector3(1,0,0), -X0+mg), new THREE.Plane(new THREE.Vector3(-1,0,0), X1+mg),
    new THREE.Plane(new THREE.Vector3(0,0,1), YN+mg), new THREE.Plane(new THREE.Vector3(0,0,-1), -YS+mg)];
}
function showModel(){
  clearModel3D(); const M = state.model, g = state.grid; if (!M || !M.faces || !g) return;
  modelGroup = new THREE.Group();
  const X0=g.xm[0], X1=g.xm[g.nx-1], YN=g.ym[0], YS=g.ym[g.ny-1], span = Math.max(X1-X0, YN-YS), eps = span/2200, top = M.ztop-g.base;
  const side = new THREE.Group(); side.name = 'sides';
  for (const f of M.faces){
    const o = f.out.map(v => v*eps), a = [f.A[0]+o[0], 0, -f.A[1]+o[2]], b = [f.B[0]+o[0], 0, -f.B[1]+o[2]];
    side.add(texturedQuad(f.canvas, [a, b, [a[0], top, a[2]], [b[0], top, b[2]]], {polygonOffset:true, polygonOffsetFactor:-1, polygonOffsetUnits:-1}));
  }
  side.add(texturedQuad(M.base.canvas, [[X0,-eps,-YS], [X1,-eps,-YS], [X0,-eps,-YN], [X1,-eps,-YN]], {polygonOffset:true, polygonOffsetFactor:-1, polygonOffsetUnits:-1}));
  side.visible = MOPT.sides && state.sides; modelGroup.add(side);
  if (M.section && M.section.canvas){
    const s = M.section, corners = [[s.A[0],0,-s.A[1]], [s.B[0],0,-s.B[1]], [s.A[0],top,-s.A[1]], [s.B[0],top,-s.B[1]]];
    const fm = texturedQuad(s.canvas, corners, {side:THREE.FrontSide, clippingPlanes:blockPlanes(g, 0)}); fm.name='section'; modelGroup.add(fm);
    if (s.back){ const bm = texturedQuad(s.back, corners, {side:THREE.BackSide, clippingPlanes:blockPlanes(g, 0)}); modelGroup.add(bm); }
    // the section line traced across the land surface
    const pts = []; for (let i=0;i<=120;i++){ const t = i/120, xm = s.A[0]+(s.B[0]-s.A[0])*t, ym = s.A[1]+(s.B[1]-s.A[1])*t; pts.push(new THREE.Vector3(xm, terrainZ(g, xm, ym)-g.base+6, -ym)); }
    const ln = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({color:0xd4402a})); ln.renderOrder = 5; modelGroup.add(ln);
  }
  group.add(modelGroup);
  updateCut();
}
/* clip segment A->B (metric) to the block rectangle */
function clipToBlock(A, B, g){
  const X0=g.xm[0], X1=g.xm[g.nx-1], YN=g.ym[0], YS=g.ym[g.ny-1], dx=B[0]-A[0], dy=B[1]-A[1];
  let t0 = 0, t1 = 1;
  for (const [p,q] of [[-dx, A[0]-X0], [dx, X1-A[0]], [-dy, A[1]-YS], [dy, YN-A[1]]]){
    if (Math.abs(p)<1e-12){ if (q<0) return null; continue; }
    const r = q/p; if (p<0){ if (r>t1) return null; if (r>t0) t0 = r; } else { if (r<t0) return null; if (r<t1) t1 = r; }
  }
  return t1-t0 < 1e-6 ? null : [[A[0]+dx*t0, A[1]+dy*t0], [A[0]+dx*t1, A[1]+dy*t1]];
}
function sectionLine(){
  const g = state.grid, X0=g.xm[0], X1=g.xm[g.nx-1], YN=g.ym[0], YS=g.ym[g.ny-1];
  if (MOPT.section==='aa'){
    const G = state.gis, s = G.sections[0]; if (!s) return null;
    const a = s.parts[0], t = transformer(G.crs, state.dem.crs);
    return clipToBlock(g.fwd(...t([a[0],a[1]])), g.fwd(...t([a[a.length-2], a[a.length-1]])), g);
  }
  const th = MOPT.angle*D2R, dir = [Math.sin(th), Math.cos(th)], nrm = [Math.cos(th), -Math.sin(th)];
  const w = Math.abs(nrm[0])*(X1-X0) + Math.abs(nrm[1])*(YN-YS), off = (MOPT.pos-0.5)*w;
  const cx = (X0+X1)/2 + nrm[0]*off, cy = (YN+YS)/2 + nrm[1]*off, L = Math.hypot(X1-X0, YN-YS);
  return clipToBlock([cx-dir[0]*L, cy-dir[1]*L], [cx+dir[0]*L, cy+dir[1]*L], g);
}
async function sectionCanvas(M, A, B){
  const g = state.grid, X0=g.xm[0], X1=g.xm[g.nx-1], YN=g.ym[0], YS=g.ym[g.ny-1], span = Math.max(X1-X0, YN-YS);
  const len = Math.hypot(B[0]-A[0], B[1]-A[1]), W = Math.max(80, Math.round(420*len/span)), H = 170, SC = 3, zr = M.ztop-g.base;
  const lab = new Uint8Array(W*H), F = new Float32Array(W*H).fill(NaN);
  for (let i=0;i<W;i++){
    const t = (i+0.5)/W, xm = A[0]+(B[0]-A[0])*t, ym = A[1]+(B[1]-A[1])*t, zt = terrainZ(g, xm, ym);
    for (let j=0;j<H;j++){
      const z = g.base + zr*(1-(j+0.5)/H); if (z>zt) continue;
      const v = M.S.f(xm/1000, ym/1000, z/1000), k = j*W+i; F[k] = v; lab[k] = M.classify(v).id;
    }
    if (i%60===59) await tick();
  }
  const c = document.createElement('canvas'); c.width = W*SC; c.height = H*SC;
  const ctx = c.getContext('2d'), im = ctx.createImageData(W, H);
  for (let k=0;k<W*H;k++){ const id = lab[k]; if (!id) continue; const col = M.colors.get(id) || [200,200,200]; im.data[4*k]=col[0]; im.data[4*k+1]=col[1]; im.data[4*k+2]=col[2]; im.data[4*k+3]=255; }
  const lo = document.createElement('canvas'); lo.width = W; lo.height = H; lo.getContext('2d').putImageData(im,0,0);
  ctx.imageSmoothingEnabled = false; ctx.drawImage(lo, 0, 0, W*SC, H*SC);
  // contacts: smooth contour lines of the model field at each surface level (marching squares)
  const cell = Math.max(len/W, zr/H)/1000, jump = 4*cell+0.005;
  const CASES = {1:[[3,2]], 2:[[2,1]], 3:[[3,1]], 4:[[0,1]], 5:[[3,0],[2,1]], 6:[[0,2]], 7:[[3,0]], 8:[[3,0]], 9:[[0,2]], 10:[[3,2],[0,1]], 11:[[0,1]], 12:[[3,1]], 13:[[2,1]], 14:[[3,2]]};
  ctx.strokeStyle = '#2a211b'; ctx.lineWidth = 2.2; ctx.lineCap = 'round'; ctx.beginPath();
  for (const kk of M.known){
    const th = M.sv[kk];
    for (let j=0;j<H-1;j++) for (let i=0;i<W-1;i++){
      const a=F[j*W+i], b=F[j*W+i+1], cc=F[(j+1)*W+i+1], d=F[(j+1)*W+i];
      if (isNaN(a)||isNaN(b)||isNaN(cc)||isNaN(d)) continue;
      if (Math.max(a,b,cc,d)-Math.min(a,b,cc,d) > jump) continue;   // skip cells cut by a fault
      const idx = (a>th?8:0)|(b>th?4:0)|(cc>th?2:0)|(d>th?1:0), segs = CASES[idx]; if (!segs) continue;
      const P = e => e===0 ? [i+(th-a)/(b-a), j] : e===1 ? [i+1, j+(th-b)/(cc-b)] : e===2 ? [i+(th-d)/(cc-d), j+1] : [i, j+(th-a)/(d-a)];
      for (const [e1,e2] of segs){ const p=P(e1), q=P(e2); ctx.moveTo((p[0]+0.5)*SC, (p[1]+0.5)*SC); ctx.lineTo((q[0]+0.5)*SC, (q[1]+0.5)*SC); }
    }
  }
  ctx.stroke();
  // faults: where each fault surface crosses the section plane
  const ux = (B[0]-A[0])/len, uy = (B[1]-A[1])/len, nx = -uy, ny = ux;
  const toC = p => [((p[0]-A[0])*ux + (-p[2]-A[1])*uy)/len*W*SC, (1-p[1]/zr)*H*SC];
  if (faultGroup){
    ctx.strokeStyle = '#000'; ctx.lineWidth = 4; ctx.beginPath();
    for (const m of faultGroup.children){ if (m.userData.kind!=='surface') continue;
      const P = m.geometry.attributes.position.array, I = m.geometry.index.array;
      for (let t=0;t<I.length;t+=3){
        const v = [0,1,2].map(q => [P[3*I[t+q]], P[3*I[t+q]+1], P[3*I[t+q]+2]]);
        const dd = v.map(p => (p[0]-A[0])*nx + (-p[2]-A[1])*ny), hit = [];
        for (let q=0;q<3;q++){ const r=(q+1)%3; if ((dd[q]<0)!==(dd[r]<0)){ const s = dd[q]/(dd[q]-dd[r]); hit.push(v[q].map((x,ii) => x+(v[r][ii]-x)*s)); } }
        if (hit.length===2){ const p = toC(hit[0]), q = toC(hit[1]); ctx.moveTo(p[0], p[1]); ctx.lineTo(q[0], q[1]); }
      } }
    ctx.stroke();
  }
  ctx.globalCompositeOperation = 'destination-in'; ctx.drawImage(lo, 0, 0, W*SC, H*SC); ctx.globalCompositeOperation = 'source-over';
  // label positions: the point of each region farthest from its edges
  const dist = new Float32Array(W*H).fill(1e9);
  for (let j=0;j<H;j++) for (let i=0;i<W;i++){ const k=j*W+i, v=lab[k]; if (!v) continue;
    if (i===0 || j===0 || i===W-1 || j===H-1 || lab[k-1]!==v || lab[k+1]!==v || lab[k-W]!==v || lab[k+W]!==v) dist[k]=0; }
  for (let j=0;j<H;j++) for (let i=0;i<W;i++){ const k=j*W+i; if (!lab[k]) continue; let d=dist[k];
    if (i>0) d=Math.min(d, dist[k-1]+1); if (j>0) d=Math.min(d, dist[k-W]+1); if (i>0&&j>0) d=Math.min(d, dist[k-W-1]+1.414); if (i<W-1&&j>0) d=Math.min(d, dist[k-W+1]+1.414); dist[k]=d; }
  for (let j=H-1;j>=0;j--) for (let i=W-1;i>=0;i--){ const k=j*W+i; if (!lab[k]) continue; let d=dist[k];
    if (i<W-1) d=Math.min(d, dist[k+1]+1); if (j<H-1) d=Math.min(d, dist[k+W]+1); if (i<W-1&&j<H-1) d=Math.min(d, dist[k+W+1]+1.414); if (i>0&&j<H-1) d=Math.min(d, dist[k+W-1]+1.414); dist[k]=d; }
  const seen = new Uint8Array(W*H), q = new Int32Array(W*H), fs = 24, labels = [];
  ctx.font = `700 ${fs}px "Public Sans", system-ui, sans-serif`;
  for (let s0=0;s0<W*H;s0++){
    const v = lab[s0]; if (!v || seen[s0]) continue;
    let qt=0, best=s0; q[qt++]=s0; seen[s0]=1;
    for (let qh=0;qh<qt;qh++){ const k=q[qh], x=k%W; if (dist[k]>dist[best]) best=k;
      if (x>0 && !seen[k-1] && lab[k-1]===v){ seen[k-1]=1; q[qt++]=k-1; }
      if (x<W-1 && !seen[k+1] && lab[k+1]===v){ seen[k+1]=1; q[qt++]=k+1; }
      if (k>=W && !seen[k-W] && lab[k-W]===v){ seen[k-W]=1; q[qt++]=k-W; }
      if (k+W<W*H && !seen[k+W] && lab[k+W]===v){ seen[k+W]=1; q[qt++]=k+W; } }
    const u = state.gis.units.find(x => x.id===v); if (!u) continue;
    const text = M.bottom && u.id===M.bottom.id ? `${u.sym} and older` : u.sym;
    const r = dist[best]*SC, tw = ctx.measureText(text).width;
    if (r < fs*0.65 || 2*r < tw*0.85) continue;
    labels.push([text, (best%W+0.5)*SC, (Math.floor(best/W)+0.5)*SC]);
  }
  // two versions: one read from the front, one with mirrored lettering for the back face, so labels read correctly from either side
  const withLabels = mirror => {
    const o = document.createElement('canvas'); o.width = c.width; o.height = c.height; const x = o.getContext('2d');
    x.drawImage(c,0,0); x.font = `700 ${fs}px "Public Sans", system-ui, sans-serif`; x.textAlign='center'; x.textBaseline='middle'; x.lineJoin='round';
    for (const [t, X, Y] of labels){ x.save(); x.translate(X, Y); if (mirror) x.scale(-1, 1);
      x.lineWidth = 5; x.strokeStyle = 'rgba(255,255,255,.88)'; x.strokeText(t, 0, 0); x.fillStyle = '#1f1a16'; x.fillText(t, 0, 0); x.restore(); }
    return o;
  };
  return {front:withLabels(false), back:withLabels(true)};
}
async function drawSection(){
  const M = state.model, g = state.grid; if (!M || !g) return;
  if (MOPT.section==='off'){ M.section = null; showModel(); render2D(); return; }
  const seg = sectionLine(); if (!seg){ M.section = null; showModel(); render2D(); return; }
  const [A, B] = seg, token = (drawSection.token = (drawSection.token||0)+1);
  const res = await sectionCanvas(M, A, B);
  if (token!==drawSection.token) return;
  M.section = {A, B, canvas:res.front, back:res.back}; showModel(); render2D();
}
/* cutaway: hide everything between the viewer and the section */
const cutPlane = new THREE.Plane();
function updateCut(){
  const M = state.model, s = M && M.section, g = state.grid;
  if (!s || !MOPT.cut || MOPT.section==='off' || !g){ renderer.clippingPlanes = []; return; }
  const dx = s.B[0]-s.A[0], dy = s.B[1]-s.A[1], L = Math.hypot(dx,dy) || 1;
  const n = new THREE.Vector3(-dy/L, 0, -dx/L), P = new THREE.Vector3(s.A[0], 0, -s.A[1]);
  if (n.dot(camera.position.clone().sub(P)) > 0) n.negate();
  const eps = Math.max(g.xm[g.nx-1]-g.xm[0], g.ym[0]-g.ym[g.ny-1])*0.002;
  cutPlane.setFromNormalAndCoplanarPoint(n, P.clone().addScaledVector(n, -eps));
  renderer.clippingPlanes = [cutPlane];
}
controls.addEventListener('change', updateCut);
let sectionT = null;
const drawSectionSoon = () => { clearTimeout(sectionT); sectionT = setTimeout(drawSection, 120); };

/* ---- panel ---- */
const bearing = a => a===0 ? 'North\u2013south' : a===90 ? 'East\u2013west' : a<90 ? `N${a}\u00b0E` : `N${180-a}\u00b0W`;
function renderModelInfo(err){
  const el = $('#model-info'), G = state.gis, M = state.model;
  if (!G){ el.innerHTML = '<p class="hint" style="margin:0">Load GIS data in step 2 to build a model.</p>'; $('#step-model').classList.remove('done'); return; }
  const stack = modelStack(G);
  let body = `<p class="hint">Fits the bedrock contacts and bedding measurements around the faults, for ${stack.map(u => esc(u.sym)).join(', ')}. Surficial deposits are left out, and the model stops at ${esc(stack[stack.length-1].sym)}.</p>
    <div class="row"><button class="btn" id="m-build">${M ? 'Rebuild the model' : 'Build the 3D model'}</button></div>
    <div class="msg${err ? ' err' : ''}" id="m-msg">${err ? esc(err) : ''}</div>`;
  if (M && !err){
    const D = M.D, used = D.ifaces.filter(a => a.length>=2).length, pts = D.ifaces.reduce((s,a) => s+a.length, 0);
    const stale = M.faultSig!==faultSig() ? '<p class="msg">The faults changed since this model was built. Rebuild it to update.</p>' : '';
    body += `<p class="msg ok">Fitted ${pts} contact points on ${used} surfaces, ${D.grads.length} bedding measurements, and ${M.S.gam.length} faults.${M.agree!=null ? ` The model matches the mapped bedrock at ${Math.round(M.agree*100)}% of the land surface.` : ''}</p>
      ${M.order ? '' : '<p class="msg err">Some modeled surfaces came out in the wrong stratigraphic order, so parts of the model may look scrambled. Check the unit order and the faults.</p>'}${stale}
      <label class="check"><input type="checkbox" id="m-sides"${MOPT.sides?' checked':''}> Show modeled geology on the block sides and base</label>
      <div class="field"><label for="m-sec">Cross section</label><select id="m-sec">
        <option value="off">None</option><option value="angle">Any direction</option>
        ${G.sections.length ? '<option value="aa">Along the published section line</option>' : ''}</select></div>
      <div id="m-angle-wrap"${MOPT.section==='angle' ? '' : ' hidden'}>
        <div class="range"><span>Direction</span><output id="m-ang-out">${bearing(MOPT.angle)}</output>
          <input type="range" id="m-ang" min="0" max="179" step="1" value="${MOPT.angle}"></div>
        <div class="range"><span>Position</span><output id="m-pos-out">${Math.round(MOPT.pos*100)}%</output>
          <input type="range" id="m-pos" min="0" max="1" step="0.005" value="${MOPT.pos}"></div>
      </div>
      <div id="m-cut-wrap"${MOPT.section==='off' ? ' hidden' : ''}>
        <label class="check"><input type="checkbox" id="m-cut"${MOPT.cut?' checked':''}> Cut away the block in front of the section</label>
        <label class="check"><input type="checkbox" id="m-flat"${MOPT.flat?' checked':''}> Also show the section flat, as a 2D drawing</label></div>
      <details><summary>Surfaces and fault offsets</summary><div class="clist">
        ${D.ifaces.map((a,k) => a.length>=2 ? `<span>Base of ${esc((D.above[k]||D.stack[k]).sym)} on ${esc((D.below[k]||D.stack[k+1]).sym)}</span><span>${a.length} points</span>` : '').join('')}
        ${M.S.gam.slice().sort((p,q) => Math.abs(q[1])-Math.abs(p[1])).map(([fi,gm]) => `<span>Fault ${D.faults[fi].id} offset</span><span>about ${fmt(Math.abs(gm)*1000)} m</span>`).join('')}
      </div><p class="hint" style="margin-top:6px">Fault offsets are stratigraphic separation estimated from how the contacts line up across each fault.</p></details>`;
  }
  el.innerHTML = body;
  $('#step-model').classList.toggle('done', !!M && !err);
  $('#m-build').addEventListener('click', () => buildModel());
  if (M && !err){
    $('#m-sides').addEventListener('change', e => { MOPT.sides = e.target.checked; if (modelGroup){ const s = modelGroup.getObjectByName('sides'); if (s) s.visible = MOPT.sides && state.sides; } });
    const sec = $('#m-sec'); sec.value = MOPT.section;
    sec.addEventListener('change', () => { MOPT.section = sec.value; $('#m-angle-wrap').hidden = MOPT.section!=='angle'; $('#m-cut-wrap').hidden = MOPT.section==='off'; drawSection(); });
    $('#m-ang').addEventListener('input', e => { MOPT.angle = +e.target.value; $('#m-ang-out').textContent = bearing(MOPT.angle); drawSectionSoon(); });
    $('#m-pos').addEventListener('input', e => { MOPT.pos = +e.target.value; $('#m-pos-out').textContent = Math.round(MOPT.pos*100)+'%'; drawSectionSoon(); });
    $('#m-cut').addEventListener('change', e => { MOPT.cut = e.target.checked; updateCut(); });
    $('#m-flat').addEventListener('change', e => { MOPT.flat = e.target.checked; render2D(); });
  }
}

/* ---- hooks ---- */
const _buildMesh2 = buildMesh;
buildMesh = function(g, refit){
  _buildMesh2(g, refit); modelGroup = null;
  const M = state.model;
  if (M){ if (M.D.frame===frameSig(g)) showModel(); else { state.model = null; renderModelInfo('The terrain area changed, so the model needs to be built again.'); } }
};
const _renderFaultsInfo = renderFaultsInfo;
renderFaultsInfo = function(){ _renderFaultsInfo(); if (typeof renderModelInfo==='function' && $('#model-info')) renderModelInfo(); };
const _makeGisMap2 = makeGisMap;
makeGisMap = function(){ state.model = null; clearModel3D(); _makeGisMap2(); renderModelInfo(); };
const _onMapChanged3 = onMapChanged;
onMapChanged = function(){ _onMapChanged3(); if (!state.gis && state.model){ state.model = null; clearModel3D(); } renderModelInfo(); };
$('#sides').addEventListener('change', () => { if (modelGroup){ const s = modelGroup.getObjectByName('sides'); if (s) s.visible = MOPT.sides && state.sides; } });
/* ---- flat 2D drawing of the current section ---- */
function render2D(){
  const box = $('#sec2d'), M = state.model, s = M && M.section, ro = $('#readout');
  if (!MOPT.flat || !s || !s.canvas){ box.hidden = true; ro.style.bottom = ''; return; }
  box.hidden = false;
  const g = state.grid, len = Math.hypot(s.B[0]-s.A[0], s.B[1]-s.A[1]), zr = M.ztop-g.base;
  const cv = $('#sec2d-c'), wCss = Math.max(220, box.clientWidth-20), mL = 54, mB = 20, mT = 14, pw = wCss-mL-8;
  const ph = Math.max(70, Math.min(Math.min(260, window.innerHeight*0.32), pw*zr/len*state.ve)), ve = ph*len/(pw*zr);
  const dpr = window.devicePixelRatio||1; cv.width = Math.round(wCss*dpr); cv.height = Math.round((ph+mB+mT)*dpr); cv.style.height = (ph+mB+mT)+'px';
  const x = cv.getContext('2d'); x.setTransform(dpr,0,0,dpr,0,0); x.clearRect(0,0,wCss,ph+mB+mT);
  x.imageSmoothingEnabled = true; x.drawImage(s.canvas, mL, mT, pw, ph);
  const ink = cssVar('--ink'), muted = cssVar('--muted'); x.strokeStyle = muted; x.lineWidth = 1; x.strokeRect(mL+0.5, mT+0.5, pw, ph);
  x.font = '12px "Public Sans", system-ui, sans-serif'; x.fillStyle = muted; x.textAlign = 'right'; x.textBaseline = 'middle';
  const zstep = [100,200,250,500,1000,2000].find(st => zr/st <= 6) || 2000;
  for (let z = Math.ceil(g.base/zstep)*zstep; z <= M.ztop; z += zstep){ const y = mT + ph*(1-(z-g.base)/zr); x.fillText(fmt(z)+' m', mL-6, y); x.beginPath(); x.moveTo(mL-3, y); x.lineTo(mL, y); x.stroke(); }
  x.textAlign = 'center'; x.textBaseline = 'top'; const dstep = [0.5,1,2,5].find(st => len/1000/st <= 8) || 5;
  for (let dk = 0; dk <= len/1000+1e-9; dk += dstep){ const X = mL + pw*dk*1000/len; x.fillText(fmt(dk, dstep<1?1:0)+' km', X, mT+ph+4); }
  const az = Math.atan2(s.B[0]-s.A[0], s.B[1]-s.A[1])/D2R, end = a => ({north:'N',northeast:'NE',east:'E',southeast:'SE',south:'S',southwest:'SW',west:'W',northwest:'NW'})[compass(a)];
  x.font = '700 13px "Public Sans", system-ui, sans-serif'; x.fillStyle = ink; x.textBaseline = 'bottom';
  x.textAlign = 'left'; x.fillText(end(az+180), mL, mT-1); x.textAlign = 'right'; x.fillText(end(az), mL+pw, mT-1);
  $('#sec2d-title').textContent = `Cross section, ${fmt(len/1000,1)} km long, vertical exaggeration ${fmt(ve,1)}\u00d7`;
  ro.style.bottom = (box.offsetHeight+22)+'px';
}
$('#sec2d-close').addEventListener('click', () => { MOPT.flat = false; const f = $('#m-flat'); if (f) f.checked = false; render2D(); });
window.addEventListener('resize', () => { if (MOPT.flat) render2D(); });
$('#ve').addEventListener('input', () => { if (MOPT.flat) render2D(); });

renderModelInfo();
