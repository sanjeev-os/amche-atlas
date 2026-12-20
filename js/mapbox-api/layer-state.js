import { setPixelEdits } from '../raster-color-key.js';
import { resolveGeeApp } from '../gee-app.js';

export const layerStateMethods = {
    /**
     * Remove a layer group from the map
     * @param {string} groupId - Layer group identifier
     * @param {Object} config - Layer configuration
     * @returns {boolean} - Success status
     */
    /** Redraw a raster layer's tiles with its config's colorKey and recolor (js/raster-color-key.js). */
    updateLayerColorKey(groupId, config) {
        const sources = new Set(this.getLayerGroupIds(groupId, config)
            .map(id => this._map.getLayer(id)?.source).filter(Boolean));
        sources.forEach(sourceId => setPixelEdits(this._map.getSource(sourceId), config));
    },

    /** Point an Earth Engine app layer's tiles at the app's output for the config's current params. */
    async updateGeeAppLayer(groupId, config) {
        const gee = await resolveGeeApp(config);
        this._map.getSource(`tms-${groupId}`)?.setTiles?.([gee.url]);
        return gee;
    },

    /**
     * Update layer opacity
     * @param {string} groupId - Layer group identifier
     * @param {Object} config - Layer configuration
     * @param {number} opacity - Opacity value (0-1)
     * @returns {boolean} - Success status
     */
    /**
     * Dim a layer group - to fully transparent, or to `level` of its opacity -
     * or restore it.
     *
     * Used for layer isolation instead of layout.visibility: a hidden layer makes
     * Mapbox GL release the tiles nothing visible needs any more and re-request
     * them when it comes back, which turns a hover isolation into repeated
     * tileset downloads. A transparent layer stays live and keeps its tiles.
     *
     * Restoring replays the exact paint values captured when the group was dimmed,
     * rather than writing a flat opacity back. Opacity here is routinely a
     * data-driven or zoom-interpolated expression (feature-state highlights,
     * zoom ramps), and writing a constant over it would silently flatten the
     * layer's styling for the rest of the session.
     */
    setLayerGroupDimmed(groupId, config, dimmed, level = 0) {
        if (dimmed) {
            // Already dimmed - re-recording now would snapshot the dimmed values;
            // only the level changes, the original values stay recorded
            if (this._dimSnapshots.has(groupId)) return this.updateLayerOpacity(groupId, config, level);

            const snapshot = [];
            this._opacityRecorder = snapshot;
            try {
                this.updateLayerOpacity(groupId, config, level);
            } finally {
                this._opacityRecorder = null;
            }
            this._dimSnapshots.set(groupId, snapshot);
            return true;
        }

        const snapshot = this._dimSnapshots.get(groupId);
        // Nothing recorded: the group was never dimmed through here, so fall back
        // to the ordinary "restore configured opacity" path.
        if (!snapshot) return this.updateLayerOpacity(groupId, config, 1);

        this._dimSnapshots.delete(groupId);
        snapshot.forEach(([layerId, prop, value]) => {
            if (this._map.getLayer(layerId)) {
                this._map.setPaintProperty(layerId, prop, value);
            }
        });
        return true;
    },

    /**
     * setPaintProperty for the opacity setters, capturing the value it replaces
     * whenever a dim snapshot is being recorded (see setLayerGroupDimmed).
     *
     * A number written over a feature-state expression is kept feature-state
     * dependent: Mapbox GL reuses the tile's data-driven paint binder on the
     * next feature-state change (a hover, a selection) before the tile is
     * rebuilt, and a constant there throws "this.expression.evaluate is not a
     * function" in the render loop.
     */
    _setOpacityPaint(layerId, prop, value) {
        const current = this._map.getPaintProperty(layerId, prop);
        if (this._opacityRecorder) {
            this._opacityRecorder.push([layerId, prop, current]);
        }
        if (typeof value === 'number' && Array.isArray(current) && JSON.stringify(current).includes('"feature-state"')) {
            value = ['case', ['boolean', ['feature-state', '_opacity'], false], value, value];
        }
        this._map.setPaintProperty(layerId, prop, value);
    },
};
