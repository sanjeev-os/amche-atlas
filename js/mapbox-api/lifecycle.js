export const lifecycleMethods = {
    async refreshLayerNow(groupId, config) {
        if (!config?.url) return false;
        try {
            if (config.type === 'geojson') {
                const sourceId = `geojson-${groupId}`;
                if (!this._map.getSource(sourceId)) return false;
                const response = await fetch(config.url);
                const data = await response.json();
                this._map.getSource(sourceId).setData(this._processGeoJSONData(data));
            } else if (config.type === 'js') {
                const sourceId = `geojson-${groupId}`;
                if (!this._map.getSource(sourceId)) return false;
                const geojson = await this._fetchJsLayerData(config);
                this._map.getSource(sourceId).setData(geojson);
            } else if (config.type === 'csv') {
                const sourceId = `csv-${groupId}`;
                if (!this._map.getSource(sourceId)) return false;
                const response = await fetch(config.url);
                const csvText = await response.text();
                this._map.getSource(sourceId).setData(this._processCSVData(csvText, config.csvParser));
            } else if (config.type === 'sheet') {
                const sourceId = `csv-${groupId}`;
                if (!this._map.getSource(sourceId)) return false;
                const geojson = await this._fetchSheetGeoJSON(config);
                this._map.getSource(sourceId).setData(geojson);
            }
            return true;
        } catch (error) {
            console.error(`Error refreshing layer ${groupId}:`, error);
            return false;
        }
    },

    /**
     * Kick off (fire-and-forget) the network fetch for a sheet/csv layer's
     * remote data ahead of when createLayerGroup would normally reach it in
     * the sequential per-layer add loop (map-layer-controls.js's
     * _initializeAllLayers) — so a slow layer (e.g. a multi-tab Google Sheet)
     * starts loading in parallel with faster layers ahead of it in that
     * sequence, instead of only starting once the loop reaches it.
     * _consumePrefetchedGeoJSON picks up whatever this started (whether
     * still in flight or already resolved) instead of re-fetching.
     */
    prefetchLayerData(config) {
        if (!config?.url || config.data || config.dataSource === 'localStorage') return;
        if (config.type === 'sheet') {
            this._getOrFetchGeoJSON(config.url, () => this._fetchSheetGeoJSON(config)).catch(() => { });
        } else if (config.type === 'csv') {
            this._getOrFetchGeoJSON(config.url, () => this._fetchCSVGeoJSON(config)).catch(() => { });
        }
    },

    _getOrFetchGeoJSON(url, fetcher) {
        if (!this._layerDataPrefetch.has(url)) {
            const promise = fetcher().catch(error => {
                // Don't poison the cache with a rejected promise - let whatever
                // consumes it next (the real creation call, if this was only a
                // speculative prefetch) retry cleanly instead of inheriting the error.
                this._layerDataPrefetch.delete(url);
                throw error;
            });
            this._layerDataPrefetch.set(url, promise);
        }
        return this._layerDataPrefetch.get(url);
    },

    /**
     * Used by the actual layer-creation methods (unlike prefetchLayerData,
     * which only speculatively starts the fetch): reuses a matching in-flight
     * or resolved prefetch if one exists, then evicts it so a later
     * toggle-off/toggle-on of the same layer fetches fresh data again rather
     * than reusing this one indefinitely.
     */
    async _consumePrefetchedGeoJSON(url, fetcher) {
        try {
            return await this._getOrFetchGeoJSON(url, fetcher);
        } finally {
            this._layerDataPrefetch.delete(url);
        }
    },

    /**
     * Cleanup all layer groups and dispose of the API
     */
    cleanup() {
        // Clean up time change event listener
        if (this._timeChangeHandler) {
            try {
                this._map.getContainer().removeEventListener('timechange', this._timeChangeHandler);
                window.removeEventListener('timechange', this._timeChangeHandler);
            } catch (error) {
                console.warn('Failed to remove time change event listener:', error);
            }
            this._timeChangeHandler = null;
        }

        // Clean up all event listeners
        this._eventListeners.forEach((listeners, eventType) => {
            listeners.forEach(listener => {
                try {
                    this._map.off(eventType, listener);
                } catch (error) {
                    console.warn(`Failed to remove event listener for ${eventType}:`, error);
                }
            });
        });

        // Clear all refresh timers
        this._refreshTimers.forEach(timer => clearInterval(timer));
        this._refreshTimers.clear();

        // Clear Planetary Computer mosaic re-registration debounce timers
        if (this._pcMosaicDebounceTimers) {
            this._pcMosaicDebounceTimers.forEach(timer => clearTimeout(timer));
            this._pcMosaicDebounceTimers.clear();
        }
        clearTimeout(this._mosaicViewportDebounceTimer);
        this._mosaicRequests.clear();
        this._mosaicDateRanges.clear();
        this._mosaicRegisteredBbox.clear();

        // Clear caches
        this._layerCache.clear();
        this._sourceCache.clear();
        this._timeBasedLayers.clear();

        // Clean up all layer groups
        this._layerGroups.forEach((groupData, groupId) => {
            this.removeLayerGroup(groupId, groupData.config);
        });

        this._layerGroups.clear();
        this._eventListeners.clear();
        this._map = null;
    },

    // ===========================================
    // MAP QUERY AND INTERACTION METHODS
    // ===========================================
};
