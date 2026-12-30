# GIS coordinate reference systems

## Canonical map storage

RayanAqua GIS stores and displays imported vector features in WGS 84 longitude/latitude (EPSG:4326). Imported coordinates are transformed into this map CRS before they are plotted. The source CRS and the coordinate-operation metadata are retained on imported features for traceability.

## Common Kenyan coordinate reference systems

| CRS | EPSG | Typical area/use |
|---|---:|---|
| Arc 1960 / UTM zone 36S | 21036 | Kenya west of 36°E, south of the equator |
| Arc 1960 / UTM zone 37S | 21037 | Kenya east of 36°E, south of the equator; includes the coast |
| Arc 1960 / UTM zone 36N | 21096 | Kenya west of 36°E, north of the equator |
| Arc 1960 / UTM zone 37N | 21097 | Kenya east of 36°E, north of the equator |
| Arc 1960 geographic | 4210 | Legacy geographic longitude/latitude |
| WGS 84 geographic | 4326 | Interchange and web GIS map coordinates |
| WGS 84 / UTM zone 36S | 32736 | Southern UTM zone 36 |
| WGS 84 / UTM zone 37S | 32737 | Southern UTM zone 37 |
| WGS 84 / UTM zone 36N | 32636 | Northern UTM zone 36 |
| WGS 84 / UTM zone 37N | 32637 | Northern UTM zone 37 |
| WGS 84 / Pseudo-Mercator | 3857 | Web map tiles; not a survey grid |

The importer does not infer a CRS from coordinate magnitudes. CSV files must have longitude/latitude or X/Y/Easting/Northing columns and the operator must select the source CRS when coordinates are projected or ambiguous. Legacy GeoJSON CRS declarations are read when present. KML/KMZ coordinates are interpreted as WGS 84 longitude/latitude.

## Datum transformation

For Arc 1960 to WGS 84 within Kenya, the PyQGIS service prefers EPSG operation 1284 when the installed PROJ database reports it as available. The operation is published with each transformed import, including its nominal accuracy. If unavailable, the service uses the preferred available QGIS/PROJ operation and reports that no explicit Kenya-specific operation was selected. Survey control points must be checked before engineering setting-out or construction use; a nominal datum-operation accuracy is not a substitute for local survey validation.

## Export conventions

- GeoJSON is exported in WGS 84 (EPSG:4326).
- KML and KMZ are exported in WGS 84.
- CSV export can reproject coordinates to a selected supported CRS and includes the CRS identifier in each row.
- The project GIS draft remains in WGS 84 map coordinates and preserves feature attributes, categories/layers, source CRS and transformation metadata.

CRS references: [Kenya Forest Service coordinate reference system guidance](https://nfms.kenyaforestservice.org/quality-transparency/data-standards-and-methodologies?tab=coordinate-reference-systems), [EPSG:21036](https://epsg.io/21036), [EPSG:21037](https://epsg.io/21037), [EPSG:21096](https://epsg.io/21096), [EPSG:21097](https://epsg.io/21097), [EPSG:1284](https://epsg.io/1284).

## GIS file formats and layer behaviour

### Import
- CSV: longitude/latitude or X/Y/Easting/Northing columns. Select the source CRS for projected coordinates.
- GeoJSON: geometry and legacy CRS declaration are read; missing CRS defaults to WGS 84 as required by modern GeoJSON.
- KML/KMZ: Point, LineString and Polygon placemarks are imported as WGS 84 vectors.
- Shapefile: upload a ZIP containing the .shp, .shx, .dbf and .prj sidecars. Each supported layer is reprojected to WGS 84; fields and source-layer name are retained.
- GeoPackage: vector layers are read through GDAL/OGR, including layer fields and source CRS, then reprojected to WGS 84.
- GeoTIFF: georeferenced raster files with a defined CRS are reprojected for map placement and shown as a downsampled raster preview. The source pixel data is not converted into vector features.

The PyQGIS import route accepts chunked uploads up to 50 MB per file and at most 10,000 vector features per import. GeoPackage and Shapefile ZIP exports are limited to 3 MB per transfer and 10,000 features; larger exports should be split into smaller logical layers. Larger datasets should be split into logical layers. Raster previews are for visual reference; they do not replace original-resolution terrain analysis.

### Export
- GeoJSON, CSV, KML and KMZ exports are available.
- CSV, GeoPackage and Shapefile coordinates can be reprojected to a selected CRS.
- GeoPackage export creates separate point, line and polygon layers in the selected export CRS.
- Shapefile export creates a ZIP with separate point, line and polygon datasets and their CRS sidecars in the selected export CRS. Because the Shapefile DBF standard limits field names, the ZIP includes rayanaqua-fields.json mapping shortened field names back to their original names.
- Raster GeoTIFFs are maintained as raster overlays in GIS drafts; vector export formats do not flatten them into fake vector features.

All imported vector features are plotted automatically and organised into category/source layers. Save the active GIS draft to persist imported vectors and raster preview layers with the project.
