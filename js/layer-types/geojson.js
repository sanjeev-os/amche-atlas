import { KMLConverter } from '../kml-converter.js';
import { LayerConfigGenerator } from '../layer-creator-ui.js';

export const geojsonMethods = {
    // GeoJSON layer methods
    async _createGeoJSONLayer(groupId, config, visible) {
        const sourceId = `geojson-${groupId}`;

        // If explicitly requested to cluster by attribute, handle it separately
        if (config.clusterSeparateBy) {
            return this._createSegregatedGeoJSONLayer(groupId, config, visible);
        }

        if (!this._map.getSource(sourceId) && visible) {
            let dataSource;

            if (config.data) {
                dataSource = this._processGeoJSONData(config.data);
            } else if (config.geojson !== undefined) {
                // Support geojson property (can be null or a GeoJSON object)
                dataSource = config.geojson ? this._processGeoJSONData(config.geojson) : { type: 'FeatureCollection', features: [] };
            } else if (config.dataSource === 'localStorage') {
                // Retrieve GeoJSON from localStorage cache; fall back to URL if absent
                const storedData = await LayerConfigGenerator.retrieveGeoJSONData(config.id);
                if (storedData) {
                    dataSource = this._processGeoJSONData(storedData);
                } else if (config.url) {
                    if (KMLConverter.isKmlUrl(config.url)) {
                        try {
                            dataSource = await KMLConverter.fetchAndConvert(config.url);
                        } catch (error) {
                            console.error(`Error converting KML for ${groupId}:`, error);
                            return false;
                        }
                    } else {
                        dataSource = config.url;
                    }
                } else {
                    console.error(`GeoJSON data not found in localStorage and no URL fallback for ${groupId}`);
                    return false;
                }
            } else if (config.url) {
                if (KMLConverter.isKmlUrl(config.url)) {
                    try {
                        dataSource = await KMLConverter.fetchAndConvert(config.url);
                    } catch (error) {
                        console.error(`Error converting KML for ${groupId}:`, error);
                        return false;
                    }
                } else {
                    dataSource = config.url;
                }
            } else {
                console.error('GeoJSON layer missing data, geojson, and URL:', groupId);
                return false;
            }

            const sourceConfig = {
                type: 'geojson',
                data: dataSource
            };

            // Add clustering config if enabled
            if (config.clustered) {
                sourceConfig.cluster = true;
                sourceConfig.clusterMaxZoom = config.clusterMaxZoom || 14;
                sourceConfig.clusterRadius = config.clusterRadius || 50;
            }

            if (config.inspect?.id) {
                sourceConfig.promoteId = config.inspect.id;
            }

            // Add attribution if available
            if (config.attribution) {
                sourceConfig.attribution = config.attribution;
            }

            this._map.addSource(sourceId, sourceConfig);
            await this._addGeoJSONLayers(groupId, config, sourceId, visible);

            if (config.refresh && config.url) {
                this._setupGeoJSONRefresh(groupId, config);
            }
        } else {
            this._updateGeoJSONLayerVisibility(groupId, config, visible);
        }

        return true;
    },

    _setupGeoJSONRefresh(groupId, config) {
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
                const response = await fetch(config.url);
                const data = await response.json();
                const geojson = this._processGeoJSONData(data);
                this._map.getSource(sourceId).setData(geojson);
            } catch (error) {
                console.error(`Error refreshing GeoJSON layer ${groupId}:`, error);
            }
        }, config.refresh);

        this._refreshTimers.set(groupId, timer);
    },

    _processGeoJSONData(data) {
        if (data.type === 'FeatureCollection') {
            return data;
        } else if (data.type === 'Feature') {
            return { type: 'FeatureCollection', features: [data] };
        } else if (data.type && data.coordinates) {
            return {
                type: 'FeatureCollection',
                features: [{ type: 'Feature', geometry: data, properties: {} }]
            };
        }
        throw new Error('Invalid GeoJSON data format');
    },

    /**
     * Update GeoJSON layer data dynamically
     * @param {string} groupId - Layer group identifier
     * @param {Object} geojsonData - New GeoJSON data
     * @returns {boolean} - Success status
     */
    updateGeoJSONLayerData(groupId, geojsonData) {
        const sourceId = `geojson-${groupId}`;

        const source = this._map.getSource(sourceId);

        if (!source) {
            console.warn(`[MapboxAPI] Source ${sourceId} not found. Available sources:`, Object.keys(this._map.getStyle().sources));
            return false;
        }

        const processedData = geojsonData ? this._processGeoJSONData(geojsonData) : { type: 'FeatureCollection', features: [] };

        source.setData(processedData);

        return true;
    },
};
