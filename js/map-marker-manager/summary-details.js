import { buildStyleInspectionHTML } from '../style-layer-inspector.js';
import { fitToFeature, restoreFeatureFit } from '../feature-camera-fit.js';
import { FEATURE_HERO_THUMBNAIL_SIZE, MARKER_ROW_ACTIVE_BG } from './constants.js';

export const summaryDetailsMethods = {
    /**
     * Collapses every expanded summary row in this marker and drops the
     * active highlight - including swapping each chip's layer-info row back
     * down to its plain icon (see _buildChipLayerRowHTML/_openSummaryDetails).
     *
     * Deliberately leaves any quick property filter a row applied (see
     * _applyFeatureFilter) exactly as it is: collapsing the row - to look at
     * another feature, or just to tidy the panel up - isn't itself a decision
     * to undo the filter, only removing the marker that never got a name
     * counts as that (see removeMarker).
     */
    _closeAllSummaryDetails(el) {
        el.querySelectorAll('.marker-summary-details').forEach(d => { d.style.display = 'none'; });
        el.querySelectorAll('.marker-summary-item').forEach(item => { item.style.display = ''; });
        el.querySelectorAll('.marker-summary-chip__value[data-full]').forEach(value => {
            const chip = value.closest('.marker-summary-chip');
            if (chip) this._setChipHero(chip, null, false);
        });
        el.querySelectorAll('.marker-summary-close').forEach(c => { c.style.display = 'none'; });
        el.querySelectorAll('.marker-summary-chip').forEach(c => c.setAttribute('aria-expanded', 'false'));
        // `visibility`, not `display: none` - the icon still has to hold its
        // place in the row so the value beside it lines up with where it sat
        // collapsed, the same indent the property rows below line up with too.
        el.querySelectorAll('.marker-layer-info-row').forEach(row => { row.style.display = 'none'; });
        el.querySelectorAll('.marker-export-menu, .marker-feature-export-bar').forEach(node => { node.style.display = 'none'; });
        el.querySelectorAll('.marker-feature-export-btn').forEach(btn => btn.classList.remove('on'));
        this._setActiveSummaryChip(el, null);
        // Unlike the quick property filter above, the layer isolation an open
        // row applied is purely a way of looking at that one row - nothing is
        // expanded any more, so nothing is being isolated for.
        window.layerControl?.isolation?.clear();
        restoreFeatureFit(this._map);
    },

    /**
     * Fills and reveals one row's details, rebuilt fresh on every open - so an
     * address still being reverse-geocoded, or a handler still loading, is
     * never shown stale from an earlier open. The address row has no feature
     * of its own - it shows the reverse-geocoded hierarchy instead (see
     * _fillAddressDetails).
     */
    _openSummaryDetails(el, chip, details, f) {
        this._setActiveSummaryChip(el, chip, f ? this._getLayerAccentColor(f.layerId) : null);
        chip.setAttribute('aria-expanded', 'true');
        // Only one feature is read at a time, so the other rows step aside and
        // the open one takes the space directly under the header; collapsing
        // it (_closeAllSummaryDetails) brings them back.
        el.querySelectorAll('.marker-summary-item').forEach(item => {
            item.style.display = item.contains(chip) ? '' : 'none';
        });
        const close = chip.querySelector('.marker-summary-close');
        if (close) close.style.display = 'inline-flex';
        // The chip's icon grows into the hero thumbnail (_setChipHero) and the
        // layer-info row appears as a band beneath the name.
        const layerRow = chip.querySelector('.marker-layer-info-row');
        if (layerRow) layerRow.style.display = 'flex';
        const exportBar = chip.querySelector('.marker-feature-export-bar');
        if (exportBar) exportBar.style.display = 'flex';

        if (f) {
            try {
                const featureGeometry = this._assembleTiledFeature(f.feature, f.layerId, this._stateManager.getLayerConfig(f.layerId))?.geometry;
                if (featureGeometry) {
                    const panel = chip.closest('.marker-content')?.getBoundingClientRect();
                    fitToFeature(this._map, featureGeometry, panel?.width ? panel : null);
                }
                this._setChipHero(chip, f, true);
                // The row's own filter is committed the moment its details open
                // (_attachFeatureRowActionHandlers' applyConditions below), so the
                // matching layer isolation is committed here too - it outlives the
                // pointer leaving the chip, and is dropped again when the row (or
                // the whole panel) closes, see _closeAllSummaryDetails.
                window.layerControl?.isolation?.isolate(f.layerId, this._isLayerBasemap(f.layerId));
            } catch (error) {
                console.error('[marker] opening a row failed', error);
            }
            if (f.isStyleInspection) {
                details.innerHTML = buildStyleInspectionHTML(f);
            } else {
                details.innerHTML = this._buildFeatureFlyoutContentHTML(f);
                this._attachFeatureDetailsHandlers(details);
                this._attachFeatureRowActionHandlers(details, f);
                const badgeDetails = details.querySelector('.feature-badge-details');
                if (badgeDetails) this._loadInspectionHandlerHTML(badgeDetails, f.layerId, f.featureId);
            }
        } else {
            details.innerHTML = `<div class="marker-flyout-drag-handle" style="display:flex;align-items:center;gap:4px;padding:4px 6px;background:#111827;border-bottom:1px solid #374151;">` +
                `<sl-icon name="signpost" style="font-size:12px;color:#9ca3af;"></sl-icon>` +
                `<span style="font-size:10px;color:#e5e7eb;font-weight:600;flex:1;">Address</span></div>` +
                `<div class="address-badge-details" style="width:100%;box-sizing:border-box;padding:4px 6px;"></div>`;
            const markerId = this._findMarkerIdByElement(el);
            const addrDetails = details.querySelector('.address-badge-details');
            if (markerId && addrDetails) this._fillAddressDetails(addrDetails, markerId);
        }

        details.style.display = 'block';
    },

    /**
     * The open row's header blown up: the feature's own thumbnail large, and
     * its name set in full at a bigger size instead of one truncated line.
     * Undone on collapse (_closeAllSummaryDetails).
     */
    _setChipHero(chip, f, on) {
        const icon = chip.querySelector('.marker-summary-chip__icon');
        const value = chip.querySelector('.marker-summary-chip__value');
        const field = chip.querySelector('.marker-summary-chip__field');
        if (!icon || !value) return;

        if (on) {
            if (icon.dataset.small === undefined) icon.dataset.small = icon.innerHTML;
            icon.innerHTML = this._featureIconHTML(f, f.lngLat, FEATURE_HERO_THUMBNAIL_SIZE);
            value.textContent = value.dataset.full;
            Object.assign(value.style, { fontSize: '15px', lineHeight: '1.2', whiteSpace: 'normal', overflow: 'visible', textOverflow: 'clip', overflowWrap: 'anywhere' });
            // A raster pixel keeps its own colour; any other label is white,
            // and its title is set like the attribute table's keys below.
            value.dataset.color = value.style.color;
            if (!f.pixelHex) value.style.color = '#fff';
            if (field) Object.assign(field.style, { color: '#fff', opacity: '0.5', fontSize: '10px', fontWeight: '300', lineHeight: '1.35' });
        } else if (icon.dataset.small !== undefined) {
            icon.innerHTML = icon.dataset.small;
            delete icon.dataset.small;
            value.textContent = value.dataset.short;
            Object.assign(value.style, { fontSize: '', lineHeight: '', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', overflowWrap: '' });
            value.style.color = value.dataset.color || '';
            if (field) Object.assign(field.style, { color: 'var(--console-ink-3)', opacity: '', fontSize: '11px', fontWeight: '', lineHeight: '1.3' });
        }
    },

    _setActiveSummaryChip(el, activeChip, accentColor = null) {
        el.querySelectorAll('.marker-summary-chip').forEach(chip => {
            const isActive = chip === activeChip;
            chip.style.background = isActive ? MARKER_ROW_ACTIVE_BG : 'transparent';
            // Left border only, in the same color the layer's own paint
            // properties render its feature-state "selected" highlight in
            // (see _getLayerAccentColor) - falls back to the generic blue
            // accent when a layer has no color of its own to borrow (e.g.
            // the address row).
            chip.style.borderLeft = isActive ? `2px solid ${accentColor || 'var(--console-amber)'}` : '2px solid transparent';
            chip.querySelector('.marker-summary-chip__value').style.color = 'var(--console-ink)';
            // The property list beneath an active chip carries the same fill,
            // so the two read as one highlighted block for this feature
            // rather than a plain list hanging off a highlighted label.
            const details = chip.closest('.marker-summary-item')?.querySelector('.marker-summary-details');
            if (details) details.style.background = isActive ? MARKER_ROW_ACTIVE_BG : 'transparent';
        });
    },
};
