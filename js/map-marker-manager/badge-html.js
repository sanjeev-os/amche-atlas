import { formatAttributeValue } from '../attribute-value-renderer.js';
import { resolveLocalizedProperty } from '../locale-text-field.js';
import { localeManager } from '../locale-manager.js';
import { isLegendHtml, legendHtmlElement } from '../legend-html.js';

export const badgeHtmlMethods = {
    /**
     * inspect.label / inspect.fields' name-field values (see docs/API.md)
     * follow the current locale's fallback chain (js/locale-text-field.js,
     * js/locale-manager.js) instead of the literal property, so switching
     * languages updates these labels the same way it does the map's own
     * `text-field`. A non-name field passes through unchanged.
     */
    _localizedValue(properties, field) {
        return resolveLocalizedProperty(properties, field, localeManager.getLanguageCodes());
    },

    _truncateName(value, max = 50) {
        const s = String(value ?? '');
        return s.length > max ? `${s.slice(0, max)}...` : s;
    },

    _escapeAttr(value) {
        return String(value ?? '')
            .replace(/&/g, '&amp;')
            .replace(/"/g, '&quot;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;');
    },

    _getBadgeLabelInfo(f) {
        if (f.isStyleInspection) return { fieldName: f.styleTitle, value: f.featureId };
        const layerConfig = this._stateManager.getLayerConfig(f.layerId);
        if (f.isRasterInspection) {
            const title = layerConfig?.title || f.layerId;
            if (f.featureId !== f.pixelHex) return { fieldName: title, value: f.featureId };
            return { fieldName: layerConfig?.legendImage ? 'View Legend' : null, value: title };
        }
        const inspectConfig = layerConfig?.inspect || {};
        const labelField = inspectConfig.label || inspectConfig.id || 'id';
        const value = this._localizedValue(f.feature?.properties, labelField) ?? f.featureId;
        return { fieldName: inspectConfig.title || inspectConfig.label || labelField, value };
    },

    _createFeatureBadgeHTML(fieldName, value, index, f) {
        const display = this._truncateName(value, 50);
        const detailsHTML = f ? this._buildBadgeAttributeTable(f) : '';
        return `
            <div class="feature-badge" data-badge-index="${index}" title="${this._escapeAttr(value)}" style="
                display: flex;
                flex-direction: column;
                align-items: flex-start;
                width: 100%;
                box-sizing: border-box;
                background: transparent;
                border-radius: 0;
                padding: 4px 8px;
                cursor: pointer;
                transition: background 0.15s, opacity 0.15s;
            ">
                <div class="feature-badge-header" style="display: flex; flex-direction: row; align-items: center; gap: 4px; width: 100%;">
                    <div style="display: flex; flex-direction: column; align-items: flex-start; width: 100%; min-width: 0;">
                        <span style="font-size: 8px; line-height: 1.1; font-weight: 600; color: #9ca3af; text-transform: uppercase; letter-spacing: 0.02em; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 100%; min-width: 0;">${this._escapeAttr(fieldName)}</span>
                        <span class="badge-value" data-full="${this._escapeAttr(value)}" data-short="${this._escapeAttr(display)}" style="font-size: 11px; line-height: 1.2; font-weight: 700; color: #f3f4f6; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 100%; min-width: 0;">${this._escapeAttr(display)}</span>
                    </div>
                </div>
                ${detailsHTML}
            </div>
        `;
    },

    /**
     * A "Locating…" placeholder shown in place of a feature badge for a layer whose
     * query hasn't resolved yet (see MapMarkerManager.restoreMarkersFromSelectionLayer).
     * Not a `.feature-badge` — has no backing feature, so it's excluded from
     * _attachBadgeHandlers' click/hover wiring without any special-casing there.
     */
    _createPendingLayerBadgeHTML(layerId) {
        const layerConfig = this._stateManager.getLayerConfig(layerId);
        const title = layerConfig?.title || layerId;
        return `
            <div class="pending-layer-badge" style="
                display: flex;
                align-items: center;
                gap: 6px;
                width: 100%;
                box-sizing: border-box;
                border-radius: 0;
                padding: 4px 8px;
                opacity: 0.7;
            ">
                <sl-spinner style="font-size: 10px; --indicator-color: #9ca3af;"></sl-spinner>
                <span style="font-size: 10px; font-weight: 600; color: #9ca3af; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${this._escapeAttr(title)}: Locating…</span>
            </div>
        `;
    },

    /**
     * Build the collapsible attribute table shown when a badge is selected.
     * Uses the layer's field-selection config (inspect.fields / fieldTitles,
     * falling back to all non-empty properties), styled to match the yellow badge.
     */
    _buildBadgeAttributeTable(f) {
        if (!f || !f.feature) return '';

        return `<div class="feature-badge-details" ${this._featureHandlerAttrs(f)} style="display:none;width:100%;margin-top:3px;border-top:1px solid #374151;padding-top:3px;max-height:180px;overflow-y:auto;">` +
            `<div class="custom-html-container"></div>` +
            this._buildFeatureRowsHTML(f) +
            this._buildBadgeLayerFooter(f) +
            `</div>`;
    },

    /**
     * A feature's fields as label/value rows - the shared body of both the
     * stacked badge table (hover markers) and the flyout (selection markers).
     *
     * `interactive` (the accordion only - see _buildFeatureFlyoutContentHTML)
     * makes each row clickable (see _attachFeatureRowActionHandlers) - left
     * off for the hover badge table, whose popup is too transient for that to
     * make sense.
     */
    _buildFeatureRowsHTML(f, interactive = false) {
        if (!f || !f.feature) return '';
        const layerConfig = this._stateManager.getLayerConfig(f.layerId);
        const inspectConfig = layerConfig?.inspect || {};
        const properties = f.feature.properties || {};
        const fields = inspectConfig.fields || [];
        const fieldTitles = inspectConfig.fieldTitles || [];

        // Two columns, field name then value, both the same size and weight -
        // a conventional attribute table, dimmed so the feature's own name
        // above it leads.
        // Interactive rows also carry a Replace/Add Filter action pair,
        // hidden until the row is clicked (see _attachFeatureRowActionHandlers).
        const buildRow = (label, value, key, original = key) => {
            const valueHTML = formatAttributeValue(value, { truncateMax: 40 });
            const actionsHTML = interactive ? `
                <div class="feature-row-actions" style="display:none; gap:6px; padding-top:3px;">
                    <button type="button" class="feature-row-action" data-action="replace"
                        style="display:inline-flex; align-items:center; gap:3px; font-size:10.5px; font-weight:600; color:var(--console-blue); background:rgba(124,180,255,0.1); border:1px solid rgba(124,180,255,0.35); border-radius: 0; padding:3px 8px; cursor:pointer;">Replace Filter</button>
                    <button type="button" class="feature-row-action" data-action="add"
                        style="display:inline-flex; align-items:center; gap:3px; font-size:10.5px; font-weight:600; color:var(--console-blue); background:rgba(124,180,255,0.1); border:1px solid rgba(124,180,255,0.35); border-radius: 0; padding:3px 8px; cursor:pointer;">
                        <sl-icon name="plus-circle-dotted" style="font-size:11px;"></sl-icon>Add To Filter</button>
                    <button type="button" class="feature-row-action" data-action="remove"
                        style="display:none; align-items:center; gap:3px; font-size:10.5px; font-weight:600; color:var(--console-blue); background:rgba(124,180,255,0.1); border:1px solid rgba(124,180,255,0.35); border-radius: 0; padding:3px 8px; cursor:pointer;">
                        <sl-icon name="dash-circle" style="font-size:11px;"></sl-icon>Remove From Filter</button>
                </div>` : '';
            return `<div class="feature-row" data-field-key="${this._escapeAttr(key ?? '')}"
                    style="display:flex; flex-direction:column; align-items:stretch; padding:5px 0; border-bottom:1px solid var(--console-line); ${interactive ? 'cursor:pointer;' : ''}">` +
                `<div style="display:flex; align-items:flex-start; gap:10px; color:var(--console-ink); font-size:11.5px; line-height:1.35;">` +
                `<div class="feature-row-key"${original && original !== label ? ` title="${this._escapeAttr(original)}"` : ''} style="color:var(--console-ink-3); flex:0 0 38%; max-width:38%; min-width:0; word-break:break-word;">${this._escapeAttr(label)}</div>` +
                `<div class="feature-row-value" style="flex:1; min-width:0; word-break:break-word; white-space:pre-line;">${valueHTML}</div>` +
                `</div>` +
                actionsHTML +
                `</div>`;
        };

        // The label field leads, as the feature's own name does above - so it is
        // left out of the rows that follow rather than listed twice.
        const labelKey = inspectConfig.label || inspectConfig.id || 'id';
        const { fieldName: labelTitle, value: labelValue } = this._getBadgeLabelInfo(f);
        const hasLabel = labelValue !== null && labelValue !== undefined && labelValue !== '';
        const labelRow = f.isRasterInspection && f.featureId === f.pixelHex
            ? buildRow('Color', f.pixelHex, '')
            : hasLabel ? buildRow(labelTitle, labelValue, labelKey in properties ? labelKey : '', labelKey) : '';

        const validEntries = Object.entries(properties)
            .filter(([k, v]) => v !== null && v !== undefined && v !== '' && !(hasLabel && k === labelKey));

        let rows = [];
        if (fields.length > 0) {
            rows = fields.map((fieldName, i) => {
                if (hasLabel && fieldName === labelKey) return '';
                const value = this._localizedValue(properties, fieldName);
                if (value !== null && value !== undefined && value !== '') {
                    return buildRow(fieldTitles[i] || fieldName, value, fieldName);
                }
                return '';
            }).filter(Boolean);
        } else {
            rows = validEntries.map(([k, v]) => buildRow(k, v, k));
        }

        if (rows.length === 0 && !labelRow) {
            rows = [`<div style="font-size:11.5px;color:var(--console-ink-3);padding:4px 0;">No attributes</div>`];
        }
        const shownCount = rows.length;
        if (labelRow) rows.unshift(labelRow);

        // Configured `fields` only shows a curated subset — offer a toggle to reveal
        // every non-empty property.
        let allPropertiesHTML = '';
        let showAllButton = '';
        if (fields.length > 0 && validEntries.length > shownCount) {
            const allRows = validEntries.map(([k, v]) => buildRow(k, v, k));
            allPropertiesHTML = `<div class="badge-all-properties" style="display:none;">${allRows.join('')}</div>`;
            const btnStyle = `margin-top:2px;padding:6px 0;background:transparent;color:var(--console-blue);border:none;font-size:11.5px;cursor:pointer;width:100%;text-align:left;`;
            showAllButton = `<button class="badge-show-all-props-btn" data-total="${validEntries.length}" style="${btnStyle}">Show all ${validEntries.length} properties</button>`;
        }

        return `<div class="badge-shown-properties">${rows.join('')}</div>${allPropertiesHTML}${showAllButton}`;
    },

    /** Data attributes _loadInspectionHandlerHTML reads to load a layer's inspect.onClick handler (config/{atlas}.js). */
    _featureHandlerAttrs(f) {
        const layerConfig = this._stateManager.getLayerConfig(f.layerId);
        const onClick = layerConfig?.inspect?.onClick || '';
        const needsHandler = layerConfig?._sourceAtlas && onClick;
        return `data-needs-handler="${needsHandler ? 'true' : 'false'}" data-atlas="${layerConfig?._sourceAtlas || ''}" ` +
            `data-handler="${onClick}" data-feature-data="${encodeURIComponent(JSON.stringify(f.feature))}"`;
    },

    /**
     * One feature's table for its accordion details: just the fields now -
     * the layer-info row that used to lead it (thumbnail/atlas/name/actions)
     * has moved up into the chip itself (see _buildChipLayerRowHTML), since
     * that row is what the chip's own icon collapses back down to when this
     * feature isn't the one expanded.
     */
    _buildFeatureFlyoutContentHTML(f) {
        return `<div class="feature-badge-details" ${this._featureHandlerAttrs(f)} style="display:block;width:100%;">` +
            `<div class="custom-html-container"></div>` +
            this._buildLegendImageHTML(f) +
            this._buildFeatureRowsHTML(f, true) +
            `</div>`;
    },

    /**
     * A raster pixel's inspect flyout (see _inspectRasterPixel) can only
     * show a color or a class name in the chip itself - the layer's own
     * legendImage, if it has one, is the fuller picture. Shown clickable to
     * expand (see _attachLegendImageHandler); vector features never carry
     * one, so this is a no-op for them.
     */
    _buildLegendImageHTML(f) {
        if (!f.isRasterInspection) return '';
        const layerConfig = this._stateManager.getLayerConfig(f.layerId);
        if (!layerConfig?.legendImage) return '';
        if (isLegendHtml(layerConfig.legendImage)) {
            return `<div style="padding:4px 0 6px; background:#fff; color:#111; border-radius: 0;">${legendHtmlElement(layerConfig.legendImage).outerHTML}</div>`;
        }

        return `<div style="padding:4px 0 6px;">` +
            `<img class="marker-legend-image" src="${this._escapeAttr(layerConfig.legendImage)}" alt="Legend" title="Click to expand"
                style="display:block; max-width:100%; border-radius: 0; cursor:zoom-in;" />` +
            `</div>`;
    },

    _escapeHtml(text) {
        return String(text)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    },
};
