import { getPrimaryColor } from '../layer-style-utils.js';
import { LayerOrderManager } from '../layer-order-manager.js';

export const activeLayersMethods = {
    /**
     * Get active layers that are in current view
     */
    _getActiveLayersInView() {
        if (!window.layerControl?._state?.groups) {
            return [];
        }

        const currentBounds = this._map.getBounds();
        const bounds = [
            currentBounds.getWest(),
            currentBounds.getSouth(),
            currentBounds.getEast(),
            currentBounds.getNorth()
        ];

        // Get active layers
        const activeLayers = [];
        window.layerControl._state.groups.forEach((group, index) => {
            const isActive = this._isLayerActive(index);
            if (isActive && group.id) {
                activeLayers.push(group);
            }
        });

        // Filter by view using MapUtils if available
        if (window.MapUtils) {
            return activeLayers.filter(layer => {
                // Check if layer has bbox
                if (!layer.bbox && layer._sourceAtlas && window.layerRegistry) {
                    const atlasMetadata = window.layerRegistry._atlasMetadata?.get(layer._sourceAtlas);
                    if (atlasMetadata?.bbox) {
                        const layerWithAtlasBbox = { ...layer, bbox: atlasMetadata.bbox };
                        return window.MapUtils.isLayerInView(layerWithAtlasBbox, bounds);
                    }
                }
                return window.MapUtils.isLayerInView(layer, bounds);
            });
        }

        return activeLayers;
    },

    /**
     * Check if a layer is currently active
     */
    _isLayerActive(groupIndex) {
        if (!window.layerControl?._sourceControls?.[groupIndex]) {
            return false;
        }

        const $groupControl = $(window.layerControl._sourceControls[groupIndex]);
        const $toggle = $groupControl.find('.toggle-switch input[type="checkbox"]');
        return $toggle.length > 0 && $toggle.prop('checked');
    },

    /**
     * Get all active layers in the same order as inspector display
     */
    _getAllActiveLayersInInspectorOrder() {
        const activeLayers = this._getActiveLayerConfigs();
        const { overlays, basemaps } = LayerOrderManager.getInspectorDisplayOrder(activeLayers);
        return [...overlays, ...basemaps];
    },

    /**
     * Active layer configs, preferring MapFeatureControl's visibility check
     * over the plain checkbox check below. That check falls back to reading
     * actual map layer visibility for `style`/`raster-style-layer` layers
     * (e.g. basemap imagery), which don't necessarily expose a checkbox at a
     * stable index in `_sourceControls`, so relying on the checkbox alone
     * under-counts active layers here.
     */
    _getActiveLayerConfigs() {
        if (window.featureControl?._getActiveLayersFromConfig) {
            return Array.from(window.featureControl._getActiveLayersFromConfig().values()).map(d => d.config);
        }

        if (!window.layerControl?._state?.groups) return [];
        const activeLayers = [];
        window.layerControl._state.groups.forEach((group, index) => {
            if (this._isLayerActive(index) && group.id) {
                activeLayers.push(group);
            }
        });
        return activeLayers;
    },

    /**
     * The color a layer's own paint properties render as - same lookup
     * LayerThumbnail/LayerLegend use (fill, then line, then circle, then
     * symbol text) - so a row's active-state accent matches what the
     * feature-state "selected" highlight looks like on the map itself.
     */
    _getLayerAccentColor(layerId) {
        const layerConfig = this._stateManager.getLayerConfig(layerId);
        if (!layerConfig) return null;
        return getPrimaryColor(layerConfig.style || layerConfig);
    },

    /** The indices of `features`, ordered the way the badge list orders them (LayerOrderManager.getInspectorDisplayOrder). */
    _featuresInInspectorOrder(features) {
        const order = new Map(this._getAllActiveLayersInInspectorOrder().map((l, i) => [l.id, i]));
        const orderOf = (layerId) => order.has(layerId) ? order.get(layerId) : Infinity;

        return (features || [])
            .map((f, index) => ({ f, index, order: orderOf(f.layerId) }))
            .sort((a, b) => a.order - b.order || a.index - b.index);
    },

    /** Whether a layer sits in the basemap section (see LayerIsolationManager). */
    _isLayerBasemap(layerId) {
        const config = this._stateManager?.getLayerConfig?.(layerId);
        return !!(config && Array.isArray(config.tags) && config.tags.includes('basemap'));
    },

    /**
     * Every real Mapbox GL style layer id this app's layer renders as - a
     * config layer often becomes more than one style layer (fill/line/circle
     * passes), all tagged with the same `metadata.groupId` at add time (same
     * pattern map-feature-control-iframe.js's _reorderLayers reads).
     */
    _getMapboxSubLayerIds(layerId) {
        const styleLayers = this._map?.getStyle?.()?.layers || [];
        return styleLayers.filter(l => l.metadata?.groupId === layerId).map(l => l.id);
    },

    /**
     * The live config entry a layer's own controls (opacity slider, compare,
     * this quick filter) all read and write in place - the same group
     * map-feature-control-iframe.js's _updateLayerOpacity mutates, and the
     * same `id`/`_prefixedId`/`_originalId` match shortcut-menu-base.js's
     * own _getGroupElement uses, so this finds a layer under whichever form
     * of its id the caller happens to have.
     */
    _getLayerGroup(layerId) {
        const groups = window.layerControl?._state?.groups;
        if (!groups) return null;
        return groups.find(g => g.id === layerId || g._prefixedId === layerId || g._originalId === layerId) || null;
    },

    /**
     * Order features by the shared layer display order, regardless of the order
     * their layers actually resolved in.
     */
    _sortFeaturesByInspectorOrder(features) {
        const order = new Map(this._getAllActiveLayersInInspectorOrder().map((l, i) => [l.id, i]));
        return [...features].sort((a, b) => {
            const aOrder = order.has(a.layerId) ? order.get(a.layerId) : Infinity;
            const bOrder = order.has(b.layerId) ? order.get(b.layerId) : Infinity;
            return aOrder - bOrder;
        });
    },

    /**
     * Whether a layer group's type is one that (a) actually registers with the state
     * manager and (b) is queryable via queryRenderedFeatures — i.e. worth waiting on
     * before re-querying a restored marker's location. Mirrors the skip conditions in
     * MapLayerControls._registerLayerWithStateManager and MapFeatureStateManager._isRasterLayer.
     */
    _isQueryableLayerType(group) {
        if (!group.type || group.type === 'style') return false;
        const nonQueryableTypes = ['tms', 'wmts', 'img', 'raster-style-layer', 'cog', 'wms'];
        if (nonQueryableTypes.includes(group.type)) return false;
        const isVectorLike = group.type === 'geojson' || group.type === 'vector' || group.type === 'csv' || group.type === 'sheet' || group.type === 'js' || group.type === 'routes';
        if (isVectorLike && (group.inspect === false || group.inspect === null)) return false;
        return true;
    },
};
