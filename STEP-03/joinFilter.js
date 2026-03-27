/**
 * ==============================================================================
 * MAPBIOMAS COLOMBIA - COLLECTION 3 - CROSS-CUTTING: GLACIER
 * STEP 03: JOIN FILTER (COLLECTION 2 + COLLECTION 3)
 * ==============================================================================
 * @version       1.0
 * @update        March 2026
 * @attribution   MapBiomas Colombia (Fundacion Gaia Amazonas)
 * @description   Joins the Collection 2 integration map (used as a stable
 *                glacier baseline for all years) with the per-year Collection 3
 *                RF classifications. For years listed in col3Years, the
 *                Collection 3 band replaces the Collection 2 value. Optional
 *                geometry polygons (remapGeometry) extend the Collection 3
 *                override to additional year ranges within specific areas.
 * @inputs        - RF classification ImageCollection (clasificacion/)
 *                - Collection 2 integration image (glacier baseline)
 *                - Glacier region vector (clasificacion-regiones-glacier-6)
 * @outputs       - Earth Engine Asset: joined multi-band classification image
 *                  saved to 'LULC/COLLECTION3/CROSS_CUTTING/GLACIER/clasificacion-ft/'
 * @geom_struct   REMAP GEOMETRIES (remapGeometry):
 *                Each item must be a FeatureCollection imported in the Code Editor.
 *                Each feature must contain:
 *                - 't0': Start year (inclusive) for the override range
 *                - 't1': End year (inclusive) for the override range
 * ==============================================================================
 */

// ==============================================================================
// 1. USER PARAMETERS
// ==============================================================================

var param = {
  regionCode:    1019,
  country:       'COLOMBIA',
  versionInput:  5,                  // RF classification version (clasificacion/)
  versionOutput: 11,                 // Output version (clasificacion-ft/)
  col3Years:     [2023, 2024, 2025], // Years to take from Collection 3 RF output
  previewYears:  [2022, 2023, 2024, 2025],
  remapGeometry: typeof incluir_34_2022_2024 !== 'undefined' ? [incluir_34_2022_2024] : []
};

// ==============================================================================
// 2. IMPORTS & ASSETS
// ==============================================================================

var palettes = require('users/mapbiomas_caribe/public_repo_mbcolombia:mbcolombia-col3/modules/Palettes.js');
var mapbiomasPalette = palettes.get('ColombiaCol3');

var basePath = 'projects/ee-mapbiomasdeveloper/assets/';

var assets = {
  regions:         basePath + 'PUBLIC_ASSETS/AUXILIARY_DATA/VECTORS/GLACIER/clasificacion-regiones-glacier-6',
  regionesMosaicos: basePath + 'PUBLIC_ASSETS/AUXILIARY_DATA/VECTORS/regiones-mosaicos-2024-buffer-250',
  integrationCol2: 'projects/mapbiomas-public/assets/colombia/collection2/mapbiomas_colombia_collection2_integration_v1',
  clasificacion:   basePath + 'LULC/COLLECTION3/CROSS_CUTTING/GLACIER/clasificacion',
  outputPath:      basePath + 'LULC/COLLECTION3/CROSS_CUTTING/GLACIER/clasificacion-ft/'
};

// ==============================================================================
// 3. INITIALIZATION & DATA LOADING
// ==============================================================================

var region = ee.FeatureCollection(assets.regions)
  .filter(ee.Filter.eq('id_regionC', param.regionCode));

var regionRaster = region
  .map(function(f) { return f.set('version', 1); })
  .reduceToImage(['version'], ee.Reducer.first());

var mosaics = getMosaic(region);

// Load Collection 2 integration — binarized to 34 (glacier) / 25 (non-glacier)
var col2Base = ee.Image(assets.integrationCol2)
  .where(ee.Image(assets.integrationCol2).eq(34), 34)
  .where(ee.Image(assets.integrationCol2).neq(34), 25)
  .updateMask(regionRaster);

print('Collection 2 base:', col2Base);

// Load Collection 3 RF classification and flatten to a single multi-band image.
// Per-year assets produce prefixed band names after toBands() (e.g. '0_classification_2022');
// the block below strips those prefixes to standard 'classification_YYYY' format.
var col3Collection = ee.ImageCollection(assets.clasificacion)
  .filter(ee.Filter.eq('code_region', param.regionCode))
  .filter(ee.Filter.eq('version', param.versionInput))
  .filter(ee.Filter.eq('step', 'S02'));

var col3BandNames = col3Collection.toBands().bandNames().getInfo().map(function(band) {
  return 'classification_' + band.split('_').slice(-1)[0];
});
var col3Img = col3Collection.toBands().rename(col3BandNames);

print('Collection 3 RF:', col3Img);

// ==============================================================================
// 4. PROCESSING
// ==============================================================================

// Overlay Collection 3 bands for col3Years onto the Collection 2 base
var col3YearBands = param.col3Years.map(function(year) {
  return 'classification_' + year;
});
var col3Selected = col3Img.select(col3YearBands);

var joined = col2Base.addBands(col3Selected, null, true).updateMask(regionRaster);

// Apply geometry-based overrides: within each polygon, replace col2 values
// with col3 values for the year range defined by t0 and t1 properties.
var allYears = ee.List.sequence(1985, 2025);

param.remapGeometry.forEach(function(fc) {
  var props      = fc.getInfo().features[0].properties;
  var t0         = props.t0;
  var t1         = props.t1;
  var yearBands  = filterYears(allYears, t0, t1).getInfo().map(function(y) {
    return 'classification_' + y;
  });

  yearBands.forEach(function(band) {
    var baseband  = joined.select(band);
    var extraband = col3Img.clip(fc).select(band);
    var updated   = baseband.where(extraband.eq(34), extraband);
    joined = joined.addBands(updated, null, true);
  });
});

print('Joined result:', joined);

// ==============================================================================
// 5. EXPORT
// ==============================================================================

var imageName = 'GLACIAR-' + param.country + '-' + param.regionCode + '-' + param.versionOutput;

joined = joined.toInt8().set({
  code_region: param.regionCode,
  country:     param.country,
  version:     param.versionOutput,
  process:     'join filter',
  step:        'S03-1'
});

Export.image.toAsset({
  image:            joined,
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

Map.setOptions('SATELLITE');

var vis = { min: 0, max: mapbiomasPalette.length - 1, palette: mapbiomasPalette, format: 'png' };

param.previewYears.forEach(function(year) {
  var bandName  = 'classification_' + year;
  var mosaicYear = mosaics.filter(ee.Filter.eq('year', year))
    .mosaic().clip(region);

  Map.addLayer(mosaicYear,
    { bands: ['swir1_median', 'nir_median', 'red_median'], gain: [0.08, 0.06, 0.2] },
    'Mosaic ' + year, false);

  if (year < 2024) {
    Map.addLayer(col2Base, ee.Dictionary(vis).set('bands', [bandName]).getInfo(),
      'Col2 base ' + year, false);
  }

  Map.addLayer(joined, ee.Dictionary(vis).set('bands', [bandName]).getInfo(),
    'Joined Col3 ' + year, false);
});

Map.addLayer(region.style({ fillColor: 'ff000000', color: 'ffffff' }), {}, 'Region');

// ==============================================================================
// FUNCTIONS
// ==============================================================================

/**
 * Filters an ee.List of year integers to those between startYear and endYear
 * (inclusive).
 */
function filterYears(years, startYear, endYear) {
  return years.filter(ee.Filter.and(
    ee.Filter.gte('item', startYear),
    ee.Filter.lte('item', endYear)
  ));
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
