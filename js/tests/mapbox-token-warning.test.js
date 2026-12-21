import { describe, it, expect, vi } from 'vitest';
import { mapboxRefusal, isTerrainRequest, isSatelliteRequest, isSatelliteSource, esriTileUrl, installSatelliteFallback, setSatelliteFallback, creditEsri } from '../mapbox-token-warning.js';

describe('Mapbox token refusal warning', () => {
    it('recognises refused and rate-limited Mapbox requests', () => {
        expect(mapboxRefusal({ status: 403, url: 'https://api.mapbox.com/v4/mapbox.satellite/1/0/0.jpg?access_token=pk.x' })?.status).toBe(403);
        expect(mapboxRefusal({ status: 401, url: 'https://api.mapbox.com/styles/v1/mapbox/streets-v12' })?.status).toBe(401);
        expect(mapboxRefusal({ status: 429, url: 'https://a.tiles.mapbox.com/v4/x.pbf' })?.status).toBe(429);
    });

    it('ignores other hosts, other statuses and missing errors', () => {
        expect(mapboxRefusal({ status: 404, url: 'https://backend.geonetra.tech/cog/tiles/1/0/0' })).toBeNull();
        expect(mapboxRefusal({ status: 403, url: 'https://notmapbox.com.evil.example/x' })).toBeNull();
        expect(mapboxRefusal({ status: 404, url: 'https://api.mapbox.com/v4/x.pbf' })).toBeNull();
        expect(mapboxRefusal(undefined)).toBeNull();
    });

    it('recognises terrain elevation tile requests', () => {
        expect(isTerrainRequest('https://api.mapbox.com/v4/mapbox.terrain-rgb/14/11555/7481.webp?sku=x')).toBe(true);
        expect(isTerrainRequest('https://api.mapbox.com/v4/mapbox.mapbox-terrain-dem-v1/12/1/2.webp')).toBe(true);
        expect(isTerrainRequest('https://api.mapbox.com/v4/mapbox.satellite/14/1/2.jpg')).toBe(false);
        expect(isTerrainRequest(undefined)).toBe(false);
    });

    it('recognises Mapbox satellite requests and sources', () => {
        expect(isSatelliteRequest('https://api.mapbox.com/v4/mapbox.satellite/14/1/2.webp?access_token=pk.x')).toBe(true);
        expect(isSatelliteRequest('https://api.mapbox.com/v4/mapbox.terrain-rgb/14/1/2.webp')).toBe(false);
        expect(isSatelliteSource({ type: 'raster', url: 'mapbox://mapbox.satellite' })).toBe(true);
        expect(isSatelliteSource({ type: 'raster', tiles: ['https://api.mapbox.com/v4/mapbox.satellite/{z}/{x}/{y}.webp'] })).toBe(true);
        expect(isSatelliteSource({ type: 'vector', url: 'mapbox://mapbox.satellite' })).toBe(false);
        expect(isSatelliteSource({ type: 'raster', tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'] })).toBe(false);
    });

    it('maps Mapbox satellite tile URLs to Esri z/y/x', () => {
        expect(esriTileUrl('https://api.mapbox.com/v4/mapbox.satellite/17/93465/58150@2x.webp?sku=1&access_token=pk.x'))
            .toBe('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/17/58150/93465');
        expect(esriTileUrl('https://api.mapbox.com/v4/mapbox.terrain-rgb/1/0/0.webp')).toBeNull();
    });

    it('rewrites satellite tiles only while the fallback is on, after any earlier hook', () => {
        const tile = 'https://api.mapbox.com/v4/mapbox.satellite/3/5/2.jpg?access_token=pk.x';
        const previous = vi.fn((url) => (url.startsWith('mapbox://') ? { url: tile } : undefined));
        const options = installSatelliteFallback({ transformRequest: previous });
        setSatelliteFallback(false);
        expect(options.transformRequest(tile, 'Tile')).toBeUndefined();
        setSatelliteFallback(true);
        expect(options.transformRequest('mapbox://tiles/mapbox.satellite/3/5/2.png', 'Tile').url).toMatch(/World_Imagery\/MapServer\/tile\/3\/2\/5$/);
        expect(options.transformRequest(tile, 'Source')).toBeUndefined();
        expect(options.transformRequest('https://tile.openstreetmap.org/3/5/2.png', 'Tile')).toBeUndefined();
        expect(previous).toHaveBeenCalledTimes(4);
        setSatelliteFallback(false);
    });

    it('credits Esri on satellite sources and layer attributions', () => {
        const sat = { _options: { attribution: 'Mapbox' } };
        const map = { getStyle: () => ({ sources: { sat: { type: 'raster', url: 'mapbox://mapbox.satellite' } } }), getSource: () => sat };
        const control = { replaceLayerAttributions: vi.fn() };
        creditEsri(map, control);
        expect(sat.attribution).toContain('Esri');
        expect(sat._options.attribution).toContain('Esri');
        const [matches] = control.replaceLayerAttributions.mock.calls[0];
        expect(matches('mapbox-satellite', {})).toBe(true);
        expect(matches('x', { layer: { url: 'mapbox://mapbox.satellite' } })).toBe(true);
        expect(matches('osm', { layer: { url: 'https://tile.openstreetmap.org' } })).toBe(false);
    });
});
