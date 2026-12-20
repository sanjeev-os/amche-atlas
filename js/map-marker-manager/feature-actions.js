export const featureActionsMethods = {
    /** Scroll/selection guards and the "show all properties" toggle inside a rendered feature table. */
    _attachFeatureDetailsHandlers(root) {
        const details = root.querySelector('.feature-badge-details');
        if (!details) return;

        const legendImage = details.querySelector('.marker-legend-image');
        if (legendImage) {
            legendImage.addEventListener('click', (e) => {
                e.stopPropagation();
                this._showImageLightbox(legendImage.src, legendImage.alt);
            });
        }

        const showAllBtn = details.querySelector('.badge-show-all-props-btn');
        if (!showAllBtn) return;

        showAllBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            const shown = details.querySelector('.badge-shown-properties');
            const all = details.querySelector('.badge-all-properties');
            const total = showAllBtn.dataset.total;
            const isShowingAll = all.style.display !== 'none';
            all.style.display = isShowingAll ? 'none' : 'block';
            if (shown) shown.style.display = isShowingAll ? 'block' : 'none';
            showAllBtn.textContent = isShowingAll ? `Show all ${total} properties` : 'Show less';
        });
    },

    /**
     * Full-screen overlay for a legend image (see _buildLegendImageHTML) -
     * the inline thumbnail is too small to read a busy categorical legend
     * off. No existing modal/lightbox in the app to reuse, so this is a
     * plain fixed overlay: click the backdrop,
     * click the close button, or press Escape to dismiss.
     */
    _showImageLightbox(src, alt = 'Legend') {
        document.querySelectorAll('.raster-legend-lightbox').forEach(el => el.remove());

        const overlay = document.createElement('div');
        overlay.className = 'raster-legend-lightbox';
        overlay.style.cssText = `
            position: fixed; inset: 0; z-index: 10000;
            background: rgba(0,0,0,0.72);
            display: flex; align-items: center; justify-content: center;
            padding: 24px; cursor: zoom-out;
        `;
        overlay.innerHTML = `
            <img src="${this._escapeAttr(src)}" alt="${this._escapeAttr(alt)}"
                style="max-width:100%; max-height:100%; border-radius: 0; box-shadow:var(--console-shadow); cursor:default;" />
            <button type="button" class="raster-legend-lightbox-close" aria-label="Close"
                style="position:absolute; top:16px; right:16px; width:32px; height:32px; border-radius: 0;
                       background:var(--console-surface); border:1px solid var(--console-line-strong); box-shadow:var(--console-shadow); color:var(--console-ink); font-size:16px; cursor:pointer;
                       display:flex; align-items:center; justify-content:center;"><sl-icon name="x-lg"></sl-icon></button>
        `;

        const close = () => {
            overlay.remove();
            document.removeEventListener('keydown', onKey);
        };
        const onKey = (e) => { if (e.key === 'Escape') close(); };

        overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });
        overlay.querySelector('.raster-legend-lightbox-close').addEventListener('click', close);
        document.addEventListener('keydown', onKey);

        document.body.appendChild(overlay);
    },

    /**
     * Wires every property row (see _buildFeatureRowsHTML's `interactive`):
     * clicking one selects it - highlighting it, hiding any other row's own
     * actions, and copying `key\tvalue` to the clipboard as a quick
     * reference - and reveals its Replace/Add/Remove Filter buttons.
     * Hovering a row (or its Add/Remove button specifically) only previews
     * what that action would do on the map; only an actual click ever
     * touches `activeConditions`, the layer's own config, or the URL (all
     * three are _applyFeatureFilter's job), so glancing at a row never has a
     * side effect by itself.
     *
     * Once a property is already part of the filter, the only thing left to
     * offer is dropping it again - not replacing or re-adding what's already
     * there - so its row shows just "Remove From Filter" (see
     * isConditionActive). Otherwise: the filter opens narrowed to
     * inspect.id's own value by default (see `activeConditions`'s initial
     * value below) - but since that field uniquely names one feature
     * already, "Add"ing it to anything else would just collapse back to the
     * same single feature "Replace" already gives you, so its row never
     * offers that option. The same reasoning gates every *other* row's own
     * "Add": from that one-feature starting filter, adding a second property
     * on top of it is equally pointless - only once the filter has actually
     * been replaced with something broader does combining further make
     * sense.
     */
    _attachFeatureRowActionHandlers(details, f) {
        const rows = [...details.querySelectorAll('.feature-row')].filter(row => row.dataset.fieldKey);
        if (!rows.length) return;

        const layerConfig = this._stateManager.getLayerConfig(f.layerId);
        const idField = layerConfig?.inspect?.id || null;
        const properties = f.feature?.properties || {};

        let activeConditions = (idField && properties[idField] !== undefined)
            ? [{ key: idField, value: properties[idField] }]
            : [];
        let selectedKey = null;

        const isIdOnlyFilter = () => activeConditions.length === 1 && activeConditions[0].key === idField;
        const applyConditions = () => this._applyFeatureFilter(f.layerId, activeConditions);

        const setHighlighted = (btn, on) => {
            if (!btn) return;
            btn.style.background = on ? 'rgba(124, 180, 255, 0.3)' : 'rgba(124, 180, 255, 0.1)';
            btn.style.borderColor = on ? 'var(--console-blue)' : 'rgba(124, 180, 255, 0.35)';
            btn.style.color = on ? 'var(--console-ink)' : 'var(--console-blue)';
        };

        /**
         * A live preview only - never touches `activeConditions`, the
         * layer's own config, or the URL (that's all _applyFeatureFilter,
         * only ever run from a click below). Lets hovering a row or its Add
         * button show what committing it would look like on the map without
         * it being saved unless the button is actually clicked.
         */
        const previewConditions = (conditions) => {
            if (!this._map || !f.layerId) return;
            const saved = this._originalLayerFilters?.get(f.layerId);
            const filter = conditions.length
                ? ['all', ...conditions.map(({ key: k, value }) => ['==', ['get', k], value])]
                : null;
            this._getMapboxSubLayerIds(f.layerId).forEach(subLayerId => {
                try {
                    this._map.setFilter(subLayerId, filter ?? saved?.perSubLayer?.get(subLayerId) ?? null);
                } catch (e) {
                    // Layer may have been removed from the map since.
                }
            });
        };
        // Back to whatever is actually committed, not necessarily "no filter".
        const cancelPreview = () => previewConditions(activeConditions);

        const isConditionActive = (key) => activeConditions.some(c => c.key === key);

        const syncRowActions = () => {
            rows.forEach(row => {
                const key = row.dataset.fieldKey;
                const isSelected = key === selectedKey;
                row.style.background = isSelected ? 'var(--console-hover)' : 'transparent';

                const actions = row.querySelector('.feature-row-actions');
                if (!actions) return;
                actions.style.display = isSelected ? 'flex' : 'none';
                if (!isSelected) return;

                const replaceBtn = actions.querySelector('[data-action="replace"]');
                const addBtn = actions.querySelector('[data-action="add"]');
                const removeBtn = actions.querySelector('[data-action="remove"]');

                // Already part of the filter - the only thing left to offer
                // is dropping it, not replacing or re-adding what's already
                // there.
                if (isConditionActive(key)) {
                    if (replaceBtn) replaceBtn.style.display = 'none';
                    if (addBtn) addBtn.style.display = 'none';
                    if (removeBtn) removeBtn.style.display = 'inline-flex';
                    return;
                }
                if (removeBtn) removeBtn.style.display = 'none';

                if (key === idField) {
                    if (replaceBtn) replaceBtn.style.display = 'inline-flex';
                    if (addBtn) addBtn.style.display = 'none';
                } else {
                    if (replaceBtn) replaceBtn.style.display = 'inline-flex';
                    if (addBtn) addBtn.style.display = isIdOnlyFilter() ? 'none' : 'inline-flex';
                }
            });
        };

        rows.forEach(row => {
            const key = row.dataset.fieldKey;

            row.addEventListener('click', (e) => {
                if (e.target.closest('.feature-row-action')) return;
                e.stopPropagation();

                navigator.clipboard?.writeText?.(`${key}\t${properties[key]}`).catch(() => {});
                selectedKey = selectedKey === key ? null : key;
                syncRowActions();
            });

            const replaceBtn = row.querySelector('[data-action="replace"]');
            const addBtn = row.querySelector('[data-action="add"]');
            const removeBtn = row.querySelector('[data-action="remove"]');
            // Same reasoning as the summary row's own pick checkbox
            // (_attachMarkerSummaryHandlers): stop the press from bubbling
            // into the row's own click above, or the balloon drag beyond it.
            [replaceBtn, addBtn, removeBtn].forEach(btn => btn?.addEventListener('mousedown', (e) => e.stopPropagation()));

            // Hovering the row previews what its Replace Filter button would
            // do - and highlights that button - without saving anything; only
            // an actual click (below) ever touches the filter. Skipped once
            // this property is already part of the filter: there's no Replace
            // button showing then (see syncRowActions), only Remove, which
            // previews its own effect below instead. A hidden/unselected
            // row's actions never receive a real pointer event in the first
            // place, so none of this needs an `isSelected` guard of its own.
            row.addEventListener('mouseenter', () => {
                if (isConditionActive(key)) return;
                previewConditions([{ key, value: properties[key] }]);
                setHighlighted(replaceBtn, true);
            });
            row.addEventListener('mouseleave', () => {
                if (isConditionActive(key)) return;
                cancelPreview();
                setHighlighted(replaceBtn, false);
            });

            // Hovering Add specifically previews the combined filter instead
            // of Replace's, and highlights Add instead - falling back to the
            // row's own Replace preview on its way out rather than cancelling
            // outright, since the pointer is still over the row at that point.
            addBtn?.addEventListener('mouseenter', () => {
                previewConditions([...activeConditions.filter(c => c.key !== key), { key, value: properties[key] }]);
                setHighlighted(replaceBtn, false);
                setHighlighted(addBtn, true);
            });
            addBtn?.addEventListener('mouseleave', () => {
                previewConditions([{ key, value: properties[key] }]);
                setHighlighted(addBtn, false);
                setHighlighted(replaceBtn, true);
            });

            // Hovering Remove previews the filter with just this one
            // condition dropped - the mirror image of Add's preview above.
            removeBtn?.addEventListener('mouseenter', () => {
                previewConditions(activeConditions.filter(c => c.key !== key));
                setHighlighted(removeBtn, true);
            });
            removeBtn?.addEventListener('mouseleave', () => {
                cancelPreview();
                setHighlighted(removeBtn, false);
            });

            replaceBtn?.addEventListener('click', (e) => {
                e.stopPropagation();
                activeConditions = [{ key, value: properties[key] }];
                applyConditions();
                setHighlighted(replaceBtn, false);
                syncRowActions();
            });

            addBtn?.addEventListener('click', (e) => {
                e.stopPropagation();
                activeConditions = [...activeConditions.filter(c => c.key !== key), { key, value: properties[key] }];
                applyConditions();
                setHighlighted(addBtn, false);
                syncRowActions();
            });

            removeBtn?.addEventListener('click', (e) => {
                e.stopPropagation();
                activeConditions = activeConditions.filter(c => c.key !== key);
                applyConditions();
                setHighlighted(removeBtn, false);
                syncRowActions();
            });
        });

        // Narrows to just this feature the moment its details open, same
        // starting point every time - see the doc comment above.
        applyConditions();
    },
};
