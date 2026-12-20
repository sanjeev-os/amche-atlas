import * as markerRegistry from '../marker-registry.js';
import { MARKER_ACTION_ROW_GAP, MARKER_ANCHOR_GAP, MARKER_ID_ROW_HEIGHT, anchorFromOffset } from './constants.js';

export const panelPositionMethods = {
    _selectedMarkerData() {
        return [...this._markers.values()].filter(m =>
            m.contentEl && !m.docked && m.marker.getElement().classList.contains('marker-selected'));
    },

    _markPanelAnchors() {
        this._selectedMarkerData().forEach(m => {
            const p = this._map.project(m.marker.getLngLat());
            m.heldPoint = { x: p.x, y: p.y };
        });
    },

    /**
     * While the map moves, the selected marker's point travels with it but its
     * panel stays where it is on screen: the point's movement is subtracted
     * from the panel's pixel offset, and the leader tail stretches to follow.
     * Transient only - the stored offset is settled on moveend.
     */
    _holdSelectedPanels() {
        this._selectedMarkerData().forEach(m => {
            const p = this._map.project(m.marker.getLngLat());
            if (!m.heldPoint) {
                m.heldPoint = { x: p.x, y: p.y };
                return;
            }
            const offset = m.panelOffset || { x: 0, y: 0 };
            m.panelOffset = { x: offset.x - (p.x - m.heldPoint.x), y: offset.y - (p.y - m.heldPoint.y) };
            m.heldPoint = { x: p.x, y: p.y };
            this._applyPanelTransform(m);
            this._syncMarkerLeader(m.marker.getElement());
        });
    },

    _settleHeldPanels() {
        this._markers.forEach(m => {
            if (!m.heldPoint) return;
            m.heldPoint = null;
            if (!m.panelOffset || m.docked) return;
            this._setMarkerPanelOffset(m, m.panelOffset.x, m.panelOffset.y);
            this._rebasePanelAnchor(m);
            this._syncMarkerLeader(m.marker.getElement());
        });
    },

    /**
     * Moves a marker's panel clear of its default position by a pixel offset
     * from the point it describes, and records that offset - on the marker, and
     * in the registry `?markers=` is built from (marker-registry.js), so a link
     * carries a marker's arrangement and not just its location.
     *
     * Pixels rather than a map location: the panel is part of the marker's own
     * furniture, so it should hold its place beside it at every zoom. Anchoring
     * the panel to a second lngLat instead made it drift away from its marker as
     * the scale changed, which is not what dragging it there meant.
     */
    _setMarkerPanelOffset(markerData, dx, dy, { anchor = null } = {}) {
        const offset = { x: Math.round(dx), y: Math.round(dy) };
        markerData.panelOffset = offset;
        // The anchor only changes when something decides it has (a restore, or
        // _rebasePanelAnchor after a drag) - deriving it here would make that
        // decision unobservable, since the offset it is derived from has just
        // been written.
        if (anchor) markerData.panelAnchor = anchor;
        this._applyPanelTransform(markerData);

        const entry = markerRegistry.get(markerData.urlId);
        if (entry) markerRegistry.set(markerData.urlId, { ...entry, offset });
    },

    /**
     * Places the panel so its *anchored* corner - the one the leader line meets -
     * sits at the stored offset, by shifting the box off that corner with a
     * percentage translate.
     *
     * Percentages are of the element's own size, so the browser re-resolves them
     * as the panel grows: opening the menu expands it away from the anchor
     * rather than dragging that corner off the point. Since the anchor is always
     * a top corner, a panel grows downwards - leftwards or rightwards depending
     * on which side of the point it sits.
     */
    _applyPanelTransform(markerData) {
        if (!markerData.contentEl) return;
        const { x, y } = markerData.panelOffset || { x: 0, y: 0 };
        const anchor = markerData.panelAnchor || 'top-left';
        const shiftX = anchor.endsWith('right') ? '-100%' : '0';
        markerData.contentEl.style.transform =
            `translate(${x}px, ${y}px) translate(${shiftX}, 0)`;
    },

    /**
     * Re-bases the stored offset when a drag moves the panel across its point,
     * so that switching which corner is anchored doesn't make the panel jump:
     * the offset is now measured from the opposite edge, so it has to move by
     * the panel's own width to describe the same place.
     */
    _rebasePanelAnchor(markerData) {
        const offset = markerData.panelOffset;
        if (!markerData.contentEl || !offset) return;

        const next = anchorFromOffset(offset);
        const prev = markerData.panelAnchor || 'top-left';
        if (next === prev) return;

        const { width } = markerData.contentEl.getBoundingClientRect();
        const x = offset.x + (next.endsWith('right') ? width : -width);

        this._setMarkerPanelOffset(markerData, x, offset.y, { anchor: next });
    },

    /**
     * Toggles whether a marker's panel stays open regardless of focus/hover
     * (see the `pinned` clause in _syncMarkerContent's `show`), and persists
     * that choice in the marker registry alongside its offset so a shared
     * link reopens it the same way (marker-registry.js's `@pin` token).
     *
     * Pinning also counts as naming a marker on purpose, the same as saving
     * its id (see the header's save action) - a pinned marker is plainly one
     * the user meant to keep, so it should survive the next click elsewhere
     * (_clearUnsavedMarkers) rather than being replaced out from under its
     * own open panel. Unpinning doesn't reverse that, same as moving a saved
     * marker doesn't unsave it.
     */
    _toggleMarkerPinned(markerId) {
        const markerData = this._markers.get(markerId);
        if (!markerData) return;

        markerData.pinned = !markerData.pinned;
        if (markerData.pinned) markerData.saved = true;

        const entry = markerRegistry.get(markerData.urlId);
        if (entry) markerRegistry.set(markerData.urlId, { ...entry, pinned: markerData.pinned });

        const el = markerData.marker.getElement();
        const pinBtn = el?.querySelector('.marker-id-pin');
        const icon = pinBtn?.querySelector('sl-icon');
        if (pinBtn) pinBtn.title = markerData.pinned ? 'Unpin (auto-collapses when unfocused)' : 'Pin open (stays open when unfocused)';
        if (icon) {
            icon.setAttribute('name', markerData.pinned ? 'pin-angle-fill' : 'pin-angle');
            icon.style.color = markerData.pinned ? 'var(--console-amber)' : 'var(--console-ink-2)';
        }

        if (el) {
            this._syncMarkerContent(el, markerId);
            this._syncIdActions(el);
        }
        window.urlManager?.updateURL({ updateLayers: true });
        if (markerData.pinned) window.dispatchEvent(new CustomEvent('marker-saved', { detail: { urlId: markerData.urlId } }));
    },

    /**
     * A colour for a marker's pin, on the map and in its panel's header, kept
     * in `markers=` (marker-registry.js's `@c`). Picking one saves the marker,
     * as pinning it does.
     */
    setMarkerColor(markerId, color, { commit = true } = {}) {
        const markerData = this._markers.get(markerId);
        if (!markerData || !markerRegistry.PIN_COLOR_RE.test(color || '')) return;
        markerData.color = color.toLowerCase();
        this._locationPins?.sync();
        if (!commit) return;
        markerData.saved = true;
        const entry = markerRegistry.get(markerData.urlId);
        if (entry) markerRegistry.set(markerData.urlId, { ...entry, color: markerData.color });
        const el = markerData.marker.getElement();
        if (el) {
            this._syncMarkerContent(el, markerId);
            this._syncIdActions(el);
        }
        window.urlManager?.updateURL({ updateLayers: true });
        window.dispatchEvent(new CustomEvent('marker-saved', { detail: { urlId: markerData.urlId } }));
    },

    /** The pin in a panel's header opens a colour picker, with opacity: the pin follows it live, and keeps the colour on close. */
    _attachColorPicker(el, markerId) {
        const picker = el.querySelector('.marker-id-color-input');
        if (!picker) return;
        ['click', 'mousedown', 'pointerdown'].forEach(type => picker.addEventListener(type, (e) => e.stopPropagation()));
        picker.addEventListener('sl-input', () => this.setMarkerColor(markerId, markerRegistry.pinColorValue(picker.value), { commit: false }));
        picker.addEventListener('sl-change', () => this.setMarkerColor(markerId, markerRegistry.pinColorValue(picker.value)));
    },

    /** Puts a restored panel back where the link left it. */
    _applyStoredPanelOffset(markerId) {
        const markerData = this._markers.get(markerId);
        const offset = markerRegistry.get(markerData?.urlId)?.offset;
        if (!markerData || !markerData.contentEl || !offset) return;
        if (!offset.x && !offset.y) return;

        // A link records the anchored corner's offset, so which corner it was is
        // read straight back off the sign of that offset.
        this._setMarkerPanelOffset(markerData, offset.x, offset.y, { anchor: anchorFromOffset(offset) });
        this._syncMarkerLeader(markerData.marker.getElement());
    },

    /**
     * Where a marker's content (badges/comment box) sits relative to the lngLat
     * it's added at, in screen pixels. The clicked point is the marker's own
     * top-left corner (see addMarker), so the panel hangs down and to the right
     * of it - clear of the point by the anchor gap on both axes, and below the
     * id row. Reused by shortcut-menu.js so its long-press menu opens in the
     * same place a marker's own popup would.
     */
    getContentOffset() {
        return {
            x: MARKER_ANCHOR_GAP,
            y: MARKER_ANCHOR_GAP + MARKER_ID_ROW_HEIGHT + MARKER_ACTION_ROW_GAP
        };
    },
};
