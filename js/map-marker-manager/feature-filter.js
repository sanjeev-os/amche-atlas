export const featureFilterMethods = {
    /**
     * Records a layer's filter exactly once, the first time this session
     * ever touches it - both the real filter already sitting on each of its
     * style layers, and whatever `filter` its own config carried (or didn't)
     * - so however many times a property pick rewrites either afterward,
     * _restoreOriginalLayerFilter always has the layer's true starting
     * point (not just "no filter") to put back.
     */
    _saveOriginalLayerFilter(layerId) {
        if (!this._originalLayerFilters) this._originalLayerFilters = new Map();
        if (this._originalLayerFilters.has(layerId)) return;

        const perSubLayer = new Map();
        this._getMapboxSubLayerIds(layerId).forEach(subLayerId => {
            let filter = null;
            try {
                filter = this._map.getFilter(subLayerId) ?? null;
            } catch (e) {
                // Layer may not exist yet, or getFilter isn't supported on it.
            }
            perSubLayer.set(subLayerId, filter);
        });

        this._originalLayerFilters.set(layerId, {
            perSubLayer,
            groupFilter: this._getLayerGroup(layerId)?.filter
        });
    },

    /**
     * Puts back whatever filter a layer had before a property pick ever
     * touched it - on the map itself, and on its config entry (so a
     * restored layer stops carrying a `filter` the URL would otherwise keep
     * re-sharing, see _applyFeatureFilter).
     */
    _restoreOriginalLayerFilter(layerId) {
        const saved = this._originalLayerFilters?.get(layerId);
        if (!saved) return;

        saved.perSubLayer.forEach((filter, subLayerId) => {
            try {
                this._map.setFilter(subLayerId, filter);
            } catch (e) {
                // Layer may have been removed from the map since.
            }
        });

        const group = this._getLayerGroup(layerId);
        if (group) {
            if (saved.groupFilter === undefined) delete group.filter;
            else group.filter = saved.groupFilter;
        }
    },

    /**
     * Applies (`conditions.length > 0`) or clears (back to the original -
     * see _restoreOriginalLayerFilter) the quick property filter for a
     * layer's every real style layer, and mirrors it onto the layer's own
     * config entry (`group.filter`) so it's a real, sharable property of the
     * layer rather than a Mapbox-only side effect - url-manager.js already
     * serializes any non-default `filter` on a layer's config into the
     * `?layers=` URL the same way it already does for `opacity` (see
     * docs/API.md), so this alone is what makes the filter link-shareable.
     * No-ops quietly with nothing to filter (no map yet, e.g. in a unit
     * test, or a layer that isn't actually on the map any more).
     */
    _applyFeatureFilter(layerId, conditions) {
        if (!this._map || !layerId) return;
        const subLayerIds = this._getMapboxSubLayerIds(layerId);
        if (!subLayerIds.length) return;

        this._saveOriginalLayerFilter(layerId);

        if (!conditions.length) {
            this._restoreOriginalLayerFilter(layerId);
            this._activeFeatureFilterLayerId = null;
            window.urlManager?.updateURL({ updateLayers: true });
            return;
        }

        const filter = ['all', ...conditions.map(({ key, value }) => ['==', ['get', key], value])];
        subLayerIds.forEach(subLayerId => {
            try {
                this._map.setFilter(subLayerId, filter);
            } catch (e) {
                console.warn(`[MapMarkerManager] Could not set filter on "${subLayerId}":`, e);
            }
        });
        const group = this._getLayerGroup(layerId);
        if (group) group.filter = filter;
        this._activeFeatureFilterLayerId = layerId;
        window.urlManager?.updateURL({ updateLayers: true });
    },

    /**
     * Live-only preview of the filter a feature's row would commit if it were
     * clicked open (see _attachFeatureRowActionHandlers, whose `applyConditions()`
     * narrows the layer to just this feature's `inspect.id` the moment its
     * details actually open) - narrows the map to just this one feature the
     * same way, but only on the map (via setFilter), never touching the
     * layer's own config or the URL. Lets hovering a row preview what
     * expanding it would isolate on the map without committing to it.
     *
     * Skipped entirely when this feature's own layer already has a real,
     * committed filter open (another row of the same layer expanded) -
     * otherwise hovering a sibling row would silently overwrite that open
     * row's filter, and there'd be no way back to it: cancelling the preview
     * only ever restores the layer's pre-session filter (see
     * _cancelFeatureIdFilterPreview), not whatever a still-open row committed.
     */
    _previewFeatureIdFilter(f) {
        if (!f || !this._map || !f.layerId) return;
        if (this._activeFeatureFilterLayerId === f.layerId) return;
        const layerConfig = this._stateManager.getLayerConfig(f.layerId);
        const idField = layerConfig?.inspect?.id || null;
        const properties = f.feature?.properties || {};
        if (!idField || properties[idField] === undefined) return;

        this._saveOriginalLayerFilter(f.layerId);
        const filter = ['all', ['==', ['get', idField], properties[idField]]];
        this._getMapboxSubLayerIds(f.layerId).forEach(subLayerId => {
            try {
                this._map.setFilter(subLayerId, filter);
            } catch (e) {
                // Layer may have been removed from the map since.
            }
        });
    },

    /**
     * Reverts _previewFeatureIdFilter's preview - unless this feature's own
     * row is the one actually expanded right now, in which case its filter
     * was really committed (not just previewed) and must be left alone.
     */
    _cancelFeatureIdFilterPreview(f) {
        if (!f || !this._map || !f.layerId) return;
        if (this._activeFeatureFilterLayerId === f.layerId) return;
        this._restoreOriginalLayerFilter(f.layerId);
    },
};
