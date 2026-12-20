import { LayerOrderManager } from '../layer-order-manager.js';
import { registerCOGProvider } from '../mapbox-api/providers.js';

export const cogMethods = {
    // COG (Cloud Optimized GeoTIFF) layer methods
    // Uses Mapbox GL JS 3.23+ TileProvider API + a geotiff.js-backed provider
    // module (js/cog-tile-provider.js) that resolves tiles via HTTP range requests.
    _createCOGLayer(groupId, config, visible) {
        if (typeof mapboxgl === 'undefined' || typeof mapboxgl.addTileProvider !== 'function') {
            console.warn(`COG layer "${config.id}" requires Mapbox GL JS 3.23+ TileProvider API`);
            return false;
        }
        registerCOGProvider();

        const sourceId = `cog-${groupId}`;
        const layerId = `cog-layer-${groupId}`;

        if (!this._map.getSource(sourceId)) {
            const sourceConfig = {
                type: 'raster',
                provider: 'cog',
                url: config.url,
                tileSize: config.tileSize || 256,
                minzoom: config.minzoom || 0,
                maxzoom: config.maxzoom || 22,
            };

            if (config.attribution) {
                sourceConfig.attribution = config.attribution;
            }

            this._map.addSource(sourceId, sourceConfig);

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

            this._addLayerWithSlot(layerConfig, LayerOrderManager.getInsertPosition(this._map, 'cog', null, config, this._orderedGroups));

            if (config.geojson && visible) {
                this._addSimpleStyleGeoJSONOverlay(groupId, config.geojson, visible);
            }
        } else {
            this._updateCOGLayerVisibility(groupId, config, visible);
        }

        return true;
    },

    _updateCOGLayerVisibility(groupId, config, visible) {
        const layerId = `cog-layer-${groupId}`;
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

    _removeCOGLayer(groupId, config) {
        const sourceId = `cog-${groupId}`;
        const layerId = `cog-layer-${groupId}`;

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

    _updateCOGLayerOpacity(groupId, config, opacity) {
        const finalOpacity = (config.opacity !== undefined && config.opacity !== 1)
            ? opacity * config.opacity
            : opacity;

        const layerId = `cog-layer-${groupId}`;
        if (this._map.getLayer(layerId)) {
            this._setOpacityPaint(layerId, 'raster-opacity', finalOpacity);
        }
        return true;
    },
};
