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
    const show = (refusal) => MapContextMessagesControl.show(refusal.html, { id: `${MESSAGE_ID}-${refusal.status}`, duration: 0 });
    map.on('error', (event) => {
        const refusal = mapboxRefusal(event?.error);
        if (!refusal) return;
        dropRefusedTerrain(map, event.error.url);
        if (shown.has(refusal.status)) return;
        shown.add(refusal.status);
        console.warn(`[Mapbox] ${refusal.status} for ${event.error.url.replace(/access_token=[^&]+/, 'access_token=…')}`);
        if (window.contextMessagesControl) show(refusal);
        else map.once('load', () => show(refusal));
    });
}
