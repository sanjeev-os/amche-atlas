import * as markerRegistry from '../marker-registry.js';
import { MARKER_DRAG_CLICK_SUPPRESS_MS } from './constants.js';

export const dragMethods = {
    _handleMarkerDragStart(markerId) {
        this._draggingMarkerId = markerId;
    },

    /**
     * While the marker is being dragged, treat its current position exactly like a
     * mouse hover — query what's beneath it and run it through the same hover
     * pipeline normal map mousemove uses, so the same hover popup/highlight preview
     * follows the marker instead of nothing happening until it's dropped.
     */
    _handleMarkerDrag(marker, markerId) {
        const lngLat = marker.getLngLat();
        const point = this._map.project(lngLat);

        const markerData = this._markers.get(markerId);
        if (markerData) {
            markerData.lngLat = lngLat;
            // Whoever owns this marker follows it live - a route redraws itself
            // under the cursor rather than snapping only on release.
            markerData.onDrag?.(lngLat);
        }

        const interactiveFeatures = this._stateManager.getFeaturesAtPoint(point, lngLat)
            .filter(({ layerId }) => this._stateManager.isLayerInteractive(layerId));

        this._stateManager.handleFeatureHovers(interactiveFeatures, lngLat);
    },

    /**
     * Re-query features at a dragged marker's new position and dispatch them
     * through the same selection pipeline as a map click, so the marker (and its
     * badges) rebuild as if the user had clicked at the drop point.
     *
     * This only touches the dragged marker itself: its own old feature selections
     * are dropped (removeMarker, same scoped cleanup as closing it) and the new
     * ones are added without the usual "replace" clearing a fresh click would do
     * — otherwise moving one marker in a multi-marker selection would wipe out
     * every other marker and feature selected alongside it.
     */
    _handleMarkerDragEnd(marker, markerId) {
        this._draggingMarkerId = null;

        // A marker with an owner keeps its identity: re-querying the drop point
        // would tear this marker down and build a fresh one from whatever
        // happens to be under it, which for a route waypoint would break the
        // route it belongs to. Report the move and stop.
        const owned = this._markers.get(markerId);
        if (owned?.role) {
            owned.lngLat = marker.getLngLat();
            owned.onDragEnd?.(owned.lngLat);
            owned.address = null;
            this._resolveMarkerAddress(markerId);
            if (owned.urlId) {
                const entry = markerRegistry.get(owned.urlId);
                markerRegistry.set(owned.urlId, { ...(entry || { id: owned.urlId, name: '', description: '' }), lng: owned.lngLat.lng, lat: owned.lngLat.lat });
            }
            this._updateSelectionLayer();
            return;
        }

        // Touch browsers fire a phantom click at the drop point shortly after this
        // (see `_suppressClickUntil`'s definition) that would otherwise undo the
        // re-query this method is about to do on its own. Suppress it.
        if (this._isTouch) {
            this._stateManager._suppressClickUntil = Date.now() + MARKER_DRAG_CLICK_SUPPRESS_MS;
        }

        const lngLat = marker.getLngLat();
        const point = this._map.project(lngLat);

        const interactiveFeatures = this._stateManager.getFeaturesAtPoint(point, lngLat)
            .filter(({ layerId }) => this._stateManager.isLayerInteractive(layerId));

        // Moving a marker doesn't make it a different marker: the rebuild below
        // must come back with the same `markers=` id, or dragging would silently
        // renumber it (and break any route referencing it). An owned marker keeps
        // its identity by never being rebuilt at all - see the early return above.
        const identity = this._captureMarkerIdentity(markerId);

        this.removeMarker(markerId);

        const wasSuppressed = this._suppressReplaceClear;
        this._suppressReplaceClear = true;
        this._adoptedIdentity = identity;
        try {
            if (interactiveFeatures.length > 0) {
                this._stateManager.handleFeatureClicks(interactiveFeatures);
            } else {
                this._stateManager.handleFeatureClicks([], lngLat);
            }
        } finally {
            this._suppressReplaceClear = wasSuppressed;
            this._adoptedIdentity = null;
        }
    },

    /**
     * Drag the panel to move the panel: a purely visual drag — a CSS transform
     * on it — that repositions it for readability without ever touching the
     * marker's lngLat.
     *
     * The press is stopped rather than left to bubble, which does double duty:
     * the panel sits inside the marker element mapbox reads its own marker-drag
     * from, so a press that escaped the panel would move the marker and
     * re-query the location on top of this drag. Moving the marker is what the
     * tail is for (see _buildMarkerLeaderHTML).
     */
    _attachBalloonDragHandler(contentEl, markerId) {
        const DRAG_THRESHOLD = 4;
        let startX = 0;
        let startY = 0;
        let offsetX = 0;
        let offsetY = 0;
        let lastDx = 0;
        let lastDy = 0;
        let moved = false;

        const getPoint = (e) => (e.touches && e.touches.length ? e.touches[0] : e);

        // A real mouse drag still ends with mousedown and mouseup sharing the
        // same target regardless of how far the pointer travelled in between,
        // so release fires an ordinary 'click' right after it - a separate
        // event from the mouseup onUp already sees, dispatched fresh from
        // `document` down to whatever's under the pointer. Left unswallowed,
        // that click reads as "the user picked this marker" to addMarker's own
        // click->select listener on the marker element, and selects it - which
        // pins the panel open even once the pointer has moved well clear of it
        // (_syncMarkerContent only collapses an unselected marker on
        // hover-leave). Listening on `document` rather than the marker element
        // matters: a capture listener runs in DOM order regardless of when it
        // was registered, so `document`'s always fires before one on a
        // descendant does - whereas a listener on the marker element itself
        // would run too late, since addMarker's own is attached there first.
        // Added only while a drag is in progress (see onDown/onUp below), and
        // removed a tick after release rather than immediately, so it is still
        // there to catch this specific click before going away.
        const swallowClick = (e) => {
            if (moved) {
                e.stopPropagation();
                e.preventDefault();
                moved = false;
            }
        };

        const onMove = (e) => {
            const point = getPoint(e);
            const dx = point.clientX - startX;
            const dy = point.clientY - startY;
            if (!moved && Math.hypot(dx, dy) > DRAG_THRESHOLD) moved = true;
            if (moved) {
                lastDx = dx;
                lastDy = dy;
                contentEl.style.transform = `translate3d(${offsetX + dx}px, ${offsetY + dy}px, 0)`;
                // The tail follows the panel, re-picking the nearer top corner
                // as it goes - that is the whole reason it is recomputed rather
                // than a fixed shape stuck to one corner.
                this._syncMarkerLeader(contentEl.closest('.selection-marker') || contentEl.parentElement);
                e.preventDefault();
            }
        };

        const onUp = (e) => {
            if (moved) {
                // This event (touchend/mouseup) is what mapbox's own marker
                // drag, and addMarker's touchend->select listener on the marker
                // element, would otherwise see too - both live on/under the
                // marker element, a descendant of `window`, so stopping it here
                // (capture phase, already running on window) reaches them before
                // they do regardless of when their own listeners were attached.
                // Left unstopped, a drag-to-reposition reads as "the user picked
                // this marker" and selects it, pinning the panel open even once
                // the pointer has moved well clear of it (_syncMarkerContent
                // only collapses an unselected marker on hover-leave).
                e?.stopPropagation();

                // Touch browsers can fire a phantom click well after this
                // release - long after `swallowClick` above has already
                // removed itself (a tick later, see onUp's cleanup) - and it
                // can land anywhere, including outside the marker entirely
                // (e.g. the map canvas). `_suppressClickUntil` is the map's own
                // longer-lived guard against that one; this is not a duplicate
                // of it.
                if (this._isTouch) {
                    this._stateManager._suppressClickUntil = Date.now() + MARKER_DRAG_CLICK_SUPPRESS_MS;
                }

                offsetX += lastDx;
                offsetY += lastDy;

                // Kept as a pixel offset from the marker, not as a second map
                // location: the panel belongs to its marker, so it should hold
                // the same place beside it at every zoom. The marker element is
                // what mapbox moves, so the offset needs no upkeep - and it is
                // what `?markers=` carries (see _setMarkerPanelOffset).
                const markerData = this._markers.get(markerId);
                if (markerData) {
                    if (markerData.docked) {
                        this._undockMarkerPanel(markerData);
                        markerData.saved = true;
                        this._showSavedLabel(markerData);
                        this._layoutDockedPanels();
                    }
                    this._setMarkerPanelOffset(markerData, offsetX, offsetY);
                    // Dragging past the point sideways changes which corner faces it.
                    this._rebasePanelAnchor(markerData);
                    offsetX = markerData.panelOffset.x;
                    offsetY = markerData.panelOffset.y;
                    window.urlManager?.updateURL({ updateLayers: true });
                }
            }
            this._stateManager._isDraggingMarkerPanel = false;
            window.removeEventListener('mousemove', onMove, true);
            window.removeEventListener('mouseup', onUp, true);
            window.removeEventListener('touchmove', onMove, true);
            window.removeEventListener('touchend', onUp, true);
            window.removeEventListener('touchcancel', onUp, true);
            // The 'click' this release is about to produce (see `swallowClick`)
            // hasn't been dispatched yet - removing this now would let it
            // through, undoing the whole point of adding it.
            setTimeout(() => document.removeEventListener('click', swallowClick, true), 0);
        };

        const onDown = (e) => {
            // Mapbox reads its own marker drag off the element this panel sits
            // inside, so any press on the panel must never bubble up to it -
            // regardless of whether this press goes on to arm anything below.
            e.stopPropagation();

            // Only the move handle arms a drag - and only once the marker is
            // the one in focus (see _syncIdActions, which is what shows the
            // handle in the first place). The rest of the panel used to drag
            // from anywhere on it; that made an ordinary click on the header
            // too easy to mistake for the start of a drag.
            if (!e.target.closest('.marker-id-move')) return;
            const markerEl = contentEl.closest('.selection-marker');
            if (!markerEl?.classList.contains('marker-selected')) return;

            const point = getPoint(e);
            startX = point.clientX;
            startY = point.clientY;
            moved = false;
            // Restored (or previously dragged) panels start from where they are,
            // not from the default position.
            const stored = this._markers.get(markerId)?.panelOffset;
            if (stored) {
                offsetX = stored.x;
                offsetY = stored.y;
            }
            // The drag tracks via window-level listeners, so the pointer spends most
            // of the gesture directly over the map canvas. Tell the map's own
            // mousemove hover query to stand down for the duration (see the
            // `_isDraggingMarkerPanel` check in map-feature-control-iframe.js) —
            // otherwise it fights the drag for the main thread and flips hover state
            // on whatever feature happens to be underneath.
            this._stateManager._isDraggingMarkerPanel = true;
            this._stateManager.handleMapMouseLeave();
            // Capture phase, not bubble: a release over a feature-badge hits the
            // badge's own touchend handler, which calls stopPropagation() (see
            // _attachBadgeHandlers) and would otherwise stop this touchend from ever
            // bubbling up to window, leaking these listeners permanently — see below.
            window.addEventListener('mousemove', onMove, true);
            window.addEventListener('mouseup', onUp, true);
            window.addEventListener('touchmove', onMove, { passive: false, capture: true });
            window.addEventListener('touchend', onUp, true);
            // Without this, a touch drag interrupted mid-gesture (e.g. the browser
            // reclassifying it as a native page pan partway through, or its touchend
            // landing on a descendant that stops propagation) leaves these window-level
            // listeners attached forever. The next unrelated touch — like panning the
            // map somewhere else entirely — then gets misread as a continuation of
            // this drag, yanking the balloon to wherever that new touch happens to land.
            window.addEventListener('touchcancel', onUp, true);
            document.addEventListener('click', swallowClick, true);
        };

        contentEl.addEventListener('mousedown', onDown);
        contentEl.addEventListener('touchstart', onDown);
    },
};
