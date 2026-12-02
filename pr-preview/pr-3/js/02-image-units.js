"use strict";
/* ================= Stage 2: map units and contacts ================= */
// Labels in the classified grid: 0 = outside the map border, 255 = unmatched, otherwise a unit id.
const U = { units:[], sel:null, nextId:1, tol:20, clean:2, strokes:[], cls:null, show:'units', alpha:0.8,
  mode:'pick', brush:14, display:'map', ov:{}, comp:null, pairs:[], region:null, restored:false };
const LIN = new Float32Array(256);
for (let i=0;i<256;i++){ const c=i/255; LIN[i] = c<=0.04045 ? c/12.92 : Math.pow((c+0.055)/1.055, 2.4); }
function rgb2lab(r,g,b){
  const R=LIN[r], G=LIN[g], B=LIN[b];
  const x=(R*0.4124+G*0.3576+B*0.1805)/0.95047, y=R*0.2126+G*0.7152+B*0.0722, z=(R*0.0193+G*0.1192+B*0.9505)/1.08883;
  const f = t => t>0.008856 ? Math.cbrt(t) : 7.787*t+16/116;
  const fx=f(x), fy=f(y), fz=f(z);
  return [116*fy-16, 500*(fx-fy), 200*(fy-fz)];
}
const hex = (r,g,b) => '#'+[r,g,b].map(v=>v.toString(16).padStart(2,'0')).join('');
const unhex = h => [parseInt(h.slice(1,3),16), parseInt(h.slice(3,5),16), parseInt(h.slice(5,7),16)];
const tick = () => new Promise(r => setTimeout(r, 30));
const unitById = id => U.units.find(u => u.id===id);
const unitName = u => (u.name||'').trim() || `Unit ${U.units.indexOf(u)+1}`;

/* ---- region to classify, in map-image pixels ---- */
function borderVals(){
  const B=state.bounds, n=parseCoord(B.n), s=parseCoord(B.s), w=fixLon(parseCoord(B.w)), e=fixLon(parseCoord(B.e));
  return ([n,s,w,e].every(isFinite) && n>s && e>w) ? {n,s,w,e} : null;
}
function llToTex(lon, lat){
  const m=state.map, d=state.dem;
  if (m.kind==='geotiff'){
    const c = m.crs || (d && d.crs ? guessMapCRS(m) : null); if (!c) return null;
    const p = c.geo ? [lon,lat] : proj4(WGS, c.def, [lon,lat]);
    return [(p[0]-m.origin[0])/m.res[0]*m.canvas.width/m.W, (p[1]-m.origin[1])/m.res[1]*m.canvas.height/m.H];
  }
  const f = fitControl(m); if (!f.ok) return null;
  const q = m.sys==='geo' ? [lon,lat] : (d && d.crs ? (d.crs.geo ? [lon,lat] : proj4(WGS, d.crs.def, [lon,lat])) : null);
  return q ? f.fwd(q) : null;
}
function regionPoly(){
  const m=state.map, b=borderVals(), W=m.canvas.width, H=m.canvas.height;
  if (b){
    const pts=[], edge=(x0,y0,x1,y1)=>{ for (let k=0;k<16;k++){ const t=k/16; pts.push(llToTex(x0+(x1-x0)*t, y0+(y1-y0)*t)); } };
    try { edge(b.w,b.n,b.e,b.n); edge(b.e,b.n,b.e,b.s); edge(b.e,b.s,b.w,b.s); edge(b.w,b.s,b.w,b.n); } catch(e){ pts.push(null); }
    if (pts.every(p => p && isFinite(p[0]) && isFinite(p[1]))) return {poly:pts, border:true};
  }
  return {poly:[[0,0],[W,0],[W,H],[0,H]], border:false};
}

/* ---- classification pipeline ---- */
function majority(lab, W, H){
  const src=lab.slice(), cnt=new Uint16Array(256), ids=[];
  for (let y=0;y<H;y++) for (let x=0;x<W;x++){
    const k=y*W+x, self=src[k]; if (!self) continue;
    let best=0, bc=0; ids.length=0;
    for (let dy=-1;dy<=1;dy++){ const yy=y+dy; if (yy<0||yy>=H) continue;
      for (let dx=-1;dx<=1;dx++){ const xx=x+dx; if (xx<0||xx>=W) continue;
        const v=src[yy*W+xx]; if (v && v!==255){ if (!cnt[v]) ids.push(v); const c=++cnt[v]; if (c>bc){ bc=c; best=v; } } } }
    for (const v of ids) cnt[v]=0;
    if (best && (self===255 ? bc>=2 : bc>=5)) lab[k]=best;
  }
}
function fillGaps(lab, W, H){
  const N=W*H, q=new Int32Array(N); let qt=0;
  for (let k=0;k<N;k++){ const v=lab[k]; if (v && v!==255) q[qt++]=k; }
  for (let qh=0; qh<qt; qh++){
    const k=q[qh], v=lab[k], x=k%W;
    if (x>0 && lab[k-1]===255){ lab[k-1]=v; q[qt++]=k-1; }
    if (x<W-1 && lab[k+1]===255){ lab[k+1]=v; q[qt++]=k+1; }
    if (k>=W && lab[k-W]===255){ lab[k-W]=v; q[qt++]=k-W; }
    if (k+W<N && lab[k+W]===255){ lab[k+W]=v; q[qt++]=k+W; }
  }
}
function removeSpecks(lab, W, H, minA){
  const N=W*H, seen=new Uint8Array(N), q=new Int32Array(N); let changed=false;
  for (let s=0;s<N;s++){
    const v=lab[s]; if (seen[s] || !v || v===255) continue;
    let qt=0; q[qt++]=s; seen[s]=1;
    for (let qh=0; qh<qt; qh++){
      const k=q[qh], x=k%W;
      if (x>0 && !seen[k-1] && lab[k-1]===v){ seen[k-1]=1; q[qt++]=k-1; }
      if (x<W-1 && !seen[k+1] && lab[k+1]===v){ seen[k+1]=1; q[qt++]=k+1; }
      if (k>=W && !seen[k-W] && lab[k-W]===v){ seen[k-W]=1; q[qt++]=k-W; }
      if (k+W<N && !seen[k+W] && lab[k+W]===v){ seen[k+W]=1; q[qt++]=k+W; }
    }
    if (qt<minA){ for (let i=0;i<qt;i++) lab[q[i]]=255; changed=true; }
  }
  return changed;
}
function applyStroke(st){
  const c=U.cls; if (!c || !unitById(st.id)) return;
  const sc=c.wW/c.w, cx=(st.x-c.x0)*sc, cy=(st.y-c.y0)*sc, rr=Math.max(0.5, st.r*sc), r2=rr*rr;
  for (let y=Math.max(0,Math.floor(cy-rr)); y<=Math.min(c.wH-1,Math.ceil(cy+rr)); y++)
    for (let x=Math.max(0,Math.floor(cx-rr)); x<=Math.min(c.wW-1,Math.ceil(cx+rr)); x++){
      const k=y*c.wW+x; if (c.lab[k] && (x-cx)**2+(y-cy)**2<=r2) c.lab[k]=st.id; }
}
async function classify(){
  const m=state.map, msg=$('#u-msg'); if (!m) return;
  if (!U.units.length){ msg.className='msg err'; msg.textContent='Add at least one unit by clicking its color on the map.'; return; }
  msg.className='msg'; msg.textContent='Classifying…'; $('#u-run').disabled=true; await tick();
  try {
    const R=regionPoly(); U.region=R;
    const xs=R.poly.map(p=>p[0]), ys=R.poly.map(p=>p[1]);
    const x0=Math.max(0,Math.floor(Math.min(...xs))), y0=Math.max(0,Math.floor(Math.min(...ys)));
    const x1=Math.min(m.canvas.width,Math.ceil(Math.max(...xs))), y1=Math.min(m.canvas.height,Math.ceil(Math.max(...ys)));
    const w=x1-x0, h=y1-y0;
    if (w<8 || h<8) throw new Error('The map border falls outside the map image. Check the border coordinates in step 4.');
    const s=Math.min(1, 2048/Math.max(w,h)), W=Math.max(1,Math.round(w*s)), H=Math.max(1,Math.round(h*s)), N=W*H;
    const sc=document.createElement('canvas'); sc.width=W; sc.height=H;
    const sx=sc.getContext('2d', {willReadFrequently:true});
    sx.imageSmoothingEnabled=false; sx.drawImage(m.canvas, x0, y0, w, h, 0, 0, W, H);
    const px=sx.getImageData(0,0,W,H).data;
    sx.clearRect(0,0,W,H); sx.fillStyle='#000'; sx.beginPath();
    R.poly.forEach((p,i)=>{ const X=(p[0]-x0)*W/w, Y=(p[1]-y0)*H/h; if (i) sx.lineTo(X,Y); else sx.moveTo(X,Y); });
    sx.closePath(); sx.fill();
    const md=sx.getImageData(0,0,W,H).data;
    const S=[]; for (const u of U.units) for (const l of u.samples) S.push(l[0],l[1],l[2],u.id);
    const lut=new Uint8Array(1<<18), tol2=U.tol*U.tol, lab=new Uint8Array(N);
    let inside=0, unmatched=0;
    for (let k=0;k<N;k++){
      if (md[4*k+3]<128) continue; inside++;
      const r=px[4*k], g=px[4*k+1], b=px[4*k+2], key=((r>>2)<<12)|((g>>2)<<6)|(b>>2);
      let v=lut[key];
      if (!v){
        const L=rgb2lab((r&252)|2, (g&252)|2, (b&252)|2); let best=Infinity, id=255;
        for (let i=0;i<S.length;i+=4){ const dd=(L[0]-S[i])**2+(L[1]-S[i+1])**2+(L[2]-S[i+2])**2; if (dd<best){ best=dd; id=S[i+3]; } }
        v = best<=tol2 ? id : 255; lut[key]=v;
      }
      lab[k]=v; if (v===255) unmatched++;
    }
    for (let p=0;p<U.clean;p++) majority(lab, W, H);
    fillGaps(lab, W, H);
    const minA=[0,6,24,80][U.clean]; if (minA && removeSpecks(lab, W, H, minA)) fillGaps(lab, W, H);
    U.cls = {x0, y0, w, h, wW:W, wH:H, lab, border:R.border, poly:R.poly};
    for (const st of U.strokes) applyStroke(st);
    U.ov={}; U.comp=null;
    const pct = inside ? 100*unmatched/inside : 0;
    msg.className = pct>30 ? 'msg err' : 'msg ok';
    msg.textContent = `Classified. ${fmt(pct,0)}% of the map didn’t match any unit and was filled in from neighboring units.`
      + (pct>30 ? ' That’s a lot, so add color samples or raise the tolerance.' : '');
    showContacts(); updateUnitsStep(); refreshTexture(); saveDefs();
  } catch(err){ msg.className='msg err'; msg.textContent=err.message; }
  $('#u-run').disabled=false; uDraw();
}
function markStale(){
  if (!U.cls) return; U.ov={}; U.comp=null;
  const msg=$('#u-msg'); msg.className='msg'; msg.textContent='Units changed. Choose “Classify map” to update the tracing.';
}

/* ---- drawing the result ---- */
function overlay(mode){
  if (U.ov[mode]) return U.ov[mode];
  const c=U.cls, W=c.wW, H=c.wH, L=c.lab, N=L.length, cv=document.createElement('canvas'); cv.width=W; cv.height=H;
  const cx=cv.getContext('2d'), im=cx.createImageData(W,H), d=im.data;
  const col=new Array(256).fill(null); for (const u of U.units) col[u.id]=unhex(u.color);
  for (let k=0;k<N;k++){
    const v=L[k]; if (!v) continue; const x=k%W;
    const edge = (x<W-1 && L[k+1] && L[k+1]!==v) || (x>0 && L[k-1] && L[k-1]!==v) || (k+W<N && L[k+W] && L[k+W]!==v) || (k>=W && L[k-W] && L[k-W]!==v);
    let cc;
    if (edge) cc=[28,22,18];
    else if (mode==='units') cc = v===255 ? [255,0,200] : (col[v] || [190,190,190]);
    else continue;
    d[4*k]=cc[0]; d[4*k+1]=cc[1]; d[4*k+2]=cc[2]; d[4*k+3]=255;
  }
  cx.putImageData(im,0,0);
  return (U.ov[mode]=cv);
}
function displayCanvas(){
  const m=state.map; if (!m) return null;
  if (!U.cls || U.display==='map') return m.canvas;
  if (U.comp) return U.comp;
  const c=U.cls, out=document.createElement('canvas'); out.width=m.canvas.width; out.height=m.canvas.height;
  const ctx=out.getContext('2d'); ctx.drawImage(m.canvas,0,0); ctx.imageSmoothingEnabled=false;
  ctx.drawImage(overlay(U.display), c.x0, c.y0, c.w, c.h);
  return (U.comp=out);
}
function refreshTexture(){
  const g=state.grid; if (!terrainMesh || !terrainTex || !g || !g.tinfo || !state.map) return;
  terrainTex.image = paddedTexture(displayCanvas()).canvas; terrainTex.needsUpdate = true;
}
function unitAtHit(hit){
  const g=state.grid, c=U.cls; if (!c || !g || !g.tinfo || !hit.uv) return null;
  const {P,TW,TH}=g.tinfo, col=hit.uv.x*TW-P, row=(1-hit.uv.y)*TH-P;
  const wx=Math.floor((col-c.x0)*c.wW/c.w), wy=Math.floor((row-c.y0)*c.wH/c.h);
  if (wx<0 || wy<0 || wx>=c.wW || wy>=c.wH) return null;
  const v=c.lab[wy*c.wW+wx]; if (!v || v===255) return null;
  const u=unitById(v); return u ? unitName(u) : null;
}
function computePairs(){
  const c=U.cls, W=c.wW, L=c.lab, N=L.length, m=new Map();
  const add=(v,n)=>{ const key = v<n ? v*256+n : n*256+v; m.set(key, (m.get(key)||0)+1); };
  for (let k=0;k<N;k++){
    const v=L[k]; if (!v || v===255) continue; const x=k%W;
    if (x<W-1){ const a=L[k+1]; if (a && a!==255 && a!==v) add(v,a); }
    if (k+W<N){ const b=L[k+W]; if (b && b!==255 && b!==v) add(v,b); }
  }
  return [...m.entries()].map(([key,count])=>({a:key>>8, b:key&255, count})).sort((p,q)=>q.count-p.count);
}
function showContacts(){
  const box=$('#u-contacts'); if (!U.cls){ box.innerHTML=''; U.pairs=[]; return; }
  U.pairs = computePairs().filter(p => unitById(p.a) && unitById(p.b));
  const b=borderVals(), pm = (b && U.cls.border) ? (b.e-b.w)*111320*Math.cos((b.n+b.s)/2*Math.PI/180)/U.cls.wW : null;
  const order = id => U.units.findIndex(u=>u.id===id);
  box.innerHTML = U.pairs.length ? `<div class="clist">${U.pairs.map(p=>{
      const [y,o] = order(p.a)<order(p.b) ? [unitById(p.a),unitById(p.b)] : [unitById(p.b),unitById(p.a)];
      return `<span>${esc(unitName(y))} and ${esc(unitName(o))}</span><span>${pm ? 'about '+fmt(p.count*pm/1000,1)+' km' : fmt(p.count)+' px'}</span>`;
    }).join('')}</div>` : '<p class="hint" style="margin-top:6px">No contacts yet. With only one unit, there’s nothing to trace.</p>';
}

/* ---- saving unit definitions per map (browser storage) ---- */
const storeKey = () => state.map ? `mot-units:${state.map.file.name}:${state.map.W}x${state.map.H}` : null;
let saveT = null;
function saveDefs(){
  clearTimeout(saveT);
  saveT = setTimeout(() => { const k=storeKey(); if (!k) return;
    try { localStorage.setItem(k, JSON.stringify({units:U.units, nextId:U.nextId, tol:U.tol, clean:U.clean, strokes:U.strokes.slice(-20000)})); } catch(e){} }, 400);
}
function loadDefs(){
  const k=storeKey(); if (!k) return false;
  try { const o=JSON.parse(localStorage.getItem(k)||'null'); if (!o || !Array.isArray(o.units) || !o.units.length) return false;
    U.units=o.units; U.nextId=o.nextId || 1+Math.max(0,...o.units.map(u=>u.id)); U.tol=o.tol||20; U.clean=(o.clean ?? 2); U.strokes=o.strokes||[]; return true;
  } catch(e){ return false; }
}
function onMapChanged(){
  Object.assign(U, {units:[], sel:null, nextId:1, strokes:[], cls:null, ov:{}, comp:null, pairs:[], display:'map', region:null});
  U.restored = state.map ? loadDefs() : false;
  updateUnitsStep();
}
function updateUnitsStep(){
  const m=state.map, el=$('#units-info'), disp=$('#display');
  $('#open-units').disabled = !m; disp.disabled = !U.cls; disp.value = U.cls ? U.display : 'map';
  $('#step-units').classList.toggle('done', !!U.cls);
  if (!m || !U.units.length){ el.innerHTML=''; return; }
  const n=U.units.length, nc=U.pairs.length;
  el.innerHTML = `<p class="msg">${n} unit${n===1?'':'s'} defined${U.cls ? `, with ${nc} kind${nc===1?'':'s'} of contact traced` : ''}.`
    + (U.restored && !U.cls ? ' Restored from your last session with this map.' : '') + '</p>';
}

/* ---- units panel ---- */
const um=$('#units-modal'), ust=$('#u-stage'), ucan=$('#u-canvas'), uctx=ucan.getContext('2d');
const uvw={s:1, tx:0, ty:0, cursor:null};
let uDrawPending=false;
const uDrawSoon = () => { if (!uDrawPending){ uDrawPending=true; requestAnimationFrame(() => { uDrawPending=false; uDraw(); }); } };
function flash(t, err){ const msg=$('#u-msg'); msg.className = err ? 'msg err' : 'msg'; msg.textContent=t; }
function openUnits(){
  if (!state.map) return;
  um.classList.add('open');
  $('#u-tol').value=U.tol; $('#u-tol-out').textContent=U.tol; $('#u-clean').value=U.clean;
  $('#u-show').value=U.show; $('#u-alpha').value=U.alpha; $('#u-alpha-out').textContent=Math.round(U.alpha*100)+'%';
  U.region = regionPoly();
  $('#u-region').textContent = U.region.border
    ? 'Units are traced inside the map border set in step 4 (the dashed line). You can still click legend swatches outside it.'
    : 'No map border is set, so the whole sheet will be traced, legend included. To leave the legend out, set a border under Terrain area in step 4.';
  requestAnimationFrame(() => { uFit(); renderUnits(); showContacts(); uTip(); if (U.units.length && !U.cls) classify(); else flash(''); });
}
function closeUnits(){ um.classList.remove('open'); updateUnitsStep(); }
function uSize(){ const r=ust.getBoundingClientRect(), dpr=window.devicePixelRatio||1; ucan.width=Math.round(r.width*dpr); ucan.height=Math.round(r.height*dpr); return r; }
function uFit(){ const m=state.map, r=uSize(); uvw.s=Math.min(r.width/m.canvas.width, r.height/m.canvas.height)*0.95;
  uvw.tx=(r.width-m.canvas.width*uvw.s)/2; uvw.ty=(r.height-m.canvas.height*uvw.s)/2; uDraw(); }
function uDraw(){
  const m=state.map; if (!m || !um.classList.contains('open')) return; const dpr=window.devicePixelRatio||1;
  uctx.setTransform(1,0,0,1,0,0); uctx.clearRect(0,0,ucan.width,ucan.height);
  uctx.setTransform(dpr*uvw.s,0,0,dpr*uvw.s,dpr*uvw.tx,dpr*uvw.ty);
  uctx.imageSmoothingEnabled = uvw.s<2; uctx.drawImage(m.canvas,0,0);
  const c=U.cls;
  if (c && U.show!=='map'){ uctx.globalAlpha=U.alpha; uctx.imageSmoothingEnabled=false; uctx.drawImage(overlay(U.show), c.x0, c.y0, c.w, c.h); uctx.globalAlpha=1; }
  uctx.setTransform(dpr,0,0,dpr,0,0);
  const R = c ? c : U.region;
  if (R && R.border){
    uctx.setLineDash([6,4]); uctx.lineWidth=1.5; uctx.strokeStyle=cssVar('--accent'); uctx.beginPath();
    R.poly.forEach((p,i)=>{ const X=uvw.tx+p[0]*uvw.s, Y=uvw.ty+p[1]*uvw.s; if (i) uctx.lineTo(X,Y); else uctx.moveTo(X,Y); });
    uctx.closePath(); uctx.stroke(); uctx.setLineDash([]);
  }
  if (U.mode==='paint' && uvw.cursor){
    const [x,y]=uvw.cursor; uctx.lineWidth=1.5;
    uctx.strokeStyle='#000'; uctx.beginPath(); uctx.arc(x,y,U.brush+1.5,0,7); uctx.stroke();
    uctx.strokeStyle='#fff'; uctx.beginPath(); uctx.arc(x,y,U.brush,0,7); uctx.stroke();
  }
}
function uTip(){
  const u = U.sel!=null ? unitById(U.sel) : null, t=$('#u-tip');
  if (U.mode==='pick') t.textContent = u ? `Click to add a color sample to ${unitName(u)}. Drag to pan, scroll to zoom.` : 'Click a unit to add it. Drag to pan, scroll to zoom.';
  else t.textContent = u ? `Drag to paint ${unitName(u)} over mistakes. Right-drag to pan, scroll to zoom.` : 'Select the unit to paint with in the list. Right-drag to pan, scroll to zoom.';
}
function selectUnit(id, rerender){
  U.sel = id; uTip();
  if (rerender) renderUnits();
  else document.querySelectorAll('#u-list .unit').forEach(el => el.classList.toggle('sel', +el.dataset.id===id));
}
function renderUnits(focusId){
  const list=$('#u-list');
  if (!U.units.length){ list.innerHTML='<p class="hint" style="margin:0">No units yet. Click inside a unit on the map, or on its legend swatch.</p>'; return; }
  list.innerHTML = '<div class="end">Youngest</div>' + U.units.map((u,i)=>`<div class="unit${U.sel===u.id?' sel':''}" data-id="${u.id}">
      <span class="sw" style="background:${u.color}"></span>
      <input type="text" value="${esc(u.name||'')}" placeholder="Unit ${i+1}, for example Jtc" aria-label="Unit name">
      <span class="uact"><button class="icon" data-act="up" aria-label="Move up"${i===0?' disabled':''}>↑</button><button class="icon" data-act="down" aria-label="Move down"${i===U.units.length-1?' disabled':''}>↓</button><button class="icon" data-act="del" aria-label="Remove unit">×</button></span>
      <span class="sub"><label><input type="checkbox" data-act="cover"${u.cover?' checked':''}> Surficial cover</label><span>${u.samples.length} color sample${u.samples.length===1?'':'s'}</span></span>
    </div>`).join('') + '<div class="end">Oldest</div>';
  list.querySelectorAll('.unit').forEach(el => {
    const id=+el.dataset.id, u=unitById(id), name=el.querySelector('input[type=text]');
    el.addEventListener('click', ev => { if (ev.target.closest('button,input,label')) return; selectUnit(U.sel===id ? null : id); });
    name.addEventListener('focus', () => selectUnit(id));
    name.addEventListener('input', () => { u.name=name.value; saveDefs(); uTip(); });
    name.addEventListener('change', () => { showContacts(); updateUnitsStep(); });
    el.querySelector('[data-act=cover]').addEventListener('change', ev => { u.cover=ev.target.checked; saveDefs(); });
    el.querySelectorAll('button').forEach(b => b.addEventListener('click', () => {
      const i=U.units.indexOf(u);
      if (b.dataset.act==='up' && i>0) [U.units[i-1],U.units[i]]=[U.units[i],U.units[i-1]];
      else if (b.dataset.act==='down' && i<U.units.length-1) [U.units[i+1],U.units[i]]=[U.units[i],U.units[i+1]];
      else if (b.dataset.act==='del'){ U.units.splice(i,1); U.strokes=U.strokes.filter(s=>s.id!==id); if (U.sel===id) U.sel=null; markStale(); uTip(); }
      saveDefs(); renderUnits(); showContacts(); updateUnitsStep(); uDraw();
    }));
  });
  if (focusId!=null){ const inp=list.querySelector(`.unit[data-id="${focusId}"] input[type=text]`); if (inp){ inp.focus(); inp.scrollIntoView({block:'nearest'}); } }
}
function sampleColor(px, py){
  const m=state.map, R=3, x=Math.round(px)-R, y=Math.round(py)-R;
  const d=m.canvas.getContext('2d').getImageData(x, y, 2*R+1, 2*R+1).data, ch=[[],[],[]];
  for (let i=0;i<d.length;i+=4){ if (d[i+3]<10) continue; ch[0].push(d[i]); ch[1].push(d[i+1]); ch[2].push(d[i+2]); }
  if (!ch[0].length) return null;
  return ch.map(a => { a.sort((p,q)=>p-q); return a[a.length>>1]; });
}
function pickAt(px, py){
  const rgb=sampleColor(px, py); if (!rgb) return;
  const L=rgb2lab(...rgb);
  if (U.sel!=null){
    const u=unitById(U.sel); u.samples.push(L); flash(`Added a color sample to ${unitName(u)}.`);
    markStale(); saveDefs(); renderUnits(); return;
  }
  if (U.units.length>=254){ flash('That’s the most units the app can track.', true); return; }
  let near=null, nd=Infinity;
  for (const u of U.units) for (const l of u.samples){ const dd=Math.hypot(L[0]-l[0], L[1]-l[1], L[2]-l[2]); if (dd<nd){ nd=dd; near=u; } }
  const u={id:U.nextId++, name:'', color:hex(...rgb), samples:[L], cover:false};
  U.units.push(u);
  flash(near && nd<U.tol*0.6 ? `Added a new unit. Its color is very close to ${unitName(near)}, so the two may be hard to tell apart. If they’re the same unit, remove this one, select ${unitName(near)}, and click again.` : 'Added a new unit. Type its map symbol or name.', near && nd<U.tol*0.6);
  markStale(); saveDefs(); renderUnits(u.id); updateUnitsStep();
}
function paintAt(e){
  if (!U.cls){ flash('Classify the map before painting fixes.', true); return; }
  if (U.sel==null){ flash('Select the unit to paint with in the list first.', true); return; }
  const r=ust.getBoundingClientRect(), x=(e.clientX-r.left-uvw.tx)/uvw.s, y=(e.clientY-r.top-uvw.ty)/uvw.s;
  const st={x:Math.round(x*10)/10, y:Math.round(y*10)/10, r:Math.round(U.brush/uvw.s*10)/10, id:U.sel};
  U.strokes.push(st); applyStroke(st); U.ov={}; U.comp=null; uDrawSoon();
}
function setMode(mode){
  U.mode=mode; $('#u-mode-pick').setAttribute('aria-pressed', mode==='pick'); $('#u-mode-paint').setAttribute('aria-pressed', mode==='paint');
  $('#u-brush-wrap').hidden = mode!=='paint'; ust.style.cursor = mode==='paint' ? 'none' : 'crosshair'; uTip(); uDraw();
}
let ud=null; const upts=new Map();
ust.addEventListener('contextmenu', e => e.preventDefault());
ust.addEventListener('wheel', e => { e.preventDefault(); const r=ust.getBoundingClientRect(), mx=e.clientX-r.left, my=e.clientY-r.top;
  const ns=Math.min(40, Math.max(0.02, uvw.s*Math.exp(-e.deltaY*0.0015)));
  uvw.tx=mx-(mx-uvw.tx)*ns/uvw.s; uvw.ty=my-(my-uvw.ty)*ns/uvw.s; uvw.s=ns; uDraw(); }, {passive:false});
ust.addEventListener('pointerdown', e => {
  ust.setPointerCapture(e.pointerId); upts.set(e.pointerId, {x:e.clientX, y:e.clientY});
  const panBtn = e.button===1 || e.button===2;
  if (upts.size===1){ ud={x:e.clientX, y:e.clientY, tx:uvw.tx, ty:uvw.ty, moved:false, button:e.button, paint: U.mode==='paint' && !panBtn};
    if (ud.paint) paintAt(e); }
  else if (upts.size===2){ const [a,b]=[...upts.values()];
    ud={pinch:Math.hypot(a.x-b.x,a.y-b.y), s:uvw.s, tx:uvw.tx, ty:uvw.ty, cx:(a.x+b.x)/2, cy:(a.y+b.y)/2, moved:true}; }
});
ust.addEventListener('pointermove', e => {
  const r=ust.getBoundingClientRect(); uvw.cursor=[e.clientX-r.left, e.clientY-r.top];
  if (!ud || !upts.has(e.pointerId)){ if (U.mode==='paint') uDrawSoon(); return; }
  upts.set(e.pointerId, {x:e.clientX, y:e.clientY});
  if (ud.pinch && upts.size===2){ const [a,b]=[...upts.values()];
    const ns=Math.min(40, Math.max(0.02, ud.s*Math.hypot(a.x-b.x,a.y-b.y)/ud.pinch)), cx=ud.cx-r.left, cy=ud.cy-r.top;
    uvw.s=ns; uvw.tx=cx-(cx-ud.tx)*ns/ud.s; uvw.ty=cy-(cy-ud.ty)*ns/ud.s; uDrawSoon(); return; }
  if (ud.paint){ paintAt(e); return; }
  const dx=e.clientX-ud.x, dy=e.clientY-ud.y; if (Math.hypot(dx,dy)>4) ud.moved=true;
  if (ud.moved && !ud.pinch){ uvw.tx=ud.tx+dx; uvw.ty=ud.ty+dy; uDrawSoon(); }
});
ust.addEventListener('pointerup', e => {
  upts.delete(e.pointerId);
  if (ud && !ud.pinch && !ud.paint && !ud.moved && ud.button===0 && U.mode==='pick' && upts.size===0){
    const r=ust.getBoundingClientRect(), m=state.map, x=(e.clientX-r.left-uvw.tx)/uvw.s, y=(e.clientY-r.top-uvw.ty)/uvw.s;
    if (x>=0 && y>=0 && x<m.canvas.width && y<m.canvas.height) pickAt(x, y);
  }
  if (ud && ud.paint && upts.size===0){ showContacts(); updateUnitsStep(); saveDefs(); refreshTexture(); }
  if (!upts.size) ud=null;
});
ust.addEventListener('pointercancel', e => { upts.delete(e.pointerId); if (!upts.size) ud=null; });
ust.addEventListener('pointerleave', () => { uvw.cursor=null; if (U.mode==='paint') uDraw(); });
window.addEventListener('resize', () => { if (um.classList.contains('open')){ uSize(); uDraw(); } });

$('#open-units').addEventListener('click', openUnits);
$('#u-mode-pick').addEventListener('click', () => setMode('pick'));
$('#u-mode-paint').addEventListener('click', () => setMode('paint'));
$('#u-brush').addEventListener('input', e => { U.brush=+e.target.value; uDraw(); });
$('#u-tol').addEventListener('input', e => { U.tol=+e.target.value; $('#u-tol-out').textContent=U.tol; markStale(); saveDefs(); });
$('#u-clean').addEventListener('change', e => { U.clean=+e.target.value; markStale(); saveDefs(); });
$('#u-run').addEventListener('click', classify);
$('#u-show').addEventListener('change', e => { U.show=e.target.value; uDraw(); });
$('#u-alpha').addEventListener('input', e => { U.alpha=+e.target.value; $('#u-alpha-out').textContent=Math.round(U.alpha*100)+'%'; uDraw(); });
$('#u-done').addEventListener('click', () => {
  if (!U.cls){ flash('Classify the map first.', true); return; }
  U.display = U.show==='map' ? 'units' : U.show; U.comp=null;
  closeUnits(); refreshTexture();
  if (!state.grid || !state.grid.tinfo) setBanner('Units are traced. Load a DEM in step 1 to see them on the terrain.');
});
$('#u-close').addEventListener('click', closeUnits);
document.addEventListener('keydown', e => { if (e.key==='Escape' && um.classList.contains('open')) closeUnits(); });
$('#display').addEventListener('change', e => { U.display=e.target.value; U.comp=null; refreshTexture(); });
updateUnitsStep();
