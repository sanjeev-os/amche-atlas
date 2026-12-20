import { routeStore } from '../search/route-store.js';

export const selectionMethods = {
    async _handleSelection(data) {
        // Selections restored from a shared URL already had their markers created by
        // restoreMarkersFromSelectionLayer; this event only notifies other listeners
        // (e.g. URL sync), so don't re-create the markers here.
        if (data.fromMarkerRestore) return;

        const features = data.selectedFeatures || [data];
        const lngLat = features[0]?.lngLat;

        if (!lngLat) {
            console.log('[TapDebug] _handleSelection bail: no lngLat', { features });
            return;
        }
        console.log('[TapDebug] _handleSelection -> addMarker', { lngLat, featureCount: features.length });

        // Clear hover marker and marker hover states on selection
        this._clearHoverMarker();
        this._clearAllMarkerHoverStates();

        this._clearUnsavedMarkers();
        // A raster layer (e.g. a regional plan overlay) is very often stacked
        // above/below a vector layer whose fill covers the whole click area
        // (cadastral plots, panchayat boundaries) - that vector feature is
        // what's actually reported here, so raster inspection can't rely on
        // this being an empty click (see _handleEmptyMapClick) to ever run.
        // Append it alongside whatever vector feature(s) were found instead.
        const markerId = this._addClickedMarker(lngLat, features);
        this._appendRasterInspection(markerId, lngLat);
        this._appendStyleInspection(markerId, lngLat);
    },

    /**
     * The marker a map click drops. While a route is selected in the route
     * stack it also joins that route as a temporary last stop - kept if the
     * marker is saved, dropped again if it closes unsaved.
     */
    _addClickedMarker(lngLat, features) {
        // A dragged marker rebuilt at its drop point (_handleMarkerDragEnd hands
        // over its identity) comes through here too - it is a move, not a new stop
        const route = this._routeFilter && !this._adoptedIdentity
            ? routeStore.routes.find(r => r.id === this._routeFilter) : null;
        // Editing the route in Find's open card, the click is a new stop for
        // good: saved, and not selected, so it stays in the card, out of the dock
        if (route && window.mapConsole?.editingRoute?.()) {
            const markerId = this.addMarker(lngLat, features, { dock: true, saved: true, select: false });
            routeStore.addMarkerToRoute(route.id, markerId);
            return markerId;
        }
        const ref = { id: null };
        const options = { dock: false };
        if (route) options.onRemove = () => routeStore.dropTemporaryStop(route.id, ref.id);
        const markerId = this.addMarker(lngLat, features, options);
        ref.id = markerId;
        if (route) routeStore.extendWithTemporaryStop(route.id, markerId, lngLat);
        return markerId;
    },

    async _handleEmptyMapClick(data) {
        const { lngLat } = data;
        if (!lngLat) {
            console.log('[TapDebug] _handleEmptyMapClick bail: no lngLat');
            return;
        }
        console.log('[TapDebug] _handleEmptyMapClick -> addMarker', { lngLat });

        // Clear hover marker and marker hover states on selection
        this._clearHoverMarker();
        this._clearAllMarkerHoverStates();

        this._clearUnsavedMarkers();
        // No vector feature was under the click — the marker otherwise shows
        // layer info only, but the topmost active raster layer can still
        // label this pixel (a legendMap class, or the raw color as a
        // fallback — see _inspectRasterPixel).
        const markerId = this._addClickedMarker(lngLat, []);
        this._appendRasterInspection(markerId, lngLat);
        this._appendStyleInspection(markerId, lngLat);
    },

    /**
     * Dropping a marker replaces the last one, so the map doesn't fill up with
     * every point you looked at - but a marker whose id has been saved is one
     * you named on purpose, so it stays. That is what replaced the old explicit
     * "Multi Select" mode: keeping a marker is now something you say about that
     * marker, not a mode you have to be in beforehand.
     *
     * A drag re-queries its own drop point through this same path, so it sets
     * `_suppressReplaceClear` to keep its neighbours out of it.
     */
    _clearUnsavedMarkers() {
        if (this._suppressReplaceClear) return;

        [...this._markers.entries()]
            .filter(([, markerData]) => !markerData.saved)
            .forEach(([id]) => this.removeMarker(id, { silent: true }));
    },

    _handleBatchHover(data) {
        // Touch devices have no cursor, so this used to be driven by a center-of-screen
        // query that showed an inspect popup there. The draggable inspect marker now
        // covers that use case directly, so hover popups are desktop-only.
        if (this._isTouch) {
            return;
        }

        // Don't update hover markers during map movement (pan/zoom).
        if (this._isMapMoving) {
            return;
        }

        // A marker being repositioned carries its own panel with it, and the
        // drop re-queries the point into that panel - so a hover popup trailing
        // the pointer would only say the same thing twice. The features beneath
        // it still highlight (see _handleMarkerDrag); it is just the popup that
        // has nothing to add.
        if (this._draggingMarkerId) {
            this._clearHoverMarker();
            return;
        }

        // Pointer is over an existing inspect marker (buttons or badges) — those
        // capture the interaction, so don't show a redundant hover popup.
        if (this._pointerOverMarker) {
            this._clearHoverMarker();
            return;
        }

        const hoveredFeatures = data.hoveredFeatures || [];

        if (!hoveredFeatures || hoveredFeatures.length === 0) {
            this._clearHoverMarker();
            this._clearAllMarkerHoverStates();
            return;
        }

        const lngLat = data.lngLat || hoveredFeatures[0]?.lngLat;

        if (!lngLat) {
            this._clearHoverMarker();
            this._clearAllMarkerHoverStates();
            return;
        }

        // Drop hovered features that already have an inspect marker — re-showing them
        // in a hover popup is redundant.
        const markedKeys = new Set();
        this._markers.forEach(markerData => {
            markerData.features.forEach(f => markedKeys.add(`${f.layerId}:${f.featureId}`));
        });
        const freshFeatures = hoveredFeatures.filter(f => !markedKeys.has(`${f.layerId}:${f.featureId}`));

        if (freshFeatures.length === 0) {
            // Everything under the cursor is already marked — highlight the marker
            // instead of showing a redundant hover popup.
            this._clearHoverMarker();
            const matchingMarker = this._findMarkerByFeatures(hoveredFeatures);
            if (matchingMarker) {
                this._setMarkerHoverState(matchingMarker.id, true);
            }
            return;
        }

        // Show hover popup only for the not-yet-marked features.
        this._clearAllMarkerHoverStates();

        const labels = freshFeatures.map(f => {
            const layerConfig = this._stateManager.getLayerConfig(f.layerId);
            const inspectConfig = layerConfig?.inspect || {};
            const labelField = inspectConfig.label || inspectConfig.id || 'id';
            return this._localizedValue(f.feature.properties, labelField) || f.featureId;
        });
        const labelText = labels.join(', ');

        this._showHoverMarker(lngLat, labelText, freshFeatures);
    },

    /**
     * Marker select mode: the marker you last clicked (or just created) is the
     * one in focus, and the only one showing its id actions. Selecting one
     * deselects the rest, so those actions never appear on two markers at once.
     */
    _selectMarker(markerId) {
        this._selectedMarkerId = markerId;

        this._markers.forEach((markerData, id) => {
            const el = markerData.marker?.getElement();
            if (!el) return;
            const selected = id === markerId;
            el.classList.toggle('marker-selected', selected);
            // A marker that loses focus forgets its armed label, so coming back
            // to it starts from the same click-to-focus step.
            if (!selected) delete el.dataset.idArmed;
            this._syncIdActions(el);
            this._syncMarkerContent(el, id);
        });
        this._locationPins?.sync();
    },

    /**
     * Drop duplicate features that share the same layer + feature id. queryRenderedFeatures
     * returns a feature once per tile it intersects, so a feature straddling a tile boundary
     * comes back multiple times and would otherwise render duplicate badges.
     */
    _dedupeFeatures(features) {
        if (!Array.isArray(features)) return features;
        const seen = new Set();
        return features.filter(f => {
            const key = `${f.layerId}:${f.featureId}`;
            if (seen.has(key)) return false;
            seen.add(key);
            return true;
        });
    },
};
