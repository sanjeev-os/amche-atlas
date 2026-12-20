import { GeoUtils } from '../map-utils.js';
import * as GoogleSheetsAPI from '../google-sheets-api.js';

export const sheetMethods = {
    // Sheet layer methods — a "sheet" layer is a `csv` layer whose data comes
    // from every tab of a Google Sheet merged together, instead of a single
    // tab's export URL. It reuses the exact same source/layer plumbing as
    // `csv` (`csv-${groupId}`) — only how the GeoJSON is fetched differs.
    async _createSheetLayer(groupId, config, visible) {
        if (visible && config.blink) {
            this._setupBlinking(groupId, config);
        }

        const sourceId = `csv-${groupId}`;

        if (!this._map.getSource(sourceId) && visible) {
            try {
                if (!config.url) {
                    console.error('Sheet layer missing URL:', groupId);
                    return false;
                }

                const geojson = await this._consumePrefetchedGeoJSON(config.url, () => this._fetchSheetGeoJSON(config));

                const sourceConfig = {
                    type: 'geojson',
                    data: geojson
                };

                if (config.inspect?.id) {
                    sourceConfig.promoteId = config.inspect.id;
                }

                if (config.attribution) {
                    sourceConfig.attribution = config.attribution;
                }

                this._map.addSource(sourceId, sourceConfig);

                // Use the same layer creation logic as GeoJSON/CSV to support all layer types
                await this._addGeoJSONLayers(groupId, config, sourceId, visible);

                if (config.refresh) {
                    this._setupSheetRefresh(groupId, config);
                }
            } catch (error) {
                console.error(`Error loading sheet layer '${groupId}':`, error);
                return false;
            }
        } else {
            this._updateCSVLayerVisibility(groupId, config, visible);
        }

        return true;
    },

    // Fetches every tab of config.url's spreadsheet and merges them into one
    // GeoJSON FeatureCollection (see js/google-sheets-api.js — Google's CSV
    // export only ever returns a single tab, so this is N fetches, not one).
    async _fetchSheetGeoJSON(config) {
        const rows = await GoogleSheetsAPI.fetchAllRowsFromUrl(config.url);
        return GeoUtils.rowsToGeoJSON(rows);
    },

    _setupSheetRefresh(groupId, config) {
        if (this._refreshTimers.has(groupId)) {
            clearInterval(this._refreshTimers.get(groupId));
        }

        const timer = setInterval(async () => {
            const sourceId = `csv-${groupId}`;
            if (!this._map.getSource(sourceId)) {
                clearInterval(timer);
                this._refreshTimers.delete(groupId);
                return;
            }

            try {
                const geojson = await this._fetchSheetGeoJSON(config);
                this._map.getSource(sourceId).setData(geojson);
            } catch (error) {
                console.error('Error refreshing sheet layer:', error);
            }
        }, config.refresh);

        this._refreshTimers.set(groupId, timer);
    },
};
