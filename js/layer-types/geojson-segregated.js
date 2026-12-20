import { KMLConverter } from '../kml-converter.js';
import { LayerConfigGenerator } from '../layer-creator-ui.js';

export const geojsonSegregatedMethods = {
    async _createSegregatedGeoJSONLayer(groupId, config, visible) {
        // Fetch data first to process it
        let geojson;
        if (config.data) {
            geojson = this._processGeoJSONData(config.data);
        } else if (config.geojson !== undefined) {
            geojson = config.geojson ? this._processGeoJSONData(config.geojson) : { type: 'FeatureCollection', features: [] };
        } else if (config.dataSource === 'localStorage') {
            const storedData = await LayerConfigGenerator.retrieveGeoJSONData(config.id);
            if (storedData) {
                geojson = this._processGeoJSONData(storedData);
            } else if (config.url) {
                try {
                    if (KMLConverter.isKmlUrl(config.url)) {
                        geojson = await KMLConverter.fetchAndConvert(config.url);
                    } else {
                        const response = await fetch(config.url);
                        const data = await response.json();
                        geojson = this._processGeoJSONData(data);
                    }
                } catch (error) {
                    console.error(`Error loading data for segregated layer ${groupId}:`, error);
                    return false;
                }
            } else {
                console.error(`GeoJSON data not found in localStorage and no URL fallback for ${groupId}`);
                return false;
            }
        } else if (config.url) {
            try {
                if (KMLConverter.isKmlUrl(config.url)) {
                    geojson = await KMLConverter.fetchAndConvert(config.url);
                } else {
                    const response = await fetch(config.url);
                    const data = await response.json();
                    geojson = this._processGeoJSONData(data);
                }
            } catch (error) {
                console.error(`Error loading data for segregated layer ${groupId}:`, error);
                return false;
            }
        } else {
            return false;
        }

        // Store the sub-source IDs for management
        if (!this._layerCache.has(groupId)) {
            this._layerCache.set(groupId, { subSources: [] });
        }
        const cache = this._layerCache.get(groupId);

        // Group features by attribute
        const groups = {};
        geojson.features.forEach(feature => {
            const value = feature.properties[config.clusterSeparateBy] || 'other';
            // Sanitize value for ID
            const safeValue = String(value).replace(/[^a-zA-Z0-9-]/g, '_');

            if (!groups[safeValue]) {
                groups[safeValue] = {
                    features: [],
                    originalValue: value
                };
            }
            groups[safeValue].features.push(feature);
        });

        // Create a source and layers for each group
        for (const [safeValue, groupData] of Object.entries(groups)) {
            const subSourceId = `geojson-${groupId}-${safeValue}`;

            if (!this._map.getSource(subSourceId) && visible) {
                cache.subSources.push(subSourceId);

                const sourceConfig = {
                    type: 'geojson',
                    data: {
                        type: 'FeatureCollection',
                        features: groupData.features
                    },
                    cluster: true,
                    clusterMaxZoom: config.clusterMaxZoom || 14,
                    clusterRadius: config.clusterRadius || 50
                };

                if (config.inspect?.id) {
                    sourceConfig.promoteId = config.inspect.id;
                }

                if (config.attribution) {
                    sourceConfig.attribution = config.attribution;
                }

                this._map.addSource(subSourceId, sourceConfig);

                // Add layers for this sub-source
                // Pass specific cluster color if defined in a map, otherwise generate one or use default
                const subConfig = { ...config, clustered: true };

                // If clusterStyles map is provided, check for specific style
                if (config.clusterStyles && config.clusterStyles[groupData.originalValue]) {
                    subConfig.clusterColor = config.clusterStyles[groupData.originalValue].color;
                }
                // Don't auto-generate colors, let _addGeoJSONLayers use default step unless overridden

                await this._addGeoJSONLayers(groupId, subConfig, subSourceId, visible, safeValue);
            }
        }

        return true;
    },
};
