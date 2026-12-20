import { LayerOrderManager } from '../layer-order-manager.js';

export const simpleStyleOverlayMethods = {
    _addSimpleStyleGeoJSONOverlay(groupId, geojson, visible) {
        const sourceId = `geojson-overlay-${groupId}`;

        if (this._map.getSource(sourceId)) {
            return;
        }

        this._map.addSource(sourceId, {
            type: 'geojson',
            data: geojson
        });

        const fillLayerId = `${sourceId}-fill`;
        const lineLayerId = `${sourceId}-line`;

        const fillLayerConfig = this._createLayerConfig({
            id: fillLayerId,
            groupId: groupId,
            type: 'fill',
            source: sourceId,
            style: {
                'fill-color': ['coalesce', ['get', 'fill'], '#ff6b6b'],
                'fill-opacity': ['coalesce', ['get', 'fill-opacity'], 0.1]
            },
            visible
        }, 'fill');

        const lineLayerConfig = this._createLayerConfig({
            id: lineLayerId,
            groupId: groupId,
            type: 'line',
            source: sourceId,
            style: {
                'line-color': ['coalesce', ['get', 'stroke'], '#ff6b6b'],
                'line-width': ['coalesce', ['get', 'stroke-width'], 2],
                'line-opacity': ['coalesce', ['get', 'stroke-opacity'], 0.8]
            },
            visible
        }, 'line');

        this._addLayerWithSlot(fillLayerConfig, LayerOrderManager.getInsertPosition(this._map, 'vector', 'fill', {}, this._orderedGroups));
        this._addLayerWithSlot(lineLayerConfig, LayerOrderManager.getInsertPosition(this._map, 'vector', 'line', {}, this._orderedGroups));
    },

    _updateSimpleStyleGeoJSONOverlayVisibility(groupId, visible) {
        const sourceId = `geojson-overlay-${groupId}`;
        const fillLayerId = `${sourceId}-fill`;
        const lineLayerId = `${sourceId}-line`;

        if (this._map.getLayer(fillLayerId)) {
            this._map.setLayoutProperty(fillLayerId, 'visibility', visible ? 'visible' : 'none');
        }
        if (this._map.getLayer(lineLayerId)) {
            this._map.setLayoutProperty(lineLayerId, 'visibility', visible ? 'visible' : 'none');
        }
    },

    _removeSimpleStyleGeoJSONOverlay(groupId) {
        const sourceId = `geojson-overlay-${groupId}`;
        const fillLayerId = `${sourceId}-fill`;
        const lineLayerId = `${sourceId}-line`;

        if (this._map.getLayer(lineLayerId)) {
            this._map.removeLayer(lineLayerId);
        }
        if (this._map.getLayer(fillLayerId)) {
            this._map.removeLayer(fillLayerId);
        }
        if (this._map.getSource(sourceId)) {
            this._map.removeSource(sourceId);
        }
    },
};
