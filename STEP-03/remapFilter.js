/**
 * ==============================================================================
 * MAPBIOMAS COLOMBIA - COLLECTION 3 - CROSS-CUTTING: GLACIER
 * STEP 03: REMAP FILTER
 * ==============================================================================
 * @version       1.0
 * @update        March 2026
 * @attribution   MapBiomas Colombia (Fundacion Gaia Amazonas)
 * @description   Adjusted frequency filter (low majorityPercent threshold)
 *                followed by optional polygon-based class remapping and an
 *                optional spatial area restriction. This is the final
 *                correction pass before integration. The script loads a
 *                single named image asset (not an ImageCollection), rebuilds
 *                the band structure, applies the frequency filter, then
 *                applies polygon remaps and spatial area restrictions where
 *                declared.
 * @inputs        - Single classification image asset:
 *                  'LULC/COLLECTION3/CROSS_CUTTING/GLACIER/clasificacion-ft/
 *                   GLACIAR-<country>-<regionCode>-<versionInput>'
 *                - Glacier region vector:
 *                  'PUBLIC_ASSETS/AUXILIARY_DATA/VECTORS/GLACIER/clasificacion-regiones-glacier-6'
 *                - Optional geometry imports: r2024_2025, remap_to_34, apply_area
 * @outputs       - Earth Engine Asset: filtered multi-band image saved to
 *                  'LULC/COLLECTION3/CROSS_CUTTING/GLACIER/clasificacion-ft/'
 * ==============================================================================
 */

// ==============================================================================
// 1. USER PARAMETERS
// ==============================================================================

var param = {
  regionCode:      1018,
  country:         'COLOMBIA',
  previewYear:     2024,
  majorityPercent: 1,
  versionInput:    55,
  versionOutput:   56,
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
  // Polygon geometry imports declared in the Code Editor header.
  // Each geometry must have 'from' and 'to' string properties for remap.
  remaps: (typeof r2024_2025 !== 'undefined' ? [r2024_2025] : [])
            .concat(typeof remap_to_34 !== 'undefined' ? [remap_to_34] : []),
  applyArea: typeof apply_area !== 'undefined' ? apply_area : null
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

// Load classification as a single named image (not ImageCollection)
var inputFileName  = 'GLACIAR-' + param.country + '-' + param.regionCode + '-' + param.versionInput;
var classification = ee.Image(assets.clasificacionFt + '/' + inputFileName);

print('Input classification:', classification);

// Band names: classification_1985 .. classification_2025
var years = [
  1985, 1986, 1987, 1988, 1989,
  1990, 1991, 1992,
  1993, 1994, 1995,
  1996, 1997, 1998, 1999,
  2000, 2001, 2002, 2003, 2004,
  2005, 2006, 2007, 2008, 2009,
  2010, 2011, 2012, 2013, 2014,
  2015, 2016, 2017, 2018, 2019,
  2020, 2021, 2022, 2023, 2024,
  2025
];

var bandNames = ee.List(
  years.map(function(year) {
    return 'classification_' + String(year);
  })
);

// Load mosaics (used in visualization and band reconstruction)
var mosaics = getMosaic(region)
  .select(['swir1_median', 'nir_median', 'red_median']);

// ==============================================================================
// 4. PROCESSING
// ==============================================================================

// --- 4.1  Reconstruct band structure (client-side loop) ---
var bandnameReg = classification.bandNames();
var bands       = bandnameReg.getInfo();
var classif     = ee.Image(0);

if (bands[0] === 'constant') bands = bands.slice(1);

bands.forEach(function(bandName) {
  var year = parseInt(bandName.split('_')[1], 10);

  var nodata    = ee.Image(27);
  var mosaicBand = mosaics
    .filter(ee.Filter.eq('year', year))
    .select('swir1_median')
    .mosaic()
    .updateMask(regionRaster);

  // inputVersion === 1 branch not used in current workflow; nodata stays 27
  var newImage = ee.Image(0)
    .updateMask(regionRaster)
    .where(nodata.eq(27), 27)
    .where(classification.select(bandName).eq(classId), classId);

  var band0 = newImage.updateMask(newImage.unmask().neq(0));
  classif   = classif.addBands(band0.rename(bandName));
});

var image = classif.select(bandnameReg);

// --- 4.2  Fill missing bands using occurrence histogram ---
var bandsOccurrence = ee.Dictionary(
  bandNames.cat(image.bandNames()).reduce(ee.Reducer.frequencyHistogram())
);

var bandsDictionary = bandsOccurrence.map(function(key, value) {
  return ee.Image(
    ee.Algorithms.If(
      ee.Number(value).eq(2),
      image.select([key]).byte(),
      ee.Image().rename([key]).byte().updateMask(image.select(0))
    )
  );
});

var imageAllBands = ee.Image(
  bandNames.iterate(
    function(band, img) {
      return ee.Image(img).addBands(bandsDictionary.get(ee.String(band)));
    },
    ee.Image().select()
  )
);

// --- 4.3  Apply frequency filter ---
// inputVersion is never 1 in current workflow
var filtered = frequencyFilter(classification);
var original = classification;

filtered = imageAllBands
  .select(bandNames)
  .where(imageAllBands.gte(1), filtered);

// --- 4.4  Apply spatial area restriction ---
var applyArea = param.applyArea;
if (applyArea) {
  if (apply_area.size().getInfo() > 0) {
    var geomR      = ee.Image().paint(apply_area, 1);
    var filtergeom = filtered.mask(geomR).selfMask();
    filtered       = original.where(filtergeom.and(filtered.eq(34)), 27);
    filtered       = filtered.where(filtergeom, filtergeom);
  }
}

// --- 4.5  Apply polygon remapping ---
var remap = param.remaps;
if (remap && remap.length > 0) {
  var remapBands = filtered.bandNames();
  var remapped = remapBands.map(function(band) {
    var selected = filtered.select([band]);
    return remapWithPolygons(selected, remap).rename([band]);
  });
  filtered = ee.ImageCollection(remapped).toBands().rename(remapBands);
}

// --- 4.6  Restore excluded years ---
var bandNamesExclude = ee.List(
  param.excludeYears.map(function(year) {
    return 'classification_' + String(year);
  })
);

if (param.excludeYears.length > 0) {
  var yearExlud = original.select(bandNamesExclude);
  filtered      = filtered.addBands(yearExlud, null, true);
  print('Years excluded from remap filter:', param.excludeYears);
}

// --- 4.7  Set export metadata ---
filtered = filtered
  .select(bandNames)
  .set('code_region', param.regionCode)
  .set('country',     param.country)
  .set('version',     param.versionOutput)
  .set('process',     'remap filter')
  .set('step',        'S03-6');

print('Input:  ' + inputFileName,                     classification);
print('Output: ' + exportName, filtered);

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

// ==============================================================================
// 6. VISUALIZATION
// ==============================================================================

Map.setOptions('SATELLITE');

var vis = {
  bands:   'classification_' + param.previewYear,
  min:     0,
  max:     75,
  palette: palette,
  format:  'png'
};

var mosaicPreview = mosaics
  .filter(ee.Filter.eq('year', param.previewYear));

Map.addLayer(
  mosaicPreview.mosaic().updateMask(regionRaster),
  { bands: ['swir1_median', 'nir_median', 'red_median'], gain: [0.08, 0.06, 0.08], gamma: 0.65 },
  'Mosaic ' + param.previewYear,
  false
);

Map.addLayer(
  original.unmask(27).updateMask(regionRaster),
  vis,
  'Original ' + param.previewYear,
  false
);

Map.addLayer(
  filtered,
  vis,
  'RemapFilter ' + param.previewYear
);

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
 * frequencyFilter
 * Adjusted frequency filter: any pixel that holds classId in more than
 * majorityPercent% of the non-excluded years is reassigned to classId.
 * @param {ee.Image} inputImage  Multi-band classification image.
 * @return {ee.Image} Filtered multi-band classification image.
 */
function frequencyFilter(inputImage) {
  var excludeYears    = param.excludeYears;
  var majorityPercent = param.majorityPercent;
  var filterBands     = inputImage.bandNames();
  var mainImage       = inputImage;

  if (excludeYears && excludeYears.length > 0) {
    var excludedBands = excludeYears.map(function(yr) {
      return 'classification_' + yr;
    });
    filterBands = filterBands.removeAll(excludedBands);
    inputImage  = inputImage.select(filterBands);
    print('Excluded years:', excludeYears.join(', '));
  }

  var usedBands = filterBands.size().getInfo();

  var frequency = inputImage.eq(classId)
    .reduce('sum')
    .divide(filterBands.size())
    .multiply(100);

  var wetlandMap = ee.Image(0).where(frequency.gt(majorityPercent), classId);
  wetlandMap     = wetlandMap.updateMask(wetlandMap.neq(0));

  var filteredOut = inputImage.where(wetlandMap, wetlandMap);

  if (excludeYears && excludeYears.length > 0) {
    filteredOut = filteredOut
      .addBands(mainImage.select(excludedBands))
      .select(mainImage.bandNames());
  }

  Map.addLayer(
    frequency,
    { min: 0, max: 100, palette: 'dadada,ff6f2b,97cbff,3590ff,230aff' },
    'Frequency of Glacier (' + usedBands + ' bands)',
    false
  );

  return filteredOut;
}


/**
 * remapWithPolygons
 * Applies feature-collection-based class remapping to an image.
 * Each feature in a polygon collection must have 'from' and 'to'
 * string properties (comma-separated class IDs).
 * @param {ee.Image} image     Single-band classification image.
 * @param {Array}    polygons  Array of ee.FeatureCollection objects.
 * @return {ee.Image} Remapped image renamed 'classification'.
 */
function remapWithPolygons(image, polygons) {
  if (polygons.length > 0) {
    polygons.forEach(function(polygon) {
      var excluded = polygon.map(function(layer) {
        var area = image.clip(layer);

        var from = ee.String(layer.get('from'))
          .split(',')
          .map(function(item) { return ee.Number.parse(item); });

        var to = ee.String(layer.get('to'))
          .split(',')
          .map(function(item) { return ee.Number.parse(item); });

        return area.remap(from, to)
          .clipToBoundsAndScale({ geometry: layer.geometry(), scale: 30 });
      });

      excluded = ee.ImageCollection(excluded).mosaic();
      image    = excluded.unmask(image).rename('classification');
      image    = image.mask(image.neq(0));
    });
  }

  return image;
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


var Titulo = ui.Label(
  'Glacier - ID 34 - Adjusted Frequency + Remap Filter - Region ' + param.regionCode,
  {
    stretch:    'horizontal',
    textAlign:  'center',
    fontWeight: 'bold',
    fontSize:   '10px'
  }
);
Map.add(Titulo);
