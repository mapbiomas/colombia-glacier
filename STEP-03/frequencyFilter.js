/**
 * ==============================================================================
 * MAPBIOMAS COLOMBIA - COLLECTION 3 - CROSS-CUTTING: GLACIER
 * STEP 03: FREQUENCY FILTER
 * ==============================================================================
 * @version       1.0
 * @update        March 2026
 * @attribution   MapBiomas Colombia (Fundacion Gaia Amazonas)
 * @description   Applies a frequency-based hard filter to the glacier time
 *                series. Pixels classified as glacier (34) in more than
 *                glacierAreaPerc% of years are permanently assigned class 34.
 *                Pixels classified as non-glacier (25) in more than
 *                otherAreaPerc% of years are permanently assigned class 25.
 *                A continuity logic using first-year and last-year patterns
 *                is then applied to enforce temporal coherence at the edges
 *                of the series.
 * @inputs        - Classification ImageCollection:
 *                  'LULC/COLLECTION3/CROSS_CUTTING/GLACIER/clasificacion-ft'
 *                  (filtered by code_region and version)
 *                - Glacier region vector:
 *                  'PUBLIC_ASSETS/AUXILIARY_DATA/VECTORS/GLACIER/clasificacion-regiones-glacier-6'
 * @outputs       - Earth Engine Asset: filtered multi-band image saved to
 *                  'LULC/COLLECTION3/CROSS_CUTTING/GLACIER/clasificacion-ft/'
 * ==============================================================================
 */

// ==============================================================================
// 1. USER PARAMETERS
// ==============================================================================

var param = {
  regionCode:       1019,
  country:          'COLOMBIA',
  previewYear:      2023,
  glacierAreaPerc:  70,   // % of years pixel must be class 34 to be locked as glacier
  otherAreaPerc:    70,   // % of years pixel must be class 25 to be locked as non-glacier
  versionInput:     73,
  versionOutput:    74,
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
    2021, 2022, 2023/*, 2024,
    2025*/
  ],
  exportToDrive:  false,
  exportStats:    false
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


var palette = require('users/mapbiomas_caribe/public_repo_mbcolombia:mbcolombia-col3/modules/Palettes.js')
                .get('ColombiaCol3');

// ==============================================================================
// 3. INITIALIZATION & DATA LOADING
// ==============================================================================

var classId    = 34;
var nonGlacier = 25;
var t0         = 1985;
var t1         = 2025;

var exportName = 'GLACIAR-' + param.country + '-' + param.regionCode + '-' + param.versionOutput;

// Region vector and raster
var region = ee.FeatureCollection(assets.regions)
  .filter(ee.Filter.eq('id_regionC', param.regionCode));

var regionRaster = region
  .map(function(f) { return f.set('version', 1); })
  .reduceToImage(['version'], ee.Reducer.first());

// Load classification — filter by region and version, exclude gapfill metadata, mosaic
var class4 = ee.ImageCollection(assets.clasificacionFt)
  .filter(ee.Filter.eq('code_region', param.regionCode))
  .filter(ee.Filter.eq('version', param.versionInput))
  .filter(ee.Filter.neq('process', 'gapfill metadata'))
  .mosaic();

print('Input classification:', class4);

// Band names: classification_1985 .. classification_2025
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
  years.map(function(year) {
    return 'classification_' + String(year);
  })
);

class4 = class4.select(bandNames);

// ==============================================================================
// 4. PROCESSING
// ==============================================================================

// --- 4.1  Frequency filter ---
var Clasif_Filtro_Frec = filtrofreq(class4);

// --- 4.2  Continuity logic: first-year ---
var class_col2 = class4;

var FirstYear_Select = bandNames
  .iterate(
    function(bandName, previousImage) {
      var currentImage = class_col2.select(ee.String(bandName));
      previousImage = ee.Image(previousImage);
      currentImage = currentImage.eq(previousImage.select(0))
                                 .multiply(currentImage);
      return ee.Image(previousImage).addBands(currentImage);
    },
    ee.Image(class_col2.select([bandNames.get(0)]))
  );

FirstYear_Select = ee.Image(FirstYear_Select).select(bandNames);

var firstYear = ee.Image(
  ee.List.sequence(t0, t1)
    .iterate(FirstYearContinuityClass, FirstYear_Select.select(0))
).select(bandNames);

// --- 4.3  Continuity logic: last-year ---
var LastYear_Select = bandNames
  .iterate(
    function(bandName, previousImage) {
      var currentImage = class_col2.select(ee.String(bandName));
      previousImage = ee.Image(previousImage);
      currentImage = currentImage.eq(previousImage.select(0))
                                 .multiply(currentImage);
      return ee.Image(previousImage).addBands(currentImage);
    },
    ee.Image(class_col2.select([bandNames.get(38)]))
  );

LastYear_Select = ee.Image(LastYear_Select).select(bandNames);

var LastYear_Select_rev = LastYear_Select.select(bandNames.reverse());

var lastYear = ee.Image(
  ee.List.sequence(t0, t1)
    .iterate(LastYearContinuityClass, LastYear_Select_rev.select(0))
).select(bandNames);

// --- 4.4  Blend continuity into filtered result ---
var continuityFisrtLastYear = lastYear.selfMask();
Clasif_Filtro_Frec = Clasif_Filtro_Frec.blend(continuityFisrtLastYear);

// --- 4.5  Restore excluded years ---
var bandNamesExclude = ee.List(
  param.excludeYears.map(function(year) {
    return 'classification_' + String(year);
  })
);

if (param.excludeYears.length > 0) {
  var yearExlud = class4.select(bandNamesExclude);
  Clasif_Filtro_Frec = Clasif_Filtro_Frec.addBands(yearExlud, null, true);
  print('Years excluded from frequency filter:', param.excludeYears);
}

// --- 4.6  Set export metadata ---
Clasif_Filtro_Frec = Clasif_Filtro_Frec
  .set('code_region', param.regionCode)
  .set('country',     param.country)
  .set('version',     param.versionOutput)
  .set('process',     'frequency filter')
  .set('step',        'S03-4');

print('Output classification:', Clasif_Filtro_Frec);

// ==============================================================================
// 5. EXPORT
// ==============================================================================

Export.image.toAsset({
  image:            Clasif_Filtro_Frec.toInt8(),
  description:      exportName,
  assetId:          assets.outputPath + exportName,
  pyramidingPolicy: { '.default': 'mode' },
  region:           region.geometry().bounds(),
  scale:            30,
  maxPixels:        1e13
});

if (param.exportToDrive) {
  Export.image.toDrive({
    image:       Clasif_Filtro_Frec.toInt8(),
    description: exportName + '-DRIVE',
    folder:      'DRIVE-EXPORT',
    scale:       30,
    maxPixels:   1e13,
    region:      region.geometry().bounds()
  });
}

if (param.exportStats) {
  getAreas(Clasif_Filtro_Frec, region);
}

// ==============================================================================
// 6. VISUALIZATION
// ==============================================================================

Map.setOptions('SATELLITE');

var vis = {
  bands:   'classification_' + param.previewYear,
  min:     0,
  max:     34,
  palette: palette,
  format:  'png'
};

var mosaicPreview = getMosaic(region)
  .select(['swir1_median', 'nir_median', 'red_median'])
  .filter(ee.Filter.eq('year', param.previewYear));

Map.addLayer(
  mosaicPreview.mosaic().updateMask(regionRaster),
  { bands: ['swir1_median', 'nir_median', 'red_median'], gain: [0.08, 0.06, 0.08], gamma: 0.65 },
  'Mosaic ' + param.previewYear,
  false
);

Map.addLayer(class4, vis, 'Original ' + param.previewYear, false);
Map.addLayer(Clasif_Filtro_Frec, vis, 'FrequencyFilter ' + param.previewYear);

Map.addLayer(
  region.style({ color: 'ffffff', fillColor: 'ff000000' }),
  {},
  'Region'
);

Map.centerObject(region, 10);

// ==============================================================================
// FUNCTIONS
// ==============================================================================

/**
 * filtrofreq
 * Applies frequency-based hard filter dynamically.
 * @param {ee.Image} mapbiomas  Multi-band classification image.
 * @return {ee.Image} Filtered multi-band classification image.
 */
function filtrofreq(mapbiomas) {
  // 1. Get the total number of bands (years) dynamically
  var totalYears = mapbiomas.bandNames().length();

  // 2. Calculate the frequency (%) of each class
  // .eq() turns the target class to 1 and others to 0. 
  // .reduce(ee.Reducer.sum()) counts the total years it was that class.
  var glacierFreq = mapbiomas.eq(34).reduce(ee.Reducer.sum())
                             .divide(totalYears).multiply(100);
                             
  var otherFreq   = mapbiomas.eq(25).reduce(ee.Reducer.sum())
                             .divide(totalYears).multiply(100);

  // 3. Create the stable pixel map based on thresholds
  var vegMap = ee.Image(0)
    .where(glacierFreq.gt(param.glacierAreaPerc), 34)
    .where(otherFreq.gt(param.otherAreaPerc), 25);

  // Mask out anything that didn't meet the thresholds (remains 0)
  vegMap = vegMap.updateMask(vegMap.neq(0));

  // 4. Overwrite the original time series with the stable pixels
  var Clasif_Filtro_Frec = mapbiomas.where(vegMap, vegMap);

  return Clasif_Filtro_Frec;
}


/**
 * FirstYearContinuityClass
 * Iterator function used with ee.List.sequence(t0, t1).iterate().
 * Enforces continuity forward from the first year.
 * NOTE: closes over FirstYear_Select and t0 from the outer scope.
 * @param {ee.Number} year          Current year in sequence.
 * @param {ee.Image}  previousImage2  Accumulated image from previous iteration.
 * @return {ee.Image} Updated accumulated image with new band appended.
 */
function FirstYearContinuityClass(year, previousImage2) {
  var currentImage = FirstYear_Select.select(ee.Number(year).subtract(t0));
  previousImage2 = ee.Image(previousImage2);
  var num = ee.Number(year).subtract(t0);
  currentImage = currentImage.where(previousImage2.select(num).eq(0), 0);
  return ee.Image(previousImage2).addBands(currentImage);
}


/**
 * LastYearContinuityClass
 * Iterator function used with ee.List.sequence(t0, t1).iterate().
 * Enforces continuity backward from the last year.
 * NOTE: closes over LastYear_Select_rev and t0 from the outer scope.
 * @param {ee.Number} year          Current year in sequence.
 * @param {ee.Image}  previousImage2  Accumulated image from previous iteration.
 * @return {ee.Image} Updated accumulated image with new band appended.
 */
function LastYearContinuityClass(year, previousImage2) {
  var currentImage = LastYear_Select_rev.select(ee.Number(year).subtract(t0));
  previousImage2 = ee.Image(previousImage2);
  var num = ee.Number(year).subtract(t0);
  currentImage = currentImage.where(previousImage2.select(num).eq(0), 0);
  return ee.Image(previousImage2).addBands(currentImage);
}


/**
 * getMosaic
 * Loads and clips the multi-sensor mosaic collection to a region.
 * @param {ee.FeatureCollection} regionObj  Target region to clip mosaics to.
 * @return {ee.ImageCollection} Clipped mosaic collection.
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
    .map(function(img) {
      return img
        .clip(regionMosaicos.filter(ee.Filter.eq('id_region', img.get('region_code'))))
        .clip(regionObj);
    });
}


/**
 * getAreas
 * Computes per-year, per-class area statistics and exports to Drive as CSV.
 * Uses bandNames.evaluate() callback to iterate client-side over bands.
 * @param {ee.Image}             image   Multi-band classification image.
 * @param {ee.FeatureCollection} region  Region used for area reduction.
 */
function getAreas(image, region) {
  var pixelArea = ee.Image.pixelArea();

  var reducer = {
    reducer:   ee.Reducer.sum(),
    geometry:  region.geometry(),
    scale:     30,
    maxPixels: 1e13
  };

  var imageBandNames = image.bandNames();
  var classIds       = ee.List.sequence(0, 34);

  imageBandNames.evaluate(function(bands, error) {
    if (error) print(error.message);

    var yearsAreas = [];

    bands.forEach(function(band) {
      var year      = ee.String(band).split('_').get(1);
      var yearImage = image.select([band]);

      var covers = classIds.map(function(classId) {
        classId = ee.Number(classId).int8();
        var yearCoverImage = yearImage.eq(classId);
        var coverArea      = yearCoverImage.multiply(pixelArea).divide(1e6);
        return coverArea.reduceRegion(reducer).get(band);
      }).add(year);

      var keys = classIds.map(function(item) {
        item = ee.Number(item).int8();
        var stringItem = ee.String(item);
        stringItem = ee.Algorithms.If(
          item.lt(10),
          ee.String('ID0').cat(stringItem),
          ee.String('ID').cat(stringItem)
        );
        return ee.String(stringItem);
      }).add('year');

      var dict = ee.Dictionary.fromLists(keys, covers);
      yearsAreas.push(ee.Feature(null, dict));
    });

    yearsAreas = ee.FeatureCollection(yearsAreas);

    Export.table.toDrive({
      collection:  yearsAreas,
      description: 'ESTADISTICAS-DE-COBERTURA-' + exportName,
      fileFormat:  'CSV',
      folder:      'S03-FrequencyFilter-CLASSIFICATION'
    });
  });
}
