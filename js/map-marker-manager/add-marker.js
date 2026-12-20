import * as markerRegistry from '../marker-registry.js';
import {
    MARKER_ANCHOR_GAP,
    MARKER_PANEL_BG,
    MARKER_PANEL_BORDER,
    MARKER_PANEL_SHADOW,
    MARKER_BODY_MAX_HEIGHT
} from './constants.js';

export const addMarkerMethods = {
    addMarker(lngLat, features, options = {}) {
        // `role` marks a marker that belongs to something else and shouldn't be
        // rebuilt from whatever is under it: a route waypoint (see
        // search/route-store.js) is a point on a route first and a map
        // selection second, so it keeps its identity across a drag and reports
        // the move back through onDrag/onDragEnd instead.
        const {
            pendingLayerIds = null,
            onRemove = null,
            onDrag = null,
            onDragEnd = null,
            onRenameRef = null,
            role = null,
            pinColor = '#f97316',
            urlId: requestedUrlId = null,
            select: selectOnCreate = true,
            saved: savedOnCreate = false,
            dock = true
        } = options;
        features = this._dedupeFeatures(features);
        const markerId = `marker-${Date.now()}-${this._markers.size}`;
        const markerNumber = this._markers.size + 1;

        const el = document.createElement('div');
        el.className = 'selection-marker';
        // The clicked point is the element's own top-left corner, so the whole
        // popup hangs down and to the right of it, clear of the point in both
        // directions - the padding is that gap, and the leader line crosses it
        // diagonally back to the point.
        //
        // `pointer-events: none` because that gap is empty space, not part of
        // the marker: it is only there to hold the panel off its point, so the
        // map has to stay reachable through it. Left hit-testable it swallowed
        // hovers and, since mapbox binds its marker drag to this element,
        // dragging that empty strip moved the marker instead of panning the map.
        // The panel and the tail turn hit-testing back on for themselves.
        //
        // No `position` here: mapbox's own .mapboxgl-marker sets `absolute`, and
        // an inline value overrides it - which drops every marker into normal
        // flow, stacking each one further down the page than the last. Absolute
        // is also a containing block, so the leader still anchors to this element.
        el.style.cssText = `display: flex; flex-direction: column; align-items: flex-start; gap: 4px; padding: ${MARKER_ANCHOR_GAP}px 0 0 ${MARKER_ANCHOR_GAP}px; pointer-events: none;`;

        // A clicked notes-layer feature gets its own editable "Comment" rendering
        // instead of the generic badge, so pull it out of the badge list here.
        // Only special-case it while the notes layer is actually active — otherwise
        // a note feature would vanish from the badge list with no comment box to
        // show it in instead.
        const isNotesActive = this._isNotesLayerActive();
        const noteEntry = isNotesActive ? this._findNoteEntry(features) : null;
        const badgeFeatures = noteEntry ? features.filter(f => f !== noteEntry) : features;
        // The id this marker is referenced by in `markers=`/a route's
        // `route-<rid>:` waypoint list (see marker-registry.js) - user-renamable
        // via the input below.
        // A drag re-queries the drop point through the generic selection pipeline,
        // which has no way to pass options here - so the dragged marker leaves its
        // identity behind for the marker about to replace it (see
        // _handleMarkerDragEnd). One-shot: only the first marker built claims it.
        const adopted = this._adoptedIdentity;
        this._adoptedIdentity = null;

        const urlId = this._resolveNewUrlId(requestedUrlId ?? adopted?.urlId);
        // Moving a saved marker doesn't unsave it.
        const saved = savedOnCreate || !!adopted?.saved;
        // Reclaiming a placeholder entry: keep the name/description the shared
        // link carried rather than blanking them (see marker-registry.js's
        // parseMarkersParam). A dragged marker's entry is already gone by now, so
        // its details come from what it handed over instead.
        const reclaimed = markerRegistry.get(urlId)
            || (adopted?.urlId === urlId ? adopted : null);
        // A pinned marker stays pinned across a rebuild too - see
        // _toggleMarkerPinned.
        const pinned = !!(reclaimed?.pinned || adopted?.pinned);
        // So does a colour picked for its pin - see setMarkerColor.
        const color = reclaimed?.color || adopted?.color || null;

        // The corner the tail meets is square, the other three rounded, so the
        // pointer reads as an extension of the panel rather than a shape stuck
        // to a rounded box.
        //
        // One panel, not a label plus a balloon: the id is the panel's header, so
        // an unfocused marker is that panel shrunk to its header - a chip - and
        // focusing it grows the same box downward into a menu of what is here.
        // The clicked point is the panel's top-left corner, with the tail running
        // up to it. Matches .shortcut-menu's surface (see css/styles.css) since
        // it is the same kind of thing.
        el.innerHTML = `
            ${this._buildMarkerLeaderHTML()}
            <div class="marker-content" style="position: relative; display: flex; flex-direction: column; align-items: stretch; gap: 0; background: ${MARKER_PANEL_BG}; border: 1px solid ${MARKER_PANEL_BORDER}; border-radius: 0; box-shadow: ${MARKER_PANEL_SHADOW}; pointer-events: auto;">
                ${this._buildMarkerMenuHeaderHTML(urlId, saved, pinned, color)}
                <div class="marker-menu-body" style="display: none; flex-direction: column; align-items: stretch;
                           max-height: ${MARKER_BODY_MAX_HEIGHT}; overflow-y: auto; overflow-x: hidden;">
                    ${this._buildCommentSectionHTML(noteEntry)}
                    ${this._buildMarkerSummaryHTML(badgeFeatures, lngLat)}
                </div>
            </div>
        `;

        // top-left: the element's top-left corner is the clicked point, which is
        // exactly where the tail's tip is drawn.
        const marker = new mapboxgl.Marker({
            element: el,
            anchor: 'top-left',
            offset: [0, 0],
            draggable: true
        })
            .setLngLat([lngLat.lng, lngLat.lat])
            .addTo(this._map);

        // Backreference so code rendered inside this marker's popup (e.g. an
        // inspect.onClick handler in config/{atlas}.js) can reposition the pin
        // itself — see config/mapillary.js's "Follow" mode, which walks up to
        // `.selection-marker` and reads this to keep the marker glued to a
        // location that updates after the popup opens.
        el._mapboxMarker = marker;

        // While dragging, the marker behaves like the mouse pointer hovering the map
        // (live preview of whatever is beneath it) rather than selecting anything.
        // Only on release does it re-query and act like a click at the drop point.
        // Mapbox fires 'drag' on every pointermove tick, which can outpace the
        // display's refresh rate; running the feature query + hover pipeline
        // synchronously on each one backs up the main thread and makes the marker's
        // own position updates (driven by the same thread) stutter or lag behind the
        // cursor. Coalesce to at most one query per animation frame.
        let dragRAF = null;
        marker.on('dragstart', () => this._handleMarkerDragStart(markerId));
        marker.on('drag', () => {
            if (this._markers.get(markerId)?.docked) this._layoutDockedPanels();
            this._locationPins?.follow(markerId);
            if (dragRAF) return;
            dragRAF = requestAnimationFrame(() => {
                dragRAF = null;
                this._handleMarkerDrag(marker, markerId);
            });
        });
        marker.on('dragend', () => {
            if (dragRAF) {
                cancelAnimationFrame(dragRAF);
                dragRAF = null;
            }
            this._handleMarkerDragEnd(marker, markerId);
        });

        // Selection markers are already selected; badge clicks just toggle their expanded state.
        this._attachBadgeHandlers(el, badgeFeatures, lngLat, false);
        this._attachAddressBadgeHandler(el, markerId);
        this._attachCommentSectionHandlers(el, lngLat, noteEntry);
        this._attachMarkerSummaryHandlers(el, badgeFeatures, lngLat);
        this._attachMarkerIdRowHandlers(el, markerId);
        this._blockMapEvents(el);

        // The body itself is now the scrollable surface (it caps at
        // MARKER_BODY_MAX_HEIGHT once open), so a scroll/swipe through a long
        // list of features must not reach the map's own scroll-zoom/drag-pan
        // handlers underneath it.
        const menuBody = el.querySelector('.marker-menu-body');
        if (menuBody) {
            ['wheel', 'touchmove', 'touchstart'].forEach(type => {
                menuBody.addEventListener(type, (e) => e.stopPropagation());
            });
        }

        // Capture phase: badges, chips and the id label all stop their own
        // clicks from bubbling, but clicking any of them still means "this is
        // the marker I'm working with".
        // Opening a saved marker (a collapsed chip, or a docked button) brings
        // it to the middle of the map too
        const select = (e) => {
            if (e?.target?.closest?.('.marker-id-action')) return;
            const opening = this._selectedMarkerId !== markerId;
            this._selectMarker(markerId);
            if (opening && this._markers.get(markerId)?.saved) this._centerOnMarker(markerId);
        };
        el.addEventListener('click', select, true);
        if (this._isTouch) el.addEventListener('touchend', select, true);

        const markerData = {
            id: markerId,
            urlId,
            marker,
            lngLat,
            features,
            // The note-filtered array the summary rows/checkboxes actually
            // index into (see badgeFeatures above) - kept alongside the full
            // `features` so the name-picker widget (_applyLabelPick) can map
            // a row's data-badge-index back to a real feature without
            // recomputing the notes filter itself.
            badgeFeatures,
            contentEl: null,
            panelOffset: null,
            panelAnchor: 'top-left',
            docked: false,
            onRemove,
            onDrag,
            onDragEnd,
            onRenameRef,
            role,
            // Set once its id is deliberately saved (see the id header's save
            // action), or carried in from a link, which named it already. A
            // saved marker is one the user meant to keep, so dropping a new
            // marker leaves it alone - only an explicit clear removes it.
            saved,
            // Whether this marker's panel stays open regardless of focus/hover -
            // see _toggleMarkerPinned and the `pinned` clause in
            // _syncMarkerContent's `show`.
            pinned,
            // A colour picked for its pin, over its role's - see setMarkerColor.
            color
        };
        markerRegistry.set(urlId, {
            id: urlId,
            lng: lngLat.lng,
            lat: lngLat.lat,
            name: reclaimed?.name || '',
            description: reclaimed?.description || '',
            ...(reclaimed?.offset ? { offset: reclaimed.offset } : {}),
            ...(pinned ? { pinned: true } : {}),
            ...(color ? { color } : {})
        });
        this._attachColorPicker(el, markerId);

        // Only the tail drags the actual location (mapbox's own marker drag, see
        // _buildMarkerLeaderHTML). The panel has its own independent drag that
        // just repositions it on screen for decluttering, without touching
        // lngLat or re-querying.
        const contentEl = el.querySelector('.marker-content');
        if (contentEl) {
            markerData.contentEl = contentEl;
            this._attachBalloonDragHandler(contentEl, markerId);
            this._attachDockReorderHandler(contentEl, markerId);
        }

        this._markers.set(markerId, markerData);
        this._currentMarkerIndex = this._markers.size - 1;
        this._resolveMarkerAddress(markerId);

        // A marker you just dropped is the one you are working with. A rebuild
        // passes select:false: restoring a shared link redraws each marker once
        // per layer that resolves, for many seconds, and every one of those
        // would otherwise yank focus off whatever the user had clicked.
        if (selectOnCreate) this._selectMarker(markerId);
        else this._syncMarkerContent(el, markerId);

        // Nothing has a measurable size until the browser has laid the marker
        // out, and the leader line is drawn from measurements.
        requestAnimationFrame(() => {
            this._applyStoredPanelOffset(markerId);
            if (dock && !markerRegistry.get(urlId)?.offset) this._dockMarkerPanel(markerId);
            this._syncMarkerLeader(el);
        });

        // Hover to highlight features on map (desktop only — avoids synthetic
        // touch hover events flickering feature state on mobile).
        if (!this._isTouch) {
            el.addEventListener('mouseenter', () => {
                // The marker (buttons + badges) sits over its own features; suppress
                // the redundant hover popup while the pointer is anywhere over it,
                // even where rounded corners/gaps would leak through to the map.
                this._pointerOverMarker = true;
                this._clearHoverMarker();
                // The pointer is no longer over the map canvas, so the mousemove-driven
                // hover query won't fire to clear whatever was hovered right before
                // entering the box — clear it explicitly so only this marker's own
                // features end up highlighted.
                this._stateManager.handleMapMouseLeave();
                this._setMarkerFeaturesHoverState(markerId, true);
                // Hovering a marker opens it up the same way focusing it does,
                // so its options and badges can be read without committing to it.
                el.dataset.markerHover = '1';
                this._syncIdActions(el);
                this._syncMarkerContent(el, markerId);
            });

            el.addEventListener('mouseleave', () => {
                this._pointerOverMarker = false;
                this._setMarkerFeaturesHoverState(markerId, false);
                delete el.dataset.markerHover;
                this._syncIdActions(el);
                this._syncMarkerContent(el, markerId);
            });
        }

        // Update selection layer
        this._updateSelectionLayer();

        this._markerAddedListeners.forEach(cb => cb(markerId, lngLat));

        return markerId;
    },
};
