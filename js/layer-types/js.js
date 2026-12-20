import { handlerLoader } from '../inspection-handler-loader.js';

export const jsMethods = {
    // JS layer methods
    // A `js` layer fetches data from `config.url` and hands it to an
    // atlas-defined function (config/{atlas}.js → `dataFunctions[id]`) that
    // gathers/paginates/transforms the response into GeoJSON. The resulting
    // GeoJSON is then rendered through the same pipeline as a `geojson` layer.
    async _createJsLayer(groupId, config, visible) {
        const sourceId = `geojson-${groupId}`;

        if (!this._map.getSource(sourceId) && visible) {
            let geojson;
            try {
                geojson = await this._fetchJsLayerData(config);
            } catch (error) {
                console.error(`Error loading data for js layer ${groupId}:`, error);
                return false;
            }

            // Strip `url`/`refresh` so `_createGeoJSONLayer` doesn't also try to
            // treat config.url as a raw GeoJSON endpoint and set up its own timer;
            // this layer's own refresh (re-running the atlas dataFunction) is
            // scheduled separately below.
            const created = await this._createGeoJSONLayer(groupId, { ...config, type: 'geojson', data: geojson, url: undefined, refresh: undefined }, visible);

            if (created && config.refresh) {
                this._setupJsLayerRefresh(groupId, config);
            }

            return created;
        }

        return this._updateGeoJSONLayerVisibility(groupId, config, visible);
    },

    async _fetchJsLayerData(config) {
        const atlasName = config._sourceAtlas;
        // Prefer the unprefixed original id — layer-registry.js prefixes ids
        // like `goa-aqi` when a layer is pulled cross-atlas, but the atlas's
        // own config/{atlas}.js dataFunctions are keyed by the original id.
        const functionName = config.dataFunction || config._originalId || config.id;

        if (!atlasName || !functionName) {
            throw new Error(`js layer "${config.id}" is missing atlas context or an id/dataFunction to resolve its data function`);
        }

        const dataFunctions = await handlerLoader.loadDataFunctions(atlasName);
        const fn = dataFunctions[functionName];

        if (typeof fn !== 'function') {
            throw new Error(`No dataFunction "${functionName}" exported from config/${atlasName}.js`);
        }

        const result = await fn({ url: config.url, config, layerId: config.id });
        return this._processGeoJSONData(result);
    },

    _setupJsLayerRefresh(groupId, config) {
        if (this._refreshTimers.has(groupId)) {
            clearInterval(this._refreshTimers.get(groupId));
        }

        const timer = setInterval(async () => {
            const sourceId = `geojson-${groupId}`;
            if (!this._map.getSource(sourceId)) {
                clearInterval(timer);
                this._refreshTimers.delete(groupId);
                return;
            }

            try {
                const geojson = await this._fetchJsLayerData(config);
                this._map.getSource(sourceId).setData(geojson);
            } catch (error) {
                console.error(`Error refreshing js layer ${groupId}:`, error);
            }
        }, config.refresh);

        this._refreshTimers.set(groupId, timer);
    },
};
