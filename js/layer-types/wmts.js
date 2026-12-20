import { LayerOrderManager } from '../layer-order-manager.js';
import { withColorKey } from '../raster-color-key.js';

export const wmtsMethods = {
    // WMTS layer methods
    _createWMTSLayer(groupId, config, visible) {
        const sourceId = `wmts-${groupId}`;
        const layerId = `wmts-layer-${groupId}`;

        if (!this._map.getSource(sourceId)) {
            // Store current config for URL conversion
            this._currentConfig = config;

            // Convert WMTS URL to XYZ tile format for Mapbox GL JS
            const tileUrl = this._convertWMTSToXYZ(config.url);

            const sourceConfig = {
                type: 'raster',
                tileSize: config.tileSize || 256,
                minzoom: config.minzoom || 0,
                maxzoom: config.maxzoom || 22
            };

            sourceConfig.tiles = [tileUrl];

            // Add attribution if available
            if (config.attribution) {
                sourceConfig.attribution = config.attribution;
            }

            this._map.addSource(sourceId, withColorKey(sourceConfig, config));

            const layerConfig = this._createLayerConfig({
                id: layerId,
                groupId: groupId,
                source: sourceId,
                style: {
                    ...(this._defaultStyles.raster || {}),
                    ...(config.style || {}),
                    'raster-opacity': config.style?.['raster-opacity'] || config.opacity || this._defaultStyles.raster?.['raster-opacity'] || 1
                },
                visible
            }, 'raster');

            this._addLayerWithSlot(layerConfig, LayerOrderManager.getInsertPosition(this._map, 'wmts', null, config, this._orderedGroups));

            // Add error handling for failed tile requests
            this._map.on('error', (e) => {
                if (e.sourceId === sourceId) {
                }
            });
        } else {
            this._updateWMTSLayerVisibility(groupId, config, visible);
        }

        return true;
    },

    /**
     * Convert WMTS URL to XYZ tile URL format for Mapbox GL JS
     * @param {string} wmtsUrl - Original WMTS URL
     * @returns {string} - XYZ tile URL
     */
    _convertWMTSToXYZ(wmtsUrl) {
        let xyzUrl = wmtsUrl;

        // Replace WMTS tile matrix parameters with XYZ placeholders
        xyzUrl = xyzUrl.replace(/TileMatrix=\d+/gi, 'TileMatrix={z}');
        xyzUrl = xyzUrl.replace(/TileCol=\d+/gi, 'TileCol={x}');
        xyzUrl = xyzUrl.replace(/TileRow=\d+/gi, 'TileRow={y}');

        // NASA GIBS: Keep EPSG:4326 for better compatibility
        // GIBS doesn't natively store data in EPSG:3857, and many layers
        // are not available for on-the-fly reprojection to Web Mercator

        // For layers that support EPSG:3857, we can try conversion
        if (this._shouldConvertToWebMercator(wmtsUrl, this._currentConfig)) {
            // Convert EPSG:4326 to EPSG:3857 for Web Mercator projection
            xyzUrl = xyzUrl.replace(/epsg4326/gi, 'epsg3857');
            xyzUrl = xyzUrl.replace(/epsg:4326/gi, 'epsg:3857');

            // Update tilematrixset for Web Mercator projection
            if (xyzUrl.includes('tilematrixset=31.25m')) {
                xyzUrl = xyzUrl.replace(/tilematrixset=31\.25m/, 'tilematrixset=GoogleMapsCompatible_Level9');
            } else if (xyzUrl.includes('tilematrixset=15.625m')) {
                xyzUrl = xyzUrl.replace(/tilematrixset=15\.625m/, 'tilematrixset=GoogleMapsCompatible_Level9');
            } else if (!xyzUrl.includes('tilematrixset=GoogleMapsCompatible_Level')) {
                // Default to Level9 for unknown tilematrixsets in Web Mercator
                xyzUrl = xyzUrl.replace(/tilematrixset=[^&]+/, 'tilematrixset=GoogleMapsCompatible_Level9');
            }
        }

        return xyzUrl;
    },

    /**
     * Determine if a WMTS URL should be converted to Web Mercator (EPSG:3857)
     * @param {string} wmtsUrl - Original WMTS URL
     * @param {Object} config - Layer configuration that may override conversion
     * @returns {boolean} - True if conversion should be attempted
     */
    _shouldConvertToWebMercator(wmtsUrl, config = {}) {
        // Check if config explicitly forces projection conversion
        if (config.forceWebMercator === true) {
            return true;
        }
        if (config.forceWebMercator === false) {
            return false;
        }

        // Mapbox GL JS requires Web Mercator (EPSG:3857) tiles
        // So we must attempt conversion for all layers
        // Let individual layers fail gracefully if they don't support EPSG:3857
        return true;
    },

    _updateWMTSLayerVisibility(groupId, config, visible) {
        const layerId = `wmts-layer-${groupId}`;
        if (this._map.getLayer(layerId)) {
            this._map.setLayoutProperty(layerId, 'visibility', visible ? 'visible' : 'none');
        }
        return true;
    },

    _removeWMTSLayer(groupId, config) {
        const sourceId = `wmts-${groupId}`;
        const layerId = `wmts-layer-${groupId}`;

        if (this._map.getLayer(layerId)) {
            this._map.removeLayer(layerId);
        }
        if (this._map.getSource(sourceId)) {
            this._map.removeSource(sourceId);
        }
        return true;
    },

    _updateWMTSLayerOpacity(groupId, config, opacity) {
        // Apply config.opacity as a multiplier if it exists
        const finalOpacity = (config.opacity !== undefined && config.opacity !== 1)
            ? opacity * config.opacity
            : opacity;

        const layerId = `wmts-layer-${groupId}`;
        if (this._map.getLayer(layerId)) {
            this._setOpacityPaint(layerId, 'raster-opacity', finalOpacity);
        }
        return true;
    },

    /**
     * Update WMTS layer with new time-based URL
     */
    _updateWMTSLayerTime(groupId, config, newUrl) {
        const sourceId = `wmts-${groupId}`;
        const source = this._map.getSource(sourceId);

        if (source) {
            // Store current config for URL conversion
            this._currentConfig = config;

            // Convert WMTS URL to XYZ tile format
            const tileUrl = this._convertWMTSToXYZ(newUrl);

            // Remove and re-add source with new URL
            const layerId = `wmts-layer-${groupId}`;
            if (this._map.getLayer(layerId)) {
                this._map.removeLayer(layerId);
            }
            this._map.removeSource(sourceId);

            // Add source with new URL
            const sourceConfig = {
                type: 'raster',
                tileSize: config.tileSize || 256,
                minzoom: config.minzoom || 0,
                maxzoom: config.maxzoom || 22,
                tiles: [tileUrl]
            };

            if (config.attribution) {
                sourceConfig.attribution = config.attribution;
            }

            this._map.addSource(sourceId, withColorKey(sourceConfig, config));

            // Re-add layer
            const layerConfig = this._createLayerConfig({
                id: layerId,
                groupId: groupId,
                source: sourceId,
                style: {
                    ...(this._defaultStyles.raster || {}),
                    ...(config.style || {}),
                    'raster-opacity': config.style?.['raster-opacity'] || config.opacity || this._defaultStyles.raster?.['raster-opacity'] || 1
                },
                visible: true
            }, 'raster');

            this._addLayerWithSlot(layerConfig, LayerOrderManager.getInsertPosition(this._map, 'wmts', null, config, this._orderedGroups));
            LayerOrderManager.logLayerStack(this._map, `After adding WMTS layer: ${config.id}`);

        }
    },
};
