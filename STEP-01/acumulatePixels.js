/**
 * ==============================================================================
 * MAPBIOMAS COLOMBIA - COLLECTION 3 - CROSS-CUTTING: GLACIER
 * STEP 01: STABLE & ACCUMULATED REFERENCE PIXELS
 * ==============================================================================
 * @version       1.0
 * @update        March 2026
 * @attribution   MapBiomas Colombia (Fundacion Gaia Amazonas)
 * @description   Computes stable and accumulated glacier (Class 34) reference
 *                pixels from the MapBiomas Colombia Collection 2 integration
 *                map. Stable pixels are those classified as Class 34 in every
 *                year of the time series. Accumulated pixels count how many
 *                years each pixel was classified as Class 34.
 * @inputs        - MapBiomas Colombia Collection 2 integration image
 *                - Glacier region vector (clasificacion-regiones-glacier-6)
 * @outputs       - Earth Engine Assets: stable and accumulated glacier images
 *                  saved to 'LULC/COLLECTION3/CROSS_CUTTING/GLACIER/STEP1_STABLE_PIXELS/'
 * ==============================================================================
 */

// ==============================================================================
// 1. USER PARAMETERS
// ==============================================================================

var param = {
  country:      'COLOMBIA',
  previewYears: [2007, 2023, 2024]
};

var classId = 34;

// ==============================================================================
// 2. IMPORTS & ASSETS
// ==============================================================================

var palettes = require('users/mapbiomas_caribe/public_repo_mbcolombia:mbcolombia-col3/modules/Palettes.js');
var mapbiomasPalette = palettes.get('ColombiaCol3');

var basePath = 'projects/ee-mapbiomasdeveloper/assets/';

var assets = {
  regions:          basePath + 'PUBLIC_ASSETS/AUXILIARY_DATA/VECTORS/GLACIER/clasificacion-regiones-glacier-6',
  regionesMosaicos: basePath + 'PUBLIC_ASSETS/AUXILIARY_DATA/VECTORS/regiones-mosaicos-2024-buffer-250',
  integrationCol2:  'projects/mapbiomas-public/assets/colombia/collection2/mapbiomas_colombia_collection2_integration_v1',
  outputPath:       basePath + 'LULC/COLLECTION3/CROSS_CUTTING/GLACIER/STEP1_STABLE_PIXELS/'
};

// ==============================================================================
// 3. INITIALIZATION & DATA LOADING
// ==============================================================================

var regionClas = ee.FeatureCollection(assets.regions)
  .filter(ee.Filter.eq('country', param.country));

var regionMask = regionClas
  .map(function(item) { return item.set('version', 1); })
  .reduceToImage(['version'], ee.Reducer.first());

var integration2 = ee.Image(assets.integrationCol2).clip(regionClas);

var mosaics = getMosaic(regionClas);

// ==============================================================================
// 4. PROCESSING
// ==============================================================================

var glaciarBinary = integration2.eq(classId);

var stableGlaciar     = getStablePixels(integration2, [classId]).eq(classId).selfMask().rename('stableGlaciar');
var accumulatedGlaciar = glaciarBinary.reduce('sum').selfMask().rename('accumulatedGlaciar');

print('Stable Glacier:', stableGlaciar);
print('Accumulated Glacier:', accumulatedGlaciar);

// ==============================================================================
// 5. EXPORT
// ==============================================================================

var stableExportName     = 'GLACIAR-ESTABLE-'     + param.country + '-COL2';
var accumulatedExportName = 'GLACIAR-ACUMULADO-' + param.country + '-COL2';

Export.image.toAsset({
  image:            stableGlaciar.set({ country: param.country, cover: classId }),
  description:      stableExportName,
  assetId:          assets.outputPath + stableExportName,
  pyramidingPolicy: { '.default': 'mode' },
  region:           regionClas.geometry().bounds(),
  scale:            30,
  maxPixels:        1e13
});

Export.image.toAsset({
  image:            accumulatedGlaciar.set({ country: param.country, cover: classId }),
  description:      accumulatedExportName,
  assetId:          assets.outputPath + accumulatedExportName,
  pyramidingPolicy: { '.default': 'mode' },
  region:           regionClas.geometry().bounds(),
  scale:            30,
  maxPixels:        1e13
});

// ==============================================================================
// 6. VISUALIZATION
// ==============================================================================

Map.setOptions('SATELLITE');

param.previewYears.forEach(function(year) {
  var mosaic = mosaics
    .filter(ee.Filter.eq('year', year))
    .median()
    .updateMask(regionMask);

  Map.addLayer(mosaic, { bands: ['swir1_median', 'nir_median', 'red_median'], gain: [0.08, 0.06, 0.2] }, 'Mosaic Green ' + year, false);
  Map.addLayer(mosaic, { bands: ['nir_median', 'swir1_median', 'red_median'], gain: [0.06, 0.08, 0.2] }, 'Mosaic Red ' + year, false);
});

Map.addLayer(accumulatedGlaciar, { palette: ['ff0000'] }, 'Accumulated Glacier', false);
Map.addLayer(stableGlaciar,      { palette: ['00ff00'] }, 'Stable Glacier',      false);
Map.addLayer(regionClas.style({ fillColor: '00000000', color: 'red' }), {}, 'Region', false);

// ==============================================================================
// FUNCTIONS
// ==============================================================================

/**
 * Returns pixels that are classified as one of the given classes in every
 * band of the input image (logical AND across all years).
 */
function getStablePixels(image, classes) {
  var bandNames = image.bandNames();
  var images = [];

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
 * Retrieves and clips image mosaics to the region of interest.
 */
function getMosaic(regionObj) {
  var mosaicsColPaths = [
    'projects/mapbiomas-colombia/assets/MOSAICOS/mosaics-3-ct',
    'projects/mapbiomas-raisg/MOSAICOS/mosaics-6',
    'projects/mapbiomas-colombia/assets/MOSAICOS/mosaics-3',
    'projects/mapbiomas-raisg/MOSAICOS/col-amazonia-pathrow'
  ];

  var mergedMosaics = ee.ImageCollection(mosaicsColPaths[0])
    .merge(ee.ImageCollection(mosaicsColPaths[1]))
    .merge(ee.ImageCollection(mosaicsColPaths[2]))
    .merge(ee.ImageCollection(mosaicsColPaths[3]))
    .filter(ee.Filter.eq('country', 'COLOMBIA'));

  var regionMosaics = ee.FeatureCollection(assets.regionesMosaicos);

  return mergedMosaics.filterBounds(regionObj).map(function(img) {
    return img
      .clip(regionMosaics.filter(ee.Filter.eq('id_region', img.get('region_code'))))
      .clip(regionObj);
  });
}
