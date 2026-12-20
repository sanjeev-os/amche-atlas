import { describe, it, expect, vi } from 'vitest';
import { MapboxAPI } from '../mapbox-api.js';

function addLayer(layer, position) {
    const api = Object.create(MapboxAPI.prototype);
    api._map = { addLayer: vi.fn() };
    api._addLayerWithSlot(layer, position);
    return api._map.addLayer.mock.calls[0];
}

const usesState = (layer) => JSON.stringify(layer.paint || {}).includes('"feature-state"');

describe('symbol layers on sources with feature state', () => {
    it('makes a symbol layer without state-dependent paint depend on feature state', () => {
        const [added, before] = addLayer({ id: 'a', type: 'symbol', paint: { 'text-color': '#000' } }, 'other');
        expect(usesState(added)).toBe(true);
        expect(added.paint['text-color']).toBe('#000');
        expect(before).toBe('other');
    });

    it('covers a symbol layer with no paint and keeps its slot', () => {
        const [added] = addLayer({ id: 'a', type: 'symbol' }, 'top');
        expect(usesState(added)).toBe(true);
        expect(added.slot).toBe('top');
    });

    it('does not replace a halo the style already sets', () => {
        const [added] = addLayer({ id: 'a', type: 'symbol', paint: { 'icon-halo-blur': 2 } });
        expect(added.paint['icon-halo-blur']).toBe(2);
        expect(usesState(added)).toBe(true);
    });

    it('leaves state-dependent symbol layers and other layer types as they are', () => {
        const paint = { 'text-opacity': ['case', ['boolean', ['feature-state', 'hover'], false], 1, 0.5] };
        expect(addLayer({ id: 'a', type: 'symbol', paint })[0].paint).toEqual(paint);
        expect(addLayer({ id: 'b', type: 'line', paint: { 'line-width': 2 } })[0].paint).toEqual({ 'line-width': 2 });
    });
});
