export const rasterStyleLayerMethods = {
    // Raster style layer methods
    _createRasterStyleLayer(groupId, config, visible) {
        const styleLayerId = config.styleLayer || groupId;

        if (this._map.getLayer(styleLayerId)) {
            this._map.setLayoutProperty(styleLayerId, 'visibility', visible ? 'visible' : 'none');

            if (visible && config.style) {
                this._applyStyleProperties(styleLayerId, config.style);
            }
        } else {
            console.warn(`Style layer '${styleLayerId}' not found in map style`);
            return false;
        }

        return true;
    },

    _updateRasterStyleLayerVisibility(groupId, config, visible) {
        return this._createRasterStyleLayer(groupId, config, visible);
    },

    _removeRasterStyleLayer(groupId, config) {
        return this._updateRasterStyleLayerVisibility(groupId, config, false);
    },

    _updateRasterStyleLayerOpacity(groupId, config, opacity) {
        // Apply config.opacity as a multiplier if it exists
        const finalOpacity = (config.opacity !== undefined && config.opacity !== 1)
            ? opacity * config.opacity
            : opacity;

        const styleLayerId = config.styleLayer || groupId;
        if (this._map.getLayer(styleLayerId)) {
            const existingLayer = this._map.getLayer(styleLayerId);
            if (existingLayer.type === 'raster') {
                this._setOpacityPaint(styleLayerId, 'raster-opacity', finalOpacity);
            }
        }
        return true;
    },
};
