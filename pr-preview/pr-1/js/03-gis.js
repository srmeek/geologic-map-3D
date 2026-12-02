"use strict";
/* ================= GIS data (shapefiles) ================= */
state.gis = null; state.gisMap = null; state.plate = null;
const GISOPT = { contacts:true, faults:true, folds:true, beds:true, labels:true, patterns:true, colors:'auto' };
// map patterns: open triangles for landslide and talus deposits, stipple for alluvial-fan deposits (as on UGS plates)
function unitPattern(u){
  const t = `${u.name} ${u.genesis}`;
  if (/^Qm(s|t)/.test(u.sym) || /landslide|mass.?movement|talus/i.test(t)) return 'tri';
  if (/^Qaf/.test(u.sym) || /alluvial.?fan|fan deposit/i.test(t)) return 'dots';
  return null;
}
// best spot for a label inside a polygon: the interior point farthest from its edges (coarse-to-fine search)
function edgeDist(x, y, rings){
  let best = Infinity;
  for (const a of rings) for (let i=0,j=a.length-2;i<a.length;j=i,i+=2){
    const ax=a[j], ay=a[j+1], dx=a[i]-ax, dy=a[i+1]-ay, L=dx*dx+dy*dy;
    let t = L ? ((x-ax)*dx+(y-ay)*dy)/L : 0; t = t<0 ? 0 : t>1 ? 1 : t;
    const ex=ax+t*dx-x, ey=ay+t*dy-y, d=ex*ex+ey*ey; if (d<best) best=d;
  }
  return Math.sqrt(best);
}
function labelPoint(P){
  let [x0,y0,x1,y1] = P.bbox, w = x1-x0, h = y1-y0, best = null;
  for (let it=0; it<3; it++){
    const n = 8;
    for (let i=0;i<=n;i++) for (let j=0;j<=n;j++){
      const x = x0+w*i/n, y = y0+h*j/n; if (!inRings(x, y, P.rings)) continue;
      const d = edgeDist(x, y, P.rings); if (!best || d>best.d) best = {x, y, d};
    }
    if (!best) break;
    w /= 3; h /= 3; x0 = best.x-w/2; y0 = best.y-h/2;
  }
  return best;
}

/* ---- zip reading: only the central directory and the needed files are read ---- */
async function zipEntries(file){
  const tailLen = Math.min(file.size, 65557);
  const tail = new DataView(await file.slice(file.size-tailLen).arrayBuffer());
  let e = -1; for (let i=tailLen-22;i>=0;i--) if (tail.getUint32(i,true)===0x06054b50){ e=i; break; }
  if (e<0) throw new Error('That file isn’t a readable zip archive.');
  const cdSize = tail.getUint32(e+12,true), cdOff = tail.getUint32(e+16,true);
  if (cdOff===0xffffffff) throw new Error('This zip uses the large-archive format, which the app can’t read yet. Unzip it and select the shapefiles instead.');
  const cd = new DataView(await file.slice(cdOff, cdOff+cdSize).arrayBuffer()), dec = new TextDecoder();
  const out = []; let p = 0;
  while (p+46<=cd.byteLength && cd.getUint32(p,true)===0x02014b50){
    const method=cd.getUint16(p+10,true), csize=cd.getUint32(p+20,true);
    const nl=cd.getUint16(p+28,true), xl=cd.getUint16(p+30,true), cl=cd.getUint16(p+32,true), off=cd.getUint32(p+42,true);
    const name = dec.decode(new Uint8Array(cd.buffer, cd.byteOffset+p+46, nl));
    if (!name.endsWith('/')) out.push({name, method, csize, off, file});
    p += 46+nl+xl+cl;
  }
  return out;
}
async function zipRead(ent){
  const h = new DataView(await ent.file.slice(ent.off, ent.off+30).arrayBuffer());
  if (h.getUint32(0,true)!==0x04034b50) throw new Error('A file inside the zip is damaged.');
  const start = ent.off+30+h.getUint16(26,true)+h.getUint16(28,true), blob = ent.file.slice(start, start+ent.csize);
  if (ent.method===0) return blob.arrayBuffer();
  if (ent.method===8) return new Response(blob.stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer();
  throw new Error('A file inside the zip uses a compression method the app can’t read.');
}
async function gatherShapefiles(files){
  const sets = {};
  const add = (path, reader) => {
    const m = path.match(/([^\/\\]+)\.(shp|dbf|prj|cpg)$/i); if (!m) return;
    const key = path.slice(0, path.length-m[2].length-1).toLowerCase();
    (sets[key] = sets[key] || {name:m[1]})[m[2].toLowerCase()] = reader;
  };
  for (const f of files){
    if (/\.zip$/i.test(f.name)){ for (const ent of await zipEntries(f)) add(ent.name, () => zipRead(ent)); }
    else add(f.name, () => f.arrayBuffer());
  }
  return Object.values(sets).filter(s => s.shp && s.dbf);
}

/* ---- shapefile parts ---- */
function parseShp(buf){
  const dv = new DataView(buf), feats = []; let o = 100;
  while (o+12<=buf.byteLength){
    const len = dv.getInt32(o+4,false)*2, c = o+8, st = dv.getInt32(c,true);
    if (st===1 || st===11 || st===21) feats.push({type:'point', x:dv.getFloat64(c+4,true), y:dv.getFloat64(c+12,true)});
    else if (st===8 || st===18 || st===28) feats.push({type:'point', x:dv.getFloat64(c+40,true), y:dv.getFloat64(c+48,true)});
    else if ([3,13,23,5,15,25].includes(st)){
      const np = dv.getInt32(c+36,true), npt = dv.getInt32(c+40,true), parts = [], p0 = c+44+4*np;
      for (let i=0;i<np;i++) parts.push(dv.getInt32(c+44+4*i,true));
      const rings = [];
      for (let i=0;i<np;i++){ const s=parts[i], e = i+1<np ? parts[i+1] : npt, a = new Float64Array((e-s)*2);
        for (let j=s;j<e;j++){ a[2*(j-s)] = dv.getFloat64(p0+16*j,true); a[2*(j-s)+1] = dv.getFloat64(p0+16*j+8,true); }
        rings.push(a); }
      feats.push({type: st%10===5 ? 'polygon' : 'line', parts:rings});
    } else feats.push(null);
    o = c+len;
  }
  return {feats};
}
function parseDbf(buf, enc){
  const dv = new DataView(buf), u8 = new Uint8Array(buf), n = dv.getUint32(4,true), hl = dv.getUint16(8,true), rl = dv.getUint16(10,true);
  const fields = [], ascii = new TextDecoder('ascii');
  for (let o=32; o+32<=hl && u8[o]!==0x0d; o+=32){
    let e = o; while (e<o+11 && u8[e]) e++;
    fields.push({name:ascii.decode(u8.subarray(o,e)).trim(), type:String.fromCharCode(u8[o+11]), len:u8[o+16]});
  }
  const dec = new TextDecoder(enc), rows = [];
  for (let i=0;i<n;i++){
    const ro = hl+i*rl; if (ro+rl>u8.length){ rows.push(null); continue; }
    if (u8[ro]===0x2a){ rows.push(null); continue; }
    let p = ro+1; const r = {};
    for (const f of fields){ const s = dec.decode(u8.subarray(p, p+f.len)).replace(/\0/g,'').trim(); p += f.len;
      r[f.name] = (f.type==='N' || f.type==='F') ? (s==='' ? null : parseFloat(s)) : s; }
    rows.push(r);
  }
  return {fields, rows};
}
function crsFromWKT(w){
  if (!w || !w.trim()) return null;
  const nad27 = /1927|NAD27|NAD_27/i.test(w), nad83 = /1983|NAD83|NAD_83/i.test(w);
  const z = w.match(/UTM[ _]?Zone[ _]?(\d{1,2})\s*([NS])?/i);
  if (z){ const zone=+z[1], south=(z[2]||'N').toUpperCase()==='S';
    const c = crsFromCode(nad27 ? 26700+zone : nad83 && !south ? 26900+zone : (south?32700:32600)+zone); if (c) return c; }
  if (/^\s*GEOGCS/i.test(w)) return crsFromCode(nad27 ? 4267 : nad83 ? 4269 : 4326);
  if (/Web_Mercator|Auxiliary_Sphere/i.test(w)) return crsFromCode(3857);
  try { proj4(w, WGS, [0,0]); return {code:null, def:w, geo:false, name:'Defined in the .prj file'}; } catch(e){ return null; }
}
function encodingOf(cpg){
  const t = (cpg||'').trim();
  if (!t || /^(utf-?8|65001)$/i.test(t)) return 'utf-8';
  if (/^\d+$/.test(t)) return 'windows-'+t;
  return t;
}
async function readLayer(s){
  const shp = parseShp(await s.shp());
  let enc = s.cpg ? encodingOf(new TextDecoder().decode(await s.cpg())) : 'windows-1252';
  try { new TextDecoder(enc); } catch(e){ enc = 'utf-8'; }
  const dbf = parseDbf(await s.dbf(), enc);
  const prj = s.prj ? new TextDecoder().decode(await s.prj()) : '';
  return {name:s.name, shp, dbf, prj, crs:crsFromWKT(prj)};
}
function findField(fields, cands){
  const names = fields.map(f => f.name);
  for (const c of cands){ const lc = c.toLowerCase();
    const hit = names.find(n => n.toLowerCase()===lc) || names.find(n => n.length>=8 && lc.startsWith(n.toLowerCase()));
    if (hit) return hit; }
  return null;
}
function ringArea(a){ let s=0; for (let i=0,j=a.length-2;i<a.length;j=i,i+=2) s += (a[j]+a[i])*(a[j+1]-a[i+1]); return Math.abs(s/2); }
function inRings(x, y, rings){
  let inside = false;
  for (const a of rings) for (let i=0,j=a.length-2;i<a.length;j=i,i+=2){
    const xi=a[i], yi=a[i+1], xj=a[j], yj=a[j+1];
    if ((yi>y)!==(yj>y) && x < (xj-xi)*(y-yi)/(yj-yi)+xi) inside = !inside;
  }
  return inside;
}

/* ---- turning layers into geology ---- */
function interpretGis(layers){
  const symCands = ['UnitSymbol','MapUnit','UNIT_SYM','UnitLabel','UNIT','Symbol','SYM','LABEL','Unit'];
  const polyL = layers.filter(L => L.shp.feats.some(f => f && f.type==='polygon') && findField(L.dbf.fields, symCands))
    .sort((a,b) => b.shp.feats.length-a.shp.feats.length);
  if (!polyL.length) throw new Error('No unit polygons were found. The app looks for a polygon layer with a unit symbol field such as UnitSymbol or MapUnit.');
  const UL = polyL[0], F = UL.dbf.fields, symF = findField(F, symCands);
  const rankF = findField(F, ['UnitRank','HierarchyKey','Rank','SortOrder']), nameF = findField(F, ['UnitName','Name','FullName','UNIT_NAME']);
  const ageF = findField(F, ['Age_Strat','Age','AgeStrat']), genF = findField(F, ['Genesis']);
  const byS = new Map(), polys = [];
  UL.shp.feats.forEach((ft,i) => {
    const r = UL.dbf.rows[i]; if (!ft || !r || ft.type!=='polygon') return;
    const sym = String(r[symF]||'').trim() || '(no symbol)';
    let u = byS.get(sym);
    if (!u){ u = {sym, name: nameF ? String(r[nameF]||'').trim() : '', age: ageF ? String(r[ageF]||'').trim() : '',
      genesis: genF ? String(r[genF]||'').trim() : '', rank: rankF && r[rankF]!=null && r[rankF]!=='' ? r[rankF] : null, polys:[]}; byS.set(sym,u); }
    let x0=Infinity, y0=Infinity, x1=-Infinity, y1=-Infinity, area=0;
    for (const a of ft.parts){ for (let j=0;j<a.length;j+=2){ x0=Math.min(x0,a[j]); x1=Math.max(x1,a[j]); y0=Math.min(y0,a[j+1]); y1=Math.max(y1,a[j+1]); } area += ringArea(a); }
    const P = {u, rings:ft.parts, bbox:[x0,y0,x1,y1], area}; u.polys.push(P); polys.push(P);
  });
  const cmp = (a,b) => {
    if (a.rank==null || b.rank==null) return (a.rank==null) - (b.rank==null) || a.sym.localeCompare(b.sym);
    return (typeof a.rank==='number' && typeof b.rank==='number') ? a.rank-b.rank : String(a.rank).localeCompare(String(b.rank), undefined, {numeric:true});
  };
  const units = [...byS.values()].sort(cmp).slice(0,254);
  units.forEach((u,i) => { u.id = i+1; u.cover = /^Q/.test(u.sym); });

  // lines: pick the layer with the most contacts and faults; collect section lines from any layer
  let best = null; const sections = [];
  for (const L of layers.filter(L => L.shp.feats.some(f => f && f.type==='line'))){
    const tf = ['Type','Feature','Subtype','Modifier','LineType','FeatureNam','Descript','Label'].map(c => findField(L.dbf.fields,[c])).filter(Boolean);
    const lines = []; let score = 0;
    L.shp.feats.forEach((ft,i) => {
      const r = L.dbf.rows[i]; if (!ft || !r || ft.type!=='line') return;
      const txt = tf.map(f => String(r[f]||'')).join(' ').toLowerCase();
      const kind = /fault/.test(txt) ? 'fault' : /contact/.test(txt) ? 'contact' : /fold|syncline|anticline|monocline/.test(txt) ? 'fold'
        : /boundary|quadrangle|neatline/.test(txt) ? 'boundary' : /cross.?section/.test(txt) ? 'section' : 'other';
      const cert = /conceal|buried/.test(txt) ? 'concealed' : /approx|inferr|queried|uncertain/.test(txt) ? 'approx' : 'located';
      if (kind==='contact' || kind==='fault') score++;
      const rec = {kind, cert, parts:ft.parts};
      if (kind==='section') sections.push(rec); else lines.push(rec);
    });
    if (!best || score>best.score) best = {score, lines};
  }

  // bedding measurements
  const beds = [], balls = []; let dipNote = '';
  for (const L of layers.filter(L => L.shp.feats.some(f => f && f.type==='point'))){
    const PF = L.dbf.fields;
    { const rf = findField(PF, ['Rotation','SymbolRotation']), tf0 = ['Type','Feature','Subtype','Modifier'].map(c => findField(PF,[c])).filter(Boolean);
      if (rf && tf0.length) L.shp.feats.forEach((ft,i) => { const r = L.dbf.rows[i]; if (!ft || !r || ft.type!=='point') return;
        if (/ball/.test(tf0.map(f => String(r[f]||'')).join(' ').toLowerCase())) balls.push({x:ft.x, y:ft.y, az:(((90-(+r[rf]))%360)+360)%360}); }); }
    const dipF = findField(PF, ['DipAngle','Dip','Inclination','DIP_ANGLE']); if (!dipF) continue;
    const ddF = findField(PF, ['DipDirection','DipDirecti','DipAzimuth','DIP_DIR']), strF = findField(PF, ['Strike','Azimuth']), rotF = findField(PF, ['Rotation','SymbolRotation']);
    const tf = ['Type','Feature','Subtype','Modifier'].map(c => findField(PF,[c])).filter(Boolean);
    const rows = [];
    L.shp.feats.forEach((ft,i) => { const r = L.dbf.rows[i]; if (!ft || !r || ft.type!=='point') return;
      const txt = tf.map(f => String(r[f]||'')).join(' ').toLowerCase();
      if (tf.length ? /bedding/.test(txt) : r[dipF]!=null) rows.push({ft, r}); });
    if (!rows.length) continue;
    const nz = f => f && rows.some(o => +o.r[f]);
    const method = nz(ddF) ? 'dipdir' : nz(strF) ? 'strike' : rotF ? 'rotation' : null;
    if (!method) continue;
    dipNote = method==='dipdir' ? 'From the dip direction field.' : method==='strike' ? 'From the strike field, using the right-hand rule.'
      : 'From each symbol’s drawing angle (the Strike and Dip direction fields are empty).';
    for (const {ft, r} of rows){
      const az = method==='dipdir' ? +r[ddF] : method==='strike' ? +r[strF]+90 : 90-(+r[rotF]);
      beds.push({x:ft.x, y:ft.y, dip:+r[dipF]||0, az:((az%360)+360)%360});
    }
  }
  let bx0=Infinity, by0=Infinity, bx1=-Infinity, by1=-Infinity;
  for (const P of polys){ bx0=Math.min(bx0,P.bbox[0]); by0=Math.min(by0,P.bbox[1]); bx1=Math.max(bx1,P.bbox[2]); by1=Math.max(by1,P.bbox[3]); }
  const crs = UL.crs || (layers.find(L => L.crs) || {}).crs;
  if (!crs) throw new Error('The GIS data has no readable .prj file, so its coordinate system is unknown.');
  return {units, polys, lines: best ? best.lines : [], sections, beds, balls, dipNote, crs, bbox:[bx0,by0,bx1,by1]};
}

/* ---- unit colors ---- */
function hsl2hex(h, s, l){
  s/=100; l/=100; const k = n => (n+h/30)%12, a = s*Math.min(l,1-l);
  const f = n => Math.round(255*(l - a*Math.max(-1, Math.min(k(n)-3, 9-k(n), 1))));
  return hex(f(0), f(8), f(4));
}
const PAL = {Q:[50,85,80], T:[28,75,68], K:[100,40,60], J:[180,45,60], R:[300,35,66], P:[205,45,64], M:[220,40,62], D:[255,30,64], S:[160,35,62], O:[140,35,58], C:[10,45,62]};
function paletteColors(units){
  const groups = {};
  for (const u of units){ const key = /^(Tr|TR)/.test(u.sym) ? 'R' : u.sym[0].toUpperCase(); (groups[key] = groups[key] || []).push(u); }
  for (const [key, list] of Object.entries(groups)){ const b = PAL[key] || [0,0,72];
    list.forEach((u,i) => { const t = list.length>1 ? i/(list.length-1) : 0.5;
      u.color = hsl2hex((b[0] + (t-0.5)*36 + 360)%360, b[1], Math.max(35, Math.min(88, b[2] + (0.5-t)*22))); }); }
}
function plateMapper(plate, gcrs){
  const d = state.dem;
  try {
    if (plate.kind==='geotiff'){
      const c = plate.crs || (d && d.crs ? guessMapCRS(plate) : null); if (!c) return null;
      const t = transformer(gcrs, c), sx = plate.canvas.width/plate.W, sy = plate.canvas.height/plate.H;
      return (x,y) => { const p = t([x,y]); return [(p[0]-plate.origin[0])/plate.res[0]*sx, (p[1]-plate.origin[1])/plate.res[1]*sy]; };
    }
    const f = fitControl(plate); if (!f.ok) return null;
    if (plate.sys==='geo'){ const t = transformer(gcrs, {def:WGS}); return (x,y) => f.fwd(t([x,y])); }
    if (!d || !d.crs) return null; const t = transformer(gcrs, d.crs); return (x,y) => f.fwd(t([x,y]));
  } catch(e){ return null; }
}
function applyColors(){
  const G = state.gis; paletteColors(G.units); G.colorNote = 'Standard palette by age.';
  const want = GISOPT.colors==='plate' || (GISOPT.colors==='auto' && state.plate);
  if (!want || !state.plate) return;
  const pm = plateMapper(state.plate, G.crs); if (!pm){ G.colorNote = 'The map image isn’t placed yet, so the standard palette is used.'; return; }
  const pc = state.plate.canvas, W = pc.width, H = pc.height, data = pc.getContext('2d').getImageData(0,0,W,H).data;
  let got = 0;
  for (const u of G.units){
    const tot = u.polys.reduce((s,P) => s+P.area, 0); if (!tot) continue;
    const rs=[], gs=[], bs=[];
    for (let tries=0; tries<4000 && rs.length<300; tries++){
      let pick = Math.random()*tot, P = u.polys[0]; for (const Q of u.polys){ pick -= Q.area; if (pick<=0){ P=Q; break; } }
      const x = P.bbox[0]+Math.random()*(P.bbox[2]-P.bbox[0]), y = P.bbox[1]+Math.random()*(P.bbox[3]-P.bbox[1]);
      if (!inRings(x, y, P.rings)) continue;
      const q = pm(x,y), c = Math.round(q[0]), r = Math.round(q[1]);
      if (!(c>=0 && r>=0 && c<W && r<H)) continue;
      const k = 4*(r*W+c); rs.push(data[k]); gs.push(data[k+1]); bs.push(data[k+2]);
    }
    if (rs.length>=12){ const med = a => { a.sort((p,q)=>p-q); return a[a.length>>1]; }; u.color = hex(med(rs), med(gs), med(bs)); got++; }
  }
  G.colorNote = `Sampled from the map image for ${got} of ${G.units.length} units` + (got<G.units.length ? '; the rest use the standard palette.' : '.');
}

/* ---- drawing the GIS geology as a map image ---- */
function drawGis(){
  const G = state.gis, [x0,y0,x1,y1] = G.bbox, px = Math.max(x1-x0, y1-y0)/MAXTEX;
  const cw = Math.max(1, Math.ceil((x1-x0)/px)), ch = Math.max(1, Math.ceil((y1-y0)/px));
  if (!G.canvas || G.canvas.width!==cw || G.canvas.height!==ch){ G.canvas = document.createElement('canvas'); G.canvas.width=cw; G.canvas.height=ch; G.ids=null; }
  Object.assign(G, {px, cw, ch});
  const T = (x,y) => [(x-x0)/px, (y1-y)/px];
  const path = (ctx, rings) => { ctx.beginPath(); for (const a of rings){ for (let j=0;j<a.length;j+=2){ const [X,Y]=T(a[j],a[j+1]); if (j) ctx.lineTo(X,Y); else ctx.moveTo(X,Y); } ctx.closePath(); } };
  const ctx = G.canvas.getContext('2d');
  ctx.setLineDash([]); ctx.fillStyle = '#c4c7c4'; ctx.fillRect(0,0,cw,ch); ctx.lineJoin='round'; ctx.lineCap='round';
  for (const P of G.polys){ path(ctx, P.rings); ctx.fillStyle = P.u.color; ctx.fill('evenodd'); ctx.strokeStyle = P.u.color; ctx.lineWidth = 1; ctx.stroke(); }
  if (GISOPT.patterns){
    const ts = Math.max(12, Math.round(cw/170));
    const mk = kind => {
      const t = document.createElement('canvas'); t.width = t.height = ts; const x = t.getContext('2d');
      if (kind==='tri'){
        x.strokeStyle = '#e0507e'; x.lineWidth = Math.max(1, ts/14); x.lineJoin = 'round';
        const tri = (cx,cy,r) => { x.beginPath(); x.moveTo(cx,cy-r); x.lineTo(cx+r*0.87,cy+r*0.5); x.lineTo(cx-r*0.87,cy+r*0.5); x.closePath(); x.stroke(); };
        tri(ts*0.27, ts*0.32, ts*0.14); tri(ts*0.76, ts*0.8, ts*0.14);
      } else {
        x.fillStyle = '#8c7a4a';
        for (const [a,b] of [[.2,.25],[.7,.15],[.45,.6],[.15,.8],[.85,.7]]){ x.beginPath(); x.arc(a*ts, b*ts, Math.max(0.8, ts/18), 0, 7); x.fill(); }
      }
      return ctx.createPattern(t, 'repeat');
    };
    const pats = {tri:mk('tri'), dots:mk('dots')};
    for (const P of G.polys){ const k = unitPattern(P.u); if (!k) continue; path(ctx, P.rings); ctx.fillStyle = pats[k]; ctx.fill('evenodd'); }
  }
  if (!G.ids){
    const ic = document.createElement('canvas'); ic.width=cw; ic.height=ch; const ix = ic.getContext('2d');
    for (const P of G.polys){ path(ix, P.rings); const c = `rgb(${P.u.id||0},0,0)`; ix.fillStyle=c; ix.fill('evenodd'); ix.strokeStyle=c; ix.lineWidth=1; ix.stroke(); }
    const d = ix.getImageData(0,0,cw,ch).data, ids = new Uint8Array(cw*ch);
    for (let k=0;k<ids.length;k++) ids[k] = d[4*k+3]>200 ? d[4*k] : 0;
    G.ids = ids;
  }
  const lw = Math.max(1, cw/2600), ink = '#1f1a16';
  const dash = cert => cert==='concealed' ? [1.5*lw, 4*lw] : cert==='approx' ? [9*lw, 5*lw] : [];
  const strokeLine = (l, width, color) => { ctx.setLineDash(dash(l.cert)); ctx.lineWidth=width; ctx.strokeStyle=color;
    ctx.beginPath(); for (const a of l.parts){ for (let j=0;j<a.length;j+=2){ const [X,Y]=T(a[j],a[j+1]); if (j) ctx.lineTo(X,Y); else ctx.moveTo(X,Y); } } ctx.stroke(); };
  if (GISOPT.contacts) for (const l of G.lines) if (l.kind==='contact') strokeLine(l, lw, ink);
  if (GISOPT.folds) for (const l of G.lines) if (l.kind==='fold') strokeLine(l, lw*1.3, '#6b2d8f');
  if (GISOPT.faults) for (const l of G.lines) if (l.kind==='fault') strokeLine(l, lw*2.6, ink);
  if (GISOPT.faults && G.balls && G.balls.length){
    // ball-and-bar: bar from the fault toward the downthrown side, ball at its end
    const s = Math.max(9, cw/230); ctx.setLineDash([]); ctx.lineCap='butt';
    for (const b of G.balls){
      const [X,Y] = T(b.x, b.y), r = b.az*Math.PI/180, dx = Math.sin(r), dy = -Math.cos(r);
      const ex = X+dx*s*0.75, ey = Y+dy*s*0.75, rad = s*0.24;
      ctx.strokeStyle='rgba(255,255,255,.85)'; ctx.lineWidth=lw*4; ctx.beginPath(); ctx.moveTo(X,Y); ctx.lineTo(ex,ey); ctx.stroke();
      ctx.fillStyle='rgba(255,255,255,.85)'; ctx.beginPath(); ctx.arc(ex+dx*rad*0.6, ey+dy*rad*0.6, rad+lw*1.2, 0, 7); ctx.fill();
      ctx.strokeStyle=ink; ctx.lineWidth=lw*1.8; ctx.beginPath(); ctx.moveTo(X,Y); ctx.lineTo(ex,ey); ctx.stroke();
      ctx.fillStyle=ink; ctx.beginPath(); ctx.arc(ex+dx*rad*0.6, ey+dy*rad*0.6, rad, 0, 7); ctx.fill();
    }
    ctx.lineCap='round';
  }
  ctx.setLineDash([]);
  if (GISOPT.labels){
    const fs = Math.max(10, Math.round(cw/170));
    ctx.font = `700 ${fs}px "Public Sans", system-ui, sans-serif`; ctx.textAlign='center'; ctx.textBaseline='middle'; ctx.lineJoin='round';
    for (const P of G.polys){
      if (P.label===undefined) P.label = P.area > (fs*px*1.2)**2 ? labelPoint(P) : null;
      const L = P.label; if (!L) continue;
      const t = P.u.sym, r = L.d/px, tw = ctx.measureText(t).width;
      if (r < fs*0.55 || 2*r < tw*0.75) continue;
      const [X,Y] = T(L.x, L.y);
      ctx.lineWidth = Math.max(2, fs*0.22); ctx.strokeStyle='rgba(255,255,255,.85)'; ctx.strokeText(t, X, Y);
      ctx.fillStyle='#1f1a16'; ctx.fillText(t, X, Y);
    }
  }
  if (GISOPT.beds && G.beds.length){
    const s = Math.max(9, cw/230), fs = Math.round(s*1.05);
    ctx.font = `700 ${fs}px "Public Sans", system-ui, sans-serif`; ctx.textAlign='center'; ctx.textBaseline='middle';
    for (const b of G.beds){
      const [X,Y] = T(b.x, b.y), r = b.az*Math.PI/180, dx = Math.sin(r), dy = -Math.cos(r), sx = Math.sin(r-Math.PI/2), sy = -Math.cos(r-Math.PI/2);
      ctx.lineCap='butt';
      for (const [col, w] of [['rgba(255,255,255,.85)', lw*4], [ink, lw*1.8]]){
        ctx.strokeStyle=col; ctx.lineWidth=w; ctx.beginPath();
        ctx.moveTo(X-sx*s, Y-sy*s); ctx.lineTo(X+sx*s, Y+sy*s); ctx.moveTo(X,Y); ctx.lineTo(X+dx*s*0.5, Y+dy*s*0.5); ctx.stroke();
      }
      const tx = X+dx*s*1.1, ty = Y+dy*s*1.1, t = String(Math.round(b.dip));
      ctx.lineWidth = lw*3; ctx.strokeStyle='rgba(255,255,255,.9)'; ctx.strokeText(t, tx, ty); ctx.fillStyle=ink; ctx.fillText(t, tx, ty);
    }
    ctx.lineCap='round';
  }
}
function makeGisMap(){
  const G = state.gis;
  state.gisMap = {kind:'geotiff', isGis:true, file:{name:G.name}, W:G.cw, H:G.ch, canvas:G.canvas,
    origin:[G.bbox[0], G.bbox[3]], res:[G.px, -G.px], crs:G.crs};
}
function autoBorder(){
  const G = state.gis, B = state.bounds;
  if (['n','s','w','e'].some(k => String(B[k]||'').trim())) return false;
  const pts = [];
  for (const l of G.lines) if (l.kind==='boundary') for (const a of l.parts) for (let j=0;j<a.length;j+=2) pts.push([a[j],a[j+1]]);
  if (!pts.length) return false;
  const t = transformer(G.crs, {def:WGS}), step = Math.max(1, Math.floor(pts.length/400));
  const ll = pts.filter((_,i) => i%step===0).map(t), lons = ll.map(p=>p[0]), lats = ll.map(p=>p[1]);
  const v = {n:Math.max(...lats), s:Math.min(...lats), w:Math.min(...lons), e:Math.max(...lons)};
  $('#b-n').value = dms(v.n,true); $('#b-s').value = dms(v.s,true); $('#b-w').value = dms(v.w,false); $('#b-e').value = dms(v.e,false);
  readBounds(); return true;
}

/* ---- panel ---- */
function renderGisInfo(msg){
  const el = $('#gis-info'), G = state.gis; if (!G){ el.innerHTML = msg ? `<div class="msg err">${esc(msg)}</div>` : ''; return; }
  const c = k => G.lines.filter(l => l.kind===k).length, onGis = state.map && state.map.isGis;
  el.innerHTML = `<dl class="info"><dt>Data</dt><dd>${esc(G.name)}</dd>
      <dt>Contents</dt><dd>${G.units.length} units, ${c('contact')} contacts, ${c('fault')} faults, ${c('fold')} fold axes, ${G.beds.length} bedding measurements</dd>
      <dt>System</dt><dd>${esc(G.crs.name)}</dd>
      ${G.beds.length ? `<dt>Dip directions</dt><dd>${esc(G.dipNote)}</dd>` : ''}
      <dt>Colors</dt><dd>${esc(G.colorNote||'')}</dd></dl>
    ${state.plate ? `<div class="field"><label for="gis-src">Drape on the terrain</label><select id="gis-src">
      <option value="gis"${onGis?' selected':''}>GIS geology</option><option value="plate"${onGis?'':' selected'}>Map image</option></select></div>` : ''}
    <div class="field"><label for="gis-col">Unit colors</label><select id="gis-col">
      <option value="published"${publishedPalette(G)?'':' disabled'}>Published map colors</option><option value="plate"${state.plate?'':' disabled'}>Sampled from the map image</option><option value="palette">Standard palette by age</option></select></div>
    <label class="check"><input type="checkbox" id="g-contacts"${GISOPT.contacts?' checked':''}> Contacts</label>
    <label class="check"><input type="checkbox" id="g-faults"${GISOPT.faults?' checked':''}> Faults</label>
    <label class="check"><input type="checkbox" id="g-folds"${GISOPT.folds?' checked':''}> Fold axes</label>
    <label class="check"><input type="checkbox" id="g-beds"${GISOPT.beds?' checked':''}> Strike and dip symbols</label>
    <label class="check"><input type="checkbox" id="g-labels"${GISOPT.labels?' checked':''}> Unit labels</label>
    <label class="check"><input type="checkbox" id="g-patterns"${GISOPT.patterns?' checked':''}> Deposit patterns</label>
    ${msg ? `<div class="msg ok">${esc(msg)}</div>` : ''}`;
  $('#gis-col').value = colorMode();
  const src = $('#gis-src');
  if (src) src.addEventListener('change', () => { state.map = src.value==='gis' ? state.gisMap : state.plate;
    showMapInfo(); updateUnitsStep(); rebuild(false); });
  $('#gis-col').addEventListener('change', e => { GISOPT.colors = e.target.value; applyColors(); drawGis(); refreshTexture(); renderGisInfo(); updateUnitsStep(); });
  for (const k of ['contacts','faults','folds','beds','labels','patterns'])
    $('#g-'+k).addEventListener('change', e => { GISOPT[k] = e.target.checked; drawGis(); refreshTexture(); });
}
function gisUnitsHTML(){
  const G = state.gis;
  return `<p class="msg">${G.units.length} units from the GIS data, youngest at the top.</p>
    <details open><summary>Unit list</summary><div class="gunits">${G.units.map(u =>
      `<span class="sw" style="background:${u.color}"></span><span><strong>${esc(u.sym)}</strong> ${esc(u.name)}${u.cover?' <em>surficial</em>':''}</span>`).join('')}</div></details>`;
}

/* ---- hooks into the existing app ---- */
const _displayCanvas = displayCanvas;
displayCanvas = function(){ const m = state.map; return (m && m.isGis) ? m.canvas : _displayCanvas(); };
const _unitAtHit = unitAtHit;
unitAtHit = function(hit){
  const m = state.map; if (!(m && m.isGis)) return _unitAtHit(hit);
  const g = state.grid, G = state.gis; if (!g || !g.tinfo || !hit.uv || !G || !G.ids) return null;
  const {P,TW,TH} = g.tinfo, col = Math.floor(hit.uv.x*TW-P), row = Math.floor((1-hit.uv.y)*TH-P);
  if (col<0 || row<0 || col>=G.cw || row>=G.ch) return null;
  const u = G.units[G.ids[row*G.cw+col]-1]; return u ? `${u.sym}${u.name ? ', '+u.name : ''}` : null;
};
const _updateUnitsStep = updateUnitsStep;
updateUnitsStep = function(){
  const m = state.map;
  if (m && m.isGis && state.gis){
    $('#open-units').disabled = true; $('#display').disabled = true; $('#display').value = 'map';
    $('#step-units').classList.add('done'); $('#units-info').innerHTML = gisUnitsHTML(); return;
  }
  _updateUnitsStep();
};
const _onMapChanged = onMapChanged;
onMapChanged = function(){
  if (!state.map){ state.plate = null; state.gis = null; state.gisMap = null; }
  else if (!state.map.isGis){ state.plate = state.map;
    if (state.gis && GISOPT.colors!=='palette'){ applyColors(); drawGis(); } }
  _onMapChanged();
  renderGisInfo();
};

async function loadGISFiles(files){
  if (!files || !files.length) return; if (!libraryLoading) state.mapConfig = null;
  setBusy('Reading GIS data…');
  try {
    const sets = await gatherShapefiles(files);
    if (!sets.length) throw new Error('No shapefiles were found. Select a zip that contains them, or select the .shp, .dbf, and .prj files together.');
    const layers = []; for (const s of sets) layers.push(await readLayer(s));
    const G = interpretGis(layers); G.name = files.length===1 ? files[0].name : `${files.length} files`;
    state.gis = G; G.canvas = null;
    applyColors(); drawGis(); makeGisMap();
    state.map = state.gisMap;
    const bordered = autoBorder();
    showMapInfo(); renderGisInfo(bordered ? 'Map border filled in from the quadrangle boundary in the data.' : ''); updateUnitsStep();
    await rebuild(true);
  } catch(err){ state.gis = null; renderGisInfo(err.message); }
  setBusy('');
}
$('#gis-file').addEventListener('change', e => { const f = [...e.target.files]; e.target.value = ''; loadGISFiles(f); });
