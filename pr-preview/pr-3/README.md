# Geologic Map to 3D Block Model

A browser app that drapes a geologic map over real topography and builds a 3D block model of the geology beneath it: fault surfaces, stratigraphy fitted around the faults, cross sections in any direction, and checks against the mapped geology. Built for teaching.

## What's in this repository

```
index.html            the app
css/app.css           styles
js/                   app code, loaded in numbered order
  01-terrain.js         DEM loading, map draping, georeferencing, 3D view
  02-image-units.js     tracing units and contacts from a map image (maps without GIS data)
  03-gis.js             reading shape files; drawing the GIS geology
  04-faults.js          joining fault traces and building fault surfaces
  05-model.js           the implicit stratigraphic model, block sides, cross sections
  06-diagnostics.js     input data in 3D, misfit map, surface table
  07-model-settings.js  unit lumping, thicknesses, contact cleanup
  08-dem-tiles.js       finding the right USGS DEM tiles
  09-colors.js          unit colors, legend picking, color tables, published palettes
  10-subsurface.js      units below the lowest mapped unit
  11-library.js         loading maps from maps/library.json
maps/library.json     the list of maps shown in the app's Map library menu
maps/<id>/            one folder per map: config.json plus its data files
tools/prepare_map.py  trims full-size downloads into small files for a map folder
```

## Putting it online (GitHub Pages)

The site is published by two GitHub Actions workflows in `.github/workflows/`, which write to a `gh-pages` branch that GitHub Pages serves:

- `deploy-live.yml`: every push to `main` copies the app to the top of `gh-pages`. This is the live site, at `https://<your-user-name>.github.io/<repository-name>/`.
- `pr-preview.yml`: every pull request gets its own copy at `.../pr-preview/pr-<number>/`, updated on each push and deleted when the pull request closes. A comment on the pull request links to it.

Don't edit the `gh-pages` branch by hand; the workflows overwrite it.

One-time setup for a new copy of the repository:

1. Upload everything in this folder to a new GitHub repository (keep the folder structure, including the empty `.nojekyll` file and the `.github` folder).
2. Open the **Actions** tab, choose **Deploy live site**, and click **Run workflow**. This creates the `gh-pages` branch.
3. Open **Settings > Pages**, set the source to **Deploy from a branch**, branch `gh-pages`, folder `/ (root)`, and save.
4. Under **Settings > Actions > General > Workflow permissions**, choose **Read and write permissions** and save.

Live site: https://srmeek.github.io/geologic-map-3D/

## Making changes safely (pull request previews)

Changes reach the live site only when they are merged into `main`. To try a change first:

1. Put the change on a new branch and open a pull request. On GitHub's website: edit a file, click **Commit changes…**, and choose **Create a new branch for this commit and start a pull request**. When Claude Code makes the change, it pushes a branch and can open the pull request for you.
2. Within a minute or two a comment appears on the pull request with a preview link (`.../pr-preview/pr-<number>/`). Open it and try the change in the real app. Each new push to the pull request updates the preview.
3. If it works, click **Merge pull request**. The live site updates a minute or two later and the preview is removed. If not, close the pull request without merging and nothing on the live site changes.

To check on a deploy, open the **Actions** tab: a green check means it worked, a red X means it failed (click it to see the log). If the live site looks stale after a merge, reload with Ctrl+Shift+R.

Pull requests from someone else's fork of the repository don't get previews, because GitHub doesn't let those runs publish.

A link like `.../?map=ephraim` opens the app with that map already loaded, which is handy for students.

## Trying it on your own computer

Browsers won't let a page read files from disk, so run a small local web server in this folder:

```
python3 -m http.server 8000
```

then open http://localhost:8000.

## Adding a map

Each map is a folder in `maps/` with a `config.json` and up to three data files:

| File | What it is | Typical size |
|---|---|---|
| `gis.zip` | shapefiles from the map's GIS download | 5–15 MB |
| `dem.tif` | DEM clipped to the map area | 5–10 MB |
| `plate.tif` | georeferenced map image, shrunk (optional) | about 10 MB |

GitHub rejects files over 100 MB and recommends keeping a Pages site under 1 GB, so trim the downloads first. The easiest way:

```
python tools/prepare_map.py --id manti --title "Manti quadrangle" \
    --gis ~/Downloads/manti_gis.zip --dem ~/Downloads/USGS_13_n40w112.tif \
    --plate ~/Downloads/manti_plate.tif --bounds 39.25 39.375 -111.75 -111.625
```

`--bounds` is south, north, west, east in decimal degrees. The script packages the shapefiles, clips and merges the DEM tiles, shrinks the plate, writes a starter `config.json`, and adds the map to `maps/library.json`. Clipping and shrinking need GDAL, which comes with QGIS; without it, the script prints the equivalent QGIS steps.

### config.json reference

Everything is optional except `files`. See `maps/ephraim/config.json` for a complete example.

| Key | Meaning |
|---|---|
| `title`, `credit` | name shown in the app and the data credit line |
| `files` | `gis`, `dem` (a file name or a list of names), `plate` |
| `border` | map border in degrees: `{"s":..,"n":..,"w":..,"e":..}`; otherwise taken from the quadrangle boundary in the GIS data |
| `terrainArea` | `sheet`, `border`, `sheet-border` or `dem` |
| `faultDip`, `faultDipNote` | default fault dip in degrees, and the note explaining where it came from |
| `thickness` | unit thicknesses in meters: `alone` per unit, `total` for an undivided unit lumped with its members |
| `thicknessNote` | where the thicknesses came from |
| `colors` | unit colors by map symbol, e.g. `"Tf": "#f9a937"` |
| `subsurface` | `{"source": "...", "units": [{"sym","name","color"}, ...]}` for units below the lowest mapped unit, youngest first; give their thicknesses in `thickness` |

## Data credits

The Ephraim example uses geologic data from the Utah Geological Survey (Map 275, Ephraim quadrangle) and elevation data from the USGS 3D Elevation Program. Check each publisher's terms before posting other maps, and credit them in `config.json`.
