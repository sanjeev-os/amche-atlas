import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { MapboxAPI } from '../mapbox-api.js';

const TILES = '/tiles/WebMercatorQuad/{z}/{x}/{y}@2x?collection=demo&assets=a';
const URL_FOR = (id) => `https://planetarycomputer.microsoft.com/api/data/v1/mosaic/${id}${TILES}`;

function createApi({ visibility = 'visible', opacity = 0.4, layers = [] } = {}) {
    const added = [];
    const api = Object.create(MapboxAPI.prototype);
    Object.assign(api, {
        _map: {
            getSource: () => ({}),
            getLayer: () => ({}),
            getLayoutProperty: () => visibility,
            getPaintProperty: () => opacity,
            removeLayer: vi.fn(),
            removeSource: vi.fn(),
            addSource: vi.fn(),
            moveLayer: vi.fn(),
            getStyle: () => ({ layers })
        },
        _defaultStyles: { raster: {} },
        _stylePropertyMapping: { layout: { common: ['visibility'] }, paint: { raster: ['raster-opacity'] } },
        _orderedGroups: [],
        _timeBasedLayers: new Map([['demo', {}]]),
        _mosaicRequests: new Map(),
        _mosaicDateRanges: new Map(),
        _mosaicRegisteredBbox: new Map(),
        _addLayerWithSlot: (layer) => added.push(layer)
    });
    return { api, added };
}

const reply = (body, ok = true) => ({ ok, json: async () => body });

describe('Planetary Computer mosaic registration', () => {
    beforeEach(() => vi.stubGlobal('window', {}));
    afterEach(() => vi.unstubAllGlobals());

    it('keeps a hidden layer hidden and its opacity when the source is swapped', () => {
        const { api, added } = createApi({ visibility: 'none', opacity: 0.2 });
        api._updateTMSLayerTime('demo', { id: 'demo', type: 'tms' }, URL_FOR('new'));
        expect(added[0].layout.visibility).toBe('none');
        expect(added[0].paint['raster-opacity']).toBe(0.2);
    });

    it('puts the layer back under the one that was above it in the same slot', () => {
        const { api } = createApi({
            layers: [
                { id: 'tms-layer-demo', slot: 'bottom' },
                { id: 'labels', slot: 'top' },
                { id: 'tms-layer-other', slot: 'bottom' }
            ]
        });
        api._updateTMSLayerTime('demo', { id: 'demo', type: 'tms' }, URL_FOR('new'));
        expect(api._map.moveLayer).toHaveBeenCalledWith('tms-layer-demo', 'tms-layer-other');
    });

    it('ignores an older registration that finishes after a newer one', async () => {
        const { api } = createApi();
        const pending = [];
        vi.stubGlobal('fetch', vi.fn(() => new Promise(resolve => pending.push(resolve))));
        const config = { id: 'demo', url: URL_FOR('old'), pcMosaicSearch: { collections: ['demo'], bbox: [0, 0, 1, 1] } };
        const first = api._registerPlanetaryComputerMosaicRange('demo', config, 'a', 'b');
        const second = api._registerPlanetaryComputerMosaicRange('demo', config, 'c', 'd');
        pending[1](reply({ searchid: 'second' }));
        await second;
        pending[0](reply({ searchid: 'first' }));
        await first;
        expect(config.url).toBe(URL_FOR('second'));
        expect(api._mosaicDateRanges.get('demo')).toEqual({ startIso: 'c', endIso: 'd' });
    });

    it('uses the configured date range once the saved search has expired', async () => {
        const { api } = createApi();
        const fetchMock = vi.fn(async (url) => url.endsWith('/info') ? reply({}, false) : reply({ searchid: 'fresh' }));
        vi.stubGlobal('fetch', fetchMock);
        const config = {
            id: 'demo', url: URL_FOR('old'),
            pcMosaicSearch: { collections: ['demo'], bbox: [0, 0, 1, 1], datetime: '1992-01-01T00:00:00Z/..' }
        };
        await api._seedMosaicDateRange('demo', config);
        expect(JSON.parse(fetchMock.mock.calls[1][1].body).datetime).toBe('1992-01-01T00:00:00Z/..');
        expect(config.url).toBe(URL_FOR('fresh'));
    });

    it('does not register a search for a layer removed while its saved search was checked', async () => {
        const { api } = createApi();
        const fetchMock = vi.fn(async () => { api._timeBasedLayers.delete('demo'); return reply({}, false); });
        vi.stubGlobal('fetch', fetchMock);
        await api._seedMosaicDateRange('demo', { id: 'demo', url: URL_FOR('old'), pcMosaicSearch: { collections: ['demo'] } });
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });
});
