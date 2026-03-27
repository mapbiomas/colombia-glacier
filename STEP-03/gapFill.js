/**
 * ==============================================================================
 * MAPBIOMAS COLOMBIA - COLLECTION 3
 * CROSS-CUTTING THEME: GLACIER
 * STEP 03: POST-PROCESSING FILTER — GAP FILL
 * ==============================================================================
 * @version       1.0
 * @update        March 2026
 * @attribution   MapBiomas Colombia (Fundacion Gaia Amazonas)
 * @description   Fills masked or missing pixels in the glacier time series using
 *                a bidirectional temporal gap-fill: forward pass (t0 → tn) then
 *                backward pass (tn → t0). Zero and value-27 pixels are stripped
 *                before filling. Years listed in param.excludeYears are restored
 *                from the original unfiltered input after gap fill.
 *                Two assets are exported: the gap-filled classification image and
 *                a companion metadata image recording the source year of each
 *                filled pixel.
 * @inputs        - clasificacion-ft asset (versionInput): multi-band classification
 *                  image with bands named 'classification_YYYY'.
 *                - Code Editor geometry import: geometry (optional AOI preview).
 * @outputs       - Earth Engine Asset (main): gap-filled multi-band classification
 *                  image (versionOutput). process = 'gapfill', step = 'S03-3'.
 *                - Earth Engine Asset (metadata): source-year image per band.
 *                  process = 'gapfill metadata', step = 'S03-3'.
 * ==============================================================================
 */

// ==============================================================================
// 1. USER PARAMETERS
// ==============================================================================

var param = {
  regionCode:    1019,
  country:       'COLOMBIA',
  versionInput:  11,
  versionOutput: 71,
  previewYear:   2024,
  excludeYears: [
    // 1985, 1986, 1987, 1988,
    // 1989, 1990, 1991, 1992,
    // 1993, 1994, 1995, 1996,
    // 1997, 1998, 1999, 2000,
    // 2001, 2002, 2003, 2004,
    // 2005, 2006, 2007, 2008,
    // 2009, 2010, 2011, 2012,
    // 2013, 2014, 2015, 2016,
    // 2017, 2018, 2019, 2020,
    // 2021, 2022, 2023,
    // 2024, 2025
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
var Clasificacion_Year = ee.ImageCollection(assets.clasificacionFt)
  .filter(ee.Filter.eq('code_region', param.regionCode))
  .filter(ee.Filter.eq('version', param.versionInput))
  .filter(ee.Filter.neq('process', 'gapfill metadata'))
  .mosaic();

print('Input classification (v' + param.versionInput + ')', Clasificacion_Year);

// ==============================================================================
// 4. PROCESSING
// ==============================================================================

// Strip zero / value-27 pixels: unmask only where value != 27
var classif = ee.Image();
var bandnameReg = Clasificacion_Year.bandNames();

bandnameReg.getInfo().forEach(function (bandName) {
  var imagey   = Clasificacion_Year.select(bandName);
  var band0    = imagey.updateMask(imagey.unmask().neq(27));
  classif      = classif.addBands(band0.rename(bandName));
});

var image = classif.select(bandnameReg);

// Build bandsOccurrence dictionary using frequencyHistogram over
// bandNames concatenated with image.bandNames()
var bandsOccurrence = ee.Dictionary(
  bandNames.cat(image.bandNames()).reduce(ee.Reducer.frequencyHistogram())
);

print('bandsOccurrence', bandsOccurrence);

// For each expected band: use real band if present (count == 2),
// otherwise insert a masked placeholder band
var bandsDictionary = bandsOccurrence.map(function (key, value) {
  return ee.Image(
    ee.Algorithms.If(
      ee.Number(value).eq(2),
      image.select([key]).byte(),
      ee.Image().rename([key]).byte().updateMask(image.select(0))
    )
  );
});

// Build imageAllBands by iterating over expected bandNames
var imageAllBands = ee.Image(
  bandNames.iterate(
    function (band, img) {
      return ee.Image(img).addBands(bandsDictionary.get(ee.String(band)));
    },
    ee.Image().select()
  )
);

// Apply bidirectional gap fill
var imageFilledtnt0 = applyGapFill(imageAllBands);

// Generate year-source metadata image and gap fill it
var imagePixelYear = ee.Image.constant(years)
  .updateMask(imageAllBands)
  .rename(bandNames);

var imageFilledYear = applyGapFill(imagePixelYear);

// Restore excluded years from the original input
var bandNamesExclude = ee.List(
  param.excludeYears.map(function (year) {
    return 'classification_' + String(year);
  })
);

if (param.excludeYears.length > 0) {
  var yearExcludBands = Clasificacion_Year.select(bandNamesExclude);
  imageFilledtnt0 = imageFilledtnt0.addBands(yearExcludBands, null, true);
  print('Years excluded from gap fill:', param.excludeYears);
}

// Set export metadata on main image
var imageName = 'GLACIAR-' + param.country + '-' + param.regionCode + '-' + param.versionOutput;

imageFilledtnt0 = imageFilledtnt0.toInt8().select(bandNames)
  .set('code_region', param.regionCode)
  .set('country',     param.country)
  .set('version',     param.versionOutput)
  .set('process',     'gapfill')
  .set('step',        'S03-3');

print('Gap-filled classification', imageFilledtnt0);

// Set export metadata on metadata image
var imageNameMeta = imageName + '-metadata';

imageFilledYear = imageFilledYear
  .set('code_region', param.regionCode)
  .set('country',     param.country)
  .set('version',     param.versionOutput)
  .set('process',     'gapfill metadata')
  .set('step',        'S03-3');

print('Gap-fill metadata (source year)', imageFilledYear);

// ==============================================================================
// 5. EXPORT
// ==============================================================================

// Main gap-filled classification
Export.image.toAsset({
  image:            imageFilledtnt0,
  description:      imageName,
  assetId:          assets.outputPath + imageName,
  pyramidingPolicy: { '.default': 'mode' },
  region:           region.geometry().bounds(),
  scale:            30,
  maxPixels:        1e13
});

// Source-year metadata image
Export.image.toAsset({
  image:            imageFilledYear,
  description:      imageNameMeta,
  assetId:          assets.outputPath + imageNameMeta,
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
  max:     palette.length-1,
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
  image,
  visClass,
  'Classification original (stripped) v' + param.versionInput + '-' + param.previewYear,
  false
);

Map.addLayer(
  imageFilledtnt0,
  visClass,
  'Classification gap fill v' + param.versionOutput + '-' + param.previewYear
);

Map.addLayer(
  imageFilledYear,
  {
    bands:   ['classification_' + param.previewYear],
    min:     1985,
    max:     2025,
    palette: ['ffffe5', 'fff7bc', 'fee391', 'fec44f', 'fe9929', 'ec7014', 'cc4c02', '993404', '662506'],
    format:  'png'
  },
  'Gap-fill metadata (source year) ' + param.previewYear,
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
 * Applies a bidirectional temporal gap fill to a multi-band image.
 * Forward pass: t0 → tn (each masked pixel takes the value of the previous band).
 * Backward pass: tn → t0 (remaining masked pixels take the next band's value).
 * @param  {ee.Image} image  Multi-band image with bands ordered chronologically.
 * @return {ee.Image}        Gap-filled image with the same band order.
 */
function applyGapFill(image) {

  // Forward fill: t0 → tn
  var imageFilledt0tn = bandNames.slice(1)
    .iterate(
      function (bandName, previousImage) {
        var currentImage = image.select(ee.String(bandName));
        previousImage    = ee.Image(previousImage);
        currentImage     = currentImage.unmask(previousImage.select([0]));
        return currentImage.addBands(previousImage);
      },
      ee.Image(image.select([bandNames.get(0)]))
    );

  imageFilledt0tn = ee.Image(imageFilledt0tn);

  // Backward fill: tn → t0
  var bandNamesReversed = bandNames.reverse();

  var imageFilledtnt0 = bandNamesReversed.slice(1)
    .iterate(
      function (bandName, previousImage) {
        var currentImage = imageFilledt0tn.select(ee.String(bandName));
        previousImage    = ee.Image(previousImage);
        currentImage     = currentImage.unmask(
          previousImage.select(previousImage.bandNames().length().subtract(1))
        );
        return previousImage.addBands(currentImage);
      },
      ee.Image(imageFilledt0tn.select([bandNamesReversed.get(0)]))
    );

  return ee.Image(imageFilledtnt0).select(bandNames);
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
