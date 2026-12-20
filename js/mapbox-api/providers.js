import { pmtilesArchiveUrl } from '../pmtiles-source.js';

// How many removed Overpass layers keep their fetched features around for a
// possible re-add. The creator mints a fresh layer id per import, so without a
// bound these would accumulate across a long authoring session.
export const OVERPASS_CACHE_LIMIT = 10;

/**
 * Which vector layers share which map source, keyed by the map rather than by
 * the MapboxAPI instance: more than one instance exists over the same map
 * (MapFeatureStateManager builds its own - see its constructor), and they all
 * have to agree about the sources actually on it.
 * @type {WeakMap<object, {shared: Map, byGroup: Map}>}
 */
const vectorSourceRegistry = new WeakMap();

export function vectorRegistryFor(map) {
    let registry = vectorSourceRegistry.get(map);
    if (!registry) {
        registry = {
            shared: new Map(),  // source key -> { sourceId, consumers:Set<groupId>, promoteId }
            byGroup: new Map()  // groupId -> the source id that group renders from
        };
        vectorSourceRegistry.set(map, registry);
    }
    return registry;
}

const COG_PROVIDER_URL = new URL('../cog-tile-provider.js', import.meta.url).href;
let _cogProviderRegistered = false;
export function registerCOGProvider() {
    if (_cogProviderRegistered) return;
    if (typeof mapboxgl === 'undefined' || typeof mapboxgl.addTileProvider !== 'function') return;
    mapboxgl.addTileProvider('cog', COG_PROVIDER_URL);
    _cogProviderRegistered = true;
}

const PMTILES_PROVIDER_URL = new URL('../pmtiles-tile-provider.js', import.meta.url).href;
let _pmtilesRegistration = null;
export function registerPMTilesProvider() {
    if (_pmtilesRegistration) return _pmtilesRegistration;
    if (typeof mapboxgl === 'undefined') return Promise.resolve();
    if (typeof mapboxgl.addTileProvider === 'function') {
        mapboxgl.addTileProvider('pmtiles', PMTILES_PROVIDER_URL);
        _pmtilesRegistration = Promise.resolve();
    } else if (typeof mapboxgl.addProtocol === 'function') {
        _pmtilesRegistration = import('https://cdn.jsdelivr.net/npm/pmtiles@4.5.0/+esm').then(({ Protocol }) => {
            const protocol = new Protocol();
            mapboxgl.addProtocol('pmtiles', protocol.tile);
        });
    }
    return _pmtilesRegistration || Promise.resolve();
}

export function pmtilesSourceUrl(config) {
    const url = pmtilesArchiveUrl(config);
    return typeof mapboxgl.addTileProvider === 'function'
        ? { provider: 'pmtiles', url }
        : { url: `pmtiles://${url}` };
}

// Layer types drawn from a `geojson-<id>` source, whose filters are applied on the map layers.
export const GEOJSON_FAMILY_TYPES = new Set(['geojson', 'arcgis', 'overpass', 'js']);
