/**
 * ==============================================================================
 * MAPBIOMAS COLOMBIA - COLLECTION 3
 * CROSS-CUTTING THEME: GLACIER
 * STEP 03: POST-PROCESSING FILTER — ALTITUDE FILTER
 * ==============================================================================
 * @version       1.0
 * @update        March 2026
 * @attribution   MapBiomas Colombia (Fundacion Gaia Amazonas)
 * @description   Applies a minimum altitude threshold to the glacier time-series
 *                classification. Pixels classified as glacier (class 34) that
 *                fall below the defined altitude threshold (SRTM DEM) are
 *                reclassified to non-glacier (class 25). Years listed in
 *                param.excludeYears are restored from the original unfiltered
 *                input so the filter is only applied to target years (2024–2025).
 * @inputs        - clasificacion-ft asset (versionInput): multi-band classification
 *                  image with bands named 'classification_YYYY'.
 *                - USGS/SRTMGL1_003: SRTM Digital Elevation Model (30 m).
 *                - Code Editor geometry import: geometry (optional AOI preview).
 * @outputs       - Earth Engine Asset: altitude-filtered multi-band classification
 *                  image (versionOutput). Metadata: process = 'altitude filter',
 *                  step = 'S03-2'.
 * ==============================================================================
 */

// ==============================================================================
// 1. USER PARAMETERS
// ==============================================================================

var param = {
  regionCode:    1001,
  country:       'COLOMBIA',
  versionInput:  72,
  versionOutput: 73,
  altitudeMin:   4300,
  previewYear:   2023,
  excludeYears: [
    1985, 1986, 1987, 1988,
    1989, 1990, 1991, 1992,
    1993, 1994, 1995, 1996,
    1997, 1998, 1999, 2000,
    2001, 2002, 2003, 2004,
    2005, 2006, 2007, 2008,
    2009, 2010, 2011, 2012,
    2013, 2014, 2015, 2016,
    2017, 2018, 2019, 2020,
    2021, 2022, 2023
    /*, 2024, 2025 */
  ]
};

// ==============================================================================
// 2. IMPORTS & ASSETS
// ==============================================================================

var basePath = 'projects/ee-mapbiomasdeveloper/assets/';

var assets = {
  regions:          basePath + 'PUBLIC_ASSETS/AUXILIARY_DATA/VECTORS/GLACIER/clasificacion-regiones-glacier-6',
  regionesMosaicos: basePath + 'PUBLIC_ASSETS/AUXILIARY_DATA/VECTORS/regiones-mosaicos-2024-buffer-250',
  clasificacionFt:  basePath + 'LULC/COLLECTION3/CROSS_CUTTING/GLACIER/clasificacion-ft',
  outputPath:       basePath + 'LULC/COLLECTION3/CROSS_CUTTING/GLACIER/clasificacion-ft/'
};

var palettes = require('users/mapbiomas_caribe/public_repo_mbcolombia:mbcolombia-col3/modules/Palettes.js');

// Optional Code Editor geometry import (AOI for preview centering)
if (typeof geometry !== 'undefined') {
  Map.centerObject(geometry, 10);
}

// ==============================================================================
// 3. INITIALIZATION & DATA LOADING
// ==============================================================================

var region = ee.FeatureCollection(assets.regions)
  .filter(ee.Filter.eq('id_regionC', param.regionCode));

// Compute regionRaster from vector (not from a pre-built raster asset)
var regionRaster = region
  .map(function (f) { return f.set('version', 1); })
  .reduceToImage(['version'], ee.Reducer.first());

var dem = ee.Image('USGS/SRTMGL1_003');

// Load and mosaic the input classification
var classification = ee.ImageCollection(assets.clasificacionFt)
  .filter(ee.Filter.eq('code_region', param.regionCode))
  .filter(ee.Filter.eq('version', param.versionInput))
  .filter(ee.Filter.neq('process', 'gapfill metadata'))
  .mosaic();

print('Input classification (v' + param.versionInput + ')', classification);

// ==============================================================================
// 4. PROCESSING
// ==============================================================================

// Apply altitude filter: glacier pixels below threshold → non-glacier (25)
var clasifFiltered = classification
  .where(classification.eq(34).and(dem.lte(param.altitudeMin)), 25);

// Restore excluded years from original input
var bandNamesExclude = ee.List(
  param.excludeYears.map(function (year) {
    return 'classification_' + String(year);
  })
);

if (param.excludeYears.length > 0) {
  var yearExcludBands = classification.select(bandNamesExclude);
  clasifFiltered = clasifFiltered.addBands(yearExcludBands, null, true);
  print('Years excluded from altitude filter:', param.excludeYears);
}

// Set export metadata
var imageName = 'GLACIAR-' + param.country + '-' + param.regionCode + '-' + param.versionOutput;

clasifFiltered = clasifFiltered.toInt8()
  .set('code_region', param.regionCode)
  .set('country',     param.country)
  .set('version',     param.versionOutput)
  .set('process',     'altitude filter')
  .set('step',        'S03-2');

print('Result (altitude filter)', clasifFiltered);

// ==============================================================================
// 5. EXPORT
// ==============================================================================

Export.image.toAsset({
  image:            clasifFiltered,
  description:      imageName,
  assetId:          assets.outputPath + imageName,
  pyramidingPolicy: { '.default': 'mode' },
  region:           region.geometry().bounds(),
  scale:            30,
  maxPixels:        1e13
});

// ==============================================================================
// 6. VISUALIZATION
// ==============================================================================

var palette = palettes.get('ColombiaCol3');

var visClass = {
  bands:   ['classification_' + param.previewYear],
  min:     0,
  max:     34,
  palette: palette,
  format:  'png'
};

var mosaicVis = {
  bands:  ['swir1_median', 'nir_median', 'red_median'],
  gain:   [0.08, 0.06, 0.08],
  gamma:  0.65,
  format: 'png'
};

// Mosaic for preview year
var mosaicYear = getMosaic(region)
  .filter(ee.Filter.eq('year', param.previewYear))
  .mosaic()
  .updateMask(regionRaster);

Map.addLayer(mosaicYear, mosaicVis, 'Mosaic-' + param.previewYear, false);

Map.addLayer(
  classification,
  visClass,
  'Classification original v' + param.versionInput + '-' + param.previewYear,
  false
);

Map.addLayer(
  clasifFiltered,
  visClass,
  'Classification altitude filter v' + param.versionOutput + '-' + param.previewYear
);

Map.addLayer(
  dem,
  { min: 0, max: 6000, palette: ['006633', 'E5FFCC', '662A00', 'D8CDCC', 'F5F5F5'] },
  'DEM (SRTM)',
  false
);

Map.addLayer(
  region.style({ fillColor: '#ff000000', color: 'f59e42' }),
  {},
  'Region ' + param.regionCode,
  false
);

// ==============================================================================
// FUNCTIONS
// ==============================================================================

/**
 * Returns a filtered mosaic ImageCollection clipped to regionesMosaicos and
 * the provided region feature collection.
 * @param  {ee.FeatureCollection} regionObj  The glacier region boundary.
 * @return {ee.ImageCollection}              Filtered and clipped mosaic collection.
 */
function getMosaic(regionObj) {
  var regionMosaicos = ee.FeatureCollection(assets.regionesMosaicos);

  var mosaicCollection = ee.ImageCollection('projects/mapbiomas-colombia/assets/MOSAICOS/mosaics-3-ct')
    .merge(ee.ImageCollection('projects/mapbiomas-raisg/MOSAICOS/mosaics-6'))
    .merge(ee.ImageCollection('projects/mapbiomas-colombia/assets/MOSAICOS/mosaics-3'))
    .merge(ee.ImageCollection('projects/mapbiomas-raisg/MOSAICOS/col-amazonia-pathrow'))
    .filter(ee.Filter.eq('country', 'COLOMBIA'));

  return mosaicCollection
    .filterBounds(regionObj)
    .map(function (img) {
      return img
        .clip(regionMosaicos.filter(ee.Filter.eq('id_region', img.get('region_code'))))
        .clip(regionObj);
    });
}
