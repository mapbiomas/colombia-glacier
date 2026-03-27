/**
 * ==============================================================================
 * MAPBIOMAS COLOMBIA - COLLECTION 3
 * CROSS-CUTTING THEME: GLACIER
 * STEP 03: POST-PROCESSING FILTER — SPATIAL CONNECTIVITY FILTER
 * ==============================================================================
 * @version       1.0
 * @update        March 2026
 * @attribution   MapBiomas Colombia (Fundacion Gaia Amazonas)
 * @description   Removes isolated glacier pixels using spatial connectivity
 *                analysis. For each year, connected groups of glacier pixels
 *                smaller than param.minConnectedPixels are replaced using
 *                focal_mode (1-pixel square kernel). Years listed in
 *                param.excludeYears are restored from the original unfiltered
 *                input after filtering. The result is exported to Asset only
 *                (no Drive export).
 * @inputs        - clasificacion-ft asset (versionInput): multi-band classification
 *                  image with bands named 'classification_YYYY'.
 *                - Code Editor geometry import: geometry (optional AOI preview).
 * @outputs       - Earth Engine Asset: spatially filtered multi-band classification
 *                  image (versionOutput). process = 'spatial filter',
 *                  step = 'S03-4'.
 * ==============================================================================
 */

// ==============================================================================
// 1. USER PARAMETERS
// ==============================================================================

var param = {
  regionCode:         1001,
  country:            'COLOMBIA',
  versionInput:       75,
  versionOutput:      76,
  previewYear:        2023,
  eightConnected:     true,
  minConnectedPixels: 5,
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
var classification = ee.ImageCollection(assets.clasificacionFt)
  .filter(ee.Filter.eq('code_region', param.regionCode))
  .filter(ee.Filter.eq('version', param.versionInput))
  .filter(ee.Filter.neq('process', 'gapfill metadata'))
  .mosaic();

print('Input classification (v' + param.versionInput + ')', classification);

// ==============================================================================
// 4. PROCESSING
// ==============================================================================

// Add connected-pixel-count bands for each year
var imageWithCounts = classification.addBands(
  classification
    .connectedPixelCount(100, param.eightConnected)
    .rename(
      bandNames.map(function (band) {
        return ee.String(band).cat('_connected');
      })
    )
);

// Initialize output with 1985 band
var ano = '1985';
var moda85 = imageWithCounts.select('classification_' + ano)
  .focal_mode(1, 'square', 'pixels');

moda85 = moda85.mask(
  imageWithCounts.select('classification_' + ano + '_connected')
    .lte(param.minConnectedPixels)
);

var class_outTotal = imageWithCounts.select('classification_' + ano).blend(moda85);

// Loop over remaining years 1986–2025
var anos = [
  '1986', '1987', '1988', '1989', '1990', '1991', '1992', '1993',
  '1994', '1995', '1996', '1997', '1998', '1999', '2000', '2001',
  '2002', '2003', '2004', '2005', '2006', '2007', '2008', '2009',
  '2010', '2011', '2012', '2013', '2014', '2015', '2016', '2017',
  '2018', '2019', '2020', '2021', '2022', '2023', '2024', '2025'
];

for (var i_ano = 0; i_ano < anos.length; i_ano++) {
  var anoI = anos[i_ano];
  var moda = imageWithCounts.select('classification_' + anoI)
    .focal_mode(1, 'square', 'pixels');

  moda = moda.mask(
    imageWithCounts.select('classification_' + anoI + '_connected')
      .lte(param.minConnectedPixels)
  );

  var class_out = imageWithCounts.select('classification_' + anoI).blend(moda);
  class_outTotal = class_outTotal.addBands(class_out);
}

// Restore excluded years from original input
var bandNamesExclude = ee.List(
  param.excludeYears.map(function (year) {
    return 'classification_' + String(year);
  })
);

if (param.excludeYears.length > 0) {
  var yearExcludBands = classification.select(bandNamesExclude);
  class_outTotal = class_outTotal.addBands(yearExcludBands, null, true);
  print('Years excluded from spatial filter:', param.excludeYears);
}

// Set export metadata
var imageName = 'GLACIAR-' + param.country + '-' + param.regionCode + '-' + param.versionOutput;

class_outTotal = class_outTotal.select(bandNames)
  .updateMask(regionRaster)
  .toInt8()
  .set('code_region', param.regionCode)
  .set('country',     param.country)
  .set('version',     param.versionOutput)
  .set('process',     'spatial filter')
  .set('step',        'S03-4');

print('Result (spatial filter)', class_outTotal);

// ==============================================================================
// 5. EXPORT
// ==============================================================================

Export.image.toAsset({
  image:            class_outTotal,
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
  class_outTotal,
  visClass,
  'Classification spatial filter v' + param.versionOutput + '-' + param.previewYear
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
