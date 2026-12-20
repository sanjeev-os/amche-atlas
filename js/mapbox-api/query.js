export const queryMethods = {
    /**
     * Query rendered features at a point or within a geometry
     * @param {Array|Object} pointOrGeometry - Point [x, y] or geometry object
     * @param {Object} options - Query options
     * @returns {Array} Array of features
     */
    queryRenderedFeatures(pointOrGeometry, options = {}) {
        try {
            return this._map.queryRenderedFeatures(pointOrGeometry, options);
        } catch (error) {
            // Handle DEM data range errors gracefully
            if (error.message && error.message.includes('out of range source coordinates for DEM data')) {
                return [];
            } else {
                // Re-throw other errors as they might be more serious
                throw error;
            }
        }
    },

    /**
     * Get current map zoom level
     * @returns {number} Current zoom level
     */
    getZoom() {
        return this._map.getZoom();
    },

    /**
     * Get current map center
     * @returns {LngLat} Current center coordinates
     */
    getCenter() {
        return this._map.getCenter();
    },

    /**
     * Ease map to a location with options
     * @param {Object} options - Ease options (center, zoom, duration, offset, etc.)
     */
    easeTo(options) {
        return this._map.easeTo(options);
    },

    /**
     * Fly to a location with options
     * @param {Object} options - Fly options (center, zoom, duration, etc.)
     */
    flyTo(options) {
        return this._map.flyTo(options);
    },

    // ===========================================
    // MAP STYLE AND LAYER INSPECTION METHODS
    // ===========================================

    /**
     * Get the current map style
     * @returns {Object} Current style object
     */
    getStyle() {
        return this._map.getStyle();
    },

    /**
     * Get a specific layer by ID
     * @param {string} layerId - Layer ID
     * @returns {Object|null} Layer object or null if not found
     */
    getLayer(layerId) {
        return this._map.getLayer(layerId);
    },

    /**
     * Get paint property value for a layer
     * @param {string} layerId - Layer ID
     * @param {string} property - Paint property name
     * @returns {*} Property value
     */
    getPaintProperty(layerId, property) {
        return this._map.getPaintProperty(layerId, property);
    },

    /**
     * Get layout property value for a layer
     * @param {string} layerId - Layer ID
     * @param {string} property - Layout property name
     * @returns {*} Property value
     */
    getLayoutProperty(layerId, property) {
        return this._map.getLayoutProperty(layerId, property);
    },

    /**
     * Set paint property for a layer
     * @param {string} layerId - Layer ID
     * @param {string} property - Paint property name
     * @param {*} value - Property value
     */
    setPaintProperty(layerId, property, value) {
        return this._map.setPaintProperty(layerId, property, value);
    },

    /**
     * Set layout property for a layer
     * @param {string} layerId - Layer ID
     * @param {string} property - Layout property name
     * @param {*} value - Property value
     */
    setLayoutProperty(layerId, property, value) {
        return this._map.setLayoutProperty(layerId, property, value);
    },

    // ===========================================
    // FEATURE STATE MANAGEMENT METHODS
    // ===========================================

    /**
     * Set feature state for a specific feature
     * @param {Object} feature - Feature identifier with source and sourceLayer
     * @param {Object} state - State object to set
     */
    setFeatureState(feature, state) {
        return this._map.setFeatureState(feature, state);
    },

    /**
     * Remove feature state for a specific feature
     * @param {Object} feature - Feature identifier with source and sourceLayer
     * @param {string} stateKey - Optional state key to remove (removes all if not specified)
     */
    removeFeatureState(feature, stateKey = null) {
        if (stateKey) {
            return this._map.removeFeatureState(feature, stateKey);
        } else {
            return this._map.removeFeatureState(feature);
        }
    },

    /**
     * Get feature state for a specific feature
     * @param {Object} feature - Feature identifier with source and sourceLayer
     * @returns {Object} Current feature state
     */
    getFeatureState(feature) {
        return this._map.getFeatureState(feature);
    },

    // ===========================================
    // EVENT HANDLING METHODS
    // ===========================================
};
