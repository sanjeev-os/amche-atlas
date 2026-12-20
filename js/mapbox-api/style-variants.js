import { resolveStyleReferences } from '../style-references.js';
import { STYLE_PROPERTY_MAPPING } from '../mapbox-style-spec.js';

export const styleVariantsMethods = {
    /**
     * Split a style object with optional "prefix/property" keys into ordered variants.
     *
     * Keys may be plain (e.g. "line-color") or prefixed (e.g. "overlay/line-color").
     * Each unique prefix becomes a separate variant that creates its own map layer
     * sharing the same source, allowing multi-pass cartography (e.g. casing + centerline).
     *
     * Order: keys are iterated in reverse so the first prefix encountered (= the last
     * one defined in the config) ends up on top. Mapbox renders later-added layers
     * on top, so we return variants in render order — index 0 is at the bottom.
     *
     * Example input:
     *   { "overlay/line-color": "white", "overlay/line-width": 2,
     *     "line-color": "purple", "line-width": 1 }
     *
     * Example output (rendered bottom → top):
     *   [{ prefix: "",        style: { "line-color": "purple", "line-width": 1 } },
     *    { prefix: "overlay", style: { "line-color": "white",  "line-width": 2 } }]
     */
    _parseStyleVariants(style) {
        if (!style || typeof style !== 'object') {
            return [{ prefix: '', style: {} }];
        }

        // Colours that inherit from a constant, another property or another
        // layer ("$name", "@fill-color", "@layer#fill-color") are replaced by
        // what they point at before the style is split into variants, so a
        // reference can cross variant prefixes.
        style = resolveStyleReferences(style);

        const order = []; // Order in which unique prefixes are encountered (reverse iter)
        const byPrefix = new Map(); // prefix → un-prefixed style object
        const keys = Object.keys(style);

        for (let i = keys.length - 1; i >= 0; i--) {
            const key = keys[i];
            const slashIdx = key.indexOf('/');
            const prefix = slashIdx > 0 ? key.substring(0, slashIdx) : '';
            const prop = slashIdx > 0 ? key.substring(slashIdx + 1) : key;

            if (!byPrefix.has(prefix)) {
                byPrefix.set(prefix, {});
                order.push(prefix);
            }
            byPrefix.get(prefix)[prop] = style[key];
        }

        return order.map(prefix => ({ prefix, style: byPrefix.get(prefix) }));
    },

    /**
     * Get the ID suffix used to disambiguate map layers for a style variant.
     * Base variant (empty prefix) returns '' so existing layer IDs are preserved.
     */
    /**
     * One filter from the several that can scope a GeoJSON-family layer: the
     * layer config's own `filter`, the clustering exclusion, and the style
     * variant's `<prefix>/filter`. Null when there are none.
     */
    _composeFilters(...filters) {
        const present = filters.filter(f => f !== undefined && f !== null);
        if (!present.length) return null;
        return present.length === 1 ? present[0] : ['all', ...present];
    },

    _getVariantSuffix(prefix) {
        return prefix ? `--${prefix}` : '';
    },

    /**
     * Get all variant prefixes (including '' for base) declared in a config's style.
     * Returns ['' ] when the config has no style or no prefixed keys.
     */
    _getVariantPrefixes(config) {
        if (!config || !config.style) return [''];
        return this._parseStyleVariants(config.style).map(v => v.prefix);
    },

    /**
     * Mapping of Mapbox GL style properties to layer types, from the shared
     * style-spec tables in js/mapbox-style-spec.js.
     */
    _initializeStylePropertyMapping() {
        return STYLE_PROPERTY_MAPPING;
    },
};
