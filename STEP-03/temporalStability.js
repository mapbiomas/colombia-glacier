/**
 * ==============================================================================
 * MAPBIOMAS COLOMBIA - COLLECTION 3
 * CROSS-CUTTING THEME: GLACIER
 * STEP 03: POST-PROCESSING FILTER — TEMPORAL STABILITY (PERMANENCIA TEMPORAL)
 * ==============================================================================
 * @version       1.0
 * @update        March 2026
 * @attribution   MapBiomas Colombia (Fundacion Gaia Amazonas)
 * @description   Applies a temporal stability (permanencia temporal) filter to
 *                the glacier time series. Once a pixel transitions from glacier
 *                (class 34) to non-glacier (class 25) in any year, it is forced
 *                to remain non-glacier in all subsequent years.
 *                A DeglaciacionCalc image is also computed to identify the first
 *                year each pixel was deglaciated (for reference visualization
 *                only — it is NOT exported). Years listed in param.excludeYears
 *                are restored from the original unfiltered input after filtering.
 * @inputs        - clasificacion-ft asset (versionInput): multi-band classification
 *                  image with bands named 'classification_YYYY'.
 *                - Code Editor geometry import: geometry (optional AOI preview).
 * @outputs       - Earth Engine Asset: temporally stable multi-band classification
 *                  image (versionOutput). process = 'temporal stability',
 *                  step = 'S03-5'.
 * ==============================================================================
 */

// ==============================================================================
// 1. USER PARAMETERS
// ==============================================================================

var param = {
  regionCode:    1001,
  country:       'COLOMBIA',
  versionInput:  74,
  versionOutput: 75,
  previewYears:  [2022],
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

var YearBase = 1985;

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

var years = [
  1985, 1986, 1987, 1988,
  1989, 1990, 1991, 1992,
  1993, 1994, 1995, 1996,
  1997, 1998, 1999, 2000,
  2001, 2002, 2003, 2004,
  2005, 2006, 2007, 2008,
  2009, 2010, 2011, 2012,
  2013, 2014, 2015, 2016,
  2017, 2018, 2019, 2020,
  2021, 2022, 2023, 2024,
  2025
];

var bandNames = ee.List(
  years.map(function (year) {
    return 'classification_' + String(year);
  })
);

// Load and mosaic the input classification
var Clasificacion_TD = ee.ImageCollection(assets.clasificacionFt)
  .filter(ee.Filter.eq('code_region', param.regionCode))
  .filter(ee.Filter.eq('version', param.versionInput))
  .filter(ee.Filter.neq('process', 'gapfill metadata'))
  .mosaic();

print('Input classification (v' + param.versionInput + ')', Clasificacion_TD);
print('bandNames', bandNames);

// ==============================================================================
// 4. PROCESSING
// ==============================================================================

// Baseline glacier mask (1985) and integrated time series masked to it
var baselineGlacier = Clasificacion_TD.select('classification_' + YearBase);
var integrated      = Clasificacion_TD.updateMask(baselineGlacier.eq(34)).select(bandNames);

print('Integrated (masked to baseline glacier)', integrated);

// --- Temporal stability loop ---
// For each year t, if the previous year (t-1) was non-glacier (25),
// force the current year to also be non-glacier (25).
var yearsAPPLY = years;
print('yearsAPPLY', yearsAPPLY);

var Filperv2 = Clasificacion_TD.select('classification_1985');

for (var i = 1; i < yearsAPPLY.length; i++) {
  var clasyear = Clasificacion_TD.select('classification_' + yearsAPPLY[i]);
  clasyear = Clasificacion_TD.select('classification_' + yearsAPPLY[i])
    .where(Filperv2.select('classification_' + yearsAPPLY[i - 1]).eq(25), 25);
  Filperv2 = Filperv2.addBands(clasyear.rename('classification_' + yearsAPPLY[i]));
}

print('Filperv2 (temporal stability applied)', Filperv2);

// --- Deglaciation year computation (visualization reference only, NOT exported) ---
var classIds = [25];
var t0       = 1985;
var t1       = 2025;

var Deglaciacion = DeglaciacionCalc(integrated, classIds, t0, t1);

// Restore excluded years from the original input
var bandNamesExclude = ee.List(
  param.excludeYears.map(function (year) {
    return 'classification_' + String(year);
  })
);

if (param.excludeYears.length > 0) {
  var yearExcludBands = Clasificacion_TD.select(bandNamesExclude);
  Filperv2 = Filperv2.addBands(yearExcludBands, null, true);
  print('Years excluded from temporal stability filter:', param.excludeYears);
}

// Set export metadata
var imageName = 'GLACIAR-' + param.country + '-' + param.regionCode + '-' + param.versionOutput;

var filtered = Filperv2.toInt8()
  .set('code_region', param.regionCode)
  .set('country',     param.country)
  .set('version',     param.versionOutput)
  .set('process',     'temporal stability')
  .set('step',        'S03-5');

print('Result (temporal stability)', filtered);

// ==============================================================================
// 5. EXPORT
// ==============================================================================

Export.image.toAsset({
  image:            filtered,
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

for (var y = 0; y < param.previewYears.length; y++) {

  var vis = {
    bands:   'classification_' + param.previewYears[y],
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

  var mosaicYear = getMosaic(region)
    .filter(ee.Filter.eq('year', param.previewYears[y]))
    .mosaic()
    .updateMask(regionRaster);

  Map.addLayer(mosaicYear, mosaicVis, 'Mosaic-' + param.previewYears[y], false);

  Map.addLayer(
    Clasificacion_TD,
    vis,
    'Original v' + param.versionInput + '-' + param.previewYears[y],
    false
  );

  Map.addLayer(
    Filperv2,
    vis,
    'Temporal stability v' + param.versionOutput + '-' + param.previewYears[y]
  );
}

// Deglaciation year layer (reference only)
Map.addLayer(
  Deglaciacion,
  {
    palette: 'ffff00,ff0000',
    min:     1985,
    max:     2025,
    format:  'PNG'
  },
  'Deglaciacion (first deglaciation year)',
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
 * Computes a deglaciation year image: for each pixel, the first year in the
 * time series (t0..t1) where the pixel transitions to any class in classIds.
 * Pixels that were already in classIds at t0 (baseline) are masked out.
 * @param  {ee.Image}   integrated  Multi-band image masked to baseline glacier pixels.
 * @param  {Array}      classIds    List of class IDs representing deglaciation (e.g. [25]).
 * @param  {number}     t0          First year of the time series (e.g. 1985).
 * @param  {number}     t1          Last year of the time series (e.g. 2025).
 * @return {ee.Image}               Single-band image 'year' with the first deglaciation year.
 */
function DeglaciacionCalc(integrated, classIds, t0, t1) {

  var remapClass = function (year, image) {
    var deforestaionYear = integrated
      .select(ee.Number(year).subtract(t0))
      .remap(classIds, ee.List.repeat(year, classIds.length));

    return ee.Image(image).addBands(deforestaionYear);
  };

  var deforestation = ee.Image(
    ee.List.sequence(t0, t1).iterate(remapClass, ee.Image().select())
  )
    .reduce(ee.Reducer.min())
    .rename('year');

  deforestation = deforestation.mask(deforestation.neq(t0)).selfMask();

  return deforestation;
}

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
