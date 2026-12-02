#!/usr/bin/env python3
"""
Prepare a map for the library: trims full-size downloads into small files that fit on GitHub.

    python tools/prepare_map.py --id ephraim \
        --gis ~/Downloads/ephraim_m-275.zip \
        --dem ~/Downloads/USGS_13_n40w112.tif \
        --plate ~/Downloads/UGS_OFR-556_EphraimQuad_pl1.tif \
        --bounds 39.25 39.375 -111.625 -111.5

What it writes into maps/<id>/:
    gis.zip    only the shapefiles from a GIS download (no ArcMap project, PDFs or geodatabase)
    dem.tif    the DEM clipped to the map area plus a small margin (several DEM tiles are merged)
    plate.tif  the map image shrunk to 4096 pixels on its long side (optional)
It also creates config.json (if missing) and adds the map to maps/library.json.

The DEM and plate steps need GDAL (gdalwarp, gdal_translate, gdalinfo) on your PATH.
QGIS includes GDAL; on a Mac with Homebrew you can also run: brew install gdal
Without GDAL, the script still packages the shapefiles and tells you how to do the rest in QGIS.
"""
import argparse, json, os, re, shutil, subprocess, sys, zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def have(cmd):
    return shutil.which(cmd) is not None


def run(args):
    print('  $', ' '.join(args))
    subprocess.run(args, check=True)


def pack_gis(src, dest):
    """Copy only the shapefile parts out of a GIS download (zip or folder)."""
    keep = re.compile(r'\.(shp|shx|dbf|prj|cpg)$', re.I)
    with zipfile.ZipFile(dest, 'w', zipfile.ZIP_DEFLATED) as out:
        if zipfile.is_zipfile(src):
            with zipfile.ZipFile(src) as z:
                names = [n for n in z.namelist() if keep.search(n) and '.gdb/' not in n.lower()]
                for n in names:
                    out.writestr('Shapefiles/' + os.path.basename(n), z.read(n))
        else:
            names = []
            for dirpath, _, files in os.walk(src):
                for f in files:
                    if keep.search(f) and '.gdb' not in dirpath.lower():
                        names.append(f)
                        out.write(os.path.join(dirpath, f), 'Shapefiles/' + f)
    if not names:
        os.remove(dest)
        sys.exit('No shapefiles found in ' + src + '. If the download only has a .gdb geodatabase, export its layers to shapefiles in QGIS first.')
    print(f'  wrote {dest} ({os.path.getsize(dest)/1e6:.1f} MB, {len(names)} files)')


def clip_dem(dems, bounds, dest, margin):
    s, n, w, e = bounds
    run(['gdalwarp', '-overwrite', '-te', str(w - margin), str(s - margin), str(e + margin), str(n + margin),
         '-te_srs', 'EPSG:4326', '-r', 'bilinear',
         '-co', 'COMPRESS=DEFLATE', '-co', 'PREDICTOR=3', '-co', 'TILED=YES', *dems, dest])
    print(f'  wrote {dest} ({os.path.getsize(dest)/1e6:.1f} MB)')


def shrink_plate(src, dest, size):
    info = json.loads(subprocess.run(['gdalinfo', '-json', src], check=True, capture_output=True, text=True).stdout)
    w, h = info['size']
    out = ['-outsize', str(size), '0'] if w >= h else ['-outsize', '0', str(size)]
    if max(w, h) <= size:
        out = []
    run(['gdal_translate', *out, '-r', 'average', '-co', 'COMPRESS=DEFLATE', '-co', 'PREDICTOR=2', '-co', 'TILED=YES', src, dest])
    print(f'  wrote {dest} ({os.path.getsize(dest)/1e6:.1f} MB)')


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--id', required=True, help='short folder name, e.g. ephraim')
    ap.add_argument('--title', help='name shown in the app menu')
    ap.add_argument('--gis', help='GIS download (zip or folder) containing shapefiles')
    ap.add_argument('--dem', nargs='+', help='one or more DEM GeoTIFF tiles')
    ap.add_argument('--plate', help='georeferenced map image (GeoTIFF)')
    ap.add_argument('--bounds', nargs=4, type=float, metavar=('SOUTH', 'NORTH', 'WEST', 'EAST'),
                    help='map area in decimal degrees (west and east negative in the US); needed for --dem')
    ap.add_argument('--margin', type=float, default=0.01, help='extra degrees around the map area for the DEM (default 0.01)')
    ap.add_argument('--plate-size', type=int, default=4096, help='long side of the shrunk plate in pixels (default 4096)')
    a = ap.parse_args()

    folder = os.path.join(ROOT, 'maps', a.id)
    os.makedirs(folder, exist_ok=True)
    files = {}
    print(f'Preparing maps/{a.id}/')

    if a.gis:
        pack_gis(a.gis, os.path.join(folder, 'gis.zip'))
        files['gis'] = 'gis.zip'

    gdal = have('gdalwarp') and have('gdal_translate') and have('gdalinfo')
    if a.dem:
        if not a.bounds:
            sys.exit('--dem needs --bounds SOUTH NORTH WEST EAST so the DEM can be clipped.')
        if gdal:
            clip_dem(a.dem, a.bounds, os.path.join(folder, 'dem.tif'), a.margin)
            files['dem'] = 'dem.tif'
        else:
            s, n, w, e = a.bounds
            print('  GDAL not found. In QGIS: Raster > Extraction > Clip Raster by Extent, extent '
                  f'{w - a.margin},{e + a.margin},{s - a.margin},{n + a.margin} [EPSG:4326], save as maps/{a.id}/dem.tif')
    if a.plate:
        if gdal:
            shrink_plate(a.plate, os.path.join(folder, 'plate.tif'), a.plate_size)
            files['plate'] = 'plate.tif'
        else:
            print(f'  GDAL not found. In QGIS: Raster > Conversion > Translate, set output size to {a.plate_size} px wide, '
                  f'save as maps/{a.id}/plate.tif')

    cfg_path = os.path.join(folder, 'config.json')
    if os.path.exists(cfg_path):
        cfg = json.load(open(cfg_path, encoding='utf-8'))
        cfg.setdefault('files', {}).update(files)
    else:
        cfg = {'title': a.title or a.id, 'credit': '', 'files': files}
        if a.bounds:
            s, n, w, e = a.bounds
            cfg['border'] = {'s': s, 'n': n, 'w': w, 'e': e}
    json.dump(cfg, open(cfg_path, 'w', encoding='utf-8'), indent=2, ensure_ascii=False)
    print(f'  wrote {cfg_path}')

    lib_path = os.path.join(ROOT, 'maps', 'library.json')
    lib = json.load(open(lib_path, encoding='utf-8')) if os.path.exists(lib_path) else {'maps': []}
    if not any(m['id'] == a.id for m in lib['maps']):
        lib['maps'].append({'id': a.id, 'title': a.title or cfg.get('title') or a.id, 'path': f'maps/{a.id}/'})
        json.dump(lib, open(lib_path, 'w', encoding='utf-8'), indent=2, ensure_ascii=False)
        print(f'  added {a.id} to maps/library.json')

    total = sum(os.path.getsize(os.path.join(folder, f)) for f in os.listdir(folder))
    print(f'Done. maps/{a.id}/ is {total/1e6:.1f} MB.')
    big = [f for f in os.listdir(folder) if os.path.getsize(os.path.join(folder, f)) > 95e6]
    if big:
        print('Warning: GitHub rejects files over 100 MB:', ', '.join(big))


if __name__ == '__main__':
    main()
