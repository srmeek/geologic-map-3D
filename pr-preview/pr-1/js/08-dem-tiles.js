"use strict";
/* ================= DEM tile finder (USGS 3DEP 1/3 arc-second tiles) ================= */
function areaLL(){
  const b = borderVals(); if (b) return {...b, from:'the map border'};
  const toLL = (crs, pts) => { const t = crs.geo ? (p => p) : transformer(crs, {def:WGS}); const q = pts.map(t), xs = q.map(p=>p[0]), ys = q.map(p=>p[1]);
    return {w:Math.min(...xs), e:Math.max(...xs), s:Math.min(...ys), n:Math.max(...ys)}; };
  try {
    const G = state.gis;
    if (G){ const [x0,y0,x1,y1] = G.bbox; return {...toLL(G.crs, [[x0,y0],[x1,y0],[x0,y1],[x1,y1]]), from:'the GIS data'}; }
    const m = state.plate || state.map;
    if (m && m.kind==='geotiff' && m.crs){ const [ox,oy] = m.origin, [rx,ry] = m.res;
      return {...toLL(m.crs, [[ox,oy],[ox+rx*m.W,oy],[ox,oy+ry*m.H],[ox+rx*m.W,oy+ry*m.H]]), from:'the map image'}; }
    if (m && m.kind==='image' && m.sys==='geo'){ const f = fitControl(m); if (f.ok){ const W = m.canvas.width, H = m.canvas.height;
      const q = [[0,0],[W,0],[0,H],[W,H]].map(p => f.inv(p)), xs = q.map(p=>p[0]), ys = q.map(p=>p[1]);
      return {w:Math.min(...xs), e:Math.max(...xs), s:Math.min(...ys), n:Math.max(...ys), from:'the placed map image'}; } }
  } catch(e){}
  return null;
}
function tileName(latS, lonW){ // tiles are named by their northwest corner
  const n = latS+1, ns = n>=0 ? 'n' : 's', ew = lonW<0 ? 'w' : 'e';
  return `${ns}${String(Math.abs(n)).padStart(2,'0')}${ew}${String(Math.abs(lonW)).padStart(3,'0')}`;
}
function renderTiles(){
  const el = $('#dem-tiles'), a = areaLL();
  if (!a){ el.innerHTML = '<p class="msg">Load a map or GIS data first (step 2), or set a map border, so the app knows which area you need.</p>'; return; }
  const tiles = [];
  for (let lat=Math.floor(a.s); lat<Math.ceil(a.n); lat++) for (let lon=Math.floor(a.w); lon<Math.ceil(a.e); lon++) tiles.push(tileName(lat, lon));
  const url = t => `https://rockyweb.usgs.gov/vdelivery/Datasets/Staged/Elevation/13/TIFF/current/${t}/USGS_13_${t}.tif`;
  el.innerHTML = `<div class="fault-card" style="margin-top:8px">
    <p style="margin:0 0 6px">Based on ${esc(a.from)}, you need ${tiles.length===1 ? 'this USGS 3DEP 1/3 arc-second tile' : `these ${tiles.length} USGS 3DEP 1/3 arc-second tiles`} (about 10 m cells, roughly 400 MB each):</p>
    ${tiles.map(t => `<p style="margin:6px 0 2px"><a href="${url(t)}" target="_blank" rel="noopener"><strong>${t}</strong>: download</a></p>
      <p class="hint" style="margin:0;overflow-wrap:anywhere;user-select:all;font-size:12px">${url(t)}</p>`).join('')}
    <p class="hint" style="margin:8px 0 0">If a link doesn\u2019t open from here, copy its address into a new browser tab. ${tiles.length>1 ? 'Then choose \u201cLoad DEM\u201d and select all the tiles together; the app joins them.' : 'Then load it with \u201cLoad DEM.\u201d'} Coverage is the United States; claude.ai pages can\u2019t download files from other sites themselves, so the download is one manual step.</p>
    <div class="row"><button class="link" id="tiles-close">Hide</button></div></div>`;
  $('#tiles-close').addEventListener('click', () => { el.innerHTML = ''; });
}
$('#find-tiles').addEventListener('click', renderTiles);
