# Ephraim quadrangle

`gis.zip` (the shapefiles from UGS Map 275) and `config.json` are already here.

Still to add, using `tools/prepare_map.py` from the repository folder:

```
python tools/prepare_map.py --id ephraim \
    --dem ~/Downloads/USGS_13_n40w112_20121001.tif \
    --plate ~/Downloads/UGS_OFR-556_EphraimQuad_pl1.tif \
    --bounds 39.25 39.375 -111.625 -111.5
```

That writes `dem.tif` and `plate.tif` here and keeps the existing config. The plate is optional: with the published colors and patterns in `config.json`, the GIS geology already looks like the plate. Without a DEM, the app loads the geology but has no terrain to drape it on.
