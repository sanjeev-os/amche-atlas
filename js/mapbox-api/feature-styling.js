export const featureStylingMethods = {
    /**
     * Update line layers with dynamic sort keys for hover/selection z-ordering
     * @param {Set} selectedFeatureIds - Set of selected feature IDs
     * @param {Set} hoveredFeatureIds - Set of hovered feature IDs
     */
    updateLineLayerSortKeys(selectedFeatureIds, hoveredFeatureIds) {
        const style = this.getStyle();
        if (!style || !style.layers) return;

        const selectedIds = Array.from(selectedFeatureIds);
        const hoveredIds = Array.from(hoveredFeatureIds);

        // Skip when nothing changed — setLayoutProperty triggers a worker relayout
        // of the line geometry, so re-applying an identical sort key is pure cost.
        const signature = `${selectedIds.join(',')}|${hoveredIds.join(',')}`;
        if (signature === this._lastSortKeySignature) return;
        this._lastSortKeySignature = signature;

        // Defer the relayout to the next frame. Changing line-sort-key forces
        // Mapbox to re-tessellate every line-outline layer on the worker, which
        // blocks the next WebGL repaint — on mobile this delays selection markers
        // and the selection layer by ~1s. Deferring lets the selection visuals
        // paint first; the z-ordering settles a frame later.
        if (this._sortKeyRAF) cancelAnimationFrame(this._sortKeyRAF);
        this._sortKeyRAF = requestAnimationFrame(() => {
            this._sortKeyRAF = null;
            style.layers.forEach(layer => {
                if (layer.type === 'line' && layer.id.includes('-outline')) {
                    const sortKeyExpression = [
                        'case',
                        ['in', ['id'], ['literal', selectedIds]], 3,
                        ['in', ['id'], ['literal', hoveredIds]], 1,
                        2
                    ];

                    try {
                        this._map.setLayoutProperty(layer.id, 'line-sort-key', sortKeyExpression);
                    } catch (error) {
                        console.warn(`Failed to update sort key for ${layer.id}:`, error);
                    }
                }
            });
        });
    },

    /**
     * Double icon-size for selected features on symbol layers whose base size
     * was captured at creation (layer.metadata.baseIconSize - see
     * _createLayerConfig). icon-size is a layout property, and Mapbox GL
     * rejects feature-state expressions on layout properties, so selection is
     * matched the same way updateLineLayerSortKeys matches it: a literal list
     * of selected feature ids re-applied via setLayoutProperty.
     * @param {Set} selectedFeatureIds - Set of selected feature IDs
     */
    updateSymbolLayerIconSizes(selectedFeatureIds) {
        const style = this.getStyle();
        if (!style || !style.layers) return;

        const selectedIds = Array.from(selectedFeatureIds);

        const signature = selectedIds.join(',');
        if (signature === this._lastIconSizeSignature) return;
        this._lastIconSizeSignature = signature;

        style.layers.forEach(layer => {
            const baseSize = layer.metadata?.baseIconSize;
            if (layer.type !== 'symbol' || typeof baseSize !== 'number') return;

            const sizeExpression = selectedIds.length
                ? ['case', ['in', ['id'], ['literal', selectedIds]], baseSize * 2, baseSize]
                : baseSize;

            try {
                this._map.setLayoutProperty(layer.id, 'icon-size', sizeExpression);
            } catch (error) {
                console.warn(`Failed to update icon size for ${layer.id}:`, error);
            }
        });
    },
};
