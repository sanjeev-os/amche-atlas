import { guessPropertyKind } from '../mapbox-style-spec.js';
import { localizeTextField } from '../locale-text-field.js';
import { localeManager } from '../locale-manager.js';
import { withFeatureStateDependency } from './symbol-feature-state.js';

export const styleFilterMethods = {
    /**
     * Categorize style properties into paint and layout based on layer type
     * @param {Object} style - Style object with mixed paint/layout properties
     * @param {string} layerType - The layer type (e.g., 'raster', 'fill', 'line')
     * @returns {Object} - Object with separate paint and layout properties
     */
    _categorizeStyleProperties(style, layerType) {
        if (!style || typeof style !== 'object') {
            return { paint: {}, layout: {} };
        }

        const paint = {};
        const layout = {};

        // Get property lists for this layer type
        const layoutProps = [
            ...(this._stylePropertyMapping.layout.common || []),
            ...(this._stylePropertyMapping.layout[layerType] || [])
        ];
        const paintProps = this._stylePropertyMapping.paint[layerType] || [];

        // Categorize each property in the style object
        Object.keys(style).forEach(property => {
            // First check if this property is valid for this layer type
            const isValidForLayerType = this._isPropertyValidForLayerType(property, layerType);
            if (!isValidForLayerType) {
                // Skip invalid properties completely - don't add them to either paint or layout
                return;
            }

            if (layoutProps.includes(property)) {
                layout[property] = style[property];
            } else if (paintProps.includes(property)) {
                paint[property] = style[property];
            } else if (guessPropertyKind(property) === 'layout') {
                // Not in the tables for this layer type - fall back to the
                // shared name-pattern guess (js/mapbox-style-spec.js)
                layout[property] = style[property];
            } else {
                paint[property] = style[property];
            }
        });

        // Rewrite any name-field lookup (however deeply nested inside a
        // step/match/case/... expression) to the current locale's fallback
        // chain - see js/locale-text-field.js. A locale change afterward is
        // re-applied to already-created layers separately (see
        // js/locale-map-sync.js); this only has to get it right at
        // creation time.
        if (layout['text-field'] !== undefined) {
            layout['text-field'] = localizeTextField(layout['text-field'], localeManager.getLanguageCodes());
        }

        return { paint, layout };
    },

    /**
     * Check if a property is valid for a given layer type
     * @param {string} property - The property name
     * @param {string} layerType - The layer type (fill, line, symbol, circle, etc.)
     * @returns {boolean} - True if property is valid for this layer type
     */
    _isPropertyValidForLayerType(property, layerType) {
        // Define invalid property patterns for each layer type
        // Note: text- properties are NOT filtered out because text layers are created separately as symbol type
        const invalidPatterns = {
            symbol: [
                /^fill-/,        // fill-color, fill-opacity, etc.
                /^line-/,        // line-color, line-width, etc.
                /^circle-/       // circle-radius, circle-color, etc.
            ],
            fill: [
                /^fill-extrusion-/, // fill-extrusion-height, fill-extrusion-color, etc.
                /^line-/,        // line-color, line-width, etc.
                /^icon-/,        // icon-image, icon-color, etc.
                /^circle-/,      // circle-radius, circle-color, etc.
                /^text-/,        // text-field, text-color, etc.
                /^symbol-/       // symbol-sort-key, etc.
            ],
            'fill-extrusion': [
                /^fill-(?!extrusion)/, // fill-color, fill-opacity, etc. but not fill-extrusion-*
                /^line-/,        // line-color, line-width, etc.
                /^icon-/,        // icon-image, icon-color, etc.
                /^circle-/,      // circle-radius, circle-color, etc.
                /^text-/,        // text-field, text-color, etc.
                /^symbol-/       // symbol-sort-key, etc.
            ],
            line: [
                /^fill-/,        // fill-color, fill-opacity, etc.
                /^icon-/,        // icon-image, icon-color, etc.
                /^circle-/,      // circle-radius, circle-color, etc.
                /^text-/,        // text-field, text-color, etc.
                /^symbol-/       // symbol-sort-key, etc.
            ],
            circle: [
                /^fill-/,        // fill-color, fill-opacity, etc.
                /^line-/,        // line-color, line-width, etc.
                /^icon-/,        // icon-image, icon-color, etc.
                /^text-/,        // text-field, text-color, etc.
                /^symbol-/       // symbol-sort-key, etc.
            ]
        };

        const patterns = invalidPatterns[layerType];
        if (!patterns) {
            // For unknown layer types, be permissive
            return true;
        }

        // Check if property matches any invalid pattern
        return !patterns.some(pattern => pattern.test(property));
    },

    /**
     * Filter style properties to only include those valid for the specified layer type
     * @param {Object} style - The complete style object
     * @param {string} layerType - The layer type (fill, line, symbol, circle, etc.)
     * @returns {Object} - Filtered style object
     */
    _filterStyleForLayerType(style, layerType) {
        if (!style || typeof style !== 'object') {
            return {};
        }

        const filteredStyle = {};

        Object.keys(style).forEach(property => {
            if (this._isPropertyValidForLayerType(property, layerType)) {
                filteredStyle[property] = style[property];
            }
        });

        return filteredStyle;
    },

    /**
     * Add a layer to the map with proper slot or position handling
     * Reference: https://docs.mapbox.com/mapbox-gl-js/api/map/#map#addlayer
     * @param {Object} layerConfig - Layer configuration object
     * @param {string|null} insertPosition - Slot name ('bottom', 'middle', 'top') or layer ID to insert before
     */
    _addLayerWithSlot(layerConfig, insertPosition) {
        // Check if insertPosition is a slot name
        const slotNames = ['bottom', 'middle', 'top'];
        const layer = withFeatureStateDependency(layerConfig);

        if (insertPosition && slotNames.includes(insertPosition)) {
            // Use slot-based insertion
            // Reference: https://docs.mapbox.com/style-spec/reference/layers/#layer-properties
            layer.slot = insertPosition;
            this._map.addLayer(layer);
        } else if (insertPosition) {
            // Use traditional beforeId insertion
            this._map.addLayer(layer, insertPosition);
        } else {
            // No position specified, append to end
            this._map.addLayer(layer);
        }
    },

    /**
     * Create layer configuration with properly categorized paint/layout properties
     * @param {Object} config - Layer configuration
     * @param {string} layerType - The layer type
     * @returns {Object} - Layer configuration with separated paint/layout
     */
    _createLayerConfig(config, layerType) {
        // Secondary style variants are pure overlays — they should not inherit
        // defaults from `_defaults.json` (only the base variant does).
        const applyDefaults = config.applyDefaults !== false;
        const defaultStyles = applyDefaults ? this._getDefaultStylesForLayerType(layerType) : {};

        // Intelligently merge user styles with defaults (preserving feature-state logic)
        const mergedStyles = this._intelligentStyleMerge(config.style || {}, defaultStyles);

        const { paint, layout } = this._categorizeStyleProperties(mergedStyles, layerType);

        const layerConfig = {
            id: config.id,
            type: layerType,
            source: config.source,
            layout: {
                visibility: config.initiallyChecked !== false ? 'visible' : 'none',
                ...layout
            },
            paint: paint
        };

        // Add optional properties
        if (config['source-layer']) {
            layerConfig['source-layer'] = config['source-layer'];
        }
        if (config.filter) {
            layerConfig.filter = config.filter;
        }
        // Always add metadata for layer ordering, merging with any existing metadata
        layerConfig.metadata = {
            ...(config.metadata || {}),
            groupId: config.groupId || config.id,
            layerType: layerType
        };
        // Captured so updateSymbolLayerIconSizes can double it for selected
        // features later - icon-size itself can't be a feature-state
        // expression since that's a layout property.
        if (layerType === 'symbol' && layout['icon-image'] && typeof layout['icon-size'] === 'number') {
            layerConfig.metadata.baseIconSize = layout['icon-size'];
        }
        if (config.minzoom !== undefined) {
            layerConfig.minzoom = config.minzoom;
        }
        if (config.maxzoom !== undefined) {
            layerConfig.maxzoom = config.maxzoom;
        }

        return layerConfig;
    },

    /**
     * Get default styles for a specific layer type
     * @param {string} layerType - The layer type (fill, line, symbol, circle, etc.)
     * @returns {Object} - Default styles for this layer type
     */
    _getDefaultStylesForLayerType(layerType) {
        if (!this._defaultStyles || !this._defaultStyles.vector) {
            return {};
        }

        // Map layer types to default style categories
        const styleMap = {
            'fill': this._defaultStyles.vector.fill || {},
            'fill-extrusion': this._defaultStyles.vector['fill-extrusion'] || {},
            'line': this._defaultStyles.vector.line || {},
            'symbol': this._defaultStyles.vector.text || {},
            'circle': this._defaultStyles.vector.circle || {},
            'raster': this._defaultStyles.raster || {}
        };

        return styleMap[layerType] || {};
    },
};
