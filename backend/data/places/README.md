# Debrecen local place catalogue

`debrecen.json` is a backend-only, deployable OpenStreetMap-derived database of named features in the Debrecen urban-area bounding box. It includes stable source IDs, names, alternate names, categories, addresses, approximate feature-centre positions and source timestamps. DKV stop matching is supplied separately from the timetable at runtime. There is no sibling frontend/shared folder dependency.

Data: © OpenStreetMap contributors, licensed under the [Open Database Licence (ODbL)](https://www.openstreetmap.org/copyright). The derived database is distributed here under ODbL 1.0; source data is available from [Geofabrik Hungary](https://download.geofabrik.de/europe/hungary.html). The source timestamp, build date, coverage bounds and record count are in `meta`. This is not exhaustive business coverage or verified pedestrian routing; large-feature centres are approximate. Software source code is separate from this database's data licence.

Preparation from an official regional extract (Python/osmium is a build-time dependency only):

```sh
python3 -m pip install osmium
python3 scripts/extract-places.py /path/to/hungary.osm.pbf > /tmp/debrecen-places.json
npm run places:refresh -- --input /tmp/debrecen-places.json
```

A manually prepared Overpass city export (`out tags center`) can also be supplied with `--input`. Without `--input`, `places:refresh` performs one bounded city snapshot request, not per-user searches. Incomplete/implausibly small snapshots leave the existing bundle intact. Restart the backend after replacing the bundle. No periodic public-API polling is enabled. Keep the attribution and licence with redistributed catalogue data.
