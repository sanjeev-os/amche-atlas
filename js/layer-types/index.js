import ConfigManager from '../config-manager.js';
import { resolveGeeApp } from '../gee-app.js';
import { registerPMTilesProvider } from '../mapbox-api/providers.js';

export const indexMethods = {
    /**
     * Create a layer group on the map
     * @param {string} groupId - Unique identifier for the layer group
     * @param {Object} config - Layer configuration object
     * @param {Object} options - Additional options
     * @returns {Promise<boolean>} - Success status
     */
    async createLayerGroup(groupId, config, options = {}) {
        try {
            const { visible = false, currentGroup = null } = options;

            if (this._pendingImport) await this._pendingImport;

            // Fill in fallback title/description/attribution derived from the
            // layer type and source URL. This ensures a minimal config (e.g. an
            // inline layer from the ?layers= URL param) still contributes
            // attribution to the source, so it appears in the attribution bar.
            config = ConfigManager.applyDefaultMetadata(config);

            // Register time-based layers
            if (config.urlTimeParam || config.timeProperty || config.pcMosaicSearch) {
                this._timeBasedLayers.set(groupId, { config, visible });
                if (config.pcMosaicSearch) {
                    this._seedMosaicDateRange(groupId, config);
                }
            } else if (/planetarycomputer\.microsoft\.com\/api\/data\/v1\/mosaic\/[^/]+\/tiles\//.test(config.url || '')) {
                this._registerStaticPlanetaryComputerMosaic(groupId, config);
            }

            switch (config.type) {
                case 'style':
                    return this._createStyleLayer(groupId, config, visible);
                case 'vector':
                    return this._createVectorLayer(groupId, config, visible);
                case 'tms':
                    if (/\.pmtiles(\?|$)/.test(config.url)) await registerPMTilesProvider();
                    return this._createTMSLayer(groupId, config, visible);
                case 'gee-app': {
                    const gee = await resolveGeeApp(config);
                    config._geeName = gee.name;
                    return this._createTMSLayer(groupId, { ...config, url: gee.url }, visible);
                }
                case 'wmts':
                    return this._createWMTSLayer(groupId, config, visible);
                case 'wms':
                    return this._createWMSLayer(groupId, config, visible);
                case 'cog':
                    return this._createCOGLayer(groupId, config, visible);
                case 'geojson':
                    return this._createGeoJSONLayer(groupId, config, visible);
                case 'js':
                    return this._createJsLayer(groupId, config, visible);
                case 'routes':
                    return this._createRoutesLayer(groupId, config, visible);
                case 'overpass':
                    return this._createOverpassLayer(groupId, config, visible);
                case 'arcgis':
                    return this._createArcgisLayer(groupId, config, visible);
                case 'csv':
                    return this._createCSVLayer(groupId, config, visible);
                case 'sheet':
                    return this._createSheetLayer(groupId, config, visible);
                case 'img':
                    return this._createImageLayer(groupId, config, visible);
                case 'raster-style-layer':
                    return this._createRasterStyleLayer(groupId, config, visible);

                case 'layer-group':
                    return this._createLayerGroupToggle(groupId, config, visible);
                default:
                    console.warn(`Unknown layer type: ${config.type}`);
                    return false;
            }
        } catch (error) {
            console.error(`Error creating layer group ${groupId}:`, error);
            return false;
        }
    },

    /**
     * Update layer group visibility
     * @param {string} groupId - Layer group identifier
     * @param {Object} config - Layer configuration
     * @param {boolean} visible - Visibility state
     * @returns {boolean} - Success status
     */
    updateLayerGroupVisibility(groupId, config, visible) {
        try {
            // Update time-based layer visibility tracking
            if ((config.urlTimeParam || config.timeProperty || config.pcMosaicSearch) && this._timeBasedLayers.has(groupId)) {
                const layerInfo = this._timeBasedLayers.get(groupId);
                layerInfo.visible = visible;
                this._timeBasedLayers.set(groupId, layerInfo);
            }

            switch (config.type) {
                case 'style':
                    return this._updateStyleLayerVisibility(groupId, config, visible);
                case 'vector':
                    return this._updateVectorLayerVisibility(groupId, config, visible);
                case 'tms':
                case 'gee-app':
                    return this._updateTMSLayerVisibility(groupId, config, visible);
                case 'wmts':
                    return this._updateWMTSLayerVisibility(groupId, config, visible);
                case 'wms':
                    return this._updateWMSLayerVisibility(groupId, config, visible);
                case 'cog':
                    return this._updateCOGLayerVisibility(groupId, config, visible);
                case 'geojson':
                    return this._updateGeoJSONLayerVisibility(groupId, config, visible);
                case 'js':
                case 'routes':
                    return this._updateGeoJSONLayerVisibility(groupId, config, visible);
                case 'overpass':
                    return this._updateOverpassLayerVisibility(groupId, config, visible);
                case 'arcgis':
                    return this._updateArcgisLayerVisibility(groupId, config, visible);
                case 'csv':
                case 'sheet':
                    return this._updateCSVLayerVisibility(groupId, config, visible);
                case 'img':
                    return this._updateImageLayerVisibility(groupId, config, visible);
                case 'raster-style-layer':
                    return this._updateRasterStyleLayerVisibility(groupId, config, visible);

                case 'layer-group':
                    return this._updateLayerGroupToggleVisibility(groupId, config, visible);
                default:
                    return false;
            }
        } catch (error) {
            console.error(`Error updating layer group visibility ${groupId}:`, error);
            return false;
        }
    },

    removeLayerGroup(groupId, config) {
        try {
            // Clear any refresh timers
            if (this._refreshTimers.has(groupId)) {
                clearInterval(this._refreshTimers.get(groupId));
                this._refreshTimers.delete(groupId);
            }

            // Remove from time-based layers tracking
            if (this._timeBasedLayers.has(groupId)) {
                this._timeBasedLayers.delete(groupId);
            }
            this._mosaicRequests.delete(groupId);
            this._mosaicDateRanges.delete(groupId);
            this._mosaicRegisteredBbox.delete(groupId);
            clearTimeout(this._pcMosaicDebounceTimers?.get(groupId));
            this._pcMosaicDebounceTimers?.delete(groupId);

            switch (config.type) {
                case 'style':
                    return this._removeStyleLayer(groupId, config);
                case 'vector':
                    return this._removeVectorLayer(groupId, config);
                case 'tms':
                case 'gee-app':
                    return this._removeTMSLayer(groupId, config);
                case 'wmts':
                    return this._removeWMTSLayer(groupId, config);
                case 'wms':
                    return this._removeWMSLayer(groupId, config);
                case 'cog':
                    return this._removeCOGLayer(groupId, config);
                case 'geojson':
                    return this._removeGeoJSONLayer(groupId, config);
                case 'js':
                case 'routes':
                    return this._removeGeoJSONLayer(groupId, config);
                case 'overpass':
                    return this._removeOverpassLayer(groupId, config);
                case 'arcgis':
                    return this._removeGeoJSONLayer(groupId, config);
                case 'csv':
                case 'sheet':
                    return this._removeCSVLayer(groupId, config);
                case 'img':
                    return this._removeImageLayer(groupId, config);
                case 'raster-style-layer':
                    return this._removeRasterStyleLayer(groupId, config);

                default:
                    return true; // No-op for unknown types
            }
        } catch (error) {
            console.error(`Error removing layer group ${groupId}:`, error);
            return false;
        }
    },

    updateLayerOpacity(groupId, config, opacity) {
        try {
            switch (config.type) {
                case 'vector':
                    return this._updateVectorLayerOpacity(groupId, config, opacity);
                case 'tms':
                case 'gee-app':
                    return this._updateTMSLayerOpacity(groupId, config, opacity);
                case 'wmts':
                    return this._updateWMTSLayerOpacity(groupId, config, opacity);
                case 'wms':
                    return this._updateWMSLayerOpacity(groupId, config, opacity);
                case 'cog':
                    return this._updateCOGLayerOpacity(groupId, config, opacity);
                case 'geojson':
                    return this._updateGeoJSONLayerOpacity(groupId, config, opacity);
                case 'js':
                case 'routes':
                    return this._updateGeoJSONLayerOpacity(groupId, config, opacity);
                case 'overpass':
                case 'arcgis':
                    return this._updateGeoJSONLayerOpacity(groupId, config, opacity);
                case 'img':
                    return this._updateImageLayerOpacity(groupId, config, opacity);
                case 'raster-style-layer':
                    return this._updateRasterStyleLayerOpacity(groupId, config, opacity);
                default:
                    return false;
            }
        } catch (error) {
            console.error(`Error updating layer opacity ${groupId}:`, error);
            return false;
        }
    },
};
