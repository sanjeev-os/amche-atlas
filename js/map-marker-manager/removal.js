import * as markerRegistry from '../marker-registry.js';

export const removalMethods = {
    /**
     * Removes `markerId` but keeps its identity (see _captureMarkerIdentity)
     * staged for the very next addMarker() call to reclaim (see its own
     * `adopted` handling) - used by shortcut-menu-base.js's _ensureMarkerAt
     * when it rebuilds a still-empty marker to carry newly-found features, so
     * that upgrade doesn't silently drop whatever id/name the marker already
     * had. One-shot: the following addMarker() call must be synchronous, the
     * same way _handleMarkerDragEnd's own use of this pattern is.
     */
    removeMarkerKeepingIdentity(markerId) {
        this._adoptedIdentity = this._captureMarkerIdentity(markerId);
        this.removeMarker(markerId);
    },

    /**
     * `silent` skips the marker's `onRemove` callback (see addMarker's
     * `options.onRemove`) — used when this manager's own caller is the one
     * driving the removal (e.g. streetview-control.js tearing down its own
     * tracking pin on panel close) and doesn't need to hear its own echo.
     */
    removeMarker(markerId, { silent = false } = {}) {
        const markerData = this._markers.get(markerId);
        if (!markerData) return;

        if (this._selectedMarkerId === markerId) this._selectedMarkerId = null;

        // Deselect any expanded badges in this marker so the saved view is restored.
        this._deselectMarkerBadges(markerData);

        // Removing the element from the DOM while the pointer sits on it (e.g.
        // hitting its own trash action) doesn't fire a real 'mouseleave', so
        // _pointerOverMarker would otherwise stay stuck true and suppress every
        // hover popup until some other marker's mouseenter/mouseleave cycle reset it.
        const markerEl = markerData.marker?.getElement?.();
        if (markerEl?.matches?.(':hover')) {
            this._pointerOverMarker = false;
        }

        if (markerEl) this._closeAllSummaryDetails(markerEl);

        // An unsaved marker can be destroyed outright the moment it loses
        // focus (see _syncMarkerContent) - it was never a deliberate choice
        // to keep, so any quick property filter a feature row of its left
        // active (_applyFeatureFilter) goes with it too. A saved marker's
        // filter survives its own removal, though: by the time you've named
        // a marker, filtering the layer by one of its properties has become
        // a decision about the layer, not leftover state from a marker that
        // happened to still be open.
        if (!markerData.saved && this._activeFeatureFilterLayerId) {
            this._restoreOriginalLayerFilter(this._activeFeatureFilterLayerId);
            this._activeFeatureFilterLayerId = null;
        }

        // Drop the feature selections anchored at this marker so closing it also
        // clears the highlight (not just the marker dot). Other markers keep their
        // own selections.
        markerData.features.forEach(({ featureId, layerId }) => {
            if (featureId && layerId) {
                this._stateManager._deselectFeature(featureId, layerId);
            }
        });

        markerData.marker.remove();
        markerData.dockObserver?.disconnect();
        this._markers.delete(markerId);
        if (markerData.urlId) markerRegistry.remove(markerData.urlId);
        this._layoutDockedPanels();

        if (this._markers.size > 0) {
            this._currentMarkerIndex = Math.min(this._currentMarkerIndex, this._markers.size - 1);
        }

        // Update selection layer
        this._updateSelectionLayer();

        if (!silent) markerData.onRemove?.();
    },

    clearAllMarkers() {
        const onRemoveCallbacks = [];
        this._markers.forEach((markerData, id) => {
            this._deselectMarkerBadges(markerData);
            const markerEl = markerData.marker?.getElement?.();
            if (markerEl?.matches?.(':hover')) {
                this._pointerOverMarker = false;
            }
            markerData.marker.remove();
            this._markers.delete(id);
            // Same cleanup removeMarker does - without it every cleared marker's
            // id lingers in the registry and reappears in `?markers=`.
            if (markerData.urlId) markerRegistry.remove(markerData.urlId);
            if (markerData.onRemove) onRemoveCallbacks.push(markerData.onRemove);
        });
        this._currentMarkerIndex = 0;
        this._selectedMarkerId = null;

        // Update selection layer
        this._updateSelectionLayer();

        onRemoveCallbacks.forEach(cb => cb());
    },

    /**
     * Update the selection GeoJSON layer with current marker positions
     */
    _updateSelectionLayer() {
        this._locationPins?.sync();
        // Get mapboxAPI from global layerControl if not set
        if (!this._mapboxAPI && window.layerControl?._mapboxAPI) {
            this._mapboxAPI = window.layerControl._mapboxAPI;
        }

        if (!this._mapboxAPI) {
            // Expected transiently during startup: restoreMarkersFromSelectionLayer now
            // renders markers as soon as their location is known, which can be before
            // MapLayerControl.renderToContainer() has finished constructing its MapboxAPI
            // instance. Self-resolves — the next call (as more layers resolve, or any
            // later marker add/remove) succeeds once window.layerControl._mapboxAPI exists.
            return;
        }

        // Create GeoJSON from current markers
        const features = [];
        this._markers.forEach((markerData, markerId) => {
            // Extract feature labels for the name property (or use location if no features)
            const name = this._describeMarkerLabel(markerData);

            // Store feature references for restoration (use raw feature IDs)
            const featureRefs = markerData.features.map(f => {
                const rawFeatureId = this._stateManager._extractRawFeatureId(f.featureId);
                return {
                    layerId: f.layerId,
                    featureId: rawFeatureId
                };
            });

            // Create a point feature at the marker location
            const feature = {
                type: 'Feature',
                geometry: {
                    type: 'Point',
                    coordinates: [markerData.lngLat.lng, markerData.lngLat.lat]
                },
                properties: {
                    id: markerId,
                    name: name,
                    featureCount: markerData.features.length,
                    features: featureRefs,
                    // Where this point is, as ordinary attributes. The address is
                    // resolved asynchronously, so it is absent until the lookup
                    // returns; the coordinates are always known.
                    $coordinates: this._coordinateField(markerData.lngLat).name,
                    ...(markerData.address?.text ? { $address: markerData.address.text } : {})
                }
            };

            features.push(feature);
        });

        const geojson = {
            type: 'FeatureCollection',
            features: features
        };

        // Update the selection layer
        // Until the layer is on the map there is no source to write to: the
        // group's geojson below is what it is built from once it is added
        if (this._map?.getSource?.(`geojson-${this._selectionLayerId}`)) {
            this._mapboxAPI.updateGeoJSONLayerData(this._selectionLayerId, geojson);
        }

        // Also update the layer control's state if available
        if (window.layerControl) {
            const layerGroup = window.layerControl._state.groups.find(g => g.id === this._selectionLayerId);
            if (layerGroup) {
                layerGroup.geojson = geojson;

                // Trigger URL update
                if (window.urlManager) {
                    window.urlManager.updateURL({ updateLayers: true });
                }
            }
        }
    },
};
