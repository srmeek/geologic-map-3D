# Geologic Map to 3D Block Model

Browser app for college geology teaching: drapes a geologic map over a DEM and builds a 3D block model (fault surfaces, stratigraphy fitted around faults, cross sections, misfit checks). Hosted on GitHub Pages from the `gh-pages` branch, which is written by workflows in `.github/workflows/` (live site from `main`, pull request previews under `pr-preview/pr-N/`). Keep all paths in the app relative so previews work in a subfolder. The owner teaches geology; explain geologic and modeling choices plainly and ask before changing geologic assumptions.

## How the code is organized

- No build step and no framework. `index.html` loads pinned CDN libraries (three.js 0.147 UMD + OrbitControls, geotiff.js 2.1.3, proj4 2.9.2), then `js/01-*.js` through `js/11-*.js` in order as classic scripts.
- The scripts share top-level globals (`state`, `U`, `GISOPT`, `FOPT`, `MOPT`, `MSET`, `group`, `terrainMesh`, ...). Later files extend earlier ones by wrapping global functions, e.g. `const _buildMesh = buildMesh; buildMesh = function(...){ _buildMesh(...); ... }`. Keep that pattern or refactor carefully; load order matters.
- Map-specific facts belong in `maps/<id>/config.json` (fault dip, unit thicknesses, published colors, subsurface units, credit), read through `state.mapConfig`. Built-in Ephraim fallbacks (`EPH_THICK`, `PUBLISHED`, `SUBSURFACE`, name checks on "ephraim") exist only for the old single-file version and can be removed once every map has a config.
- File loaders: `loadDEMFiles(files)`, `loadMapFile(file)`, `loadGISFiles(files)`; the library loader (`js/11-library.js`) fetches files from `maps/<id>/` and calls them.

## Key pieces

- `01-terrain.js`: coordinate systems (EPSG codes, GeoTIFF geokeys, user-defined CRS, Web Mercator guessing), DEM reading in chunks and multi-tile mosaics, terrain mesh, map draping, georeferencing control points, terrain-area modes (sheet, border, sheet-border, whole DEM).
- `02-image-units.js`: color classification of scanned maps into units and contacts (fallback for maps without GIS).
- `03-gis.js`: zip and shapefile reading (no libraries), unit/line/symbol interpretation, GIS map drawing (labels, patterns, ball-and-bar, strike/dip). UGS symbol rotation convention: dip azimuth = 90 - Rotation, verified against the Ephraim plate PDF.
- `04-faults.js`: joining fault segments, downthrown side from ball-and-bar symbols or younger-rock side, fault surfaces to the block base, traces on block faces.
- `05-model.js`: implicit model, Hermite RBF with r^3 kernel, linear drift, one step drift per fault tapering beyond fault tips, interface values fixed by unit thicknesses or solved freely. Block faces, any-direction sections with cutaway, contour contacts, labels, 2D section view.
- `06-diagnostics.js`: input data in 3D, surface table, modeled bedrock and misfit maps.
- `07-model-settings.js`, `09-colors.js`, `10-subsurface.js`, `08-dem-tiles.js`, `11-library.js`: as named.

## Deployment and workflow

- `.github/workflows/deploy-live.yml`: on push to `main`, copies the repo (minus `.git`, `.github`) to the root of `gh-pages` with JamesIves/github-pages-deploy-action, `clean-exclude: pr-preview/`, `force: false`. Settings > Pages serves `gh-pages` / root. Live URL: https://srmeek.github.io/geologic-map-3D/
- `.github/workflows/pr-preview.yml`: rossjrw/pr-preview-action@v1 publishes each PR to `gh-pages/pr-preview/pr-N/`, posts a sticky comment with the link, and removes it on close. Neither workflow force-pushes, so a live deploy and a preview can run at the same time.
- Never edit `gh-pages` directly. Never commit straight to `main`: work on a branch, push it, and open a pull request so the owner can try the preview before merging. The owner works through GitHub's website, not git commands; give step-by-step website instructions and offer to open the PR.
- The Claude GitHub App is installed on the repository, so pushes and `gh api` calls (PRs, comments, Actions runs, `git/trees/gh-pages`) work from cloud sessions. Repository Settings and the Pages API are not reachable from a session; describe those changes for the owner to click through.
- Known nit: a closed preview leaves `pr-preview/pr-N/.nojekyll` behind because the preview workflow adds that file. Harmless (the root `.nojekyll` covers previews); drop the `touch _site/.nojekyll` line from `pr-preview.yml` to stop it.

## Testing

Run `python3 -m http.server 8000` in the repository root and open http://localhost:8000 (fetch does not work from file://). The Ephraim map is in the Map library menu. There are no automated tests; check the browser console and the behavior in the page, and for anything visual have the owner try the PR preview link.

## Open items

- Validate the Ephraim model against cross section A-A' (Plate 2) and the misfit view; tune thicknesses, bedding weight, and fault handling.
- Add `dem.tif` and `plate.tif` to `maps/ephraim/` with `tools/prepare_map.py`.
- Try a second UGS quadrangle to find Ephraim-specific assumptions.
- Ideas: classroom features (predict-the-section mode, saving section images, simpler student view); connect the image-tracing route to faults and modeling; automatic DEM download from USGS (now possible since the site is self-hosted, if USGS allows cross-origin reads); fault grouping edits (merge or split joined faults).
