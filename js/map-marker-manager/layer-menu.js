import { LayerThumbnail } from '../layer-thumbnail.js';
import { exportRasterLayerView } from '../raster-layer-export.js';
import { GeoLibreAPI } from '../geolibre-api.js';
import { plainThumbnail, GEOLIBRE_EXPORT_FORMAT, FEATURE_EXPORT_FORMATS, RASTER_EXPORT_FORMATS } from './constants.js';

export const layerMenuMethods = {
    /**
     * The expanded form of a chip's own layer icon (see _buildMarkerSummaryHTML's
     * `row`): a thumbnail beside the layer's title, one line, styled like
     * layer-stack-strip.js's own item row. Sits inside the chip as a band
     * below the feature's thumbnail and name, hidden until this row is the one expanded
     * (_openSummaryDetails shows it and hides the plain icon in its place;
     * _closeAllSummaryDetails swaps them back).
     *
     * The whole row is a button: clicking it opens the layer editor (map-creator.html) for
     * this layer (see _attachChipLayerRowHandler), carrying this specific
     * feature along so that panel can offer per-feature actions (zoom to
     * feature, export selected) alongside the whole-layer ones - which used
     * to crowd a three-dot menu into this row instead of living there.
     */
    _exportFormatsFor(layerId, exportKind) {
        const formats = exportKind === 'raster' ? RASTER_EXPORT_FORMATS : FEATURE_EXPORT_FORMATS;
        const layerConfig = this._stateManager.getLayerConfig(layerId);
        return GeoLibreAPI.canOpenLayer(layerConfig) ? [GEOLIBRE_EXPORT_FORMAT, ...formats] : formats;
    },

    _buildChipLayerRowHTML(layerId, exportKind = null) {
        const layerConfig = this._stateManager.getLayerConfig(layerId);
        if (!layerConfig) return '';

        const thumbnail = plainThumbnail(LayerThumbnail.generate(layerConfig, 20, { interactive: false }));
        let thumbnailHTML = '';
        if (thumbnail) {
            thumbnail.style.borderRadius = '4px';
            thumbnail.style.margin = '0';
            thumbnailHTML = thumbnail.outerHTML;
        }

        const layerName = this._escapeAttr(layerConfig.title || layerId);

        const exportHTML = exportKind
            ? this._buildFeatureExportMenuHTML(this._exportFormatsFor(layerId, exportKind))
            : '';

        return `
            ${exportHTML}
            <div class="marker-layer-info-row" data-layer-id="${this._escapeAttr(layerId)}"
                title="Open details for ${layerName}"
                style="display:none; flex:none; align-items:center; gap:6px; width:100%; cursor:pointer; box-sizing:border-box;
                       padding:5px 7px; margin-top:4px; border-radius: 0; background:var(--console-raised); border:1px solid var(--console-line);">
                ${thumbnailHTML}
                <span style="flex:1; min-width:0; overflow-wrap:break-word; white-space:normal; line-height:1.15; font-size:10.5px; color:var(--console-ink-3); font-weight:700; text-transform:uppercase; letter-spacing:0.1em;">${layerName}</span>
                <sl-icon name="info-circle" style="font-size:12px;color:var(--console-ink-3);flex:none;"></sl-icon>
            </div>
        `;
    },

    /**
     * The row of feature actions under the feature's title, in the same
     * column as it - just export for now, with room for more beside it. Hidden
     * until the row is expanded (_openSummaryDetails).
     */
    _buildChipActionsHTML(exportKind) {
        if (!exportKind) return '';
        return `<div class="marker-feature-export-bar" style="display:none; align-items:center; gap:4px; margin-top:4px;">
            <span class="marker-feature-export-btn" role="button" tabindex="0" title="Export this feature" aria-label="Export this feature"><sl-icon name="download"></sl-icon></span>
        </div>`;
    },

    /**
     * The export menu opened by the actions row's download button: one card per GIS
     * format with its own help text, like map-export.html's format picker.
     * Hidden until opened (see _attachChipLayerRowHandler).
     */
    _buildFeatureExportMenuHTML(formats = FEATURE_EXPORT_FORMATS) {
        // Radio names are per menu so several open markers never share a group.
        const group = `marker-csv-geom-${(this._exportMenuSeq = (this._exportMenuSeq || 0) + 1)}`;
        const csvOptions = `
            <div class="marker-export-card__options">
                <label><input type="radio" name="${group}" value="xy" checked> X/Y points</label>
                <label><input type="radio" name="${group}" value="wkt"> WKT geometry</label>
            </div>`;
        const cards = formats.map(format => `
            <div class="marker-export-card" role="button" tabindex="0" data-format="${format.value}">
                <sl-icon name="${format.icon}" class="marker-export-card__icon"></sl-icon>
                <div class="marker-export-card__text">
                    <span class="marker-export-card__label">${format.label}</span>
                    <span class="marker-export-card__help">${this._escapeAttr(format.description)}</span>
                    ${format.value === 'csv' ? csvOptions : ''}
                </div>
            </div>`).join('');
        return `<div class="marker-export-menu" style="display:none;">${cards}</div>`;
    },

    /**
     * Opens just this layer in GeoLibre: a one-layer project on the current
     * view, published to the shared pad GeoLibre's `?url=` loader reads (see
     * geolibre-api.js), the way the shortcut menu opens the whole map.
     */
    async _openLayerInGeoLibre(layerId) {
        const layerConfig = this._stateManager.getLayerConfig(layerId);
        const project = this._map && GeoLibreAPI.buildProjectForLayer(this._map, layerConfig);
        if (!project) {
            window.layerControl?._showToast('This layer cannot be opened in GeoLibre yet', 'error');
            return;
        }

        window.layerControl?._showToast('Opening in GeoLibre...', 'info');
        try {
            await GeoLibreAPI.publishProject(project);
            window.open(GeoLibreAPI.PROJECT_VIEWER_URL, '_blank', 'noopener');
        } catch (error) {
            console.error('[MapMarkerManager] Failed to publish GeoLibre project:', error);
            window.layerControl?._showToast('Could not open GeoLibre — publishing failed', 'error');
        }
    },

    /**
     * Wires the layer-info row built above, once per chip (not per open, since
     * unlike the fields table this row is static markup built alongside the
     * chip itself): a click posts the same `open-layer-info` message
     * layer-stack-strip.js's own title button does, plus this feature - the
     * one thing that message never carried before, since every other sender
     * opens a layer's info with nothing selected. stopPropagation so it
     * doesn't also toggle the chip's own accordion closed underneath it.
     */
    _attachChipLayerRowHandler(chip, f) {
        const row = chip.querySelector('.marker-layer-info-row');
        if (!row) return;

        const exportBtn = chip.querySelector('.marker-feature-export-btn');
        const exportMenu = chip.querySelector('.marker-export-menu');
        if (exportBtn && exportMenu) {
            const activate = (handler) => (e) => {
                // The card's own options (GeoCSV's geometry field) are
                // controls, not part of the click target that downloads.
                if (e.target.closest?.('.marker-export-card__options')) {
                    e.stopPropagation();
                    return;
                }
                if (e.type === 'keydown' && e.key !== 'Enter' && e.key !== ' ') return;
                e.preventDefault();
                e.stopPropagation();
                handler();
            };
            const bind = (target, handler) => {
                target.addEventListener('click', activate(handler));
                target.addEventListener('keydown', activate(handler));
            };
            bind(exportBtn, () => {
                const open = exportMenu.style.display === 'none';
                exportMenu.style.display = open ? 'flex' : 'none';
                exportBtn.classList.toggle('on', open);
            });
            exportMenu.querySelectorAll('.marker-export-card').forEach(card => {
                bind(card, () => {
                    exportMenu.style.display = 'none';
                    exportBtn.classList.remove('on');
                    if (card.dataset.format === 'geolibre') {
                        this._openLayerInGeoLibre(f.layerId);
                        return;
                    }
                    if (f.isRasterInspection) {
                        exportRasterLayerView({
                            format: card.dataset.format,
                            layerId: f.layerId,
                            exportControl: window.exportControl,
                            map: this._map
                        }).catch(err => console.warn('[MapMarkerManager] Raster export failed:', err));
                        return;
                    }
                    const options = card.dataset.format === 'csv'
                        ? { geometryField: card.querySelector('input[type="radio"]:checked')?.value || 'xy' }
                        : {};
                    this._handleLayerExportAction(
                        'export-selected', card.dataset.format, f.layerId,
                        encodeURIComponent(JSON.stringify(f.feature)), options
                    );
                });
            });
        }

        row.addEventListener('click', (e) => {
            e.stopPropagation();
            const layerConfig = this._stateManager.getLayerConfig(f.layerId);
            if (!layerConfig) return;
            window.postMessage({
                type: 'open-layer-info',
                layer: this._serializableForInfo(layerConfig),
                feature: this._serializableForInfo(f.feature)
            }, '*');
        });
    },

    /**
     * postMessage still structured-clones its payload even within the same
     * window, and a resolved layer config or feature can carry values
     * (functions, DOM nodes) that won't clone - same guard
     * layer-stack-strip.js's own _serializable uses.
     */
    _serializableForInfo(value) {
        try {
            return JSON.parse(JSON.stringify(value));
        } catch (e) {
            return null;
        }
    },

    /**
     * Footer for the expanded badge: layer thumbnail, atlas badge and layer name,
     * styled for the yellow badge.
     */
    _buildBadgeLayerFooter(f) {
        const layerConfig = this._stateManager.getLayerConfig(f.layerId);
        if (!layerConfig) return '';

        const thumbnail = plainThumbnail(LayerThumbnail.generate(layerConfig, 18, { interactive: false }));
        let thumbnailHTML = '';
        if (thumbnail) {
            thumbnail.style.borderRadius = '3px';
            thumbnail.style.margin = '0';
            thumbnailHTML = thumbnail.outerHTML;
        }

        let atlasBadge = '';
        const atlasName = layerConfig._sourceAtlas;
        const atlasMetadata = atlasName && window.layerRegistry?._atlasMetadata?.get(atlasName);
        if (atlasMetadata) {
            atlasBadge = `<span style="font-size:8px;padding:1px 5px;border-radius: 0;font-weight:600;color:white;background-color:${atlasMetadata.color || '#2563eb'};flex-shrink:0;">${this._escapeAttr(atlasMetadata.name)}</span>`;
        }

        const layerName = this._escapeAttr(layerConfig.title || f.layerId);

        return `<div class="feature-badge-footer" style="display:flex;align-items:center;gap:4px;margin-top:4px;padding-top:3px;border-top:1px solid #374151;">` +
            `${thumbnailHTML}${atlasBadge}` +
            `<span style="font-size:9px;color:#9ca3af;font-weight:600;flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${layerName}</span>` +
            this._buildLayerActionsMenuHTML(f.layerId, f.feature) +
            `</div>`;
    },
};
