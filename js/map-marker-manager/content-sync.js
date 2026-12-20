import {
    MARKER_PANEL_BG,
    MARKER_PANEL_BG_ACTIVE,
    MARKER_PANEL_BORDER,
    MARKER_SELECTED_BORDER,
    MARKER_GLOW_FILTER,
    MARKER_MENU_MIN_WIDTH,
    MARKER_Z_HOVERED,
    MARKER_Z_SELECTED,
    MARKER_ID_MAX_WIDTH,
    MARKER_ID_EDIT_MAX_WIDTH
} from './constants.js';

export const contentSyncMethods = {
    /**
     * Whether a marker's id actions (options/move) are showing. A collapsed
     * marker is just its label - nothing else about it is on offer - so both
     * buttons stay hidden until it opens up, either by hover-preview or by
     * being the one in focus (see _selectMarker).
     *
     * The move handle is stricter still: it only appears once *selected*
     * (not merely hovered), since dragging is something you do to the marker
     * you're working with, not one you're just passing over.
     */
    _syncIdActions(el) {
        queueMicrotask(() => this._layoutDockedPanels());
        const shortcuts = el.querySelector('.marker-id-shortcuts');
        const closeHandle = el.querySelector('.marker-id-close');
        const removeHandle = el.querySelector('.marker-id-remove');
        const moveHandle = el.querySelector('.marker-id-move');
        const pinHandle = el.querySelector('.marker-id-pin');
        const zoomHandle = el.querySelector('.marker-id-zoom');
        // Pushes the trailing action buttons to the end of the header - kept
        // hidden whenever none of them are, so a collapsed chip (just the id
        // badge) doesn't pick up an extra gap on its trailing edge from a
        // flex item with nothing after it (see _buildMarkerMenuHeaderHTML's
        // `.marker-menu-header-spacer`).
        const spacer = el.querySelector('.marker-menu-header-spacer');
        if (!shortcuts && !moveHandle && !pinHandle && !spacer) return;

        // Editing already offers its own save/delete actions right alongside
        // it (see _buildMarkerMenuHeaderHTML) - the general options/move/pin
        // buttons would just be clutter next to those, for actions unrelated
        // to naming the marker.
        if (el.dataset.idEditing === '1') {
            if (shortcuts) shortcuts.style.display = 'none';
            if (closeHandle) closeHandle.style.display = 'none';
            if (removeHandle) removeHandle.style.display = 'none';
            if (moveHandle) moveHandle.style.display = 'none';
            if (pinHandle) pinHandle.style.display = 'none';
            if (zoomHandle) zoomHandle.style.display = 'none';
            if (spacer) spacer.style.display = 'flex';
            return;
        }

        const focused = el.classList.contains('marker-selected');
        const saved = [...this._markers.values()].some(m => m.saved && m.marker.getElement() === el);
        // The options button belongs to an open saved marker, alongside its
        // rows - a chip is just a name. An unsaved one has nothing worth
        // options yet, so it offers a close button instead.
        const expanded = focused || el.dataset.markerHover === '1';
        if (zoomHandle) zoomHandle.style.display = expanded ? 'flex' : 'none';
        if (shortcuts) shortcuts.style.display = expanded && saved ? 'flex' : 'none';
        if (closeHandle) closeHandle.style.display = expanded && !saved ? 'flex' : 'none';
        if (removeHandle) removeHandle.style.display = expanded && saved ? 'flex' : 'none';
        // Same as the move handle: pinning is something you do to the marker
        // you're working with, not one you're just passing over.
        if (moveHandle) moveHandle.style.display = focused && saved ? 'flex' : 'none';
        if (pinHandle) pinHandle.style.display = focused && saved ? 'flex' : 'none';
        if (spacer) spacer.style.display = expanded ? 'flex' : 'none';
    },

    /**
     * A marker only opens into a menu while it is hovered or has focus.
     * Otherwise the panel is just its header - a chip carrying the id - so a
     * screen with several markers reads as a set of names rather than a pile of
     * overlapping tables.
     *
     * An unsaved marker is the exception: it exists only to invite a name (see
     * the placeholder badge, MARKER_ID_PLACEHOLDER), so once it loses focus
     * without one it has nothing left to say, and is removed outright rather
     * than lingering as a bare "Click to save label" chip until the next
     * marker replaces it (_clearUnsavedMarkers, which still runs at that point
     * as a backstop for markers created some other way). Not while its id is
     * actively being edited, though - that abandon-or-keep decision already
     * belongs to _attachMarkerIdRowHandlers' own discard(), which knows about
     * cases (e.g. reaching for a feature row inside the same marker) this
     * plain hover/select check does not.
     */
    _syncMarkerContent(el, markerId) {
        const selected = el.classList.contains('marker-selected');
        // A docked button opens on click only (selection), never on hover.
        const hovered = el.dataset.markerHover === '1' && !this._markers.get(markerId)?.docked;
        // A pinned marker holds its menu open regardless of focus/hover - the
        // whole point of the pin (see _toggleMarkerPinned) - and map-export.html
        // exports whatever is live in the DOM (see _prepareMarkerCloneForExport
        // in map-export-control.js), so a pinned marker's feature details are
        // exported exactly as they render here.
        const pinned = !!this._markers.get(markerId)?.pinned;
        const show = selected || hovered || pinned;

        if (!show && markerId && el.dataset.idEditing !== '1' && !this._markers.get(markerId)?.saved) {
            this.removeMarker(markerId);
            return;
        }

        const body = el.querySelector('.marker-menu-body');
        const content = el.querySelector('.marker-content');
        if (!body || !content) return;

        // A long id wraps rather than ellipsising or running off across the
        // map - collapsed or open, the badge's own max-width (see labelStyle
        // in _buildMarkerMenuHeaderHTML) wraps it the same way either time.
        // The balloon just needs to be at least that wide too, so the badge
        // has room to wrap inside it rather than spilling past its edge.
        // Editing gets a wider cap of its own (see MARKER_ID_EDIT_MAX_WIDTH):
        // the id textarea needs more room alongside the save/delete/options
        // buttons than the ordinary menu width leaves it, and the id row is
        // the only thing that cares.
        const editing = el.dataset.idEditing === '1';
        // A quiet, translucent chip at rest so the map reads through it, and
        // a more solid fill once it's the one actually being read or acted on.
        content.style.background = (show || editing) ? MARKER_PANEL_BG_ACTIVE : MARKER_PANEL_BG;
        // Glows the whole marker (tail + panel) as one outline - see
        // MARKER_GLOW_FILTER for why this is a filter on `el` rather than a
        // box-shadow on the panel alone.
        el.style.filter = show ? MARKER_GLOW_FILTER : 'none';
        content.style.borderColor = selected ? MARKER_SELECTED_BORDER : MARKER_PANEL_BORDER;
        // The callout back to the point is only drawn while the marker is hovered or selected.
        const leader = el.querySelector('.marker-leader');
        if (leader) leader.style.display = selected || el.dataset.markerHover === '1' ? '' : 'none';
        // The tail stays beneath the panel; its two edges carry the border colour.
        el.querySelector('.marker-leader-edge')?.setAttribute('stroke', selected ? MARKER_SELECTED_BORDER : MARKER_PANEL_BORDER);
        body.style.display = show ? 'flex' : 'none';
        // Menu width only once it is a menu; as a chip it stays as wide as its id.
        content.style.minWidth = show ? `${MARKER_MENU_MIN_WIDTH}px` : '';
        content.style.maxWidth = `${editing ? MARKER_ID_EDIT_MAX_WIDTH : MARKER_ID_MAX_WIDTH}px`;
        // The id's dotted underline only means something once there is a menu
        // open beneath it to click into - a collapsed chip reads as a plain
        // label instead of inviting a click nothing else on it would explain.
        const badge = el.querySelector('.marker-id-badge');
        if (badge) badge.style.textDecorationLine = show ? 'underline' : 'none';
        // An open marker overlaps its neighbours, so it has to sit above them -
        // otherwise a menu opens underneath the chips around it.
        el.style.zIndex = hovered ? MARKER_Z_HOVERED : (selected ? MARKER_Z_SELECTED : '');
        // The tail doubles as the handle for dragging the marker's actual
        // location (see _buildMarkerLeaderHTML) - live only while the marker
        // is expanded, so brushing past a collapsed chip's tail can't
        // relocate it by accident. `pointer-events: none` (rather than
        // leaving the drag handler itself to check) keeps a real press from
        // ever hit-testing the tail at all while it's off.
        const tail = el.querySelector('.marker-leader-line');
        if (tail) tail.style.pointerEvents = show ? 'auto' : 'none';

        // Opening changes the panel's size, so the corner nearest the point can
        // change with it.
        this._syncMarkerLeader(el);
        this._layoutDockedPanels();

        if (!show) {
            this._closeAllSummaryDetails(el);
        }
    },

    /**
     * Create or refresh the on-map marker for a location being streamed in during
     * restoreMarkersFromSelectionLayer, so exactly one pin ever exists per location from
     * the moment its location is known — with a "Locating…" placeholder badge for each
     * layer still pending — while real badges grow in (and placeholders drop away) as
     * more layers resolve. Badge order always follows the inspector's layer order (see
     * LayerOrderManager), not arrival order.
     */
    _upsertStreamingMarkerVisual(state) {
        // This is the same marker being redrawn as another layer resolves, not a
        // new one - so it keeps its `markers=` id across the rebuild. Freeing the
        // registry slot first lets addMarker reclaim that exact id; without both
        // halves the id churns upward on every rebuild (a 6-marker link restoring
        // over 5 layers ends up at 30+) and every abandoned id stays in the
        // registry, which is what url-manager.js serializes back into `?markers=`.
        // First draw uses the id the shared link named this marker by, so it is
        // correct on screen immediately instead of being auto-numbered and
        // renamed seconds later once every layer has resolved. Rebuilds keep
        // whatever the marker currently has (it may since have been renamed).
        let urlId = state.urlId || null;
        // Only the marker that already had focus keeps it through its own
        // rebuild; a rebuild never takes focus from another marker.
        let wasSelected = false;
        if (state.markerId) {
            const existing = this._markers.get(state.markerId);
            if (existing) {
                urlId = existing.urlId;
                wasSelected = this._selectedMarkerId === state.markerId;
                existing.marker.remove();
                this._markers.delete(state.markerId);
            }
        }
        state.markerId = this.addMarker(state.lngLat, this._sortFeaturesByInspectorOrder(state.foundFeatures), {
            pendingLayerIds: state.pendingLayerIds,
            urlId,
            // Restoring a link is not the user picking a marker out: they all
            // come back as plain labels, and only a rebuild of the one that
            // already had focus keeps it.
            select: wasSelected,
            // A marker written into a link was named on purpose, so it is a
            // keeper from the moment it comes back - dropping new markers
            // around it leaves it alone.
            saved: true
        });
    },
};
