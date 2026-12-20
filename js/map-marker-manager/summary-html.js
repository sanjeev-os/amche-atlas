import { LayerThumbnail } from '../layer-thumbnail.js';
import { FeatureThumbnail } from '../feature-thumbnail.js';
import { rasterTileWindow } from '../raster-tile-window.js';
import { pinSvg } from '../location-pins.js';
import {
    plainThumbnail,
    FEATURE_THUMBNAIL_SIZE,
    MARKER_ROW_BORDER,
    idToLabel,
    MARKER_ID_PLACEHOLDER,
    MARKER_ID_TEXT_COLOR,
    MARKER_ID_MUTED_COLOR,
    MARKER_ID_INPUT_BORDER,
    MARKER_ID_MAX_WIDTH,
    MARKER_ID_INPUT_MAX_WIDTH,
    ADDRESS_BADGE_INDEX
} from './constants.js';

export const summaryHtmlMethods = {
    /**
     * The marker's header row: the id it is referenced by in `markers=`/a
     * route's `route-<rid>:` waypoint list (marker-registry.js), and the
     * options that act on this point.
     *
     * The id is dotted-underlined, rather than carrying an edit icon, only
     * while the marker is expanded - the dotted line is the affordance, and an
     * icon (or a permanent underline) beside every collapsed chip on the map
     * would be noise. It stays a real <input>, swapped in on click, because
     * renaming is the point of showing the id at all (a shared link reads
     * better as `home(...)` than `3(...)`); see _attachMarkerIdRowHandlers
     * for that swap, the rename commit, the options button, and the hover
     * highlight that previews the same affordance; _syncMarkerContent is what
     * shows/hides the underline as the marker expands and collapses.
     *
     * Unfocused this row is the whole marker, so it reads as a plain chip.
     *
     * `saved` (default true - most callers, including every existing unit test,
     * build a header for a marker that already has a meaningful id) governs the
     * badge's very first render only: false shows MARKER_ID_PLACEHOLDER instead
     * of the raw auto-numbered id, inviting the tap that names it. addMarker
     * passes the real flag for a freshly dropped marker.
     *
     * `pinned` governs the pin toggle beside the move handle - see
     * _toggleMarkerPinned and the `pinned` clause in _syncMarkerContent's
     * `show`, which is what a pin actually holds open.
     */
    _buildMarkerMenuHeaderHTML(urlId, saved = true, pinned = false, color = null) {
        const labelStyle = `
            box-sizing: content-box;
            max-width: ${MARKER_ID_MAX_WIDTH}px;
            background: transparent;
            border: 1px solid transparent;
            color: #f3f4f6;
            font-size: 15px;
            font-weight: 500;
            font-family: inherit;
            line-height: 1.2;
            padding: 1px 3px;
            border-radius: 0;
        `;
        const badgeLabel = saved ? idToLabel(urlId) : MARKER_ID_PLACEHOLDER;
        // The placeholder is an invitation, not a name - muted so it reads as a
        // hint rather than something already given to the marker.
        const badgeColor = saved ? MARKER_ID_TEXT_COLOR : MARKER_ID_MUTED_COLOR;

        return `
            <div class="marker-menu-header" style="display: flex; align-items: center; gap: 4px; padding: 8px 10px;">
                <label class="marker-id-color" title="Change the pin colour" style="${color ? `--pin-color: ${color};` : ''}">
                    ${pinSvg(16, 21)}
                    <sl-color-picker class="marker-id-color-input" size="small" format="hex" opacity hoist no-format-toggle
                        value="${color || '#f97316'}" label="Pin colour"></sl-color-picker>
                </label>
                <button type="button" class="marker-id-badge" title="${this._escapeAttr(badgeLabel)}"
                    style="${labelStyle} display: flex; flex-direction: column; align-items: flex-start; white-space: normal; overflow-wrap: break-word; text-align: left; cursor: pointer;
                           text-decoration-line: none; text-decoration-style: dotted; text-decoration-color: #6b7280; text-underline-offset: 3px;
                           color: ${badgeColor};">
                    <span class="marker-id-text">${this._escapeAttr(badgeLabel)}</span>
                </button>
                <span class="marker-id-input-wrap" style="position: relative; display: none;">
                    <textarea class="marker-id-input" hidden rows="1"
                        spellcheck="false" autocomplete="off"
                        style="${labelStyle} background: #111827; border-color: ${MARKER_ID_INPUT_BORDER}; cursor: text; min-width: 140px;
                               max-width: ${MARKER_ID_INPUT_MAX_WIDTH}px;
                               white-space: pre-wrap; overflow-wrap: break-word; overflow: hidden; resize: none; padding-right: 18px;"
                    >${this._escapeHtml(idToLabel(urlId))}</textarea>
                    <button type="button" class="marker-id-clear" title="Clear"
                        style="display: none; position: absolute; top: 2px; right: 2px; align-items: center; justify-content: center;
                               width: 16px; height: 16px; padding: 0; background: transparent; border: none; border-radius: 0; cursor: pointer;">
                        <sl-icon name="x" style="font-size: 12px; color: #9ca3af; pointer-events: none;"></sl-icon>
                    </button>
                </span>
                <button type="button" class="marker-id-action marker-id-move" title="Drag to reposition"
                    style="display: none; align-items: center; justify-content: center; width: 22px; height: 22px; padding: 0;
                           background: transparent; border: none; border-radius: 0; cursor: move; flex-shrink: 0;">
                    <sl-icon name="arrows-move" style="font-size: 14px; color: var(--console-ink-2); pointer-events: none;"></sl-icon>
                </button>
                <button type="button" class="marker-id-action marker-id-pin" title="${pinned ? 'Unpin (auto-collapses when unfocused)' : 'Pin open (stays open when unfocused)'}"
                    style="display: none; align-items: center; justify-content: center; width: 22px; height: 22px; padding: 0;
                           background: transparent; border: none; border-radius: 0; cursor: pointer; flex-shrink: 0;">
                    <sl-icon name="${pinned ? 'pin-angle-fill' : 'pin-angle'}" style="font-size: 14px; color: ${pinned ? 'var(--console-amber)' : 'var(--console-ink-2)'}; pointer-events: none;"></sl-icon>
                </button>
                <span class="marker-menu-header-spacer" style="flex: 1; display: none;"></span>
                <button type="button" class="marker-id-action marker-id-zoom" title="Center and zoom to this point"
                    style="display: none; align-items: center; justify-content: center; width: 22px; height: 22px; padding: 0;
                           background: transparent; border: none; border-radius: 0; cursor: pointer; flex-shrink: 0;">
                    <sl-icon name="zoom-in" style="font-size: 14px; color: var(--console-ink-2); pointer-events: none;"></sl-icon>
                </button>
                <button type="button" class="marker-id-action marker-id-save" title="Save id (Enter)"
                    style="display: none; align-items: center; justify-content: center; width: 22px; height: 22px; padding: 0;
                           background: transparent; border: none; border-radius: 0; cursor: pointer; flex-shrink: 0;">
                    <sl-icon name="check-circle" style="font-size: 14px; color: #22c55e; pointer-events: none;"></sl-icon>
                </button>
                <button type="button" class="marker-id-action marker-id-delete" title="Delete this marker"
                    style="display: none; align-items: center; justify-content: center; width: 22px; height: 22px; padding: 0;
                           background: transparent; border: none; border-radius: 0; cursor: pointer; flex-shrink: 0;">
                    <sl-icon name="trash-fill" style="font-size: 14px; color: #ef4444; pointer-events: none;"></sl-icon>
                </button>
                <button type="button" class="marker-id-action marker-id-remove" title="Delete this marker"
                    style="display: none; align-items: center; justify-content: center; width: 22px; height: 22px; padding: 0;
                           background: transparent; border: none; border-radius: 0; cursor: pointer; flex-shrink: 0;">
                    <sl-icon name="trash" style="font-size: 14px; color: var(--console-ink-2); pointer-events: none;"></sl-icon>
                </button>
                <button type="button" class="marker-id-action marker-id-shortcuts" title="Options for this point"
                    style="display: none; align-items: center; justify-content: center; width: 22px; height: 22px; padding: 0;
                           background: transparent; border: none; border-radius: 0; cursor: pointer; flex-shrink: 0;">
                    <sl-icon name="three-dots-vertical" style="font-size: 14px; color: var(--console-ink-2); pointer-events: none;"></sl-icon>
                </button>
                <button type="button" class="marker-id-action marker-id-close" title="Close"
                    style="display: none; align-items: center; justify-content: center; width: 22px; height: 22px; padding: 0;
                           background: transparent; border: none; border-radius: 0; cursor: pointer; flex-shrink: 0;">
                    <sl-icon name="x-lg" style="font-size: 13px; color: var(--console-ink-2); pointer-events: none;"></sl-icon>
                </button>
            </div>
        `;
    },

    /**
     * One menu row per feature selected here, in the same vocabulary as the
     * long-press shortcut menu (shortcut-menu-base.js) - layer thumbnail,
     * label, chevron - so a marker reads as a menu of what is at this point
     * rather than as a stack of cards. Each row expands its own details
     * accordion-style directly beneath it (see _openSummaryDetails) rather
     * than opening a separate flyout, so the whole marker scrolls as one
     * column no matter how many rows are open.
     *
     * The last row is always the reverse-geocoded address of the point itself,
     * so a marker says where it is whether or not anything was selected there.
     */
    _buildMarkerSummaryHTML(features, lngLat) {
        // A hairline on every row rather than one thick divider above the
        // whole list - the same per-row border _buildFeatureRowsHTML's own
        // field rows use, just one level up. Doubles as the separator from
        // whatever sits above the list (the comment box, or the header),
        // since the first row gets one too.
        // The pick checkbox (every row, the address included - see
        // _applyLabelPick) sits outside the chip button so it doesn't itself
        // toggle the accordion open; hidden until the id is being edited (see
        // startEdit/endEdit), where it becomes the name-picker widget's row.
        // It's centered against the chip alone (their own flex row, not the
        // item as a whole) so it lines up with the label regardless of
        // whether that row's details are open below it.
        // The layer-info row (_buildChipLayerRowHTML) is this chip's icon,
        // grown up: collapsed, only the small icon shows beside the value;
        // once this row is the one expanded, _openSummaryDetails hides that
        // icon and reveals the layer row in its place, as a full line above
        // the value instead of a small mark beside it (_closeAllSummaryDetails
        // swaps them back). The address row has no layer behind it, so it
        // keeps its plain icon always - layerRowHTML is just '' for it.
        const row = (iconHTML, fieldName, label, index, extraClass = '', layerRowHTML = '', valueColor = '', actionsHTML = '') => `
            <div class="marker-summary-item" data-badge-index="${index}" style="border-top: 1px solid ${MARKER_ROW_BORDER};">
                <div style="display: flex; align-items: center;">
                    <input type="checkbox" class="marker-summary-pick" data-badge-index="${index}"
                        style="display: none; flex-shrink: 0; cursor: pointer; margin-left: 8px; accent-color: #3b82f6;" />
                    <button type="button" class="shortcut-menu-item marker-summary-chip ${extraClass}"
                        data-badge-index="${index}" aria-expanded="false"
                        style="flex: 1; min-width: 0; flex-direction: column; align-items: stretch; gap: 3px; border-left: 2px solid transparent;"
                        title="${this._escapeAttr(fieldName ? `${fieldName}: ${label}` : label)}">
                        <div class="marker-summary-chip__main" style="display: flex; align-items: center; gap: 8px; width: 100%; flex: none;">
                            <span class="marker-summary-chip__icon" style="display: inline-flex; flex: none;">${iconHTML}</span>
                            <div style="display: flex; flex-direction: column; align-items: flex-start; flex: 1; min-width: 0; overflow: hidden;">
                                <span class="marker-summary-chip__value" data-short="${this._escapeAttr(this._truncateName(label, 30))}" data-full="${this._escapeAttr(label)}" style="${valueColor ? `color: ${this._escapeAttr(valueColor)}; ` : ''}flex: none; width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">${this._escapeAttr(this._truncateName(label, 30))}</span>
                                ${fieldName ? `<span class="marker-summary-chip__field" style="flex: none; width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 11px; line-height: 1.3; color: var(--console-ink-3);">${this._escapeAttr(fieldName)}</span>` : ''}
                                ${actionsHTML}
                            </div>
                            <span class="marker-summary-close" role="button" aria-label="Close" title="Close" style="display: none; flex: none; align-self: flex-start; align-items: center; justify-content: center; width: 22px; height: 22px; border-radius: 0; font-size: 14px; color: rgba(255, 255, 255, 0.72);"><sl-icon name="x-lg"></sl-icon></span>
                        </div>
                        ${layerRowHTML}
                    </button>
                </div>
                <div class="marker-summary-details" style="display: none; width: 100%; box-sizing: border-box; padding: 0 10px;"></div>
            </div>
        `;

        const rows = this._featuresInInspectorOrder(features).map(({ f, index }) => {
            const { fieldName, value } = this._getBadgeLabelInfo(f);
            const exportKind = f.isRasterInspection ? 'raster' : (f.feature?.geometry ? 'vector' : null);
            return row(this._featureIconHTML(f, lngLat), fieldName, value, index, '', this._buildChipLayerRowHTML(f.layerId, exportKind), f.pixelHex, this._buildChipActionsHTML(exportKind));
        });

        // Always last, never instead: where the point is is one more thing known
        // about it, alongside whatever was selected there - not a stand-in for
        // having selected nothing. Reads as pending until the reverse geocode
        // lands and rewrites it (see _renderMarkerAddress); the coordinates are
        // a field inside it rather than a placeholder for it (_coordinateField).
        rows.push(row('<sl-icon name="signpost"></sl-icon>', 'Address', 'Locating…',
            ADDRESS_BADGE_INDEX, 'marker-summary-chip--address'));

        return `
            <div class="marker-summary-row" style="display: flex; flex-direction: column; align-items: stretch;">
                ${rows.join('')}
            </div>
        `;
    },

    /** A thumbnail of the queried feature itself, styled as it is on the map, falling back to the layer's. */
    _featureIconHTML(f, lngLat, size = FEATURE_THUMBNAIL_SIZE) {
        const layerConfig = this._stateManager.getLayerConfig(f.layerId);
        const whole = f.isRasterInspection ? f : {
            ...f,
            feature: this._assembleTiledFeature(f.feature, f.layerId, layerConfig)
        };
        const tiles = (f.isRasterInspection || f.showsRaster)
            ? rasterTileWindow(this._map, f.layerId, lngLat || f.lngLat, size)
            : [];
        const thumbnail = FeatureThumbnail.generate(whole, layerConfig, size, { lngLat, tiles, map: this._map });
        if (!thumbnail) return this._layerIconHTML(f.layerId);
        if (thumbnail.classList.contains('feature-thumbnail')) {
            thumbnail.classList.add('feature-thumbnail--chip');
        } else {
            thumbnail.classList.add('shortcut-menu-icon-img');
        }
        return thumbnail.outerHTML;
    },

    /** A layer's thumbnail sized for a menu row, falling back to a generic icon. */
    _layerIconHTML(layerId) {
        const layerConfig = this._stateManager.getLayerConfig(layerId);
        const thumbnail = layerConfig && plainThumbnail(LayerThumbnail.generate(layerConfig, 15, { interactive: false }));
        if (!thumbnail) return '<sl-icon name="square"></sl-icon>';

        thumbnail.classList.add('shortcut-menu-icon-img');
        thumbnail.style.margin = '0';
        return thumbnail.outerHTML;
    },

    _buildMarkerBadgesHTML(features, lngLat, options = {}) {
        const { suppressEmptyBadge = false, pendingLayerIds = null, includeAddress = false } = options;

        // Layers still being queried (see MapMarkerManager.restoreMarkersFromSelectionLayer)
        // that haven't already produced a real badge — shown as a "Locating…" placeholder,
        // interleaved with real feature badges in the same layer order used elsewhere
        // (see LayerOrderManager.getInspectorDisplayOrder), so the list doesn't jump
        // around as each layer resolves.
        const foundLayerIds = new Set((features || []).map(f => f.layerId));
        const pendingIds = pendingLayerIds
            ? [...pendingLayerIds].filter(id => !foundLayerIds.has(id))
            : [];

        let html;
        if ((features && features.length > 0) || pendingIds.length > 0) {
            const order = new Map(this._getAllActiveLayersInInspectorOrder().map((l, i) => [l.id, i]));
            const orderOf = (layerId) => order.has(layerId) ? order.get(layerId) : Infinity;
            const entries = [
                ...this._featuresInInspectorOrder(features).map(({ f, index }) => ({ order: orderOf(f.layerId), sortIndex: index, render: () => {
                    const { fieldName, value } = this._getBadgeLabelInfo(f);
                    return this._createFeatureBadgeHTML(fieldName, value, index, f);
                } })),
                ...pendingIds.map(layerId => ({ order: orderOf(layerId), sortIndex: Infinity, render: () => this._createPendingLayerBadgeHTML(layerId) }))
            ].sort((a, b) => a.order - b.order || a.sortIndex - b.sortIndex);
            html = entries.map(entry => entry.render()).join('');
        } else if (suppressEmptyBadge) {
            // The clicked feature was a note, already shown in the comment box
            // above - nothing else to say about the point here.
            html = '';
        } else {
            // No features (empty map click) - nothing but the address row below.
            // Where the point is is a field of that address ($coordinates, see
            // _coordinateField), not a badge of its own: a popup whose whole
            // content is a pair of numbers says nothing the address doesn't.
            html = '';
        }

        // The place this point sits in, after whatever was selected here -
        // filled in once the reverse geocode returns (see _resolveMarkerAddress).
        if (includeAddress) html += this._createAddressBadgeHTML();

        return html;
    },
};
