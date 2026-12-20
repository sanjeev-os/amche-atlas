import { DataUtils, GeoUtils } from '../map-utils.js';
import { LayerConfigGenerator } from '../layer-creator-ui.js';

export const csvMethods = {
    // CSV layer methods
    async _createCSVLayer(groupId, config, visible) {
        if (visible && config.blink) {
            this._setupBlinking(groupId, config);
        }

        const sourceId = `csv-${groupId}`;

        if (!this._map.getSource(sourceId) && visible) {
            try {
                let geojson;

                if (config.data) {
                    geojson = this._processCSVData(config.data, config.csvParser);
                } else if (config.dataSource === 'localStorage') {
                    const storedData = await LayerConfigGenerator.retrieveGeoJSONData(config.id);
                    if (storedData) {
                        geojson = this._processGeoJSONData(storedData);
                    } else if (config.url) {
                        geojson = await this._fetchCSVGeoJSON(config);
                    } else {
                        console.error('CSV layer cache miss and no URL fallback:', groupId);
                        return false;
                    }
                } else if (config.url) {
                    geojson = await this._consumePrefetchedGeoJSON(config.url, () => this._fetchCSVGeoJSON(config));
                } else {
                    console.error('CSV layer missing both data and URL:', groupId);
                    return false;
                }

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

                // Use the same layer creation logic as GeoJSON to support all layer types
                await this._addGeoJSONLayers(groupId, config, sourceId, visible);

                // Set up refresh if specified
                if (config.refresh && config.url) {
                    this._setupCSVRefresh(groupId, config);
                }
            } catch (error) {
                console.error(`Error loading CSV layer '${groupId}':`, error);
                return false;
            }
        } else {
            this._updateCSVLayerVisibility(groupId, config, visible);
        }

        return true;
    },

    _processCSVData(data, csvParser) {
        let rows;
        if (Array.isArray(data)) {
            rows = data;
        } else if (typeof data === 'string') {
            rows = csvParser ? csvParser(data) : DataUtils.parseCSV(data);
        } else {
            throw new Error('Invalid CSV data format');
        }
        return GeoUtils.rowsToGeoJSON(rows);
    },

    async _fetchCSVGeoJSON(config) {
        const response = await fetch(config.url);
        const csvText = await response.text();
        return this._processCSVData(csvText, config.csvParser);
    },

    _setupCSVRefresh(groupId, config) {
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
                const response = await fetch(config.url);
                const csvText = await response.text();
                const geojson = this._processCSVData(csvText, config.csvParser);
                this._map.getSource(sourceId).setData(geojson);
            } catch (error) {
                console.error('Error refreshing CSV layer:', error);
            }
        }, config.refresh);

        this._refreshTimers.set(groupId, timer);
    },

    _updateCSVLayerVisibility(groupId, config, visible) {
        if (visible && config.blink) {
            this._setupBlinking(groupId, config);
        } else {
            this._stopBlinking(groupId, config);
        }

        const sourceId = `csv-${groupId}`;
        this._getVariantPrefixes(config).forEach(prefix => {
            const variantSuffix = this._getVariantSuffix(prefix);
            const layers = [
                `${sourceId}-fill${variantSuffix}`,
                `${sourceId}-line${variantSuffix}`,
                `${sourceId}-label${variantSuffix}`,
                `${sourceId}-symbol${variantSuffix}`,
                `${sourceId}-circle${variantSuffix}`,
                `${sourceId}-clusters${variantSuffix}`,
                `${sourceId}-cluster-count${variantSuffix}`
            ];

            layers.forEach(layerId => {
                if (this._map.getLayer(layerId)) {
                    this._map.setLayoutProperty(layerId, 'visibility', visible ? 'visible' : 'none');
                }
            });
        });

        if (visible && config.refresh && config.url && !this._refreshTimers.has(groupId)) {
            this._setupCSVRefresh(groupId, config);
        } else if (!visible && this._refreshTimers.has(groupId)) {
            clearInterval(this._refreshTimers.get(groupId));
            this._refreshTimers.delete(groupId);
        }

        return true;
    },

    _removeCSVLayer(groupId, config) {
        this._stopBlinking(groupId, config);

        const sourceId = `csv-${groupId}`;
        this._getVariantPrefixes(config).forEach(prefix => {
            const variantSuffix = this._getVariantSuffix(prefix);
            const layers = [
                `${sourceId}-fill${variantSuffix}`,
                `${sourceId}-line${variantSuffix}`,
                `${sourceId}-label${variantSuffix}`,
                `${sourceId}-symbol${variantSuffix}`,
                `${sourceId}-circle${variantSuffix}`,
                `${sourceId}-clusters${variantSuffix}`,
                `${sourceId}-cluster-count${variantSuffix}`
            ];

            layers.forEach(layerId => {
                if (this._map.getLayer(layerId)) {
                    this._map.removeLayer(layerId);
                }
            });
        });

        if (this._map.getSource(sourceId)) {
            this._map.removeSource(sourceId);
        }

        return true;
    },
};
