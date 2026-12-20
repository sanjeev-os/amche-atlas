import { ArcgisAPI } from '../arcgis-url-api.js';

export const arcgisMethods = {
    // ArcGIS layer methods — pages through a FeatureServer/MapServer layer's
    // query endpoint (see ArcgisAPI.fetchAllFeatures), then renders the result
    // through the same pipeline as a `geojson` layer.
    _fetchArcgisData(config) {
        const key = JSON.stringify([config.url, config.where, config.outFields, config.orderBy, config.pageSize, config.maxFeatures]);
        let promise = this._arcgisDataCache.get(key);
        if (!promise) {
            promise = ArcgisAPI.fetchAllFeatures(config);
            promise.catch(() => this._arcgisDataCache.delete(key));
            this._arcgisDataCache.set(key, promise);
            if (this._arcgisDataCache.size > 5) {
                this._arcgisDataCache.delete(this._arcgisDataCache.keys().next().value);
            }
        }
        return promise;
    },

    async _createArcgisLayer(groupId, config, visible) {
        const sourceId = `geojson-${groupId}`;

        if (!this._map.getSource(sourceId) && visible) {
            let geojson;
            try {
                geojson = await this._fetchArcgisData(config);
            } catch (error) {
                console.error(`Error loading ArcGIS layer ${groupId}:`, error);
                return false;
            }

            return this._createGeoJSONLayer(groupId, { ...config, type: 'geojson', data: geojson, url: undefined }, visible);
        }

        return this._updateGeoJSONLayerVisibility(groupId, config, visible);
    },

    _updateArcgisLayerVisibility(groupId, config, visible) {
        if (visible && !this._map.getSource(`geojson-${groupId}`)) {
            return this._createArcgisLayer(groupId, config, visible);
        }
        return this._updateGeoJSONLayerVisibility(groupId, config, visible);
    },
};
