export const geojsonStateMethods = {
    _updateGeoJSONLayerVisibility(groupId, config, visible) {
        if (visible && config.blink) {
            this._setupBlinking(groupId, config);
        } else {
            this._stopBlinking(groupId, config);
        }

        const variantPrefixes = this._getVariantPrefixes(config);

        if (config.clusterSeparateBy) {
            const cache = this._layerCache.get(groupId);
            if (cache && cache.subSources) {
                cache.subSources.forEach(sourceId => {
                    const segregateSuffix = sourceId.replace(`geojson-${groupId}-`, '');
                    variantPrefixes.forEach(prefix => {
                        const variantSuffix = this._getVariantSuffix(prefix);
                        const idSuffix = `-${segregateSuffix}${variantSuffix}`;
                        const layers = [
                            `${sourceId}-fill${idSuffix}`,
                            `${sourceId}-line${idSuffix}`,
                            `${sourceId}-label${idSuffix}`,
                            `${sourceId}-symbol${idSuffix}`,
                            `${sourceId}-circle${idSuffix}`,
                            `${sourceId}-clusters${idSuffix}`,
                            `${sourceId}-cluster-count${idSuffix}`
                        ];
                        layers.forEach(layerId => {
                            if (this._map.getLayer(layerId)) {
                                this._map.setLayoutProperty(layerId, 'visibility', visible ? 'visible' : 'none');
                            }
                        });
                    });
                });
            }
            return true;
        }

        const sourceId = `geojson-${groupId}`;
        variantPrefixes.forEach(prefix => {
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
            if (config.type === 'js') {
                this._setupJsLayerRefresh(groupId, config);
            } else {
                this._setupGeoJSONRefresh(groupId, config);
            }
        } else if (!visible && this._refreshTimers.has(groupId)) {
            clearInterval(this._refreshTimers.get(groupId));
            this._refreshTimers.delete(groupId);
        }

        return true;
    },

    _removeGeoJSONLayer(groupId, config) {
        this._stopBlinking(groupId, config);

        if (this._refreshTimers.has(groupId)) {
            clearInterval(this._refreshTimers.get(groupId));
            this._refreshTimers.delete(groupId);
        }

        const variantPrefixes = this._getVariantPrefixes(config);

        if (config.clusterSeparateBy) {
            const cache = this._layerCache.get(groupId);
            if (cache && cache.subSources) {
                cache.subSources.forEach(sourceId => {
                    const segregateSuffix = sourceId.replace(`geojson-${groupId}-`, '');
                    variantPrefixes.forEach(prefix => {
                        const variantSuffix = this._getVariantSuffix(prefix);
                        const idSuffix = `-${segregateSuffix}${variantSuffix}`;
                        const layers = [
                            `${sourceId}-fill${idSuffix}`,
                            `${sourceId}-line${idSuffix}`,
                            `${sourceId}-label${idSuffix}`,
                            `${sourceId}-symbol${idSuffix}`,
                            `${sourceId}-circle${idSuffix}`,
                            `${sourceId}-clusters${idSuffix}`,
                            `${sourceId}-cluster-count${idSuffix}`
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
                });

                // Clear cache for this group
                cache.subSources = [];
            }
            return true;
        }

        const sourceId = `geojson-${groupId}`;
        variantPrefixes.forEach(prefix => {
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

    _updateGeoJSONLayerOpacity(groupId, config, opacity) {
        // Apply config.opacity as a multiplier if it exists
        const finalOpacity = (config.opacity !== undefined && config.opacity !== 1)
            ? opacity * config.opacity
            : opacity;

        const variantPrefixes = this._getVariantPrefixes(config);
        const setOp = (layer, prop, val) => {
            if (this._map.getLayer(layer)) this._setOpacityPaint(layer, prop, val);
        };

        if (config.clusterSeparateBy) {
            const cache = this._layerCache.get(groupId);
            if (cache && cache.subSources) {
                cache.subSources.forEach(sourceId => {
                    const segregateSuffix = sourceId.replace(`geojson-${groupId}-`, '');
                    variantPrefixes.forEach(prefix => {
                        const variantSuffix = this._getVariantSuffix(prefix);
                        const idSuffix = `-${segregateSuffix}${variantSuffix}`;
                        setOp(`${sourceId}-fill${idSuffix}`, 'fill-opacity', finalOpacity * 0.5);
                        setOp(`${sourceId}-line${idSuffix}`, 'line-opacity', finalOpacity);
                        setOp(`${sourceId}-label${idSuffix}`, 'text-opacity', finalOpacity);
                        setOp(`${sourceId}-symbol${idSuffix}`, 'icon-opacity', finalOpacity);
                        setOp(`${sourceId}-symbol${idSuffix}`, 'text-opacity', finalOpacity);
                        setOp(`${sourceId}-circle${idSuffix}`, 'circle-opacity', finalOpacity);
                        setOp(`${sourceId}-clusters${idSuffix}`, 'circle-opacity', finalOpacity);
                        setOp(`${sourceId}-cluster-count${idSuffix}`, 'text-opacity', finalOpacity);
                    });
                });
            }
            return true;
        }

        const sourceId = `geojson-${groupId}`;
        variantPrefixes.forEach(prefix => {
            const variantSuffix = this._getVariantSuffix(prefix);
            const fillId = `${sourceId}-fill${variantSuffix}`;
            const lineId = `${sourceId}-line${variantSuffix}`;
            const labelId = `${sourceId}-label${variantSuffix}`;
            const symbolId = `${sourceId}-symbol${variantSuffix}`;
            const circleId = `${sourceId}-circle${variantSuffix}`;
            const clustersId = `${sourceId}-clusters${variantSuffix}`;
            const clusterCountId = `${sourceId}-cluster-count${variantSuffix}`;

            const fillLayer = this._map.getLayer(fillId);
            if (fillLayer) {
                if (fillLayer.type === 'fill-extrusion') {
                    this._setOpacityPaint(fillId, 'fill-extrusion-opacity', finalOpacity);
                } else {
                    this._setOpacityPaint(fillId, 'fill-opacity', finalOpacity * 0.5);
                }
            }
            setOp(lineId, 'line-opacity', finalOpacity);
            setOp(labelId, 'text-opacity', finalOpacity);
            if (this._map.getLayer(symbolId)) {
                this._setOpacityPaint(symbolId, 'icon-opacity', finalOpacity);
                this._setOpacityPaint(symbolId, 'text-opacity', finalOpacity);
            }
            setOp(circleId, 'circle-opacity', finalOpacity);
            setOp(clustersId, 'circle-opacity', finalOpacity);
            setOp(clusterCountId, 'text-opacity', finalOpacity);
        });

        return true;
    },
};
