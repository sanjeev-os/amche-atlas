/**
 * MapboxAPI - Abstracts Mapbox GL JS operations for layer management
 * Handles rendering, updating, and removing different layer types on a Mapbox map
 */
import { installHatchPatterns } from './hatch-patterns.js';
import { vectorRegistryFor, registerCOGProvider, registerPMTilesProvider } from './mapbox-api/providers.js';
import { installMethods } from './mapbox-api/install.js';
import { indexMethods } from './layer-types/index.js';
import { styleMethods } from './layer-types/style.js';
import { vectorMethods } from './layer-types/vector.js';
import { vectorLayersMethods } from './layer-types/vector-layers.js';
import { tmsMethods } from './layer-types/tms.js';
import { cogMethods } from './layer-types/cog.js';
import { wmtsMethods } from './layer-types/wmts.js';
import { wmsMethods } from './layer-types/wms.js';
import { geojsonMethods } from './layer-types/geojson.js';
import { geojsonSegregatedMethods } from './layer-types/geojson-segregated.js';
import { geojsonLayersMethods } from './layer-types/geojson-layers.js';
import { geojsonStateMethods } from './layer-types/geojson-state.js';
import { arcgisMethods } from './layer-types/arcgis.js';
import { jsMethods } from './layer-types/js.js';
import { routesMethods } from './layer-types/routes.js';
import { overpassMethods } from './layer-types/overpass.js';
import { csvMethods } from './layer-types/csv.js';
import { sheetMethods } from './layer-types/sheet.js';
import { imgMethods } from './layer-types/img.js';
import { rasterStyleLayerMethods } from './layer-types/raster-style-layer.js';
import { layerGroupMethods } from './layer-types/layer-group.js';
import { timeMethods } from './mapbox-api/time.js';
import { mosaicMethods } from './mapbox-api/mosaic.js';
import { styleVariantsMethods } from './mapbox-api/style-variants.js';
import { layerStateMethods } from './mapbox-api/layer-state.js';
import { simpleStyleOverlayMethods } from './mapbox-api/simple-style-overlay.js';
import { blinkingMethods } from './mapbox-api/blinking.js';
import { iconsMethods } from './mapbox-api/icons.js';
import { styleApplyMethods } from './mapbox-api/style-apply.js';
import { styleFilterMethods } from './mapbox-api/style-filter.js';
import { styleMergeMethods } from './mapbox-api/style-merge.js';
import { layerIdsMethods } from './mapbox-api/layer-ids.js';
import { lifecycleMethods } from './mapbox-api/lifecycle.js';
import { featureStylingMethods } from './mapbox-api/feature-styling.js';
import { queryMethods } from './mapbox-api/query.js';
import { eventsMethods } from './mapbox-api/events.js';

export class MapboxAPI {
    constructor(map, atlasConfig = {}) {
        this._map = map;
        // Hatch fills ("fill-pattern": "hatch|...") are drawn when a layer first asks for them.
        if (map && typeof map.on === 'function') installHatchPatterns(map);
        this._atlasConfig = atlasConfig;
        this._defaultStyles = atlasConfig.styles || {};
        this._orderedGroups = atlasConfig.orderedGroups || []; // Store ordered groups for layer positioning
        registerCOGProvider();
        registerPMTilesProvider();
        this._layerCache = new Map(); // Cache for layer configurations
        this._sourceCache = new Map(); // Cache for sources
        // Shared with every other MapboxAPI over this same map - see _acquireVectorSource
        const vectorRegistry = vectorRegistryFor(map);
        this._sharedVectorSources = vectorRegistry.shared;
        this._vectorSourceByGroup = vectorRegistry.byGroup;
        this._refreshTimers = new Map(); // Cache for refresh timers
        this._blinkTimers = new Map(); // Cache for blink timers
        this._eventListeners = new Map(); // Cache for event listeners
        this._timeBasedLayers = new Map(); // Cache for layers with time parameters
        this._overpassLoaders = new Map(); // OverpassLoader instances keyed by groupId
        this._overpassPaintSignatures = new Map(); // groupId -> geometry signature the current fill/line/circle layers were built for
        this._overpassConfigs = new Map(); // groupId -> config, for rebuilding the zoom-gate message on manual refresh
        this._overpassCaches = new Map(); // groupId -> OverpassLoader.getCache(), so a re-added layer resumes without re-querying
        this._arcgisDataCache = new Map(); // query key -> in-flight/resolved GeoJSON promise, so the creator's draft rebuilds don't re-page the service
        this._layerDataPrefetch = new Map(); // url -> in-flight/resolved GeoJSON promise, see prefetchLayerData
        this._dimSnapshots = new Map(); // groupId -> [[layerId, paintProp, originalValue]], see setLayerGroupDimmed
        this._opacityRecorder = null; // active snapshot array while a dim is being applied
        this._mosaicRequests = new Map();
        this._mosaicDateRanges = new Map(); // groupId -> {startIso, endIso} last used to register a PC mosaic search
        this._mosaicRegisteredBbox = new Map(); // groupId -> padded [w,s,e,n] a viewportBbox search is currently registered for

        // Initialize style property mapping for different layer types
        this._stylePropertyMapping = this._initializeStylePropertyMapping();

        // Set up time change event listener
        this._setupTimeChangeListener();

        // Re-register viewport-following Planetary Computer mosaic searches on pan/zoom
        this._setupMosaicViewportListener();
    }
}

installMethods(MapboxAPI.prototype, [
    indexMethods,
    styleMethods,
    vectorMethods,
    vectorLayersMethods,
    tmsMethods,
    cogMethods,
    wmtsMethods,
    wmsMethods,
    geojsonMethods,
    geojsonSegregatedMethods,
    geojsonLayersMethods,
    geojsonStateMethods,
    arcgisMethods,
    jsMethods,
    routesMethods,
    overpassMethods,
    csvMethods,
    sheetMethods,
    imgMethods,
    rasterStyleLayerMethods,
    layerGroupMethods,
    timeMethods,
    mosaicMethods,
    styleVariantsMethods,
    layerStateMethods,
    simpleStyleOverlayMethods,
    blinkingMethods,
    iconsMethods,
    styleApplyMethods,
    styleFilterMethods,
    styleMergeMethods,
    layerIdsMethods,
    lifecycleMethods,
    featureStylingMethods,
    queryMethods,
    eventsMethods
]);
