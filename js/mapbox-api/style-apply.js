import { GEOJSON_FAMILY_TYPES } from './providers.js';

export const styleApplyMethods = {
    _applyStyleProperties(layerId, style) {
        const existingLayer = this._map.getLayer(layerId);
        const layerType = existingLayer.type;
        const { paint, layout } = this._categorizeStyleProperties(style, layerType);

        Object.entries(paint).forEach(([property, value]) => {
            try {
                this._map.setPaintProperty(layerId, property, value);
            } catch (error) {
                console.warn(`Failed to set paint property ${property} on layer ${layerId}:`, error);
            }
        });

        Object.entries(layout).forEach(([property, value]) => {
            if (property !== 'visibility') {
                try {
                    this._map.setLayoutProperty(layerId, property, value);
                } catch (error) {
                    console.warn(`Failed to set layout property ${property} on layer ${layerId}:`, error);
                }
            }
        });
    },

    /**
     * Apply an edited style object to a layer group's already-rendered map
     * layers - the live preview behind the layer editor (map-creator.html)'s Style controls.
     *
     * Each style variant ("overlay/line-color") paints its own map layer, so a
     * variant's properties go only to the sublayers carrying its suffix, and
     * each sublayer gets the same filter + default merge _createLayerConfig
     * applied when the layer was built - so a default that branches on
     * feature-state keeps this layer's hover/selection highlight, and a
     * property in `resetProperties` (one the style editor removed) falls back
     * to the atlas default rather than the bare style-spec one.
     *
     * Only repaints layers that exist: a property needing a pass the group
     * never created (text-field on a layer with no symbol pass) shows up when
     * the config is re-added, not here.
     *
     * @param {string} groupId - Layer group identifier
     * @param {Object} config - Layer configuration carrying the edited style
     * @param {string[]} resetProperties - Style keys to clear
     * @returns {boolean} - Success status
     */
    applyLayerGroupStyle(groupId, config, resetProperties = []) {
        if (!this._map || !config) return false;

        const variants = this._parseStyleVariants(config.style)
            .map(variant => ({ ...variant, suffix: this._getVariantSuffix(variant.prefix) }))
            .sort((a, b) => b.suffix.length - a.suffix.length);
        const baseVariant = variants.find(variant => !variant.suffix);

        const resets = new Map();
        resetProperties.forEach(key => {
            const slashIdx = key.indexOf('/');
            const prefix = slashIdx > 0 ? key.substring(0, slashIdx) : '';
            const property = slashIdx > 0 ? key.substring(slashIdx + 1) : key;
            if (!resets.has(prefix)) resets.set(prefix, {});
            resets.get(prefix)[property] = undefined;
        });

        this.getLayerGroupIds(groupId, config).forEach(layerId => {
            const mapLayer = this._map.getLayer(layerId);
            if (!mapLayer) return;

            // Cluster layers paint from the clustering options rather than the
            // layer's own style (see createLayerGroup), so leave them alone.
            if (/-clusters$|-cluster-count$/.test(layerId)) return;

            const variant = variants.find(v => v.suffix && layerId.endsWith(v.suffix)) || baseVariant;
            if (!variant) return;

            const variantStyle = this._filterStyleForLayerType({
                ...(resets.get(variant.prefix) || {}),
                ...variant.style
            }, mapLayer.type);

            // Secondary variants are pure overlays and take no defaults, the
            // same way _createLayerConfig treats them.
            const defaultStyles = variant.prefix ? {} : this._getDefaultStylesForLayerType(mapLayer.type);

            this._applyStyleProperties(layerId, this._intelligentStyleMerge(variantStyle, defaultStyles));

            // GeoJSON-family layers carry their filters on the map layers, so an
            // edited layer or overlay filter is re-applied here too.
            if (GEOJSON_FAMILY_TYPES.has(config.type) && typeof mapLayer.source === 'string' && mapLayer.source.startsWith('geojson-')) {
                const unclustered = config.clustered ? ['!', ['has', 'point_count']] : null;
                try {
                    this._map.setFilter(layerId, this._composeFilters(config.filter, unclustered, variant.style.filter));
                } catch (error) {
                    console.warn(`Failed to update filter for ${layerId}:`, error);
                }
            }
        });

        return true;
    },

    _updateLayerVisibility(layers, isVisible) {
        layers.forEach(layerId => {
            if (this._map.getLayer(layerId)) {
                this._map.setLayoutProperty(
                    layerId,
                    'visibility',
                    isVisible ? 'visible' : 'none'
                );
            }
        });
    },
};
