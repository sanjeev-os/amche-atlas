export const styleMethods = {
    // Style layer methods
    _createStyleLayer(groupId, config, visible) {
        if (!config.layers && config.url) {
            return this._toggleStyleImport(groupId, config, visible);
        }
        // Style layers are already in the map, just need to control visibility
        if (config.layers) {
            const styleLayers = this._map.getStyle().layers;
            let totalLayersProcessed = 0;

            config.layers.forEach(layer => {
                const layerIds = styleLayers
                    .filter(styleLayer => styleLayer['source-layer'] === layer.sourceLayer && !styleLayer.metadata?.groupId)
                    .map(styleLayer => styleLayer.id);

                if (layerIds.length === 0 && visible) {
                    // A `style` layer only toggles layers the base style already
                    // has. Nothing matched, so this toggle does nothing at all -
                    // the usual cause is an atlas on `"style": "blank"` (see
                    // docs/API.md) referencing layers only a full Mapbox style
                    // carries. Silent until now, which made it hard to explain.
                    console.warn(
                        `[MapboxAPI] Style layer "${groupId}" found no base-style layers with ` +
                        `source-layer "${layer.sourceLayer}" - nothing to show. ` +
                        `Style layers need a base style that defines them (map.style).`
                    );
                }

                layerIds.forEach(layerId => {
                    if (this._map.getLayer(layerId)) {
                        // When creating/showing a style layer, make sure visibility matches the expected state
                        this._map.setLayoutProperty(layerId, 'visibility', visible ? 'visible' : 'none');
                        totalLayersProcessed++;
                    }
                });
            });

            return true;
        }
        return false;
    },

    _waitForStyleLoaded() {
        return new Promise(resolve => {
            const timer = setTimeout(finish, 15000);
            const check = () => { if (this._map.isStyleLoaded()) finish(); };
            function finish() {
                clearTimeout(timer);
                map.off('styledata', check);
                map.off('idle', check);
                resolve();
            }
            const map = this._map;
            map.on('styledata', check);
            map.on('idle', check);
            check();
        });
    },

    _toggleStyleImport(groupId, config, visible) {
        if (typeof this._map.addImport !== 'function') {
            console.warn(`[MapboxAPI] Style imports are not supported by this renderer: ${groupId}`);
            return false;
        }
        const hasImport = this._map.getStyle().imports?.some(i => i.id === groupId);
        if (visible && !hasImport) {
            this._map.addImport({ id: groupId, url: config.url });
            this._pendingImport = this._waitForStyleLoaded().finally(() => { this._pendingImport = null; });
        } else if (!visible && hasImport) {
            this._map.removeImport(groupId);
        }
        return true;
    },

    _updateStyleLayerVisibility(groupId, config, visible) {
        return this._createStyleLayer(groupId, config, visible);
    },

    _removeStyleLayer(groupId, config) {
        // Style layers are part of the base style, just hide them
        return this._updateStyleLayerVisibility(groupId, config, false);
    },
};
