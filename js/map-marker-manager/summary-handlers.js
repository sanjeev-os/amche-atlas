import { ROW_HOVER_END_DELAY_MS, ADDRESS_BADGE_INDEX } from './constants.js';

export const summaryHandlersMethods = {
    /**
     * Wires the summary chips (_buildMarkerSummaryHTML) to the detail panel
     * that expands directly beneath each one, accordion-style: clicking a row
     * toggles its own details open and closes whichever other row was open,
     * so the marker never shows more than one feature's fields at once and
     * everything scrolls as a single column (see the marker-menu-body
     * max-height in addMarker) instead of spilling a flyout off the edge of
     * a small screen.
     */
    _attachMarkerSummaryHandlers(el, features, lngLat, startIndex = 0) {
        el.querySelectorAll('.marker-summary-item').forEach(item => {
            const chip = item.querySelector('.marker-summary-chip');
            const details = item.querySelector('.marker-summary-details');
            if (!chip || !details) return;

            const index = parseInt(chip.dataset.badgeIndex, 10);
            if (startIndex && !(index >= startIndex)) return;
            const f = index >= 0 ? (features || [])[index] : null;

            // Wired once here, not on every open/close - unlike the fields
            // table below, the layer-info row is static markup built
            // alongside the chip itself (_buildChipLayerRowHTML), just shown
            // or hidden as this row expands and collapses.
            if (f) this._attachChipLayerRowHandler(chip, f);

            // Hovering a row previews the same filter that opening it would
            // actually commit (see _attachFeatureRowActionHandlers's
            // applyConditions(), run the moment details open) - so pointing at
            // a feature in the list shows what selecting it isolates on the
            // map before you've clicked. Skipped once this row's own details
            // are already open: that filter is real by then, not a preview,
            // and mouseleave must not clear it out from under the open row.
            if (!this._isTouch && f) {
                // Whether this row's own filter is only previewed by the
                // hover or really committed: an open row's is committed (by
                // _attachFeatureRowActionHandlers' applyConditions), so the
                // hover must leave it alone in both directions.
                const previews = () => details.style.display === 'none';
                chip.addEventListener('mouseenter', () => this._beginRowHover(f, previews()));
                chip.addEventListener('mouseleave', () => this._endRowHover(f, previews()));
            }

            if (!this._isTouch && index === ADDRESS_BADGE_INDEX) {
                chip.addEventListener('mouseenter', () => {
                    const address = this._markers.get(this._findMarkerIdByElement(el))?.address;
                    if (address && Number.isFinite(address.lat)) this._beginAddressPreview({ lng: address.lon, lat: address.lat });
                });
                chip.addEventListener('mouseleave', () => this._endAddressPreview());
            }

            // The name-picker checkbox (see _applyLabelPick, exposed by
            // _attachMarkerIdRowHandlers) - stopPropagation so ticking it
            // doesn't also toggle the chip's own accordion below, or arm the
            // balloon drag the way any other press on the panel would.
            const pick = item.querySelector('.marker-summary-pick');
            if (pick) {
                // Same reasoning as wireEditAction's save/delete/clear
                // buttons: a plain click would first focus the checkbox,
                // blurring the id textarea - and blur discards the edit
                // (see discard()), closing the whole editor out from under
                // the click before its own `change` handler ever runs.
                // preventDefault on the press keeps focus on the textarea;
                // the checkbox still toggles and fires `change` off the
                // click that follows, since neither is prevented.
                ['mousedown', 'touchstart'].forEach(type => pick.addEventListener(type, (e) => {
                    e.stopPropagation();
                    e.preventDefault();
                }));
                pick.addEventListener('click', (e) => e.stopPropagation());
                pick.addEventListener('change', () => el._applyLabelPick?.(index, pick.checked));
            }

            const toggle = (e) => {
                e.stopPropagation();
                if (e.type === 'touchend') e.preventDefault();

                const isOpen = details.style.display !== 'none';
                this._closeAllSummaryDetails(el);
                if (isOpen) return;
                this._openSummaryDetails(el, chip, details, f);
            };
            chip.addEventListener('click', toggle);
            if (this._isTouch) chip.addEventListener('touchend', toggle);

            // The details panel is a scrollable table nested inside the
            // marker's own scrollable body - without these, a scroll/select
            // inside it would zoom the map (wheel/touchmove bubbling to
            // mapbox) or re-collapse the row it belongs to (click bubbling
            // back up to the chip's own toggle above).
            details.addEventListener('wheel', (e) => e.stopPropagation());
            details.addEventListener('touchmove', (e) => e.stopPropagation());
            details.addEventListener('touchstart', (e) => e.stopPropagation());
            details.addEventListener('mousedown', (e) => e.stopPropagation());
            details.addEventListener('click', (e) => e.stopPropagation());
            details.addEventListener('touchend', (e) => e.stopPropagation());
        });
    },

    /**
     * Pointing at a feature row shows what opening it would isolate: the
     * layer narrowed to just this feature (_previewFeatureIdFilter) and,
     * since that only reads as "just this feature" with the other overlays
     * out of the way, its layer isolated too - hoverIsolate dims every
     * toggled-on sibling in the same section and leaves the basemaps alone,
     * exactly as pointing at the layer's own card in the layer strip does.
     *
     * Both go on immediately; undoing them is deferred (see _endRowHover),
     * and any deferred undo still pending is resolved here first. Its
     * isolation half is simply dropped: hoverIsolate moves straight from the
     * previous row's layer to this one, without the everything-back-on frame
     * in between that made a row-to-row move flash. Its filter half still has
     * to run when it belongs to a different layer than this row's - just now,
     * before this row's own preview goes on, rather than on its own timer.
     */
    _beginRowHover(f, previewFilter) {
        if (!f) return;
        const pending = this._pendingRowHoverEnd;
        clearTimeout(this._rowHoverEndTimer);
        this._pendingRowHoverEnd = null;
        if (pending?.previewFilter && pending.f.layerId !== f.layerId) {
            this._cancelFeatureIdFilterPreview(pending.f);
        }

        if (previewFilter) this._previewFeatureIdFilter(f);
        window.layerControl?.isolation?.hoverIsolate(f.layerId, this._isLayerBasemap(f.layerId));
    },

    /**
     * Deferred by a few frames rather than run on the spot: moving the cursor
     * from one row to the next crosses the gap between them, firing this row's
     * mouseleave before the next row's mouseenter, and letting the restore
     * land in that gap tears every other layer back on for a frame before the
     * next row immediately re-isolates. The next _beginRowHover cancels it, so
     * a row-to-row move is a single re-isolation; only actually leaving the
     * list lets it through.
     *
     * The isolation half restores whatever isolation was committed underneath
     * it (an open row's, see _openSummaryDetails) rather than clearing
     * outright - so leaving a chip can never strand an open row un-isolated.
     */
    _endRowHover(f, previewFilter) {
        if (!f) return;
        clearTimeout(this._rowHoverEndTimer);
        this._pendingRowHoverEnd = { f, previewFilter };
        this._rowHoverEndTimer = setTimeout(() => {
            const pending = this._pendingRowHoverEnd;
            this._pendingRowHoverEnd = null;
            if (!pending) return;
            if (pending.previewFilter) this._cancelFeatureIdFilterPreview(pending.f);
            window.layerControl?.isolation?.clearHover();
        }, ROW_HOVER_END_DELAY_MS);
    },

    _findMarkerIdByElement(el) {
        for (const [id, markerData] of this._markers) {
            if (markerData.marker?.getElement?.() === el) return id;
        }
        return null;
    },
};
