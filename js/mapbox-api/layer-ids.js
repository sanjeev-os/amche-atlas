export const layerIdsMethods = {
    /**
     * Get all layers associated with a layer group
     * @param {string} groupId - Layer group identifier
     * @param {Object} config - Layer configuration
     * @returns {Array} - Array of layer IDs
     */
    getLayerGroupIds(groupId, config) {
        const variantPrefixes = this._getVariantPrefixes(config);

        switch (config.type) {
            case 'style':
                if (config.layers) {
                    const styleLayers = this._map.getStyle().layers;
                    return config.layers.flatMap(layer => {
                        return styleLayers
                            .filter(styleLayer => styleLayer['source-layer'] === layer.sourceLayer)
                            .map(styleLayer => styleLayer.id);
                    });
                }
                return [];
            case 'vector':
                return variantPrefixes.flatMap(prefix => {
                    const suffix = this._getVariantSuffix(prefix);
                    return [
                        `vector-layer-${groupId}${suffix}`,
                        `vector-layer-${groupId}-outline${suffix}`,
                        `vector-layer-${groupId}-circle${suffix}`,
                        `vector-layer-${groupId}-text${suffix}`
                    ];
                }).filter(id => this._map.getLayer(id));
            case 'tms':
            case 'gee-app':
                return [`tms-layer-${groupId}`].filter(id => this._map.getLayer(id));
            case 'cog':
                return [`cog-layer-${groupId}`].filter(id => this._map.getLayer(id));
            case 'wmts':
                return [`wmts-layer-${groupId}`].filter(id => this._map.getLayer(id));
            case 'wms':
                return [`wms-layer-${groupId}`].filter(id => this._map.getLayer(id));
            case 'overpass':
            case 'arcgis':
            case 'js':
            case 'routes':
            case 'geojson': {
                const sourceId = `geojson-${groupId}`;

                if (config.clusterSeparateBy) {
                    const cache = this._layerCache.get(groupId);
                    if (cache && cache.subSources) {
                        return cache.subSources.flatMap(subSourceId => {
                            const segregateSuffix = subSourceId.replace(`geojson-${groupId}-`, '');
                            return variantPrefixes.flatMap(prefix => {
                                const variantSuffix = this._getVariantSuffix(prefix);
                                const idSuffix = `-${segregateSuffix}${variantSuffix}`;
                                return [
                                    `${subSourceId}-fill${idSuffix}`,
                                    `${subSourceId}-line${idSuffix}`,
                                    `${subSourceId}-label${idSuffix}`,
                                    `${subSourceId}-symbol${idSuffix}`,
                                    `${subSourceId}-circle${idSuffix}`,
                                    `${subSourceId}-clusters${idSuffix}`,
                                    `${subSourceId}-cluster-count${idSuffix}`
                                ];
                            });
                        }).filter(id => this._map.getLayer(id));
                    }
                }

                return variantPrefixes.flatMap(prefix => {
                    const variantSuffix = this._getVariantSuffix(prefix);
                    return [
                        `${sourceId}-fill${variantSuffix}`,
                        `${sourceId}-line${variantSuffix}`,
                        `${sourceId}-label${variantSuffix}`,
                        `${sourceId}-symbol${variantSuffix}`,
                        `${sourceId}-circle${variantSuffix}`,
                        `${sourceId}-clusters${variantSuffix}`,
                        `${sourceId}-cluster-count${variantSuffix}`
                    ];
                }).filter(id => this._map.getLayer(id));
            }
            case 'csv':
            case 'sheet': {
                const sourceId = `csv-${groupId}`;
                return variantPrefixes.flatMap(prefix => {
                    const variantSuffix = this._getVariantSuffix(prefix);
                    return [
                        `${sourceId}-fill${variantSuffix}`,
                        `${sourceId}-line${variantSuffix}`,
                        `${sourceId}-label${variantSuffix}`,
                        `${sourceId}-symbol${variantSuffix}`,
                        `${sourceId}-circle${variantSuffix}`,
                        `${sourceId}-clusters${variantSuffix}`,
                        `${sourceId}-cluster-count${variantSuffix}`
                    ];
                }).filter(id => this._map.getLayer(id));
            }
            case 'img':
            case 'raster-style-layer':
                return [config.styleLayer || groupId];
            default:
                return [];
        }
    },

    /**
     * Check if a layer group exists on the map
     * @param {string} groupId - Layer group identifier
     * @param {Object} config - Layer configuration
     * @returns {boolean} - True if layer group exists
     */
    hasLayerGroup(groupId, config) {
        const layerIds = this.getLayerGroupIds(groupId, config);
        return layerIds.length > 0;
    },
};
