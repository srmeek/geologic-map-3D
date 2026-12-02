"use strict";
const $ = s => document.querySelector(s);
const WGS = '+proj=longlat +datum=WGS84 +no_defs';

/* ---------- coordinate systems ---------- */
const UT = { 32142:['North',41.78333333,40.71666667,40.33333333,1000000], 32143:['Central',40.65,39.01666667,38.33333333,2000000], 32144:['South',38.35,37.21666667,36.66666667,3000000] };
function crsFromCode(code){
  code = +code;
  if (code===4326) return {code, def:WGS, geo:true, name:'WGS 84 latitude/longitude'};
  if (code===4269) return {code, def:'+proj=longlat +datum=NAD83 +no_defs', geo:true, name:'NAD83 latitude/longitude'};
  if (code===4267) return {code, def:'+proj=longlat +ellps=clrk66 +towgs84=-8,160,176,0,0,0,0 +no_defs', geo:true, name:'NAD27 latitude/longitude'};
  if (code===3857) return {code, def:'EPSG:3857', geo:false, name:'Web Mercator'};
  if (code>=32601 && code<=32660) return {code, def:`+proj=utm +zone=${code-32600} +datum=WGS84 +units=m +no_defs`, geo:false, name:`WGS 84 / UTM zone ${code-32600}N`};
  if (code>=32701 && code<=32760) return {code, def:`+proj=utm +zone=${code-32700} +south +datum=WGS84 +units=m +no_defs`, geo:false, name:`WGS 84 / UTM zone ${code-32700}S`};
  if (code>=26901 && code<=26923) return {code, def:`+proj=utm +zone=${code-26900} +datum=NAD83 +units=m +no_defs`, geo:false, name:`NAD83 / UTM zone ${code-26900}N`};
  if (code>=6339 && code<=6348) return {code, def:`+proj=utm +zone=${code-6329} +datum=NAD83 +units=m +no_defs`, geo:false, name:`NAD83(2011) / UTM zone ${code-6329}N`};
  if (code>=26701 && code<=26722) return {code, def:`+proj=utm +zone=${code-26700} +ellps=clrk66 +towgs84=-8,160,176,0,0,0,0 +units=m +no_defs`, geo:false, name:`NAD27 / UTM zone ${code-26700}N`};
  if (UT[code]){ const [n,l1,l2,l0,y0]=UT[code];
    return {code, def:`+proj=lcc +lat_1=${l1} +lat_2=${l2} +lat_0=${l0} +lon_0=-111.5 +x_0=500000 +y_0=${y0} +datum=NAD83 +units=m +no_defs`, geo:false, name:`NAD83 / Utah ${n} (meters)`}; }
  return null;
}
function crsFromText(t){
  t = (t||'').trim();
  if (!t) return null;
  if (/^\+proj=/.test(t)){ try{ proj4(t, WGS, [0,0]); }catch(e){ return {error:'That proj4 definition didn’t parse.'}; }
    return {code:null, def:t, geo:/longlat/.test(t), name:'Custom definition'}; }
  const m = t.match(/(\d{4,5})/);
  const c = m && crsFromCode(m[1]);
  return c || {error:'That EPSG code isn’t built in. Paste a full proj4 definition instead (from epsg.io).'};
}
const PROJ_LIN = {9001:1, 9002:0.3048, 9003:1200/3937};
function datumFromKeys(gk){
  const g = gk.GeographicTypeGeoKey, d = gk.GeogGeodeticDatumGeoKey;
  const cit = [gk.GeogCitationGeoKey, gk.PCSCitationGeoKey, gk.GTCitationGeoKey].filter(Boolean).join(' ');
  if (g===4326 || d===6326 || /WGS[ _]?(19)?84/i.test(cit)) return {p:'+datum=WGS84', n:'WGS 84'};
  if (g===4267 || d===6267 || /NAD[ _]?(19)?27/i.test(cit)) return {p:'+ellps=clrk66 +towgs84=-8,160,176,0,0,0,0', n:'NAD27'};
  return {p:'+datum=NAD83', n:'NAD83'};
}
// Handles files whose projection is spelled out parameter by parameter ("user-defined"), common in ArcGIS exports
function userDefinedCRS(gk){
  const dt = datumFromKeys(gk), f = PROJ_LIN[gk.ProjLinearUnitsGeoKey] || 1;
  const units = f===1 ? '+units=m' : (gk.ProjLinearUnitsGeoKey===9003 ? '+units=us-ft' : '+units=ft');
  const pc = gk.ProjectionGeoKey, ct = gk.ProjCoordTransGeoKey;
  const cit = [gk.PCSCitationGeoKey, gk.GTCitationGeoKey].filter(Boolean).join(' ');
  if (/web[ _]?mercator|pseudo[ _-]?mercator|auxiliary[ _]?sphere|3857|900913/i.test(cit + ' ' + (gk.GeogCitationGeoKey||''))) return crsFromCode(3857);
  let zone = null, south = false;
  if (pc>=16001 && pc<=16060) zone = pc-16000;
  else if (pc>=16101 && pc<=16160){ zone = pc-16100; south = true; }
  else { const mm = cit.match(/UTM[\s_]*zone[\s_]*(\d{1,2})\s*([NS])?/i); if (mm){ zone = +mm[1]; south = (mm[2]||'N').toUpperCase()==='S'; } }
  if (zone) return {code:null, def:`+proj=utm +zone=${zone}${south?' +south':''} ${dt.p} ${units} +no_defs`, geo:false,
    name:`${dt.n} / UTM zone ${zone}${south?'S':'N'}${f!==1?' (feet)':''}`, unitFactor: f!==1 ? f : undefined};
  const v = k => gk[k]!=null ? +gk[k] : null;
  const pick = (...ks) => { for (const k of ks){ const x = v(k); if (x!=null) return x; } return 0; };
  const x0 = pick('ProjFalseEastingGeoKey','ProjFalseOriginEastingGeoKey')*f, y0 = pick('ProjFalseNorthingGeoKey','ProjFalseOriginNorthingGeoKey')*f;
  const lon0 = pick('ProjNatOriginLongGeoKey','ProjFalseOriginLongGeoKey','ProjCenterLongGeoKey');
  const lat0 = pick('ProjNatOriginLatGeoKey','ProjFalseOriginLatGeoKey','ProjCenterLatGeoKey');
  const tail = `+x_0=${x0} +y_0=${y0} ${dt.p} ${units} +no_defs`;
  let def = null, kind = '';
  if (ct===1){ def = `+proj=tmerc +lat_0=${lat0} +lon_0=${lon0} +k=${v('ProjScaleAtNatOriginGeoKey') ?? 1} ${tail}`; kind = 'Transverse Mercator'; }
  else if (ct===8){ def = `+proj=lcc +lat_1=${v('ProjStdParallel1GeoKey')} +lat_2=${v('ProjStdParallel2GeoKey') ?? v('ProjStdParallel1GeoKey')} +lat_0=${lat0} +lon_0=${lon0} ${tail}`; kind = 'Lambert conformal conic'; }
  else if (ct===11){ def = `+proj=aea +lat_1=${v('ProjStdParallel1GeoKey')} +lat_2=${v('ProjStdParallel2GeoKey')} +lat_0=${lat0} +lon_0=${lon0} ${tail}`; kind = 'Albers equal-area'; }
  else if (ct===7){ if (gk.GeogEllipsoidGeoKey===7059 || /sphere/i.test(gk.GeogCitationGeoKey||'')) return crsFromCode(3857);
    def = `+proj=merc +lon_0=${lon0} +k=${v('ProjScaleAtNatOriginGeoKey') ?? 1} ${tail}`; kind = 'Mercator'; }
  if (!def) return null;
  try { proj4(def, WGS, [x0, y0]); } catch(e){ return null; }
  return {code:null, def, geo:false, name:`${dt.n} / ${kind} (defined in the file)`, unitFactor: f!==1 ? f : undefined};
}
function crsFromGeoKeys(gk){
  if (!gk) return null;
  let c = null;
  const pcs = gk.ProjectedCSTypeGeoKey;
  if (pcs && pcs!==32767) c = crsFromCode(pcs);
  if (!c && gk.GTModelTypeGeoKey===2) c = crsFromCode(gk.GeographicTypeGeoKey && gk.GeographicTypeGeoKey!==32767 ? gk.GeographicTypeGeoKey : 4326);
  if (!c && gk.GTModelTypeGeoKey!==2) c = userDefinedCRS(gk);
  if (c && !c.geo && !c.unitFactor){ const f = PROJ_LIN[gk.ProjLinearUnitsGeoKey]; if (f && f!==1) c.unitFactor = f; }
  return c;
}
// Last resort: infer the system from the size of the map's coordinates and the DEM's location
function guessMapCRS(m){
  const d = state.dem, ll = demCenterLL(); if (!d || !ll) return null;
  const e = demExtent(d), t = d.crs.geo ? (p => p) : transformer(d.crs, {def:WGS});
  const pts = [[e[0],e[1]],[e[2],e[3]],[e[0],e[3]],[e[2],e[1]]].map(t);
  const lo = Math.min(...pts.map(p=>p[0]))-0.5, hi = Math.max(...pts.map(p=>p[0]))+0.5;
  const la = Math.min(...pts.map(p=>p[1]))-0.5, lb = Math.max(...pts.map(p=>p[1]))+0.5;
  const z = Math.floor((ll[0]+180)/6)+1, cands = [4269, 3857];
  if (ll[1]>=0 && z<=23) cands.push(26900+z);
  cands.push(ll[1]>=0 ? 32600+z : 32700+z);
  const cx = m.origin[0]+m.res[0]*m.W/2, cy = m.origin[1]+m.res[1]*m.H/2;
  for (const code of cands){ const c = crsFromCode(code); if (!c) continue;
    try { const p = c.geo ? [cx,cy] : proj4(c.def, WGS, [cx,cy]);
      if (p[0]>=lo && p[0]<=hi && p[1]>=la && p[1]<=lb) return Object.assign(c, {guessed:true}); } catch(err){}
  }
  return null;
}
function transformer(from, to){
  if (!from || !to) return null;
  if (from.def===to.def) return p => p;
  const t = proj4(from.def, to.def);
  return p => t.forward(p);
}
function parseCoord(s){
  s = String(s||'').trim(); if (!s) return NaN;
  const neg = /^-/.test(s) || /[SWsw]\s*$/.test(s) || /^[SWsw]/.test(s);
  const n = s.match(/\d+(?:\.\d+)?/g); if (!n) return NaN;
  const v = +n[0] + (n[1]? n[1]/60 : 0) + (n[2]? n[2]/3600 : 0);
  return neg ? -v : v;
}
const parseNum = s => { const v = parseFloat(String(s||'').replace(/[,\s]/g,'')); return isFinite(v) ? v : NaN; };

/* ---------- state ---------- */
let libraryLoading = false;
const state = { mapConfig:null, dem:null, map:null, ve:1, shade:true, sides:true, detail:450, grid:null, area:'sheet', bounds:{n:'',s:'',w:'',e:''} };
let MAXTEX = 4096;

/* ---------- three.js scene ---------- */
const viewport = $('#viewport');
const renderer = new THREE.WebGLRenderer({antialias:true, alpha:true});
renderer.setPixelRatio(Math.min(window.devicePixelRatio||1, 2));
renderer.outputEncoding = THREE.sRGBEncoding;
viewport.appendChild(renderer.domElement);
MAXTEX = Math.min(renderer.capabilities.maxTextureSize || 4096, 4096);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(36, 1, 1, 1e6);
const controls = new THREE.OrbitControls(camera, renderer.domElement);
controls.enableDamping = true; controls.dampingFactor = 0.08; controls.maxPolarAngle = Math.PI*0.495;
scene.add(new THREE.HemisphereLight(0xffffff, 0x8d8474, 0.62));
const sun = new THREE.DirectionalLight(0xffffff, 0.7); sun.position.set(-1, 1.25, -1); scene.add(sun);
const group = new THREE.Group(); scene.add(group);
let terrainMesh = null, sideMesh = null, edgeLine = null, terrainTex = null;

function cssVar(n){ return getComputedStyle(document.documentElement).getPropertyValue(n).trim(); }
function resize(){ const r = viewport.getBoundingClientRect(); if (!r.width||!r.height) return;
  renderer.setSize(r.width, r.height, false); camera.aspect = r.width/r.height; camera.updateProjectionMatrix(); }
new ResizeObserver(resize).observe(viewport);
const needle = $('#needle');
(function loop(){ requestAnimationFrame(loop); controls.update(); renderer.render(scene, camera);
  needle.setAttribute('transform', `rotate(${controls.getAzimuthalAngle()*180/Math.PI})`); })();

function disposeGroup(){
  for (const o of [...group.children]){ group.remove(o); o.geometry && o.geometry.dispose(); o.material && [].concat(o.material).forEach(mm => mm.dispose()); }
  if (terrainTex){ terrainTex.dispose(); terrainTex = null; }
  terrainMesh = sideMesh = edgeLine = null;
}
function terrainMaterial(){
  return state.shade ? new THREE.MeshLambertMaterial({map:terrainTex}) : new THREE.MeshBasicMaterial({map:terrainTex});
}

/* grid: {nx, ny, xm[], ym[] (metric, centered; j=0 is north), h (m), uv, tex (canvas), inv(xm,ym)->[x,y], crs} */
function buildMesh(g, refit){
  disposeGroup();
  const {nx, ny, xm, ym, h} = g, n = nx*ny;
  let lo=Infinity, hi=-Infinity; for (let k=0;k<n;k++){ const v=h[k]; if (v<lo) lo=v; if (v>hi) hi=v; }
  const relief = Math.max(hi-lo, 1);
  g.lo = lo; g.hi = hi; g.base = lo - Math.max(relief*0.35, 60);
  const pos = new Float32Array(n*3);
  for (let j=0;j<ny;j++) for (let i=0;i<nx;i++){ const k=j*nx+i; pos[3*k]=xm[i]; pos[3*k+1]=h[k]-g.base; pos[3*k+2]=-ym[j]; }
  const idx = new Uint32Array((nx-1)*(ny-1)*6), M = g.inside, mixed = []; let t=0;
  const put = (p,q,r) => { if (M && (M[p]!==M[q] || M[q]!==M[r])) mixed.push(p,q,r); else { idx[t++]=p; idx[t++]=q; idx[t++]=r; } };
  for (let j=0;j<ny-1;j++) for (let i=0;i<nx-1;i++){ const a=j*nx+i, b=a+1, c=a+nx, d=c+1;
    put(a,c,b); put(b,c,d); }
  const nPure = t; for (const v of mixed) idx[t++]=v;
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(pos,3));
  geom.setAttribute('uv', new THREE.BufferAttribute(g.uv,2));
  geom.setIndex(new THREE.BufferAttribute(idx,1));
  geom.addGroup(0, nPure, 0); if (mixed.length) geom.addGroup(nPure, mixed.length, 1);
  geom.computeVertexNormals();
  terrainTex = new THREE.CanvasTexture(g.tex);
  terrainTex.encoding = THREE.sRGBEncoding;
  terrainTex.anisotropy = renderer.capabilities.getMaxAnisotropy();
  terrainMesh = new THREE.Mesh(geom, [terrainMaterial(), new THREE.MeshLambertMaterial({color:0xa3a39e})]);
  group.add(terrainMesh);

  // block sides, bottom, and top edge
  const ring = [];
  for (let i=0;i<nx;i++) ring.push(i);
  for (let j=1;j<ny;j++) ring.push(j*nx+nx-1);
  for (let i=nx-2;i>=0;i--) ring.push((ny-1)*nx+i);
  for (let j=ny-2;j>=1;j--) ring.push(j*nx);
  ring.push(0);
  const sp = [];
  for (let r=0;r<ring.length-1;r++){
    const p=ring[r], q=ring[r+1];
    const px=pos[3*p], py=pos[3*p+1], pz=pos[3*p+2], qx=pos[3*q], qy=pos[3*q+1], qz=pos[3*q+2];
    sp.push(px,py,pz, px,0,pz, qx,qy,qz,  qx,qy,qz, px,0,pz, qx,0,qz);
  }
  const x0=xm[0], x1=xm[nx-1], z0=-ym[0], z1=-ym[ny-1];
  sp.push(x0,0,z0, x1,0,z0, x0,0,z1,  x1,0,z0, x1,0,z1, x0,0,z1);
  const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.Float32BufferAttribute(sp,3)); sg.computeVertexNormals();
  sideMesh = new THREE.Mesh(sg, new THREE.MeshLambertMaterial({color:new THREE.Color(cssVar('--side')||'#b3a28a'), side:THREE.DoubleSide}));
  sideMesh.visible = state.sides; group.add(sideMesh);
  const ep = []; for (const k of ring) ep.push(pos[3*k], pos[3*k+1], pos[3*k+2]);
  const eg = new THREE.BufferGeometry(); eg.setAttribute('position', new THREE.Float32BufferAttribute(ep,3));
  edgeLine = new THREE.Line(eg, new THREE.LineBasicMaterial({color:new THREE.Color(cssVar('--edge')||'#3b3127')}));
  edgeLine.visible = state.sides; group.add(edgeLine);

  group.scale.y = state.ve;
  state.grid = g;
  if (refit) fitView();
}
function fitView(){
  const g = state.grid; if (!g) return;
  const w = g.xm[g.nx-1]-g.xm[0], d = g.ym[0]-g.ym[g.ny-1], s = Math.max(w,d);
  const ty = ((g.hi+g.lo)/2 - g.base)*state.ve*0.6;
  controls.target.set(0, ty, 0);
  camera.position.set(-0.45*s, ty + 0.85*s, 1.05*s);
  camera.near = s/2000; camera.far = s*30; camera.updateProjectionMatrix();
  controls.update();
}

/* ---------- hover readout ---------- */
const ray = new THREE.Raycaster(), mouse = new THREE.Vector2(), readout = $('#readout');
let hoverPending = null;
renderer.domElement.addEventListener('pointermove', e => { hoverPending = e; requestAnimationFrame(doHover); });
renderer.domElement.addEventListener('pointerleave', () => { readout.style.display='none'; });
function fmt(v, d=0){ return v.toLocaleString(undefined,{maximumFractionDigits:d, minimumFractionDigits:d}); }
function doHover(){
  const e = hoverPending; if (!e || !terrainMesh) return; hoverPending = null;
  const r = renderer.domElement.getBoundingClientRect();
  mouse.set(((e.clientX-r.left)/r.width)*2-1, -((e.clientY-r.top)/r.height)*2+1);
  ray.setFromCamera(mouse, camera);
  const hit = ray.intersectObject(terrainMesh)[0];
  if (!hit){ readout.style.display='none'; return; }
  const g = state.grid, p = group.worldToLocal(hit.point.clone());
  const elev = p.y + g.base;
  let txt = `Elevation ${fmt(elev)} m (${fmt(elev/0.3048)} ft)`;
  const src = g.inv(p.x, -p.z);
  if (g.crs && g.crs.def){
    if (!g.crs.geo) txt += `<br>${g.crs.name}: E ${fmt(src[0])}, N ${fmt(src[1])}`;
    try { const ll = g.crs.geo ? src : proj4(g.crs.def, WGS, src);
      txt += `<br>${fmt(Math.abs(ll[1]),5)}° ${ll[1]>=0?'N':'S'}, ${fmt(Math.abs(ll[0]),5)}° ${ll[0]>=0?'E':'W'}`; } catch(err){}
  } else txt += `<br>Demo coordinates: ${fmt(src[0])} m east, ${fmt(src[1])} m north`;
  if (typeof unitAtHit==='function'){ const un = unitAtHit(hit); if (un) txt = `<strong>${esc(un)}</strong><br>` + txt; }
  readout.innerHTML = txt; readout.style.display = 'block';
}

/* ---------- demo terrain ---------- */
function demoHeight(x,y){
  return 1650 + 380*Math.exp(-(((x-3200)/1900)**2))
    + 110*Math.sin(x/640)*Math.cos(y/820) + 60*Math.sin((x+y)/430)
    - 260*Math.exp(-(((y-3000-420*Math.sin(x/1150))/380)**2))
    - 140*Math.exp(-(((x-1200-200*Math.sin(y/900))/300)**2));
}
const DEMO_COLORS = ['#7aa7c7','#9cc39a','#e0cf7a','#e8a374','#c98aa3','#a9a3d4','#8fc6b3','#e9bd86','#b9c47c'];
function demoUnit(x,y,z){
  const dip = 25*Math.PI/180, az = 120*Math.PI/180;
  const s = Math.sin(dip)*Math.sin(az)*x + Math.sin(dip)*Math.cos(az)*y + Math.cos(dip)*z;
  return Math.floor((s - 600)/140);
}
function buildDemo(refit){
  const N=300, size=6000, nx=N, ny=N;
  const xm = new Float64Array(nx), ym = new Float64Array(ny), h = new Float32Array(nx*ny), uv = new Float32Array(nx*ny*2);
  for (let i=0;i<nx;i++) xm[i] = i/(nx-1)*size - size/2;
  for (let j=0;j<ny;j++) ym[j] = size/2 - j/(ny-1)*size;
  for (let j=0;j<ny;j++) for (let i=0;i<nx;i++){ const k=j*nx+i;
    h[k] = demoHeight(xm[i]+size/2, ym[j]+size/2); uv[2*k]=i/(nx-1); uv[2*k+1]=1-j/(ny-1); }
  const T=1024, c=document.createElement('canvas'); c.width=c.height=T;
  const ctx=c.getContext('2d'), im=ctx.createImageData(T,T), U=new Int16Array(T*T);
  for (let r=0;r<T;r++) for (let q=0;q<T;q++){ const x=q/(T-1)*size, y=size-r/(T-1)*size; U[r*T+q]=demoUnit(x,y,demoHeight(x,y)); }
  const rgb = DEMO_COLORS.map(hx=>[parseInt(hx.slice(1,3),16),parseInt(hx.slice(3,5),16),parseInt(hx.slice(5,7),16)]);
  for (let r=0;r<T;r++) for (let q=0;q<T;q++){ const k=r*T+q, u=U[k];
    const edge = (q<T-1 && U[k+1]!==u) || (r<T-1 && U[k+T]!==u);
    const col = rgb[((u%rgb.length)+rgb.length)%rgb.length];
    im.data[4*k]=edge?40:col[0]; im.data[4*k+1]=edge?34:col[1]; im.data[4*k+2]=edge?28:col[2]; im.data[4*k+3]=255; }
  ctx.putImageData(im,0,0);
  buildMesh({nx, ny, xm, ym, h, uv, tex:c, inv:(a,b)=>[a+size/2, b+size/2], crs:null}, refit);
}

/* ---------- loading DEM ---------- */
const busy = $('#busy');
function setBusy(t){ busy.textContent = t||''; busy.style.display = t ? 'grid' : 'none'; }
function setBanner(t){ $('#banner').innerHTML = t ? `<span>${t}</span>` : ''; }
async function getGeo(img){
  try { return {origin:img.getOrigin(), res:img.getResolution()}; } catch(e){ return null; }
}
async function loadDEMFiles(files){
  if (!files || !files.length) return; if (!libraryLoading) state.mapConfig = null;
  setBusy('Reading elevation data…');
  try{
    const tiles = [];
    for (const f of files){
      const tiff = await GeoTIFF.fromBlob(f), img = await tiff.getImage();
      const geo = await getGeo(img);
      if (!geo) throw new Error(`${f.name} has no georeferencing, so it can’t be placed on a map. Use a GeoTIFF DEM.`);
      if (img.getSamplesPerPixel()>1) throw new Error(`${f.name} looks like a color image, not elevations. Load it as the map in step 2.`);
      tiles.push({file:f, img, W:img.getWidth(), H:img.getHeight(), origin:geo.origin, res:geo.res, nodata:img.getGDALNoData(), crs:crsFromGeoKeys(img.getGeoKeys())});
    }
    const t0 = tiles[0];
    if (tiles.length===1){
      state.dem = { file:t0.file, files, img:t0.img, W:t0.W, H:t0.H, origin:t0.origin, res:t0.res, nodata:t0.nodata, crs:t0.crs, vunit:'m' };
    } else {
      // several adjoining tiles: stitch them into one virtual DEM
      const rx = t0.res[0], ry = t0.res[1];
      for (const t of tiles) if (Math.abs(t.res[0]-rx) > Math.abs(rx)*1e-6 || Math.abs(t.res[1]-ry) > Math.abs(ry)*1e-6 || (t.crs && t0.crs && t.crs.def!==t0.crs.def))
        throw new Error('These DEM tiles have different cell sizes or coordinate systems, so they can’t be joined. Use tiles from the same product.');
      const ox = Math.min(...tiles.map(t => t.origin[0])), oy = ry<0 ? Math.max(...tiles.map(t => t.origin[1])) : Math.min(...tiles.map(t => t.origin[1]));
      const ex = Math.max(...tiles.map(t => t.origin[0]+rx*t.W)), ey = ry<0 ? Math.min(...tiles.map(t => t.origin[1]+ry*t.H)) : Math.max(...tiles.map(t => t.origin[1]+ry*t.H));
      const W = Math.round((ex-ox)/rx), H = Math.round((ey-oy)/ry);
      for (const t of tiles){ t.offC = Math.round((t.origin[0]-ox)/rx); t.offR = Math.round((t.origin[1]-oy)/ry); }
      const mosaic = { async readRasters(o){
        const [c0,r0,c1,r1] = o.window, w = o.width, h = o.height, out = new Float32Array(w*h).fill(NaN);
        for (const t of tiles){
          const oc0 = Math.max(c0, t.offC), oc1 = Math.min(c1, t.offC+t.W), or0 = Math.max(r0, t.offR), or1 = Math.min(r1, t.offR+t.H);
          if (oc1<=oc0 || or1<=or0) continue;
          const i0 = Math.max(0, Math.floor((oc0-c0)/(c1-c0)*w)), i1 = Math.min(w, Math.ceil((oc1-c0)/(c1-c0)*w));
          const j0 = Math.max(0, Math.floor((or0-r0)/(r1-r0)*h)), j1 = Math.min(h, Math.ceil((or1-r0)/(r1-r0)*h));
          if (i1<=i0 || j1<=j0) continue;
          const tc0 = Math.max(0, Math.floor(c0+i0*(c1-c0)/w-t.offC)), tc1 = Math.min(t.W, Math.max(tc0+1, Math.ceil(c0+i1*(c1-c0)/w-t.offC)));
          const tr0 = Math.max(0, Math.floor(r0+j0*(r1-r0)/h-t.offR)), tr1 = Math.min(t.H, Math.max(tr0+1, Math.ceil(r0+j1*(r1-r0)/h-t.offR)));
          const part = await t.img.readRasters({window:[tc0,tr0,tc1,tr1], width:i1-i0, height:j1-j0, samples:[0], interleave:true, resampleMethod:o.resampleMethod});
          for (let j=j0;j<j1;j++) for (let i=i0;i<i1;i++){ const v = part[(j-j0)*(i1-i0)+(i-i0)]; if (v!==t.nodata && isFinite(v) && v>-1e4 && isNaN(out[j*w+i])) out[j*w+i] = v; }
        }
        return out;
      }};
      state.dem = { file:t0.file, files, img:mosaic, W, H, origin:[ox,oy], res:[rx,ry], nodata:t0.nodata, crs:t0.crs, vunit:'m' };
    }
    await rebuild(true);
  }catch(err){ showDemInfo(err.message); }
  setBusy('');
}
$('#dem-file').addEventListener('change', e => { const f = [...e.target.files]; e.target.value=''; loadDEMFiles(f); });
function demCenterLL(){
  const d = state.dem; if (!d || !d.crs) return null;
  const c = [d.origin[0]+d.res[0]*d.W/2, d.origin[1]+d.res[1]*d.H/2];
  try { return d.crs.geo ? c : proj4(d.crs.def, WGS, c); } catch(e){ return null; }
}
function showDemInfo(errText){
  const d = state.dem, el = $('#dem-info');
  $('#step-dem').classList.toggle('done', !!d && !errText);
  if (!d){ el.innerHTML = errText ? `<div class="msg err">${errText}</div>` : ''; return; }
  let cell = Math.abs(d.res[0]);
  if (d.crs && d.crs.geo){ const ll = demCenterLL(); cell *= 111320*Math.cos((ll?ll[1]:40)*Math.PI/180); }
  else if (d.crs && d.crs.unitFactor) cell *= d.crs.unitFactor;
  const g = state.grid;
  el.innerHTML = `<dl class="info"><dt>File</dt><dd>${d.files && d.files.length>1 ? `${d.files.length} tiles joined: ${d.files.map(f => esc(f.name)).join(', ')}` : esc(d.file.name)}</dd>
    <dt>Size</dt><dd>${d.W.toLocaleString()} × ${d.H.toLocaleString()} cells, about ${fmt(cell,1)} m each</dd>
    <dt>System</dt><dd>${d.crs ? esc(d.crs.name) : '<span style="color:var(--err)">Not recognized</span>'}</dd>
    ${describeLL(demExtent(d), d.crs) ? `<dt>Covers</dt><dd>${describeLL(demExtent(d), d.crs)}</dd>` : ''}
    ${g && g.crs===d.crs ? `<dt>Relief</dt><dd>${fmt(g.lo)} to ${fmt(g.hi)} m in view</dd>` : ''}</dl>
    <div class="field"><label for="dem-crs">Coordinate system override</label>
      <input type="text" id="dem-crs" placeholder="EPSG code or proj4 definition" value="${d.crs && d.crs.code ? 'EPSG:'+d.crs.code : ''}"></div>
    <div class="field"><label for="dem-vu">Elevation units</label>
      <select id="dem-vu"><option value="m"${d.vunit==='m'?' selected':''}>Meters</option><option value="ft"${d.vunit==='ft'?' selected':''}>Feet</option></select></div>
    ${errText ? `<div class="msg err">${errText}</div>` : ''}`;
  $('#dem-crs').addEventListener('change', async ev => {
    const c = crsFromText(ev.target.value);
    if (c && c.error){ showDemInfo(c.error); return; }
    d.crs = c; await rebuild(true);
  });
  $('#dem-vu').addEventListener('change', async ev => { d.vunit = ev.target.value; await rebuild(false); });
}
function demExtent(d){ const [ox,oy]=d.origin, [rx,ry]=d.res;
  return [Math.min(ox,ox+rx*d.W), Math.min(oy,oy+ry*d.H), Math.max(ox,ox+rx*d.W), Math.max(oy,oy+ry*d.H)]; }
function describeLL(e, crs){
  if (!crs || !e.every(isFinite)) return null;
  try {
    const t = crs.geo ? (p => p) : transformer(crs, {def:WGS});
    const pts = [[e[0],e[1]],[e[2],e[1]],[e[0],e[3]],[e[2],e[3]]].map(t);
    const xs = pts.map(p=>p[0]), ys = pts.map(p=>p[1]);
    const NS = v => `${fmt(Math.abs(v),3)}°${v>=0?'N':'S'}`, EW = v => `${fmt(Math.abs(v),3)}°${v>=0?'E':'W'}`;
    return `${NS(Math.min(...ys))} to ${NS(Math.max(...ys))}, ${EW(Math.min(...xs))} to ${EW(Math.max(...xs))}`;
  } catch(err){ return null; }
}
const esc = s => String(s).replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));

/* ---------- loading map ---------- */
function texSize(W,H){ const s = Math.min(1, MAXTEX/Math.max(W,H)); return [Math.max(1,Math.round(W*s)), Math.max(1,Math.round(H*s))]; }
async function readTiffRGB(tiff, first, outW, outH){
  let img = first; const W0 = first.getWidth();
  const count = await tiff.getImageCount();
  for (let i=1;i<count;i++){ const o = await tiff.getImage(i);
    if (o.fileDirectory.NewSubfileType & 4) continue;
    if (o.getWidth() >= outW && o.getWidth() < img.getWidth()) img = o; }
  const W = img.getWidth(), H = img.getHeight();
  const out = new Uint8ClampedArray(outW*outH*4);
  const inRows = Math.max(1, Math.floor(12e6 / W));
  const outStep = Math.max(1, Math.floor(inRows*outH/H));
  for (let k0=0;k0<outH;k0+=outStep){
    const k1 = Math.min(outH, k0+outStep);
    const r0 = Math.floor(k0*H/outH), r1 = Math.max(r0+1, Math.min(H, Math.round(k1*H/outH)));
    const rgb = await img.readRGB({window:[0,r0,W,r1], width:outW, height:k1-k0, interleave:true});
    for (let p=0, n=(k1-k0)*outW; p<n; p++){ const o=(k0*outW+p)*4; out[o]=rgb[3*p]; out[o+1]=rgb[3*p+1]; out[o+2]=rgb[3*p+2]; out[o+3]=255; }
    setBusy(`Reading map image… ${Math.round(100*k1/outH)}%`);
  }
  const c = document.createElement('canvas'); c.width=outW; c.height=outH;
  c.getContext('2d').putImageData(new ImageData(out, outW, outH), 0, 0);
  return c;
}
async function loadMapFile(f){
  if (!f) return;
  setBusy('Reading map image…');
  try{
    let map;
    if (/\.tiff?$/i.test(f.name) || f.type==='image/tiff'){
      const tiff = await GeoTIFF.fromBlob(f), img = await tiff.getImage();
      const W = img.getWidth(), H = img.getHeight(), [tw,th] = texSize(W,H);
      const canvas = await readTiffRGB(tiff, img, tw, th);
      const geo = await getGeo(img);
      map = geo ? {kind:'geotiff', file:f, W, H, canvas, origin:geo.origin, res:geo.res, geoKeys:img.getGeoKeys(), crs:crsFromGeoKeys(img.getGeoKeys())}
                : {kind:'image', file:f, W, H, canvas, cps:[], sys:'geo', crop:true};
    } else {
      const bmp = await createImageBitmap(f);
      const [tw,th] = texSize(bmp.width, bmp.height);
      const canvas = document.createElement('canvas'); canvas.width=tw; canvas.height=th;
      const ctx = canvas.getContext('2d'); ctx.imageSmoothingQuality='high'; ctx.drawImage(bmp,0,0,tw,th); bmp.close && bmp.close();
      map = {kind:'image', file:f, W:bmp.width, H:bmp.height, canvas, cps:[], sys:'geo', crop:true};
    }
    state.map = map;
    if (typeof onMapChanged==='function') onMapChanged();
    if (map.kind==='image'){ showMapInfo(); setBusy(''); openGeo(); return; }
    await rebuild(true);
  }catch(err){ state.map=null; showMapInfo('That file couldn’t be read as an image. '+err.message); }
  setBusy('');
}
$('#map-file').addEventListener('change', e => { const f = e.target.files[0]; e.target.value=''; loadMapFile(f); });
function showMapInfo(errText, okText){
  const m = state.map, el = $('#map-info');
  if (!m){ $('#step-map').classList.remove('done'); el.innerHTML = errText ? `<div class="msg err">${errText}</div>` : ''; return; }
  let status = '';
  if (m.kind==='geotiff') status = m.crs ? esc(m.crs.name) + (m.crs.guessed ? ' <span style="color:var(--muted)">(guessed from the map’s coordinates, so confirm it on the map’s margin)</span>' : '') : '<span style="color:var(--err)">Not recognized</span>';
  else { const f = fitControl(m); status = f.ok ? `Placed with ${f.n} control points` : 'Not placed yet'; }
  const keyInfo = m.geoKeys ? Object.entries(m.geoKeys).filter(([k]) => /Citation|CSType|Projection|CoordTrans|Datum|ModelType|LinearUnits|TypeGeoKey/.test(k))
    .map(([k,v]) => `${esc(k.replace(/GeoKey$/,''))}: ${esc(v)}`).join('<br>') : '';
  $('#step-map').classList.toggle('done', !errText && (m.kind==='geotiff' ? !!m.crs : fitControl(m).ok));
  el.innerHTML = `<dl class="info"><dt>File</dt><dd>${esc(m.file.name)}</dd>
    <dt>Size</dt><dd>${m.W.toLocaleString()} × ${m.H.toLocaleString()} pixels</dd>
    ${m.kind==='geotiff' ? `<dt>Top-left</dt><dd>${fmt(m.origin[0],2)}, ${fmt(m.origin[1],2)}</dd><dt>Pixel size</dt><dd>${+Math.abs(m.res[0]).toPrecision(6)} map units</dd>` : ''}
    <dt>${m.kind==='geotiff'?'System':'Placement'}</dt><dd>${status}</dd></dl>
    ${m.kind==='geotiff' && keyInfo && (!m.crs || m.crs.guessed || m.crs.code==null) ? `<details><summary>What the file says about its coordinates</summary><p class="hint" style="margin-top:6px;overflow-wrap:anywhere">${keyInfo}</p></details>` : ''}
    ${m.kind==='geotiff' ? `<div class="field"><label for="map-crs">Coordinate system override</label>
      <input type="text" id="map-crs" placeholder="EPSG code or proj4 definition" value="${m.crs && m.crs.code ? 'EPSG:'+m.crs.code : ''}"></div>`
      : `<div class="row"><button class="btn ghost" id="open-geo">Edit control points</button></div>`}
    ${errText ? `<div class="msg err">${errText}</div>` : okText ? `<div class="msg ok">${okText}</div>` : ''}`;
  const mc = $('#map-crs');
  if (mc) mc.addEventListener('change', async ev => { const c = crsFromText(ev.target.value);
    if (c && c.error){ showMapInfo(c.error); return; } m.crs = c; await rebuild(true); });
  const og = $('#open-geo'); if (og) og.addEventListener('click', openGeo);
}

/* ---------- control point fit (q -> texture pixel) ---------- */
function cpQ(m, cp){
  if (m.sys==='geo'){
    let lat = parseCoord(cp.a), lon = parseCoord(cp.b);
    const c = demCenterLL(); if (c && c[0]<0 && lon>0) lon = -lon;
    return [lon, lat];
  }
  return [parseNum(cp.a), parseNum(cp.b)];
}
function fitControl(m){
  const pts = m.cps.filter(c => c.px!=null).map(c => ({p:[c.px,c.py], q:cpQ(m,c)})).filter(o => isFinite(o.q[0]) && isFinite(o.q[1]));
  const n = pts.length;
  if (n<2) return {ok:false, n, msg:'Place at least two points with coordinates. Three or more are better.'};
  const mx = pts.reduce((s,o)=>s+o.q[0],0)/n, my = pts.reduce((s,o)=>s+o.q[1],0)/n;
  let A;
  if (n===2){
    const [a,b] = pts, dq0=b.q[0]-a.q[0], dq1=b.q[1]-a.q[1];
    if (Math.abs(dq0)<1e-12 || Math.abs(dq1)<1e-12) return {ok:false, n, msg:'With two points, pick diagonal corners so they differ in both directions.'};
    const sx=(b.p[0]-a.p[0])/dq0, sy=(b.p[1]-a.p[1])/dq1;
    A = [sx,0,a.p[0]-sx*(a.q[0]-mx), 0,sy,a.p[1]-sy*(a.q[1]-my)];
  } else {
    let s=[[0,0,0],[0,0,0],[0,0,0]], bx=[0,0,0], by=[0,0,0];
    for (const o of pts){ const v=[o.q[0]-mx, o.q[1]-my, 1];
      for (let r=0;r<3;r++){ for (let c=0;c<3;c++) s[r][c]+=v[r]*v[c]; bx[r]+=v[r]*o.p[0]; by[r]+=v[r]*o.p[1]; } }
    const X = solve3(s,bx), Y = solve3(s,by);
    if (!X || !Y) return {ok:false, n, msg:'The points line up in a row, so the fit can’t work. Spread them across the map.'};
    A = [...X, ...Y];
  }
  const fwd = q => { const u=q[0]-mx, v=q[1]-my; return [A[0]*u+A[1]*v+A[2], A[3]*u+A[4]*v+A[5]]; };
  const det = A[0]*A[4]-A[1]*A[3];
  const inv = p => { const x=p[0]-A[2], y=p[1]-A[5]; return [( A[4]*x-A[1]*y)/det+mx, (-A[3]*x+A[0]*y)/det+my]; };
  let e=0; for (const o of pts){ const f=fwd(o.q); e+=(f[0]-o.p[0])**2+(f[1]-o.p[1])**2; }
  const rms = Math.sqrt(e/n), scale = m.W/m.canvas.width;
  return {ok:true, n, fwd, inv, rms: rms*scale, qs: pts.map(o=>o.q)};
}
function solve3(M,b){
  const a = M.map((r,i)=>[...r,b[i]]);
  for (let c=0;c<3;c++){
    let p=c; for (let r=c+1;r<3;r++) if (Math.abs(a[r][c])>Math.abs(a[p][c])) p=r;
    if (Math.abs(a[p][c])<1e-14) return null; [a[c],a[p]]=[a[p],a[c]];
    for (let r=0;r<3;r++) if (r!==c){ const f=a[r][c]/a[c][c]; for (let k=c;k<4;k++) a[r][k]-=f*a[c][k]; }
  }
  return [a[0][3]/a[0][0], a[1][3]/a[1][1], a[2][3]/a[2][2]];
}

/* ---------- map -> DEM relationship ---------- */
// returns {toPix(x,y)->[col,row] in texture pixels, extent:[xmin,ymin,xmax,ymax] in DEM CRS} or {error}
function mapRelation(m, d){
  const sampleRing = (fn, x0,y0,x1,y1) => { const out=[]; for (let s=0;s<=24;s++){ const t=s/24;
      out.push(fn(x0+(x1-x0)*t,y0), fn(x1,y0+(y1-y0)*t), fn(x1-(x1-x0)*t,y1), fn(x0,y1-(y1-y0)*t)); } return out; };
  const bbox = pts => { let a=[Infinity,Infinity,-Infinity,-Infinity];
    for (const p of pts) if (p && isFinite(p[0]) && isFinite(p[1])){ a[0]=Math.min(a[0],p[0]); a[1]=Math.min(a[1],p[1]); a[2]=Math.max(a[2],p[0]); a[3]=Math.max(a[3],p[1]); } return a; };
  const tw = m.canvas.width, th = m.canvas.height;
  if (m.kind==='geotiff'){
    if (!m.crs && d.crs) m.crs = guessMapCRS(m);
    if (!m.crs) return {error:'The map’s coordinate system wasn’t recognized. Enter it in the override box under step 2.'};
    if (!d.crs) return {error:'The DEM’s coordinate system wasn’t recognized. Enter it in step 1.'};
    const toMap = transformer(d.crs, m.crs), toDem = transformer(m.crs, d.crs);
    const [ox,oy]=m.origin, [rx,ry]=m.res;
    const toPix = (x,y) => { const p = toMap([x,y]); return [(p[0]-ox)/rx*tw/m.W, (p[1]-oy)/ry*th/m.H]; };
    const ext = bbox(sampleRing((c,r)=>{ try{ return toDem([ox+c*rx, oy+r*ry]); }catch(e){ return null; } }, 0,0,m.W,m.H));
    return {toPix, extent:ext};
  }
  const fit = fitControl(m);
  if (!fit.ok) return {error:'The map image isn’t placed yet. Use “Edit control points” to place it.'};
  let toQ = p => p, fromQ = p => p;
  if (m.sys==='geo'){
    if (!d.crs) return {error:'The DEM’s coordinate system wasn’t recognized, so latitude and longitude can’t be matched to it.'};
    toQ = transformer(d.crs, {def:WGS}); fromQ = transformer({def:WGS}, d.crs);
  }
  const toPix = (x,y) => fit.fwd(toQ([x,y]));
  let ring;
  if (m.crop && fit.n>=3){ const b = bbox(fit.qs); ring = sampleRing((a,c)=>[a,c], b[0],b[1],b[2],b[3]); }
  else ring = sampleRing((c,r)=>fit.inv([c,r]), 0,0,tw,th);
  const ext = bbox(ring.map(q => { try{ return fromQ(q); }catch(e){ return null; } }));
  return {toPix, extent:ext};
}
function paddedTexture(src){
  const P=2, c=document.createElement('canvas'); c.width=src.width+2*P; c.height=src.height+2*P;
  const ctx=c.getContext('2d'); ctx.fillStyle='#c4c7c4'; ctx.fillRect(0,0,c.width,c.height); ctx.drawImage(src,P,P);
  return {canvas:c, P};
}
function reliefTexture(h, nx, ny, lo, hi){
  const c=document.createElement('canvas'); c.width=nx; c.height=ny;
  const ctx=c.getContext('2d'), im=ctx.createImageData(nx,ny);
  const stops=[[0,[96,128,92]],[0.35,[170,170,118]],[0.65,[176,140,104]],[0.88,[200,190,180]],[1,[244,244,240]]];
  for (let k=0;k<nx*ny;k++){ const t=(h[k]-lo)/Math.max(hi-lo,1);
    let i=0; while (i<stops.length-2 && t>stops[i+1][0]) i++;
    const [t0,c0]=stops[i], [t1,c1]=stops[i+1], f=Math.min(1,Math.max(0,(t-t0)/(t1-t0)));
    for (let ch=0;ch<3;ch++) im.data[4*k+ch]=c0[ch]+(c1[ch]-c0[ch])*f; im.data[4*k+3]=255; }
  ctx.putImageData(im,0,0); return c;
}

/* ---------- terrain area helpers ---------- */
function intersectExt(a, b){
  if (!b || !b.every(isFinite)) return null;
  const x0=Math.max(a[0],b[0]), y0=Math.max(a[1],b[1]), x1=Math.min(a[2],b[2]), y1=Math.min(a[3],b[3]);
  return (x1>x0 && y1>y0) ? [x0,y0,x1,y1] : null;
}
function fixLon(lon){ const c = demCenterLL(); return (c && c[0]<0 && lon>0) ? -lon : lon; }
function borderExtent(d){
  const b = state.bounds, n = parseCoord(b.n), s = parseCoord(b.s), w = fixLon(parseCoord(b.w)), e = fixLon(parseCoord(b.e));
  if (![n,s,w,e].every(isFinite)) return {error:'Enter all four border coordinates, or fill them from the quadrangle.'};
  if (n<=s || e<=w) return {error:'North must be above south and east must be east of west. Check for a swapped pair.'};
  if (!d.crs) return {error:'The DEM’s coordinate system wasn’t recognized, so latitude and longitude can’t be matched to it.'};
  const t = transformer({def:WGS}, d.crs), pts = [];
  for (let k=0;k<=20;k++){ const f=k/20; pts.push([w+(e-w)*f,s],[w+(e-w)*f,n],[w,s+(n-s)*f],[e,s+(n-s)*f]); }
  const q = pts.map(t), xs = q.map(p=>p[0]), ys = q.map(p=>p[1]);
  return {ext:[Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]};
}
function mapCenterLL(){
  const m = state.map, d = state.dem; if (!m) return null;
  try {
    if (m.kind==='geotiff'){ const c = m.crs || (d && d.crs ? guessMapCRS(m) : null); if (!c) return null;
      const p = [m.origin[0]+m.res[0]*m.W/2, m.origin[1]+m.res[1]*m.H/2]; return c.geo ? p : proj4(c.def, WGS, p); }
    const f = fitControl(m); if (!f.ok) return null;
    const q = f.inv([m.canvas.width/2, m.canvas.height/2]);
    if (m.sys==='geo') return q;
    return d && d.crs ? (d.crs.geo ? q : proj4(d.crs.def, WGS, q)) : null;
  } catch(e){ return null; }
}
function dms(v, isLat){
  const a = Math.abs(v); let dg = Math.floor(a+1e-9), mn = Math.floor((a-dg)*60+1e-7), sc = Math.round(((a-dg)*60-mn)*6000)/100;
  if (sc>=60){ sc-=60; mn++; } if (mn>=60){ mn-=60; dg++; }
  return `${dg}°${String(mn).padStart(2,'0')}′${String(sc).padStart(2,'0')}″${isLat ? (v>=0?'N':'S') : (v>=0?'E':'W')}`;
}
async function readDEM(img, win, nx, ny){
  const [c0,r0,c1,r1] = win, Wn = c1-c0, Hn = r1-r0, out = new Float32Array(nx*ny);
  const inRows = Math.max(1, Math.floor(8e6 / Wn)), outStep = Math.max(1, Math.floor(inRows*ny/Hn));
  for (let k0=0;k0<ny;k0+=outStep){
    const k1 = Math.min(ny, k0+outStep);
    const a = r0+Math.floor(k0*Hn/ny), b = Math.min(r1, Math.max(a+1, r0+Math.ceil(k1*Hn/ny)));
    const part = await img.readRasters({window:[c0,a,c1,b], width:nx, height:k1-k0, samples:[0], interleave:true, resampleMethod:'bilinear'});
    out.set(part, k0*nx);
    if (ny>outStep) setBusy(`Building terrain… ${Math.round(100*k1/ny)}%`);
  }
  return out;
}

/* ---------- rebuild terrain from DEM (+ map) ---------- */
let buildToken = 0;
async function rebuild(refit){
  const token = ++buildToken, d = state.dem, m = state.map;
  $('#to-demo').hidden = !d && !m;
  if (!d){
    buildDemo(refit);
    setBanner(m ? 'Your map is loaded. Load a DEM in step 1 to drape it over the terrain.' : 'Showing demo terrain with dipping beds. Load a DEM and a map to see a real area.');
    showMapInfo(); return;
  }
  setBusy('Building terrain…');
  try{
    const [ox,oy]=d.origin, [rx,ry]=d.res;
    let ext = [Math.min(ox,ox+rx*d.W), Math.min(oy,oy+ry*d.H), Math.max(ox,ox+rx*d.W), Math.max(oy,oy+ry*d.H)];
    let rel = null, mapErr = null, areaErr = null;
    const demExt = ext.slice();
    if (m){ rel = mapRelation(m, d);
      if (rel.error){ mapErr = rel.error; rel = null; }
      else { const ov = intersectExt(demExt, rel.extent);
        if (!ov){ const ml = describeLL(rel.extent, d.crs), dl = describeLL(demExt, d.crs);
          mapErr = 'The map and the DEM don’t overlap. ' + (ml && dl ? `The map lands at ${ml}, but the DEM covers ${dl}.` : 'Check that both coordinate systems are right.'); rel = null; }
        else if (state.area==='sheet' || state.area==='sheet-border') ext = ov; } }
    if (state.area==='border' || state.area==='sheet-border'){
      const b = borderExtent(d);
      if (b.error) areaErr = b.error;
      else { const ov = intersectExt(demExt, b.ext);
        if (!ov) areaErr = 'That border isn’t on this DEM. Check the coordinates, and use W for western longitudes.';
        else if (state.area==='border') ext = ov; }
      if (areaErr && rel && state.area==='border'){ const ov = intersectExt(demExt, rel.extent); if (ov) ext = ov; }
    }
    // DEM pixel window
    const ca=(ext[0]-ox)/rx, cb=(ext[2]-ox)/rx, ra=(ext[3]-oy)/ry, rb=(ext[1]-oy)/ry;
    const c0=Math.max(0,Math.floor(Math.min(ca,cb))), c1=Math.min(d.W,Math.ceil(Math.max(ca,cb)));
    const r0=Math.max(0,Math.floor(Math.min(ra,rb))), r1=Math.min(d.H,Math.ceil(Math.max(ra,rb)));
    if (c1-c0<3 || r1-r0<3) throw new Error('The overlap between the map and the DEM is too small to build terrain.');
    const wx0=ox+c0*rx, wx1=ox+c1*rx, wy0=oy+r0*ry, wy1=oy+r1*ry;
    const xc=(wx0+wx1)/2, yc=(wy0+wy1)/2;
    let kx=1, ky=1;
    if (d.crs && d.crs.geo){ kx = 111320*Math.cos(yc*Math.PI/180); ky = 110574; }
    else if (d.crs && d.crs.unitFactor){ kx = ky = d.crs.unitFactor; }
    else if (!d.crs && Math.abs(rx)<0.01){ kx = 111320*Math.cos(yc*Math.PI/180); ky = 110574; }
    const wM = Math.abs(wx1-wx0)*kx, hM = Math.abs(wy1-wy0)*ky, long = Math.max(wM,hM);
    let nx = Math.max(3, Math.round(state.detail*wM/long)), ny = Math.max(3, Math.round(state.detail*hM/long));
    nx = Math.min(nx, c1-c0); ny = Math.min(ny, r1-r0);
    const raw = await readDEM(d.img, [c0,r0,c1,r1], nx, ny);
    if (token!==buildToken) return;
    const vf = d.vunit==='ft' ? 0.3048 : 1, n=nx*ny, h = new Float32Array(n);
    let lo=Infinity, hi=-Infinity;
    for (let k=0;k<n;k++){ const v=raw[k]; const ok = isFinite(v) && v!==d.nodata && v>-1e4 && v<1e5;
      h[k] = ok ? v*vf : NaN; if (ok){ lo=Math.min(lo,h[k]); hi=Math.max(hi,h[k]); } }
    if (!isFinite(lo)) throw new Error('This part of the DEM has no valid elevations.');
    for (let k=0;k<n;k++) if (isNaN(h[k])) h[k]=lo;
    const xs = new Float64Array(nx), ys = new Float64Array(ny), xm = new Float64Array(nx), ym = new Float64Array(ny);
    for (let i=0;i<nx;i++){ xs[i]=wx0+(i+0.5)*(wx1-wx0)/nx; xm[i]=(xs[i]-xc)*kx; }
    for (let j=0;j<ny;j++){ ys[j]=wy0+(j+0.5)*(wy1-wy0)/ny; ym[j]=(ys[j]-yc)*ky; }
    let cliffMask = null;
    if (state.area==='sheet-border' && !areaErr){
      // flatten everything outside the border to the lowest elevation found along the border
      const B = state.bounds, bn = parseCoord(B.n), bs = parseCoord(B.s), bw = fixLon(parseCoord(B.w)), be = fixLon(parseCoord(B.e));
      const toLL = d.crs.geo ? null : transformer(d.crs, {def:WGS});
      const inside = new Uint8Array(n);
      for (let j=0;j<ny;j++) for (let i=0;i<nx;i++){
        let p = [xs[i], ys[j]];
        if (toLL){ try { p = toLL(p); } catch(e){ continue; } }
        inside[j*nx+i] = (p[0]>=bw && p[0]<=be && p[1]>=bs && p[1]<=bn) ? 1 : 0;
      }
      let bmin = Infinity;
      for (let j=0;j<ny;j++) for (let i=0;i<nx;i++){ const k = j*nx+i; if (!inside[k]) continue;
        if (i===0 || j===0 || i===nx-1 || j===ny-1 || !inside[k-1] || !inside[k+1] || !inside[k-nx] || !inside[k+nx]) bmin = Math.min(bmin, h[k]); }
      if (isFinite(bmin)){ for (let k=0;k<n;k++){ if (!inside[k]) h[k] = bmin; } cliffMask = inside; }
      else { areaErr = 'The border doesn’t fall inside the map sheet’s terrain.'; }
    }
    const uv = new Float32Array(n*2); let tex, tinfo = null;
    if (rel){
      const {canvas, P} = paddedTexture((typeof displayCanvas==='function' && displayCanvas()) || m.canvas), TW=canvas.width, TH=canvas.height;
      tinfo = {P, TW, TH};
      for (let j=0;j<ny;j++) for (let i=0;i<nx;i++){ const k=j*nx+i;
        let p; try{ p = rel.toPix(xs[i], ys[j]); }catch(e){ p=[-9,-9]; }
        uv[2*k] = Math.min(1,Math.max(0,(P+p[0])/TW)); uv[2*k+1] = Math.min(1,Math.max(0,1-(P+p[1])/TH)); }
      tex = canvas;
    } else {
      tex = reliefTexture(h, nx, ny, lo, hi);
      for (let j=0;j<ny;j++) for (let i=0;i<nx;i++){ const k=j*nx+i; uv[2*k]=(i+0.5)/nx; uv[2*k+1]=1-(j+0.5)/ny; }
    }
    buildMesh({nx, ny, xm, ym, h, uv, tex, crs:d.crs, inside:cliffMask, tinfo, fwd:(x,y)=>[(x-xc)*kx, (y-yc)*ky], inv:(a,b)=>[xc+a/kx, yc+b/ky]}, refit);
    if (mapErr) setBanner(mapErr);
    else if (!m) setBanner('Elevation loaded. Load a geologic map in step 2 to drape it.');
    else setBanner('');
    const bm = $('#b-msg');
    if (state.area==='border' || state.area==='sheet-border'){ bm.className = areaErr ? 'msg err' : 'msg ok';
      bm.textContent = areaErr ? areaErr + (rel ? ' Showing the map sheet for now.' : '')
        : state.area==='border' ? 'Terrain trimmed to the border.' : 'Terrain shown inside the border, with the rest of the sheet laid flat.'; }
    showDemInfo(); showMapInfo(mapErr || undefined, rel ? 'Draped on the terrain.' : undefined);
  }catch(err){ showDemInfo(err.message); }
  if (token===buildToken) setBusy('');
}

/* ---------- view controls ---------- */
$('#ve').addEventListener('input', e => { state.ve = +e.target.value; $('#ve-out').textContent = state.ve+'×';
  const old = group.scale.y; group.scale.y = state.ve;
  if (state.grid){ const g=state.grid, mid=((g.hi+g.lo)/2-g.base)*0.6; controls.target.y += mid*(state.ve-old); } });
$('#shade').addEventListener('change', e => { state.shade = e.target.checked;
  if (terrainMesh){ terrainMesh.material[0].dispose(); terrainMesh.material[0] = terrainMaterial(); } });
$('#sides').addEventListener('change', e => { state.sides = e.target.checked;
  if (sideMesh) sideMesh.visible = state.sides; if (edgeLine) edgeLine.visible = state.sides; });
$('#detail').addEventListener('change', e => { state.detail = +e.target.value; rebuild(false); });
$('#reset-view').addEventListener('click', fitView);
const readBounds = () => { for (const k of ['n','s','w','e']) state.bounds[k] = $('#b-'+k).value; };
const boundsReady = () => ['n','s','w','e'].every(k => isFinite(parseCoord(state.bounds[k])));
$('#area').addEventListener('change', e => {
  state.area = e.target.value; const needB = state.area==='border' || state.area==='sheet-border'; $('#border-box').hidden = !needB;
  if (needB){ readBounds();
    if (!boundsReady()){ $('#b-msg').className='msg'; $('#b-msg').textContent='Enter the border, then choose “Trim to border.”'; return; } }
  rebuild(true);
});
$('#b-apply').addEventListener('click', () => { readBounds(); rebuild(true); });
$('#b-snap').addEventListener('click', () => {
  const c = mapCenterLL(), bm = $('#b-msg');
  if (!c){ bm.className='msg err'; bm.textContent='Load and place a map first, so there’s a center to work from.'; return; }
  const [w,h] = $('#b-size').value.split(',').map(Number);
  const s = Math.floor(c[1]/h+1e-9)*h, west = Math.floor(c[0]/w+1e-9)*w;
  $('#b-n').value = dms(s+h, true); $('#b-s').value = dms(s, true); $('#b-w').value = dms(west, false); $('#b-e').value = dms(west+w, false);
  bm.className='msg'; bm.textContent='Check these against the corner labels on the map, then choose “Trim to border.”';
});
$('#to-demo').addEventListener('click', () => { state.dem=null; state.map=null; showDemInfo(); showMapInfo(); onMapChanged(); rebuild(true); });

/* ---------- georeferencing panel ---------- */
const modal=$('#geo-modal'), stage=$('#geo-stage'), gcan=$('#geo-canvas'), gctx=gcan.getContext('2d');
const gv = {s:1, tx:0, ty:0, sel:-1};
function openGeo(){
  const m = state.map; if (!m || m.kind!=='image') return;
  modal.classList.add('open'); $('#cp-sys').value = m.sys; $('#cp-crop').checked = m.crop;
  requestAnimationFrame(() => { gvFit(); renderCps(); });
}
function closeGeo(){ modal.classList.remove('open'); }
function gvSize(){ const r = stage.getBoundingClientRect(), dpr = window.devicePixelRatio||1;
  gcan.width = Math.round(r.width*dpr); gcan.height = Math.round(r.height*dpr); return r; }
function gvFit(){ const m=state.map, r=gvSize(); gv.s=Math.min(r.width/m.canvas.width, r.height/m.canvas.height)*0.95;
  gv.tx=(r.width-m.canvas.width*gv.s)/2; gv.ty=(r.height-m.canvas.height*gv.s)/2; gvDraw(); }
function gvDraw(){
  const m=state.map; if (!m) return; const dpr=window.devicePixelRatio||1;
  gctx.setTransform(1,0,0,1,0,0); gctx.clearRect(0,0,gcan.width,gcan.height);
  gctx.setTransform(dpr*gv.s,0,0,dpr*gv.s,dpr*gv.tx,dpr*gv.ty);
  gctx.imageSmoothingEnabled = gv.s<2; gctx.drawImage(m.canvas,0,0);
  gctx.setTransform(dpr,0,0,dpr,0,0);
  const acc = cssVar('--accent');
  m.cps.forEach((c,i) => { if (c.px==null) return;
    const x=gv.tx+c.px*gv.s, y=gv.ty+c.py*gv.s, sel = i===gv.sel;
    gctx.lineWidth = 3; gctx.strokeStyle='rgba(255,255,255,.9)';
    gctx.beginPath(); gctx.arc(x,y,9,0,7); gctx.moveTo(x-15,y); gctx.lineTo(x+15,y); gctx.moveTo(x,y-15); gctx.lineTo(x,y+15); gctx.stroke();
    gctx.lineWidth = sel?2:1.5; gctx.strokeStyle = sel ? acc : '#1b2730';
    gctx.beginPath(); gctx.arc(x,y,9,0,7); gctx.moveTo(x-15,y); gctx.lineTo(x+15,y); gctx.moveTo(x,y-15); gctx.lineTo(x,y+15); gctx.stroke();
    gctx.font='600 12px "Public Sans", system-ui, sans-serif'; gctx.lineWidth=3; gctx.strokeStyle='rgba(255,255,255,.9)';
    gctx.strokeText(c.label||String(i+1), x+12, y-10); gctx.fillStyle = sel?acc:'#1b2730'; gctx.fillText(c.label||String(i+1), x+12, y-10);
  });
}
window.addEventListener('resize', () => { if (modal.classList.contains('open')) { gvSize(); gvDraw(); } });
stage.addEventListener('wheel', e => { e.preventDefault(); const r=stage.getBoundingClientRect(), mx=e.clientX-r.left, my=e.clientY-r.top;
  const f = Math.exp(-e.deltaY*0.0015), ns = Math.min(40, Math.max(0.02, gv.s*f));
  gv.tx = mx-(mx-gv.tx)*ns/gv.s; gv.ty = my-(my-gv.ty)*ns/gv.s; gv.s = ns; gvDraw(); }, {passive:false});
let drag = null;
const pointers = new Map();
stage.addEventListener('pointerdown', e => { stage.setPointerCapture(e.pointerId); pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});
  if (pointers.size===1) drag = {x:e.clientX, y:e.clientY, tx:gv.tx, ty:gv.ty, moved:false};
  else if (pointers.size===2){ const [a,b]=[...pointers.values()]; drag = {pinch:Math.hypot(a.x-b.x,a.y-b.y), s:gv.s, tx:gv.tx, ty:gv.ty, cx:(a.x+b.x)/2, cy:(a.y+b.y)/2, moved:true}; } });
stage.addEventListener('pointermove', e => { if (!drag || !pointers.has(e.pointerId)) return; pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});
  if (drag.pinch && pointers.size===2){ const [a,b]=[...pointers.values()], r=stage.getBoundingClientRect();
    const ns = Math.min(40, Math.max(0.02, drag.s*Math.hypot(a.x-b.x,a.y-b.y)/drag.pinch)), cx=drag.cx-r.left, cy=drag.cy-r.top;
    gv.s=ns; gv.tx=cx-(cx-drag.tx)*ns/drag.s; gv.ty=cy-(cy-drag.ty)*ns/drag.s; gvDraw(); return; }
  const dx=e.clientX-drag.x, dy=e.clientY-drag.y; if (Math.hypot(dx,dy)>4) drag.moved=true;
  if (drag.moved && !drag.pinch){ gv.tx=drag.tx+dx; gv.ty=drag.ty+dy; gvDraw(); } });
stage.addEventListener('pointerup', e => { pointers.delete(e.pointerId);
  if (drag && !drag.moved && pointers.size===0){ const r=stage.getBoundingClientRect(), m=state.map;
    const px=(e.clientX-r.left-gv.tx)/gv.s, py=(e.clientY-r.top-gv.ty)/gv.s;
    if (px>=0 && py>=0 && px<=m.canvas.width && py<=m.canvas.height){
      let i = gv.sel;
      if (i<0){ m.cps.push({px,py,a:'',b:''}); i = m.cps.length-1; }
      else { m.cps[i].px=px; m.cps[i].py=py; }
      const next = m.cps.findIndex(c=>c.px==null);
      const wasNew = gv.sel<0;
      gv.sel = next>=0 ? next : i;
      renderCps();
      if (wasNew || next<0){ const inp = document.querySelector(`#cp-list .pt[data-i="${i}"] input`); if (inp && !m.cps[i].a) inp.focus(); }
    } }
  if (pointers.size===0) drag=null; });
stage.addEventListener('pointercancel', e => { pointers.delete(e.pointerId); if (!pointers.size) drag=null; });

function renderCps(){
  const m = state.map, list = $('#cp-list'), geo = m.sys==='geo';
  const la = geo ? 'Latitude' : 'Easting', lb = geo ? 'Longitude' : 'Northing';
  list.innerHTML = m.cps.map((c,i) => `<div class="pt${i===gv.sel?' sel':''}" data-i="${i}">
    <div class="pt-head"><span>${esc(c.label||'Point '+(i+1))} <small>${c.px==null?'click the map to place':'placed'}</small></span>
      <button class="link" data-del="${i}" aria-label="Remove point">Remove</button></div>
    <div class="pt-grid"><input type="text" data-k="a" value="${esc(c.a)}" placeholder="${la}" aria-label="${la}">
      <input type="text" data-k="b" value="${esc(c.b)}" placeholder="${lb}" aria-label="${lb}"></div></div>`).join('')
    || '<p class="hint" style="margin:0">No points yet. Click a spot on the map whose coordinates you know.</p>';
  list.querySelectorAll('.pt').forEach(el => {
    const i = +el.dataset.i;
    el.addEventListener('click', ev => { if (ev.target.dataset.del!=null) return; if (gv.sel!==i){ gv.sel=i;
      list.querySelectorAll('.pt').forEach(p=>p.classList.toggle('sel', +p.dataset.i===i)); gvDraw(); } });
    el.querySelectorAll('input').forEach(inp => inp.addEventListener('input', () => { m.cps[i][inp.dataset.k] = inp.value; updateFit(); }));
  });
  list.querySelectorAll('[data-del]').forEach(b => b.addEventListener('click', () => { m.cps.splice(+b.dataset.del,1); gv.sel=-1; renderCps(); }));
  gvDraw(); updateFit();
}
function updateFit(){
  const m = state.map, f = fitControl(m), el = $('#fit-msg');
  if (!f.ok){ el.className='msg'; el.textContent = f.msg; return; }
  el.className = 'msg ok';
  el.textContent = f.n===2 ? 'Placed from two points, assuming the scan isn’t rotated. Add a third point for a better fit.'
    : `Fit from ${f.n} points. Average misfit is ${fmt(f.rms,1)} pixels of the original scan.` + (f.rms>25 ? ' That’s large, so check for a mistyped coordinate or a misplaced point.' : '');
  if (f.rms>25) el.className='msg err';
}
$('#cp-sys').addEventListener('change', e => { state.map.sys = e.target.value; renderCps(); });
$('#cp-crop').addEventListener('change', e => { state.map.crop = e.target.checked; });
$('#cp-add').addEventListener('click', () => { const m=state.map; m.cps.push({px:null,py:null,a:'',b:''}); gv.sel=m.cps.length-1; renderCps(); });
$('#cp-clear').addEventListener('click', () => { state.map.cps=[]; gv.sel=-1; renderCps(); });
$('#q-make').addEventListener('click', () => {
  const m=state.map, lat=parseCoord($('#q-lat').value); let lon=parseCoord($('#q-lon').value);
  if (!isFinite(lat) || !isFinite(lon)){ $('#fit-msg').className='msg err'; $('#fit-msg').textContent='Enter the southeast corner’s latitude and longitude first.'; return; }
  const c = demCenterLL(); if ((c ? c[0]<0 : true) && lon>0) lon=-lon;
  const [w,h] = $('#q-size').value.split(',').map(Number), f6 = v => v.toFixed(6);
  m.sys='geo'; $('#cp-sys').value='geo';
  m.cps = [ {label:'NW corner',lat:lat+h,lon:lon-w}, {label:'NE corner',lat:lat+h,lon:lon}, {label:'SE corner',lat:lat,lon:lon}, {label:'SW corner',lat:lat,lon:lon-w} ]
    .map(o => ({label:o.label, px:null, py:null, a:f6(o.lat), b:f6(o.lon)}));
  gv.sel=0; renderCps();
});
$('#geo-done').addEventListener('click', async () => { const f = fitControl(state.map); if (!f.ok){ updateFit(); return; } closeGeo(); await rebuild(true); });
$('#geo-cancel').addEventListener('click', () => { closeGeo(); showMapInfo(); });
document.addEventListener('keydown', e => { if (e.key==='Escape' && modal.classList.contains('open')){ closeGeo(); showMapInfo(); } });

/* ---------- start ---------- */
resize();
buildDemo(true);
