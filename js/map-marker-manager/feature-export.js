import { reassembleTiledFeatures, tileFragmentKey, isMergeableGeometry, mergeFeatureFragments, mergeFragmentGeometries } from '../tile-fragment-assembler.js';

export const featureExportMethods = {
    /**
     * Shortcut export triggered from the layer actions menu in a marker badge.
     * "export-selected" exports only the single feature the menu was opened
     * from; "export-layer" pulls the layer's entire source dataset (not just
     * what is in view), regardless of selection.
     *
     * Either way the features are reassembled from their vector tile fragments
     * first (see _assembleTiledFeature) - a feature clipped across tiles is
     * several features to the map, and writing out only the piece that was
     * clicked is what "Export Selected" used to do.
     */
    async _handleLayerExportAction(action, format, layerId, featureData, options = {}) {
        const exportControl = window.exportControl;
        if (!exportControl || !layerId || !format) return;

        const config = { format, exportSelectedOnly: true, ...options };
        const layerConfig = this._stateManager.getLayerConfig(layerId);

        if (action === 'export-selected') {
            if (!featureData) return;
            let feature;
            try {
                feature = JSON.parse(decodeURIComponent(featureData));
            } catch (err) {
                console.warn('[MapMarkerManager] Could not parse feature for export:', err);
                return;
            }
            config.customSelectedFeatures = [{
                feature: this._assembleTiledFeature(feature, layerId, layerConfig),
                layerId,
                layerConfig
            }];
        }

        if (action === 'export-layer') {
            config.exportLayerId = layerId;
        }

        await exportControl._handleExport(config);
    },

    /**
     * "Export Selected As KML" from the shortcut menus - every feature selected
     * across every layer, rather than the one feature a marker's own export
     * acts on. Each is reassembled from its tile fragments the same way (see
     * _assembleTiledFeature), so a multipolygon selected at a tile boundary
     * still writes out whole.
     */
    async exportSelectedFeatures(format = 'kml') {
        const exportControl = window.exportControl;
        if (!exportControl) return;

        const selected = exportControl._getSelectedFeatures();
        if (selected.length === 0) return;

        await exportControl._handleExport({
            format,
            exportSelectedOnly: true,
            customSelectedFeatures: selected.map(item => ({
                ...item,
                feature: this._assembleTiledFeature(
                    typeof item.feature?.toJSON === 'function' ? item.feature.toJSON() : item.feature,
                    item.layerId,
                    item.layerConfig
                )
            }))
        });
    },

    /** Every feature the layer's source currently has decoded, or []. */
    _querySourceFeatures(layerId, layerConfig) {
        const sourceId = layerConfig?.source || `${layerConfig?.type}-${layerId}`;
        try {
            return this._map.querySourceFeatures(sourceId, { sourceLayer: layerConfig?.sourceLayer }) || [];
        } catch (err) {
            console.warn(`[MapMarkerManager] Could not query features for layer "${layerId}":`, err);
            return [];
        }
    },

    /**
     * A vector tile carries only the part of a feature that falls inside it, so
     * one multipolygon spanning several tiles reaches the map as several
     * fragments and the clicked one is just the piece under the cursor.
     * Re-query the source and stitch every fragment of the same feature back
     * together, so "Export Selected" writes the whole thing.
     *
     * Only fragments in tiles the map has already loaded can be found - a
     * feature reaching beyond the viewport still exports only as much of itself
     * as has been decoded.
     */
    _assembleTiledFeature(feature, layerId, layerConfig) {
        const key = this._tileFragmentKey(feature);
        if (!key || !this._isMergeableGeometry(feature?.geometry?.type)) return feature;

        const fragments = this._querySourceFeatures(layerId, layerConfig)
            .filter(f => this._tileFragmentKey(f) === key)
            .map(f => (typeof f.toJSON === 'function' ? f.toJSON() : f));

        return this._mergeFeatureFragments([feature, ...fragments]);
    },

    _reassembleTiledFeatures(sourceFeatures) {
        return reassembleTiledFeatures(sourceFeatures);
    },

    _tileFragmentKey(feature) {
        return tileFragmentKey(feature);
    },

    _isMergeableGeometry(type) {
        return isMergeableGeometry(type);
    },

    _mergeFeatureFragments(fragments) {
        return mergeFeatureFragments(fragments);
    },

    _mergeFragmentGeometries(geometries) {
        return mergeFragmentGeometries(geometries);
    },
};
