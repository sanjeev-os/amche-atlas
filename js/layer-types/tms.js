import { LayerOrderManager } from '../layer-order-manager.js';
import { withColorKey } from '../raster-color-key.js';
import { pmtilesSourceUrl } from '../mapbox-api/providers.js';

export const tmsMethods = {
    // TMS layer methods
    _createTMSLayer(groupId, config, visible) {
        const sourceId = `tms-${groupId}`;
        const layerId = `tms-layer-${groupId}`;

        if (!this._map.getSource(sourceId)) {
            const sourceConfig = {
                type: 'raster',
                tileSize: 256,
                minzoom: config.minzoom || 0,
                maxzoom: config.maxzoom || 22
            };

            if (config.scheme) {
                sourceConfig.scheme = config.scheme;
            }

            if (config.url.startsWith('mapbox://')) {
                sourceConfig.url = config.url;
            } else if (/\.pmtiles(\?|$)/.test(config.url)) {
                Object.assign(sourceConfig, pmtilesSourceUrl(config));
                delete sourceConfig.minzoom;
                delete sourceConfig.maxzoom;
                if (config.minzoom !== undefined) sourceConfig.minzoom = config.minzoom;
                if (config.maxzoom !== undefined) sourceConfig.maxzoom = config.maxzoom;
            } else {
                let tileUrl = config.url;

                // Wrap with proxy if configured
                if (config.proxyUrl) {
                    const encodedTileUrl = encodeURIComponent(tileUrl)
                        .replace(/%7Bz%7D/g, '{z}')
                        .replace(/%7Bx%7D/g, '{x}')
                        .replace(/%7By%7D/g, '{y}');
                    tileUrl = `${config.proxyUrl}?url=${encodedTileUrl}`;
                    if (config.proxyReferer) {
                        const encodedReferer = encodeURIComponent(config.proxyReferer);
                        tileUrl += `&referer=${encodedReferer}`;
                    }
                }

                sourceConfig.tiles = [tileUrl];
            }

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

            this._addLayerWithSlot(layerConfig, LayerOrderManager.getInsertPosition(this._map, 'tms', null, config, this._orderedGroups));

            if (config.geojson && visible) {
                this._addSimpleStyleGeoJSONOverlay(groupId, config.geojson, visible);
            }
        } else {
            this._updateTMSLayerVisibility(groupId, config, visible);
        }

        return true;
    },

    _updateTMSLayerVisibility(groupId, config, visible) {
        const layerId = `tms-layer-${groupId}`;
        if (this._map.getLayer(layerId)) {
            this._map.setLayoutProperty(layerId, 'visibility', visible ? 'visible' : 'none');
        }

        if (config.geojson) {
            const geojsonSourceId = `geojson-overlay-${groupId}`;
            if (visible && !this._map.getSource(geojsonSourceId)) {
                this._addSimpleStyleGeoJSONOverlay(groupId, config.geojson, visible);
            } else {
                this._updateSimpleStyleGeoJSONOverlayVisibility(groupId, visible);
            }
        }

        return true;
    },

    _removeTMSLayer(groupId, config) {
        const sourceId = `tms-${groupId}`;
        const layerId = `tms-layer-${groupId}`;

        if (this._map.getLayer(layerId)) {
            this._map.removeLayer(layerId);
        }
        if (this._map.getSource(sourceId)) {
            this._map.removeSource(sourceId);
        }

        if (config.geojson) {
            this._removeSimpleStyleGeoJSONOverlay(groupId);
        }

        return true;
    },

    _updateTMSLayerOpacity(groupId, config, opacity) {
        // Apply config.opacity as a multiplier if it exists
        const finalOpacity = (config.opacity !== undefined && config.opacity !== 1)
            ? opacity * config.opacity
            : opacity;

        const layerId = `tms-layer-${groupId}`;
        if (this._map.getLayer(layerId)) {
            this._setOpacityPaint(layerId, 'raster-opacity', finalOpacity);
        }
        return true;
    },

    /**
     * Update TMS layer with new time-based URL
     */
    _updateTMSLayerTime(groupId, config, newUrl) {
        const sourceId = `tms-${groupId}`;
        const source = this._map.getSource(sourceId);

        if (source) {
            // Remove and re-add source with new URL
            const layerId = `tms-layer-${groupId}`;
            let visible = true;
            let opacity;
            let aboveId;
            if (this._map.getLayer(layerId)) {
                visible = this._map.getLayoutProperty(layerId, 'visibility') !== 'none';
                opacity = this._map.getPaintProperty(layerId, 'raster-opacity');
                const stack = this._map.getStyle().layers;
                const index = stack.findIndex(layer => layer.id === layerId);
                aboveId = stack.slice(index + 1).find(layer => layer.slot === stack[index]?.slot)?.id;
                this._map.removeLayer(layerId);
            }
            this._map.removeSource(sourceId);

            let tileUrl = newUrl;

            // Wrap with proxy if configured
            if (config.proxyUrl) {
                const encodedTileUrl = encodeURIComponent(tileUrl)
                    .replace(/%7Bz%7D/g, '{z}')
                    .replace(/%7Bx%7D/g, '{x}')
                    .replace(/%7By%7D/g, '{y}');
                tileUrl = `${config.proxyUrl}?url=${encodedTileUrl}`;
                if (config.proxyReferer) {
                    const encodedReferer = encodeURIComponent(config.proxyReferer);
                    tileUrl += `&referer=${encodedReferer}`;
                }
            }

            // Add source with new URL
            const sourceConfig = {
                type: 'raster',
                tileSize: 256,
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
                    'raster-opacity': opacity ?? (config.style?.['raster-opacity'] || config.opacity || this._defaultStyles.raster?.['raster-opacity'] || 1)
                },
                initiallyChecked: visible
            }, 'raster');

            this._addLayerWithSlot(layerConfig, LayerOrderManager.getInsertPosition(this._map, 'tms', null, config, this._orderedGroups));
            if (aboveId) this._map.moveLayer(layerId, aboveId);
            LayerOrderManager.logLayerStack(this._map, `After adding TMS layer: ${config.id}`);

        }
    },
};
