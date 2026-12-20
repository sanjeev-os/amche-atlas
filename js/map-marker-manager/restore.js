export const restoreMethods = {
    async restoreMarkersFromSelectionLayer() {
        if (!window.layerControl) {
            console.warn('[MarkerManager] Layer control not available');
            return false;
        }

        const selectionLayer = window.layerControl._state.groups.find(g => g.id === this._selectionLayerId);
        const markerPoints = (selectionLayer?.geojson?.features || []).filter(f => f.geometry?.type === 'Point');
        if (markerPoints.length === 0) {
            return false;
        }

        // Older shared URLs carry explicit layerId/featureId refs per marker (see
        // UrlManager.parseMarkersFromURL); newer URLs carry only the click location, and
        // the features present there are recovered below by re-querying that point once
        // its layers are ready — exactly as if the user clicked there fresh.
        const withRefs = markerPoints.filter(f => Array.isArray(f.properties?.features) && f.properties.features.length > 0);
        const locationsOnly = markerPoints.filter(f => !Array.isArray(f.properties?.features) || f.properties.features.length === 0);

        // No refs to target specific layers for location-only markers, so stream against
        // the URL's queryable (non-raster) layers instead. Raster/style layers never
        // register with the state manager and can't be queried anyway — see
        // _isQueryableLayerType. Computed up front (before building states below) since
        // location-only states need it as their initial pending-layer set.
        const locationLayerIds = [];
        if (locationsOnly.length > 0) {
            window.layerControl._state.groups.forEach(group => {
                if (group.initiallyChecked && this._isQueryableLayerType(group)) {
                    locationLayerIds.push(group.id);
                }
            });
        }

        // Show a marker at every restored location immediately — the click point is
        // already known, so there's no need to wait for every layer to finish loading
        // before putting a pin down. Each layer that hasn't resolved yet renders as a
        // "Locating…" placeholder badge (see _createPendingLayerBadgeHTML) instead of a
        // generic spinner, and _upsertStreamingMarkerVisual rebuilds the marker in place
        // as each one resolves below — real badges replacing placeholders, always in the
        // inspector's layer order regardless of arrival order.
        const toState = (feature, refs, pendingLayerIds) => {
            const [lng, lat] = feature.geometry.coordinates;
            const state = {
                lngLat: { lng, lat },
                refs: refs || null,
                markerId: null,
                // The id `?markers=` gave this point (UrlManager.parseMarkersFromURL
                // puts it here), so the marker is built under its real name.
                urlId: feature.properties?.urlId || null,
                foundFeatures: [],
                pendingLayerIds: new Set(pendingLayerIds)
            };
            this._upsertStreamingMarkerVisual(state);
            return state;
        };
        const withRefsState = withRefs.map(f => toState(f, f.properties.features || [], (f.properties.features || []).map(r => r.layerId)));
        const locationsOnlyState = locationsOnly.map(f => toState(f, null, locationLayerIds));

        const refLayerIds = new Set();
        withRefsState.forEach(state => state.refs.forEach(ref => refLayerIds.add(ref.layerId)));

        // Track which layers are still pending so a spinner placeholder card can be
        // shown for each, in the same order real feature cards are displayed.
        const pendingLayerIds = this._getAllActiveLayersInInspectorOrder()
            .map(l => l.id)
            .filter(id => refLayerIds.has(id) || locationLayerIds.includes(id));
        window.featureControl?.sendFeatureQueryPending?.(pendingLayerIds);

        const allRestoredFeatures = [];
        const layerResolutions = [];

        // Force "add" mode for the whole streaming window so every marker layers onto
        // the others instead of clearing them, same as _handleMarkerDragEnd re-selecting
        // after a drag.
        const wasSuppressed = this._suppressReplaceClear;
        this._suppressReplaceClear = true;

        try {
            // Ref-based markers: each ref names its own layer, so resolve it as soon as
            // THAT layer is ready instead of waiting on the slowest one in the set.
            refLayerIds.forEach(layerId => {
                layerResolutions.push(this._waitForSingleLayerReady(layerId).then(async () => {
                    for (const state of withRefsState) {
                        const ref = state.refs.find(r => r.layerId === layerId);
                        if (!ref) continue;

                        const restored = await this._restoreFeatureFromRef(ref);
                        if (restored) {
                            const withLngLat = { ...restored, lngLat: state.lngLat };
                            state.foundFeatures.push(withLngLat);
                            allRestoredFeatures.push(withLngLat);

                            await this._stateManager._executeInspectionHandler(restored.feature, layerId, state.lngLat);
                            this._stateManager._emitStateChange('feature-click', {
                                feature: restored.feature,
                                featureId: restored.featureId,
                                layerId,
                                lngLat: state.lngLat,
                                fromURL: true,
                                fromMarkerRestore: true
                            });
                        }
                        state.pendingLayerIds.delete(layerId);
                        this._upsertStreamingMarkerVisual(state);
                        window.featureControl?.sendFeatureQueryResolved?.(layerId);
                    }
                }));
            });

            // Location-only markers: query every pending location against each layer as
            // soon as THAT layer is ready, instead of waiting for every layer in the set.
            locationLayerIds.forEach(layerId => {
                layerResolutions.push(this._waitForSingleLayerReady(layerId).then(async () => {
                    for (const state of locationsOnlyState) {
                        const point = this._map.project([state.lngLat.lng, state.lngLat.lat]);
                        const found = this._stateManager.getFeaturesAtPoint(point, state.lngLat)
                            .filter(f => f.layerId === layerId && this._stateManager.isLayerInteractive(f.layerId));

                        for (const f of found) {
                            const restored = this._selectRestoredFeature(f.feature, f.layerId, state.lngLat);
                            state.foundFeatures.push(restored);
                            allRestoredFeatures.push(restored);

                            await this._stateManager._executeInspectionHandler(restored.feature, layerId, state.lngLat);
                            this._stateManager._emitStateChange('feature-click', {
                                feature: restored.feature,
                                featureId: restored.featureId,
                                layerId,
                                lngLat: state.lngLat,
                                fromURL: true,
                                fromMarkerRestore: true
                            });
                        }
                        state.pendingLayerIds.delete(layerId);
                        this._upsertStreamingMarkerVisual(state);
                        window.featureControl?.sendFeatureQueryResolved?.(layerId);
                    }
                }));
            });

            await Promise.allSettled(layerResolutions);

            // A click also reads the layers that answer for themselves (a style layer's
            // rendered features, an Earth Engine app's grid point table); a restored
            // marker gets the same, in the background so the restore isn't held up.
            [...withRefsState, ...locationsOnlyState]
                .filter(state => state.markerId)
                .forEach(state => this._appendStyleInspection(state.markerId, state.lngLat)
                    .catch(error => console.warn('[MarkerManager] restored marker inspection failed', error)));

            // Every state's pendingLayerIds has been drained to empty by now (each
            // layerId is deleted right before its last _upsertStreamingMarkerVisual
            // call above) — any location where nothing was ever found has already
            // settled into a normal empty/coords marker via that same call, so there's
            // nothing further to do here.
        } finally {
            this._suppressReplaceClear = wasSuppressed;
        }

        if (this._markers.size > 0) {
            this._stateManager._updateLineSortKeys();
        }

        // Notify other listeners (e.g. URL sync) of the full
        // restoration so the status bar with the Clear / Add / Zoom buttons shows. Every
        // marker above was created manually (bypassing the normal click pipeline), so the
        // fromMarkerRestore flag tells _handleSelection not to re-add them — mirrors the
        // event sequence in UrlManager.applySelectionsFromURL. Per-feature 'feature-click'
        // events were already emitted as each one streamed in above; this is just the
        // final consolidated summary.
        if (allRestoredFeatures.length > 0) {
            this._stateManager._emitStateChange('feature-click-multiple', {
                selectedFeatures: allRestoredFeatures,
                clearedFeatures: [],
                fromURL: true,
                fromMarkerRestore: true
            });
        }

        return true;
    },

    /**
     * Select a feature directly in the state manager, bypassing handleFeatureClicks
     * (which would re-trigger the normal click pipeline's _handleSelection listener and
     * create a duplicate marker — restoreMarkersFromSelectionLayer manages its own marker
     * per location via _upsertStreamingMarkerVisual instead). Mirrors the per-feature
     * bookkeeping handleFeatureClicks does internally.
     */
    _selectRestoredFeature(feature, layerId, lngLat) {
        const sm = this._stateManager;
        const featureId = sm._getFeatureId(feature);
        const compositeKey = sm._getCompositeKey(layerId, featureId);
        const alreadySelected = sm._selectedFeatures.has(compositeKey);

        sm._updateFeatureState(compositeKey, { feature, layerId, isSelected: true, lngLat, timestamp: Date.now() });

        if (!alreadySelected) {
            sm._selectedFeatures.add(compositeKey);
            sm._setMapboxFeatureStateAllLayers(featureId, layerId, { selected: true });
        }

        return { featureId, layerId, feature, lngLat };
    },

    /**
     * Wait for a single layer to become queryable — registered with the state manager
     * AND its own Mapbox source loaded — without waiting on any other layer. Lets
     * restoreMarkersFromSelectionLayer stream results in per layer instead of being held
     * back by the slowest one in the set (e.g. a big vector tile or raster layer).
     */
    async _waitForSingleLayerReady(layerId, timeout = 10000) {
        const startTime = Date.now();
        while (!this._stateManager.isLayerRegistered(layerId)) {
            if (Date.now() - startTime > timeout) {
                console.warn(`[MarkerManager] Timeout waiting for layer to register: ${layerId}`);
                return false;
            }
            await new Promise(resolve => setTimeout(resolve, 150));
        }

        const layerConfig = this._stateManager.getLayerConfig(layerId);
        const sourceId = layerConfig?.source || `${layerConfig?.type}-${layerId}`;
        while (!(this._map.getSource(sourceId) && this._map.isSourceLoaded(sourceId))) {
            if (Date.now() - startTime > timeout) {
                console.warn(`[MarkerManager] Timeout waiting for source to load: ${sourceId}`);
                return false;
            }
            await new Promise(resolve => requestAnimationFrame(resolve));
        }
        return true;
    },

    async _restoreFeatureFromRef(ref, retries = 3) {
        const { layerId, featureId } = ref;

        if (!this._stateManager.isLayerRegistered(layerId)) {
            console.warn(`[MarkerManager] Layer ${layerId} not registered`);
            return null;
        }

        const layerConfig = this._stateManager.getLayerConfig(layerId);
        if (!layerConfig) {
            console.warn(`[MarkerManager] Layer config not found for ${layerId}`);
            return null;
        }

        for (let attempt = 0; attempt <= retries; attempt++) {
            try {
                const features = this._map.querySourceFeatures(
                    layerConfig.source || `${layerConfig.type}-${layerId}`,
                    {
                        sourceLayer: layerConfig.sourceLayer
                    }
                );

                const matchingFeature = features.find(f => {
                    const fid = this._stateManager._getFeatureId(f);
                    const rawFid = this._stateManager._extractRawFeatureId(fid);
                    return rawFid === featureId || fid === featureId;
                });

                if (matchingFeature) {
                    const fullFeatureId = this._stateManager._getFeatureId(matchingFeature);
                    const compositeKey = this._stateManager._getCompositeKey(layerId, fullFeatureId);

                    this._stateManager._updateFeatureState(compositeKey, {
                        feature: matchingFeature,
                        layerId,
                        isSelected: true,
                        timestamp: Date.now()
                    });

                    this._stateManager._selectedFeatures.add(compositeKey);
                    this._stateManager._setMapboxFeatureState(fullFeatureId, layerId, { selected: true });

                    return {
                        feature: matchingFeature,
                        featureId: fullFeatureId,
                        layerId
                    };
                }

                if (attempt < retries) {
                    await new Promise(resolve => setTimeout(resolve, 500));
                }
            } catch (error) {
                console.warn(`[MarkerManager] Error restoring feature ${featureId} from layer ${layerId} (attempt ${attempt + 1}):`, error);
                if (attempt < retries) {
                    await new Promise(resolve => setTimeout(resolve, 500));
                }
            }
        }

        console.warn(`[MarkerManager] Feature ${featureId} not found in layer ${layerId}`);
        return null;
    },
};
