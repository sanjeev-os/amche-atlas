import { LayerOrderManager } from '../layer-order-manager.js';
import { withColorKey } from '../raster-color-key.js';

export const wmsMethods = {
    // WMS layer methods
    _createWMSLayer(groupId, config, visible) {
        const sourceId = `wms-${groupId}`;
        const layerId = `wms-layer-${groupId}`;

        if (!this._map.getSource(sourceId)) {
            // Convert WMS URL to tile format for Mapbox GL JS
            const tileUrl = this._convertWMSToTiles(config.url, config.tileSize, config.srs, config);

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

            this._addLayerWithSlot(layerConfig, LayerOrderManager.getInsertPosition(this._map, 'wms', null, config, this._orderedGroups));

            // Add error handling for failed tile requests
            this._map.on('error', (e) => {
                if (e.sourceId === sourceId) {
                }
            });
        } else {
            this._updateWMSLayerVisibility(groupId, config, visible);
        }

        return true;
    },

    /**
     * Convert WMS URL to tile URL format for Mapbox GL JS
     * @param {string} wmsUrl - Original WMS URL
     * @param {number} tileSize - Tile size (default 256)
     * @returns {string} - Tile URL
     */
    _convertWMSToTiles(wmsUrl, tileSize = 256, srs = null, config = {}) {
        // Parse the URL to extract base URL and existing parameters
        const urlParts = wmsUrl.split('?');
        const baseUrl = urlParts[0];
        const searchParams = new URLSearchParams(urlParts[1] || '');

        // Extract parameters (case-insensitive)
        const params = {};
        for (const [key, value] of searchParams.entries()) {
            params[key.toLowerCase()] = value;
        }

        // Determine the SRS/CRS to use
        const targetSrs = srs || params.srs || params.crs || 'EPSG:3857';

        // Determine WMS version
        const version = params.version || '1.1.1';
        const useCRS = version >= '1.3.0';

        // Choose the appropriate bbox placeholder based on SRS
        const bboxPlaceholder = targetSrs === 'EPSG:4326' ? '{bbox-epsg-4326}' : '{bbox-epsg-3857}';

        // Build parameter object with required values
        // TileCache expects parameters in a specific order for cache key generation
        const orderedParams = {
            'styles': params.styles || '',
            'bbox': bboxPlaceholder,
            'format': params.format || 'image/png',
            'service': params.service || 'WMS',
            'version': version,
            'request': params.request || 'GetMap',
            [useCRS ? 'crs' : 'srs']: targetSrs,
            'transparent': params.transparent || 'true',
            'width': tileSize.toString(),
            'height': tileSize.toString(),
            'layers': params.layers || ''
        };

        // Reconstruct URL with ordered parameters
        const paramString = Object.entries(orderedParams)
            .map(([key, value]) => `${key}=${value}`)
            .join('&');

        let tileUrl = `${baseUrl}?${paramString}`;

        // Wrap with proxy if configured
        if (config.proxyUrl) {
            const encodedWmsUrl = encodeURIComponent(tileUrl)
                .replace(/%7Bbbox-epsg-3857%7D/g, '{bbox-epsg-3857}')
                .replace(/%7Bbbox-epsg-4326%7D/g, '{bbox-epsg-4326}');
            const encodedReferer = config.proxyReferer ? encodeURIComponent(config.proxyReferer) : '';
            tileUrl = `${config.proxyUrl}?url=${encodedWmsUrl}`;
            if (config.proxyReferer) {
                tileUrl += `&referer=${encodedReferer}`;
            }
        }

        return tileUrl;
    },

    /**
     * Update WMS layer with new time-based URL
     */
    _updateWMSLayerTime(groupId, config, newUrl) {
        const sourceId = `wms-${groupId}`;
        const source = this._map.getSource(sourceId);

        if (source) {
            // Convert the new time-based URL to tile format
            const tileUrl = this._convertWMSToTiles(newUrl, config.tileSize, config.srs, config);

            // Remove and re-add source with new URL
            const layerId = `wms-layer-${groupId}`;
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

            this._addLayerWithSlot(layerConfig, LayerOrderManager.getInsertPosition(this._map, 'wms', null, config, this._orderedGroups));
        }
    },

    _updateWMSLayerVisibility(groupId, config, visible) {
        const layerId = `wms-layer-${groupId}`;
        if (this._map.getLayer(layerId)) {
            this._map.setLayoutProperty(layerId, 'visibility', visible ? 'visible' : 'none');
        }
        return true;
    },

    _removeWMSLayer(groupId, config) {
        const sourceId = `wms-${groupId}`;
        const layerId = `wms-layer-${groupId}`;

        if (this._map.getLayer(layerId)) {
            this._map.removeLayer(layerId);
        }
        if (this._map.getSource(sourceId)) {
            this._map.removeSource(sourceId);
        }
        return true;
    },

    _updateWMSLayerOpacity(groupId, config, opacity) {
        // Apply config.opacity as a multiplier if it exists
        const finalOpacity = (config.opacity !== undefined && config.opacity !== 1)
            ? opacity * config.opacity
            : opacity;

        const layerId = `wms-layer-${groupId}`;
        if (this._map.getLayer(layerId)) {
            this._setOpacityPaint(layerId, 'raster-opacity', finalOpacity);
        }
        return true;
    },
};
