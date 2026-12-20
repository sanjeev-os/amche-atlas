import { routeSheets } from '../route-sheet-layer.js';

export const routesMethods = {
    /**
     * A route network kept in a Google Sheet (js/route-sheet-layer.js): drawn
     * as a geojson layer in the route style once the sheet has been read and
     * its routes fetched.
     */
    async _createRoutesLayer(groupId, config, visible) {
        if (this._map.getSource(`geojson-${groupId}`) || !visible) return this._updateGeoJSONLayerVisibility(groupId, config, visible);
        const geojson = await routeSheets.load(groupId, config);
        return this._createGeoJSONLayer(groupId, {
            ...config,
            type: 'geojson',
            data: geojson,
            url: undefined,
            style: { ...ROUTE_STYLE, ...(config.style || {}) },
            inspect: config.inspect ?? { ...ROUTE_INSPECT }
        }, visible);
    },
};
