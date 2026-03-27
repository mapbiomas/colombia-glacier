/**
 * ==============================================================================
 * MAPBIOMAS COLOMBIA - COLLECTION 3 - CROSS-CUTTING: GLACIER
 * STEP 03: TEMPORAL FILTER
 * ==============================================================================
 * @version       1.0
 * @update        March 2026
 * @attribution   MapBiomas Colombia (Fundacion Gaia Amazonas)
 * @description   Temporal filter using a sliding-window approach to remove
 *                isolated class changes. Three window sizes (3, 4, 5 years)
 *                are applied sequentially to both glacier (34) and non-glacier
 *                (25) classes. First-year and last-year edge filters are also
 *                applied. The filter order follows: mask3first (first-year
 *                edges), mask3last (last-year edges), then window3/4/5years
 *                (interior), and a final pass of window3years.
 * @inputs        - Classification ImageCollection:
 *                  'LULC/COLLECTION3/CROSS_CUTTING/GLACIER/clasificacion-ft'
 *                  (filtered by code_region and version, mosaic)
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
  regionCode:    1019,
  country:       'COLOMBIA',
  previewYears:  [2023, 2024, 2025],
  versionInput:  71,
  versionOutput: 72,
  exportToDrive: false,
  exportStats:   false,
  exclusion: {
    classes: [],
    years: [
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
    ]
  },
  firstClasses:  [34],       // Classes for first-year edge filter  (ordem_exec_first)
  lastClasses:   [25],       // Classes for last-year edge filter   (ordem_exec_last)
  middleClasses: [25, 34, 25] // Classes for interior window filters (ordem_exec_middle)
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

var exportName = 'GLACIAR-' + param.country + '-' + param.regionCode + '-' + param.versionOutput;

// Region vector and raster
var region = ee.FeatureCollection(assets.regions)
  .filter(ee.Filter.eq('id_regionC', param.regionCode));

var regionRaster = region
  .map(function(f) { return f.set('version', 1); })
  .reduceToImage(['version'], ee.Reducer.first());

var mosaic = getMosaic(region)
  .select(['swir1_median', 'nir_median', 'red_median']);

// Load classification — filter by region and version, exclude gapfill metadata, mosaic
var Clasificacion_TD = ee.ImageCollection(assets.clasificacionFt)
  .filter(ee.Filter.eq('code_region', param.regionCode))
  .filter(ee.Filter.eq('version', param.versionInput))
  .filter(ee.Filter.neq('process', 'gapfill metadata'))
  .mosaic();

print('Input classification:', Clasificacion_TD);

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

var bandNamesExclude = ee.List(
  param.exclusion.years.map(function(year) {
    return 'classification_' + String(year);
  })
);

// ==============================================================================
// 4. PROCESSING
// ==============================================================================

// --- 4.1  Fill missing bands using occurrence histogram ---
var bandsOccurrence = ee.Dictionary(
  bandNames.cat(Clasificacion_TD.bandNames()).reduce(ee.Reducer.frequencyHistogram())
);

print('Bands occurrence:', bandsOccurrence);

var bandsDictionary = bandsOccurrence.map(function(key, value) {
  return ee.Image(
    ee.Algorithms.If(
      ee.Number(value).eq(2),
      Clasificacion_TD.select([key]).byte(),
      ee.Image().rename([key]).byte().updateMask(Clasificacion_TD.select(0))
    )
  );
});

var imageAllBands = ee.Image(
  bandNames.iterate(
    function(band, image) {
      return ee.Image(image).addBands(bandsDictionary.get(ee.String(band)));
    },
    ee.Image().select()
  )
);

Clasificacion_TD = imageAllBands;

// --- 4.2  Convert masked pixels to value 27 within region mask ---
var classif = ee.Image();

bandNames.getInfo().forEach(function(bandName) {
  var imgBand = Clasificacion_TD.select(bandName);
  var band0   = ee.Image(27).updateMask(regionRaster);
  band0       = band0.where(imgBand.gte(0), imgBand);
  classif     = classif.addBands(band0.rename(bandName));
});

Clasificacion_TD = classif.select(bandNames);

// --- 4.3  Apply temporal filters in sequence ---
var filtered = Clasificacion_TD;

// First-year edge filter
param.firstClasses.forEach(function(id_class) {
  filtered = mask3first(id_class, filtered);
});

// Last-year edge filter
param.lastClasses.forEach(function(id_class) {
  filtered = mask3last(id_class, filtered);
});

// Interior window filters: window3years (first pass)
param.middleClasses.forEach(function(id_class) {
  filtered = window3years(filtered, id_class);
});

// Interior window filters: window4years + window5years
param.middleClasses.forEach(function(id_class) {
  filtered = window4years(filtered, id_class);
  filtered = window5years(filtered, id_class);
});

// Interior window filters: window3years (second pass)
param.middleClasses.forEach(function(id_class) {
  filtered = window3years(filtered, id_class);
});

// --- 4.4  Select full band set ---
var classif_FT = filtered.select(bandNames);

// --- 4.5  Class exclusion ---
if (param.exclusion.classes.length > 0) {
  var clasifi = ee.List([]);

  param.exclusion.classes.forEach(function(clase) {
    var clasif_code = Clasificacion_TD.eq(clase).selfMask();
    clasifi = clasifi.add(Clasificacion_TD.updateMask(clasif_code).selfMask());
  });

  clasifi    = ee.ImageCollection(clasifi).max();
  Map.addLayer(clasifi, {}, 'Excluded classes');
  classif_FT = classif_FT.blend(clasifi);
  print('Classes excluded from temporal filter:', param.exclusion.classes);
}

// --- 4.6  Year exclusion ---
if (param.exclusion.years.length > 0) {
  var yearExlud = Clasificacion_TD.select(bandNamesExclude);
  classif_FT    = classif_FT.addBands(yearExlud, null, true);
  print('Years excluded from temporal filter:', param.exclusion.years);
}

// --- 4.7  Final masked output within region ---
filtered = classif_FT.select(bandNames).updateMask(regionRaster);

// --- 4.8  Set export metadata ---
filtered = filtered
  .set('code_region', param.regionCode)
  .set('country',     param.country)
  .set('version',     param.versionOutput)
  .set('process',     'temporal filter')
  .set('step',        'S03-7');

print('Output classification:', filtered);

// ==============================================================================
// 5. EXPORT
// ==============================================================================

Export.image.toAsset({
  image:            filtered.toInt8(),
  description:      exportName,
  assetId:          assets.outputPath + exportName,
  pyramidingPolicy: { '.default': 'mode' },
  region:           region.geometry().bounds(),
  scale:            30,
  maxPixels:        1e13
});

if (param.exportToDrive) {
  Export.image.toDrive({
    image:       filtered.toInt8(),
    description: exportName + '-DRIVE',
    folder:      'DRIVE-EXPORT',
    scale:       30,
    maxPixels:   1e13,
    region:      region.geometry().bounds()
  });
}

if (param.exportStats) {
  getAreas(filtered, region);
}

// ==============================================================================
// 6. VISUALIZATION
// ==============================================================================

Map.setOptions('SATELLITE');

for (var y = 0; y < param.previewYears.length; y++) {
  var previewYear = param.previewYears[y];

  var vis = {
    bands:   'classification_' + previewYear,
    min:     0,
    max:     34,
    palette: palette
  };

  Map.addLayer(
    mosaic.filter(ee.Filter.eq('year', previewYear)).mosaic().updateMask(regionRaster),
    { bands: ['swir1_median', 'nir_median', 'red_median'], gain: [0.08, 0.06, 0.08], gamma: 0.65 },
    'Mosaic ' + previewYear,
    false
  );

  Map.addLayer(Clasificacion_TD, vis, 'Original ' + previewYear, false);
  Map.addLayer(filtered,         vis, 'Filtered '  + previewYear);
}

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
 * mask3
 * Returns a single-band image for a given year where isolated single-year
 * deviations (window of 3) are replaced by the surrounding class value.
 * @param {number}   valor   Target class value.
 * @param {string}   ano     Year string (e.g. '2000').
 * @param {ee.Image} imagem  Multi-band classification image.
 * @return {ee.Image} Single-band corrected image for the given year.
 */
function mask3(valor, ano, imagem) {
  var mask = imagem.select('classification_' + (parseInt(ano) - 1)).eq(valor)
    .and(imagem.select('classification_' + ano).neq(valor))
    .and(imagem.select('classification_' + (parseInt(ano) + 1)).eq(valor));
  var muda_img = imagem.select('classification_' + ano).mask(mask.eq(1)).where(mask.eq(1), valor);
  var img_out  = imagem.select('classification_' + ano).blend(muda_img);
  return img_out;
}


/**
 * mask4
 * Returns corrected bands for year and year+1 where a 2-year gap
 * (window of 4) in the target class is closed.
 * @param {number}   valor   Target class value.
 * @param {string}   ano     Starting year string.
 * @param {ee.Image} imagem  Multi-band classification image.
 * @return {ee.Image} Single-band image blended with corrected years.
 */
function mask4(valor, ano, imagem) {
  var mask = imagem.select('classification_' + (parseInt(ano) - 1)).eq(valor)
    .and(imagem.select('classification_' + ano).neq(valor))
    .and(imagem.select('classification_' + (parseInt(ano) + 1)).neq(valor))
    .and(imagem.select('classification_' + (parseInt(ano) + 2)).eq(valor));
  var muda_img  = imagem.select('classification_' + ano).mask(mask.eq(1)).where(mask.eq(1), valor);
  var muda_img1 = imagem.select('classification_' + (parseInt(ano) + 1)).mask(mask.eq(1)).where(mask.eq(1), valor);
  var img_out   = imagem.select('classification_' + ano).blend(muda_img).blend(muda_img1);
  return img_out;
}


/**
 * mask5
 * Returns corrected bands for year, year+1 and year+2 where a 3-year gap
 * (window of 5) in the target class is closed.
 * @param {number}   valor   Target class value.
 * @param {string}   ano     Starting year string.
 * @param {ee.Image} imagem  Multi-band classification image.
 * @return {ee.Image} Single-band image blended with corrected years.
 */
function mask5(valor, ano, imagem) {
  var mask = imagem.select('classification_' + (parseInt(ano) - 1)).eq(valor)
    .and(imagem.select('classification_' + ano).neq(valor))
    .and(imagem.select('classification_' + (parseInt(ano) + 1)).neq(valor))
    .and(imagem.select('classification_' + (parseInt(ano) + 2)).neq(valor))
    .and(imagem.select('classification_' + (parseInt(ano) + 3)).eq(valor));
  var muda_img  = imagem.select('classification_' + ano).mask(mask.eq(1)).where(mask.eq(1), valor);
  var muda_img1 = imagem.select('classification_' + (parseInt(ano) + 1)).mask(mask.eq(1)).where(mask.eq(1), valor);
  var muda_img2 = imagem.select('classification_' + (parseInt(ano) + 2)).mask(mask.eq(1)).where(mask.eq(1), valor);
  var img_out   = imagem.select('classification_' + ano).blend(muda_img).blend(muda_img1).blend(muda_img2);
  return img_out;
}


/**
 * window3years
 * Applies mask3 across the interior of the time series (1986-2024)
 * and assembles all bands into a new multi-band image.
 * @param {ee.Image} imagem  Multi-band classification image.
 * @param {number}   valor   Target class value.
 * @return {ee.Image} Full multi-band image with 3-year window applied.
 */
function window3years(imagem, valor) {
  var anos3 = [
    '1986','1987','1988','1989','1990','1991','1992','1993','1994','1995','1996','1997','1998','1999','2000',
    '2001','2002','2003','2004','2005','2006','2007','2008','2009','2010','2011','2012','2013','2014','2015',
    '2016','2017','2018','2019','2020','2021','2022','2023','2024'
  ];
  var img_out = imagem.select('classification_1985');
  for (var i = 0; i < anos3.length; i++) {
    img_out = img_out.addBands(mask3(valor, anos3[i], imagem));
  }
  img_out = img_out.addBands(imagem.select('classification_2025'));
  return img_out;
}


/**
 * window4years
 * Applies mask4 across the interior of the time series (1986-2023)
 * and assembles all bands into a new multi-band image.
 * @param {ee.Image} imagem  Multi-band classification image.
 * @param {number}   valor   Target class value.
 * @return {ee.Image} Full multi-band image with 4-year window applied.
 */
function window4years(imagem, valor) {
  var anos4 = [
    '1986','1987','1988','1989','1990','1991','1992','1993','1994','1995','1996','1997','1998','1999','2000',
    '2001','2002','2003','2004','2005','2006','2007','2008','2009','2010','2011','2012','2013','2014','2015',
    '2016','2017','2018','2019','2020','2021','2022','2023'
  ];
  var img_out = imagem.select('classification_1985');
  for (var i = 0; i < anos4.length; i++) {
    img_out = img_out.addBands(mask4(valor, anos4[i], imagem));
  }
  img_out = img_out.addBands(imagem.select('classification_2024'));
  img_out = img_out.addBands(imagem.select('classification_2025'));
  return img_out;
}


/**
 * window5years
 * Applies mask5 across the interior of the time series (1986-2022)
 * and assembles all bands into a new multi-band image.
 * @param {ee.Image} imagem  Multi-band classification image.
 * @param {number}   valor   Target class value.
 * @return {ee.Image} Full multi-band image with 5-year window applied.
 */
function window5years(imagem, valor) {
  var anos5 = [
    '1986','1987','1988','1989','1990','1991','1992','1993','1994','1995','1996','1997','1998','1999','2000',
    '2001','2002','2003','2004','2005','2006','2007','2008','2009','2010','2011','2012','2013','2014','2015',
    '2016','2017','2018','2019','2020','2021','2022'
  ];
  var img_out = imagem.select('classification_1985');
  for (var i = 0; i < anos5.length; i++) {
    img_out = img_out.addBands(mask5(valor, anos5[i], imagem));
  }
  img_out = img_out.addBands(imagem.select('classification_2023'));
  img_out = img_out.addBands(imagem.select('classification_2024'));
  img_out = img_out.addBands(imagem.select('classification_2025'));
  return img_out;
}


/**
 * mask3first
 * First-year edge filter: if 1985 is not the target class but 1986 and
 * 1987 are, assign 1985 to the target class. All other bands are passed
 * through unchanged.
 * @param {number}   valor   Target class value.
 * @param {ee.Image} imagem  Multi-band classification image.
 * @return {ee.Image} Full multi-band image with first-year edge corrected.
 */
function mask3first(valor, imagem) {
  var mask = imagem.select('classification_1985').neq(valor)
    .and(imagem.select('classification_1986').eq(valor))
    .and(imagem.select('classification_1987').eq(valor));
  var muda_img = imagem.select('classification_1985').mask(mask.eq(1)).where(mask.eq(1), valor);
  var img_out  = imagem.select('classification_1985').blend(muda_img);
  img_out = img_out.addBands([
    imagem.select('classification_1986'),
    imagem.select('classification_1987'),
    imagem.select('classification_1988'),
    imagem.select('classification_1989'),
    imagem.select('classification_1990'),
    imagem.select('classification_1991'),
    imagem.select('classification_1992'),
    imagem.select('classification_1993'),
    imagem.select('classification_1994'),
    imagem.select('classification_1995'),
    imagem.select('classification_1996'),
    imagem.select('classification_1997'),
    imagem.select('classification_1998'),
    imagem.select('classification_1999'),
    imagem.select('classification_2000'),
    imagem.select('classification_2001'),
    imagem.select('classification_2002'),
    imagem.select('classification_2003'),
    imagem.select('classification_2004'),
    imagem.select('classification_2005'),
    imagem.select('classification_2006'),
    imagem.select('classification_2007'),
    imagem.select('classification_2008'),
    imagem.select('classification_2009'),
    imagem.select('classification_2010'),
    imagem.select('classification_2011'),
    imagem.select('classification_2012'),
    imagem.select('classification_2013'),
    imagem.select('classification_2014'),
    imagem.select('classification_2015'),
    imagem.select('classification_2016'),
    imagem.select('classification_2017'),
    imagem.select('classification_2018'),
    imagem.select('classification_2019'),
    imagem.select('classification_2020'),
    imagem.select('classification_2021'),
    imagem.select('classification_2022'),
    imagem.select('classification_2023'),
    imagem.select('classification_2024'),
    imagem.select('classification_2025')
  ]);
  return img_out;
}


/**
 * mask3last
 * Last-year edge filter: if 2025 is not the target class but 2023 and
 * 2024 are, assign 2025 to the target class. All other bands are passed
 * through unchanged.
 * @param {number}   valor   Target class value.
 * @param {ee.Image} imagem  Multi-band classification image.
 * @return {ee.Image} Full multi-band image with last-year edge corrected.
 */
function mask3last(valor, imagem) {
  var mask = imagem.select('classification_2023').eq(valor)
    .and(imagem.select('classification_2024').eq(valor))
    .and(imagem.select('classification_2025').neq(valor));
  var muda_img = imagem.select('classification_2025').mask(mask.eq(1)).where(mask.eq(1), valor);
  var img_out  = imagem.select('classification_1985');
  img_out = img_out.addBands([
    imagem.select('classification_1986'),
    imagem.select('classification_1987'),
    imagem.select('classification_1988'),
    imagem.select('classification_1989'),
    imagem.select('classification_1990'),
    imagem.select('classification_1991'),
    imagem.select('classification_1992'),
    imagem.select('classification_1993'),
    imagem.select('classification_1994'),
    imagem.select('classification_1995'),
    imagem.select('classification_1996'),
    imagem.select('classification_1997'),
    imagem.select('classification_1998'),
    imagem.select('classification_1999'),
    imagem.select('classification_2000'),
    imagem.select('classification_2001'),
    imagem.select('classification_2002'),
    imagem.select('classification_2003'),
    imagem.select('classification_2004'),
    imagem.select('classification_2005'),
    imagem.select('classification_2006'),
    imagem.select('classification_2007'),
    imagem.select('classification_2008'),
    imagem.select('classification_2009'),
    imagem.select('classification_2010'),
    imagem.select('classification_2011'),
    imagem.select('classification_2012'),
    imagem.select('classification_2013'),
    imagem.select('classification_2014'),
    imagem.select('classification_2015'),
    imagem.select('classification_2016'),
    imagem.select('classification_2017'),
    imagem.select('classification_2018'),
    imagem.select('classification_2019'),
    imagem.select('classification_2020'),
    imagem.select('classification_2021'),
    imagem.select('classification_2022'),
    imagem.select('classification_2023'),
    imagem.select('classification_2024')
  ]);
  img_out = img_out.addBands(imagem.select('classification_2025').blend(muda_img));
  return img_out;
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
      folder:      'S03-TemporalFilter-CLASSIFICATION'
    });
  });
}
