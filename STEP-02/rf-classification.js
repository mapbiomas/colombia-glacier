/**
 * ==============================================================================
 * MAPBIOMAS COLOMBIA - COLLECTION 3 - CROSS-CUTTING: GLACIER
 * STEP 02: RANDOM FOREST CLASSIFICATION
 * ==============================================================================
 * @version       1.0
 * @update        March 2026
 * @attribution   MapBiomas Colombia (Fundacion Gaia Amazonas)
 * @description   Applies a per-year Random Forest classifier to map glacier
 *                (Class 34) across the time series. Reference samples are
 *                derived from stable pixels in the Collection 2 integration
 *                map. Post-classification rules refine the output using NIR,
 *                red, snow-fraction, and slope thresholds. Each year produces
 *                one classified image exported as an Earth Engine asset.
 * @inputs        - Mosaic ImageCollection (getImages module)
 *                - SMA fractions (smafractions module)
 *                - Collection 2 integration image (stable pixel reference)
 *                - Glacier region vector (clasificacion-regiones-glacier-6)
 *                - SRTM DEM (slope)
 * @outputs       - Earth Engine Assets: per-year classified images saved to
 *                  'LULC/COLLECTION3/CROSS_CUTTING/GLACIER/clasificacion/'
 * ==============================================================================
 */

// ==============================================================================
// 1. USER PARAMETERS
// ==============================================================================

var param = {
  regionCode:   1019,
  country:      'COLOMBIA',
  shadowSum:    3500,
  trees:        70,
  samples:      [3000, 8000],   // [glacier, no-glacier]
  versionOutput: 5,
  exportar:     true,
  cloud:        20              // SMA cloud fraction — pixels above this are masked
};

var variables = [
  'blue_median_dry',
  'green_median_dry',
  'red_median_dry',
  'nir_median_dry',
  'swir1_median_dry',
  'swir2_median_dry',
  'ndwimf_median_dry',
  'ndsi_median_dry',
  'ndsi_median_wet',
  'ndsi_min',
  'slope',
  'gv',
  'npv',
  'soil',
  'cloud',
  'snow',
  'shade'
];

// Columns: [year, sensor, max_cloud_cover, min_nir_median, min_red_median]
// l5(1985-2012), l7(1999-2022), lx(1985-2013), l8(2013-2022)
var YearsSensors = [
  // [1985, 'lx', 90,  500,  1500],
  // [1986, 'lx', 75,  200,   500],
  // [1987, 'lx', 75,  300,   300],
  // [1988, 'lx', 75,  100,   100],
  // [1989, 'lx', 90, 1500,   500],
  // [1990, 'lx', 75, 1500,  1000],
  // [1991, 'lx', 75,  200,   300],
  // [1992, 'lx',100, 2114,  2497],
  // [1993, 'lx',100, 2114,  2497],
  // [1994, 'lx',100, 2114,  2497],
  // [1995, 'lx',100, 2114,  2497],
  // [1996, 'lx', 75,  200,   200],
  // [1997, 'lx', 75,  800,  1000],
  // [1998, 'lx', 90, 1500,  2500],
  // [1999, 'lx', 50,  100,    50],
  // [2000, 'l5', 75,   50,    50],
  // [2001, 'l7', 50,   40,    30],
  // [2002, 'l7', 30,   60,    50],
  // [2003, 'l7', 50,  800,   600],
  // [2004, 'l7', 75,  700,   200],
  // [2005, 'l7', 50,   30,    70],
  // [2006, 'l7', 75,   30,   200],
  // [2007, 'lx', 50,  200,   300],
  // [2008, 'l7', 75,   50,   100],
  // [2009, 'lx', 30,  300,  1800],
  // [2010, 'lx', 60,  300,  1000],
  // [2011, 'lx', 40,  800,  1500],
  // [2012, 'lx', 75, 1000,  1500],
  // [2013, 'l7', 50,  500,   800],
  // [2014, 'l8', 75,  800,  1000],
  // [2015, 'l8', 75,  200,   500],
  // [2016, 'l8', 75,  400,  1200],
  // [2017, 'l7', 75, 1500,  1800],
  // [2018, 'l7', 50, 1000,  1400],
  // [2019, 'l8', 75, 1500,  1700],
  // [2020, 'l7', 50, 1500,  2200],
  // [2021, 'l7', 30, 1200,  1200],
 [2023,  'l8',      90,     1500,      2500],
 [2024,  'l8',      90,     1000,      2500],
 [2025,  'l8',      100,    1500,      3000], 
];

// ==============================================================================
// 2. IMPORTS & ASSETS
// ==============================================================================

var palettes  = require('users/mapbiomas_caribe/public_repo_mbcolombia:mbcolombia-col3/modules/Palettes.js');
var mapbiomasPalette = palettes.get('ColombiaCol3');

// Glacier-specific processing modules
var getImages    = require('users/kahuertas/mapbiomas-colombia:mapbiomas-colombia/collection-3/cross-cutting-themes/mapbiomas-glacier/collection-7/modules/GetImages.js');
var smafractions = require('users/kahuertas/mapbiomas-colombia:mapbiomas-colombia/collection-3/cross-cutting-themes/mapbiomas-glacier/collection-7/modules/Sma-fractions.js');

var basePath = 'projects/ee-mapbiomasdeveloper/assets/';

var assets = {
  regions:         basePath + 'PUBLIC_ASSETS/AUXILIARY_DATA/VECTORS/GLACIER/clasificacion-regiones-glacier-6',
  integrationCol2: 'projects/mapbiomas-public/assets/colombia/collection2/mapbiomas_colombia_collection2_integration_v1',
  outputPath:      basePath + 'LULC/COLLECTION3/CROSS_CUTTING/GLACIER/clasificacion/'
};

// ==============================================================================
// 3. INITIALIZATION & DATA LOADING
// ==============================================================================

var region = ee.FeatureCollection(assets.regions)
  .filter(ee.Filter.eq('id_regionC', param.regionCode));

var regionRaster = region
  .map(function(f) { return f.set('version', 1); })
  .reduceToImage(['version'], ee.Reducer.first());

var dem   = ee.Image('USGS/SRTMGL1_003');
var slope = ee.Terrain.slope(dem).rename('slope');

var integrationCol2 = ee.Image(assets.integrationCol2).clip(region);

var GlacierCol3 = integrationCol2
  .mask(regionRaster)
  .where(integrationCol2.neq(34), 25);

// ==============================================================================
// 4. PROCESSING & 5. EXPORT (per year)
// ==============================================================================

// Stable pixels from Collection 2 — class 34 in every year
var classes      = ee.List.sequence(1, 34).getInfo();
var stablePixels = getStablePixels(GlacierCol3, classes)
  .updateMask(regionRaster)
  .rename('reference');

YearsSensors.forEach(function(yearsensor) {
  var year       = yearsensor[0];
  var sensor     = yearsensor[1];
  var nirThresh  = yearsensor[3];
  var redThresh  = yearsensor[4];

  var yearParam = {
    t0:           year + '-01-01',
    t1:           year + '-12-31',
    satellite:    sensor,
    cloud_cover:  yearsensor[2],
    pais:         param.country,
    regionMosaic: param.regionCode,
    shadowSum:    param.shadowSum
  };

  var ImagesYear = getImages.getImages(yearParam, [], region);

  var mosaic = ImagesYear[0]
    .updateMask(regionRaster)
    .addBands(slope);

  mosaic = mosaic.updateMask(mosaic.select('blue_median').gte(0));
  mosaic = smafractions.getFractions(mosaic);

  var mosaicForClass = mosaic.select(variables);

  print(year, mosaicForClass.bandNames().size());

  // Sample stable reference pixels
  var points = stablePixels
    .addBands(ee.Image.pixelLonLat())
    .stratifiedSample({
      numPoints:   0,
      classBand:   'reference',
      region:      region.geometry().bounds(),
      scale:       30,
      seed:        1,
      geometries:  true,
      dropNulls:   true,
      classValues: [34, 25],
      classPoints: [param.samples[0], param.samples[1]]
    });

  var training = getSamples(stablePixels, mosaicForClass, points).training;

  // Train and apply Random Forest classifier
  var classifier = ee.Classifier.smileRandomForest({
    numberOfTrees:    param.trees,
    variablesPerSplit: 1
  }).train(training, 'reference');

  var classified = mosaicForClass.classify(classifier);

  // Post-classification refinement rules
  var classifiedFinal = classified
    .where(mosaic.select('nir_median').lte(nirThresh), 25)
    .where(mosaic.select('red_median').lte(redThresh), 25)
    .where(mosaic.select('snow').gte(20).and(mosaic.select('slope').gte(15)), 34)
    .where(mosaic.select('cloud').gte(param.cloud), 27)
    .selfMask()
    .rename('classification_' + year)
    .toInt8()
    .set({
      code_region: param.regionCode,
      country:     param.country,
      year:        year,
      version:     param.versionOutput,
      satellite:   sensor,
      method:      'RF',
      step:        'S02'
    });

  // --- Visualization ---
  Map.addLayer(mosaic.select(['swir1_median', 'nir_median', 'red_median']),
    { min: 300, max: 5000 }, 'Mosaic ' + year, false);

  Map.addLayer(mosaicForClass,
    { bands: 'swir1_median_dry,nir_median_dry,red_median_dry', min: 300, max: 5000 },
    'Mosaic dry ' + year, false);

  Map.addLayer(mosaic.select('snow'),
    { min: 0, max: 100, palette: ['00007F', '002AFF', '00D4FF', '7FFF7F', 'FFD400', 'FF2A00', '7F0000'] },
    'Snow fraction ' + year, false);

  Map.addLayer(
    classifiedFinal.updateMask(classifiedFinal.eq(34)),
    { palette: ['ff0000'] },
    'Classified RF v' + param.versionOutput + ' ' + year, false
  );

  // --- Export ---
  if (param.exportar) {
    var assetName = 'GLACIER-' + sensor.toUpperCase() + '-' + param.regionCode + '-' + year + '-' + param.versionOutput;
    Export.image.toAsset({
      image:            classifiedFinal,
      description:      assetName,
      assetId:          assets.outputPath + assetName,
      pyramidingPolicy: { '.default': 'mode' },
      region:           region.geometry().bounds(),
      scale:            30,
      maxPixels:        1e13
    });
  }
});

// ==============================================================================
// 6. VISUALIZATION
// ==============================================================================

Map.setOptions('SATELLITE');

Map.addLayer(region.style({ fillColor: 'ff000000', color: 'f59e42' }), {}, 'Region ' + param.country, false);
Map.addLayer(stablePixels, {}, 'Stable Pixels', false);

// IDEAM / Corine reference layers (import as FeatureCollections in Code Editor)
if (typeof Huila_1996 !== 'undefined') Map.addLayer(Huila_1996, { color: '4fd3ff' }, 'IDEAM 1996', false);
if (typeof Huila_2009 !== 'undefined') Map.addLayer(Huila_2009, { color: '00FF00' }, 'IDEAM 2009', false);
if (typeof Huila_2016 !== 'undefined') Map.addLayer(Huila_2016, { color: 'FFFF00' }, 'IDEAM 2016', false);
if (typeof C_Huila_2002 !== 'undefined') Map.addLayer(C_Huila_2002, { color: 'FE2E2E' }, 'Corine 2002', false);
if (typeof C_Huila_2009 !== 'undefined') Map.addLayer(C_Huila_2009, { color: '3A01DF' }, 'Corine 2009', false);
if (typeof C_Huila_2012 !== 'undefined') Map.addLayer(C_Huila_2012, { color: '00FFFF' }, 'Corine 2012', false);
if (typeof C_Huila_2018 !== 'undefined') Map.addLayer(C_Huila_2018, { color: '610B5E' }, 'Corine 2018', false);

// ==============================================================================
// FUNCTIONS
// ==============================================================================

/**
 * Returns pixels classified as one of the given classes in every band
 * of the input image (logical AND across all years).
 */
function getStablePixels(image, classes) {
  var bandNames = image.bandNames();
  var images    = [];

  classes.forEach(function(cls) {
    var previousBand = image.select([bandNames.get(0)]).eq(cls);

    var singleClass = ee.Image(
      bandNames.slice(1).iterate(function(bandName, prev) {
        return image.select(ee.String(bandName)).eq(cls).multiply(prev);
      }, previousBand)
    );

    singleClass = singleClass.updateMask(singleClass.eq(1)).multiply(cls);
    images.push(singleClass);
  });

  var allStable = ee.Image();
  for (var i = 0; i < classes.length; i++) {
    allStable = allStable.blend(images[i]);
  }
  return allStable;
}

/**
 * Extracts training samples by sampling the mosaic at the reference pixel
 * locations.
 */
function getSamples(reference, mosaic, points) {
  var training = reference
    .addBands(mosaic)
    .sampleRegions({
      collection:  points,
      properties:  ['reference'],
      scale:       30,
      geometries:  true,
      tileScale:   4
    });
  return { points: points, training: training };
}
