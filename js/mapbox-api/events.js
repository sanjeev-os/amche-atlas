export const eventsMethods = {
    /**
     * Add event listener to the map
     * @param {string} type - Event type
     * @param {Function} listener - Event listener function
     * @param {Object} layerIdOrOptions - Layer ID or options object
     */
    on(type, listener, layerIdOrOptions) {
        // Store the listener for cleanup
        if (!this._eventListeners.has(type)) {
            this._eventListeners.set(type, new Set());
        }
        this._eventListeners.get(type).add(listener);

        if (layerIdOrOptions) {
            return this._map.on(type, layerIdOrOptions, listener);
        } else {
            return this._map.on(type, listener);
        }
    },

    /**
     * Remove event listener from the map
     * @param {string} type - Event type
     * @param {Function} listener - Event listener function
     * @param {Object} layerIdOrOptions - Layer ID or options object
     */
    off(type, listener, layerIdOrOptions) {
        // Remove from our tracking
        if (this._eventListeners.has(type)) {
            this._eventListeners.get(type).delete(listener);
        }

        if (layerIdOrOptions) {
            return this._map.off(type, layerIdOrOptions, listener);
        } else {
            return this._map.off(type, listener);
        }
    },

    /**
     * Add one-time event listener to the map
     * @param {string} type - Event type
     * @param {Function} listener - Event listener function
     * @param {Object} layerIdOrOptions - Layer ID or options object
     */
    once(type, listener, layerIdOrOptions) {
        const wrappedListener = (...args) => {
            // Remove from our tracking when it fires
            if (this._eventListeners.has(type)) {
                this._eventListeners.get(type).delete(wrappedListener);
            }
            return listener(...args);
        };

        // Store the wrapped listener for cleanup
        if (!this._eventListeners.has(type)) {
            this._eventListeners.set(type, new Set());
        }
        this._eventListeners.get(type).add(wrappedListener);

        if (layerIdOrOptions) {
            return this._map.once(type, layerIdOrOptions, wrappedListener);
        } else {
            return this._map.once(type, wrappedListener);
        }
    },

    // ===========================================
    // CONTAINER AND DOM METHODS
    // ===========================================

    /**
     * Get the map container element
     * @returns {HTMLElement} Map container
     */
    getContainer() {
        return this._map.getContainer();
    },

    /**
     * Get the map canvas element
     * @returns {HTMLCanvasElement} Map canvas
     */
    getCanvas() {
        return this._map.getCanvas();
    },

    // ===========================================
    // UTILITY METHODS
    // ===========================================

    /**
     * Check if a layer exists on the map
     * @param {string} layerId - Layer ID to check
     * @returns {boolean} True if layer exists
     */
    hasLayer(layerId) {
        return !!this._map.getLayer(layerId);
    },

    /**
     * Check if a source exists on the map
     * @param {string} sourceId - Source ID to check
     * @returns {boolean} True if source exists
     */
    hasSource(sourceId) {
        return !!this._map.getSource(sourceId);
    },

    /**
     * Get a source by ID
     * @param {string} sourceId - Source ID
     * @returns {Object|null} Source object or null if not found
     */
    getSource(sourceId) {
        return this._map.getSource(sourceId);
    },

    /**
     * Get all layer IDs that match a specific pattern or criteria
     * @param {string|RegExp|Function} matcher - String pattern, RegExp, or function to match layers
     * @returns {Array} Array of matching layer IDs
     */
    getMatchingLayerIds(matcher) {
        const style = this.getStyle();
        if (!style.layers) return [];

        return style.layers
            .filter(layer => {
                if (typeof matcher === 'string') {
                    return layer.id.includes(matcher);
                } else if (matcher instanceof RegExp) {
                    return matcher.test(layer.id);
                } else if (typeof matcher === 'function') {
                    return matcher(layer);
                }
                return false;
            })
            .map(layer => layer.id);
    },

    /**
     * Batch update multiple paint properties for a layer
     * @param {string} layerId - Layer ID
     * @param {Object} properties - Object with property names as keys and values as values
     */
    batchSetPaintProperties(layerId, properties) {
        Object.entries(properties).forEach(([property, value]) => {
            this.setPaintProperty(layerId, property, value);
        });
    },

    /**
     * Batch update multiple layout properties for a layer
     * @param {string} layerId - Layer ID
     * @param {Object} properties - Object with property names as keys and values as values
     */
    batchSetLayoutProperties(layerId, properties) {
        Object.entries(properties).forEach(([property, value]) => {
            this.setLayoutProperty(layerId, property, value);
        });
    },
};
