import { MapContextMessagesControl } from './map-context-messages-control.js';

const MESSAGE_ID = 'mapbox-token-refused';
const MESSAGES = {
    401: 'Mapbox rejected this site\'s access token, so the basemap and satellite imagery cannot load. Open the map once with <code>?mapbox-token=pk…</code> to use a token that allows this site.',
    403: 'Mapbox does not allow this site\'s access token here, so the basemap and satellite imagery cannot load. Open the map once with <code>?mapbox-token=pk…</code> to use a token that allows this site.',
    429: 'Mapbox is refusing requests for this access token (too many requests), so some basemap or satellite tiles are missing.'
};

export function mapboxRefusal(error) {
    const status = error?.status;
    const url = error?.url || '';
    if (!MESSAGES[status] || !/(^|\/\/)([a-z0-9-]+\.)*mapbox\.com\//i.test(url)) return null;
    return { status, html: MESSAGES[status] };
}

const ESRI_IMAGERY_TILE = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile';
const ESRI_ATTRIBUTION = '<a href="https://www.arcgis.com/home/item.html?id=10df2279f9684e4a9f6a7f08febac2a9">Esri World Imagery</a>';
const FALLBACK_MESSAGE = 'Mapbox is refusing satellite tiles for this access token (too many requests), so satellite imagery now comes from Esri World Imagery.';
const SATELLITE_TILE = /\/v4\/mapbox\.satellite\/(\d+)\/(\d+)\/(\d+)(@2x)?\.\w+/;

let satelliteFallback = false;

export function setSatelliteFallback(on) {
    satelliteFallback = on;
}

export function isSatelliteRequest(url) {
    return /\/mapbox\.satellite\//.test(url || '');
}

export function isSatelliteSource(spec) {
    if (spec?.type !== 'raster') return false;
    return [spec.url, ...(spec.tiles || [])].some((u) => typeof u === 'string' && u.includes('mapbox.satellite'));
}

export function esriTileUrl(url) {
    const m = SATELLITE_TILE.exec(url || '');
    return m ? `${ESRI_IMAGERY_TILE}/${m[1]}/${m[3]}/${m[2]}` : null;
}

export function installSatelliteFallback(options) {
    const previous = options.transformRequest;
    options.transformRequest = (url, resourceType) => {
        const prior = previous ? previous(url, resourceType) : undefined;
        if (!satelliteFallback || resourceType !== 'Tile') return prior;
        const esri = esriTileUrl(prior?.url || url);
        return esri ? { url: esri } : prior;
    };
    return options;
}

function satelliteSources(map) {
    return Object.entries(map.getStyle?.()?.sources || {})
        .filter(([, spec]) => isSatelliteSource(spec))
        .map(([id]) => map.getSource(id))
        .filter(Boolean);
}

export function creditEsri(map, control = window.attributionControl) {
    for (const source of satelliteSources(map)) {
        source.attribution = ESRI_ATTRIBUTION;
        if (source._options) source._options.attribution = ESRI_ATTRIBUTION;
    }
    control?.replaceLayerAttributions?.((id, entry) => /mapbox\.satellite/.test(JSON.stringify(entry.layer || {})) || id === 'mapbox-satellite', ESRI_ATTRIBUTION);
}

function fallBackToEsri(map) {
    setSatelliteFallback(true);
    const sources = satelliteSources(map);
    sources.forEach((source) => source.reload?.());
    map.on('sourcedata', (e) => { if (e.sourceDataType === 'metadata') creditEsri(map); });
    map.once('idle', () => creditEsri(map));
    console.warn(`[Mapbox] Satellite tiles refused - ${sources.length} source(s) now load Esri World Imagery`);
}

export function isTerrainRequest(url) {
    return /\/mapbox\.(terrain-rgb|terrain-dem-v1|mapbox-terrain-dem-v1)\//.test(url || '');
}

function dropRefusedTerrain(map, url) {
    if (!isTerrainRequest(url) || !map.getTerrain?.()) return;
    console.warn('[Mapbox] Terrain tiles refused - turning 3D terrain off so the map can render');
    map.setTerrain(null);
}

export function watchMapboxTokenErrors(map) {
    const shown = new Set();
    let fellBack = false;
    const show = (refusal) => MapContextMessagesControl.show(refusal.html, { id: `${MESSAGE_ID}-${refusal.status}`, duration: 0 });
    map.on('error', (event) => {
        const refusal = mapboxRefusal(event?.error);
        if (!refusal) return;
        dropRefusedTerrain(map, event.error.url);
        if (refusal.status === 429 && isSatelliteRequest(event.error.url) && !fellBack) {
            fellBack = true;
            fallBackToEsri(map);
            refusal.html = FALLBACK_MESSAGE;
            shown.delete(429);
        }
        if (shown.has(refusal.status)) return;
        shown.add(refusal.status);
        console.warn(`[Mapbox] ${refusal.status} for ${event.error.url.replace(/access_token=[^&]+/, 'access_token=…')}`);
        if (window.contextMessagesControl) show(refusal);
        else map.once('load', () => show(refusal));
    });
}
