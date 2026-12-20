import { rasterHasColorAt } from '../raster-tile-window.js';
import { RasterPixelInspector } from '../raster-pixel-inspector.js';
import { inspectStyleLayers, buildStyleInspectionHTML } from '../style-layer-inspector.js';
import { RASTER_INSPECTABLE_TYPES } from './constants.js';

export const inspectionMethods = {
    /**
     * Labels the pixel at `lngLat` using the active raster layers' own
     * `legendMap`s (see docs/API.md's "Categorical Raster Legends" section
     * and js/raster-pixel-inspector.js), or the raw pixel color as a
     * fallback when none apply. Returns a feature-shaped object compatible
     * with addMarker()'s badge rendering (_getBadgeLabelInfo falls back to
     * `featureId` when there's no `feature.properties` field to read), or
     * null if there's no active raster layer or nothing rendered there.
     */
    /**
     * One raster feature per stacked raster layer, so each gets its own row
     * and thumbnail: the single reading above (a legendMap match, or the raw
     * color for the topmost layer), plus every other active non-basemap
     * raster layer - classified by its own legendMap when it matches the
     * sampled color, else showing that same color.
     */
    async _appendStyleInspection(markerId, lngLat) {
        if (!this._hasActiveStyleLayers()) return;
        const inspected = await this._inspectStyleLayers(lngLat);
        const markerData = this._markers.get(markerId);
        if (!markerData) return;
        const present = new Set(markerData.badgeFeatures.filter(f => f.isStyleInspection).map(f => f.layerId));
        this._appendInspectedFeatures(markerId, lngLat, inspected.filter(f => !present.has(f.layerId)));
    },

    async _appendRasterInspection(markerId, lngLat) {
        const extra = await this._inspectRasterPixels(lngLat);
        this._appendInspectedFeatures(markerId, lngLat, extra);
    },

    _appendInspectedFeatures(markerId, lngLat, extra) {
        const markerData = this._markers.get(markerId);
        if (!markerData || !extra.length) return;

        const startIndex = markerData.badgeFeatures.length;
        markerData.badgeFeatures.push(...extra);
        if (markerData.features !== markerData.badgeFeatures) markerData.features.push(...extra);

        const el = markerData.marker.getElement();
        const template = document.createElement('div');
        template.innerHTML = this._buildMarkerSummaryHTML(markerData.badgeFeatures, lngLat);
        const addressItem = el.querySelector('.marker-summary-chip--address')?.closest('.marker-summary-item');
        const container = el.querySelector('.marker-summary-row');
        if (!container) return;
        template.querySelectorAll('.marker-summary-item').forEach(item => {
            const index = parseInt(item.dataset.badgeIndex, 10);
            if (index >= startIndex) container.insertBefore(item, addressItem || null);
        });
        this._attachMarkerSummaryHandlers(el, markerData.badgeFeatures, lngLat, startIndex);
        this._showInlineInspections(el, markerData.badgeFeatures, startIndex);
        this._syncMarkerLeader(el);
    },

    /** A layer's own table (an Earth Engine app's grid point results) is shown open under its row, without a click. */
    _showInlineInspections(el, features, startIndex) {
        el.querySelectorAll('.marker-summary-item').forEach(item => {
            const index = parseInt(item.dataset.badgeIndex, 10);
            const f = index >= startIndex ? features[index] : null;
            const details = item.querySelector('.marker-summary-details');
            if (!f?.customHTML || !details) return;
            details.innerHTML = buildStyleInspectionHTML(f);
            details.style.display = 'block';
        });
    },

    _hasActiveStyleLayers() {
        return this._getAllActiveLayersInInspectorOrder().some(l => l.type === 'style' || l.type === 'gee-app');
    },

    async _inspectStyleLayers(lngLat) {
        return inspectStyleLayers(this._map, lngLat, this._getAllActiveLayersInInspectorOrder(), window.layerControl?._mapboxAPI);
    },

    async _inspectRasterPixels(lngLat) {
        const all = this._inspectRasterPixelsUnfiltered(lngLat);
        const primary = this._inspectRasterPixel(lngLat);
        const colored = await Promise.all(all.map(async f => {
            const legendMatch = f.layerId === primary?.layerId && f.featureId !== f.pixelHex;
            return legendMatch || await rasterHasColorAt(this._map, f.layerId, f.lngLat) !== false;
        }));
        return all.filter((_, i) => colored[i]);
    },

    _inspectRasterPixelsUnfiltered(lngLat) {
        const primary = this._inspectRasterPixel(lngLat);
        if (!primary) return [];

        const pixel = RasterPixelInspector.sample(this._map, this._map.project(lngLat));
        const extras = this._getAllActiveLayersInInspectorOrder()
            .filter(l => RASTER_INSPECTABLE_TYPES.has(l.type)
                && l.id !== primary.layerId
                && !this._isLayerBasemap(l.id))
            .map(layer => {
                const match = Array.isArray(layer.legendMap) && pixel
                    ? RasterPixelInspector.matchClass(layer.legendMap, pixel)
                    : null;
                return {
                    ...primary,
                    layerId: layer.id,
                    featureId: match ? (match.label || String(match.value)) : primary.pixelHex
                };
            });

        const order = new Map(this._getAllActiveLayersInInspectorOrder().map((l, i) => [l.id, i]));
        return [primary, ...extras].sort((a, b) => order.get(a.layerId) - order.get(b.layerId));
    },

    _inspectRasterPixel(lngLat) {
        if (!this._map) return null;

        const rasterLayers = this._getAllActiveLayersInInspectorOrder()
            .filter(l => RASTER_INSPECTABLE_TYPES.has(l.type));
        if (!rasterLayers.length) return null;

        const point = this._map.project(lngLat);
        const pixel = RasterPixelInspector.sample(this._map, point);
        if (!pixel || pixel.a === 0) return null;

        // Only one composite color is sampled (the final blended pixel), so
        // there's no way to tell which layer actually painted it once more
        // than one raster is stacked - e.g. a legend-less overlay (a
        // regional plan raster) sitting semi-transparently above a
        // classified one (ESA WorldCover). Checking only the topmost layer
        // would make every legendMap layer beneath it permanently
        // uninspectable, so every active layer's legendMap gets a try
        // against the same sampled color, topmost first.
        const pixelHex = RasterPixelInspector.toHex(pixel);

        for (const layer of rasterLayers) {
            if (!Array.isArray(layer.legendMap) || !layer.legendMap.length) continue;
            const match = RasterPixelInspector.matchClass(layer.legendMap, pixel);
            if (match) {
                return {
                    layerId: layer.id,
                    featureId: match.label || String(match.value),
                    feature: { properties: {} },
                    lngLat,
                    isRasterInspection: true,
                    pixelHex
                };
            }
        }

        // Nothing matched (or no active layer has a legendMap at all) - fall
        // back to the raw color, attributed to the topmost raster layer
        // since that's the one actually visible at this pixel. Caveat: the
        // composited alpha only reflects the *final* canvas, not whether
        // the topmost layer itself painted anything here, so a raster with
        // real per-pixel transparency (a cloud-masked mosaic, a
        // georeferenced scan that doesn't cover the whole tile) can read
        // back as whatever basemap/layer is sitting beneath its gaps
        // instead of "nothing" - see docs/API.md. There's no way to
        // distinguish that from a genuinely opaque reading without
        // sampling each layer in isolation, which this doesn't do.
        return {
            layerId: rasterLayers[0].id,
            featureId: pixelHex,
            feature: { properties: {} },
            lngLat,
            isRasterInspection: true,
            pixelHex
        };
    },

    /**
     * Called after promoting a hover badge to a selection (here and from
     * map-search-control.js / map-nearby-features-control.js). There's no
     * docked panel to open any more — the badge's own inline attribute
     * display is the only view — so this is a kept no-op.
     */
    _openInspectorPanel() {
    },

    /**
     * Load and render a layer's custom inspect.onClick handler (config/{atlas}.js)
     * into a `.custom-html-container` inside `details`, for the marker badge's
     * expanded attribute table. Mark the container with data-needs-handler/
     * data-atlas/data-handler/data-feature-data before calling this.
     */
    async _loadInspectionHandlerHTML(details, layerId, featureId) {
        const needsHandler = details.dataset.needsHandler === 'true';
        const customContainer = details.querySelector('.custom-html-container');
        if (!needsHandler || !customContainer || customContainer.dataset.loaded) return;

        const atlasName = details.dataset.atlas;
        const handlerName = details.dataset.handler;
        const layerConfig = this._stateManager.getLayerConfig(layerId);
        let feature;
        try {
            feature = JSON.parse(decodeURIComponent(details.dataset.featureData));
        } catch (e) {}

        if (!feature || !atlasName || !handlerName) return;

        customContainer.innerHTML = '<div style="color: #94a3b8; font-size: 10px; padding: 4px;">Loading...</div>';

        try {
            const { handlerLoader } = await import('../inspection-handler-loader.js');

            // Execute handler - the HTML contains inline scripts that will run
            const customHTML = await handlerLoader.executeHandler(atlasName, handlerName, {
                feature,
                featureId,
                layerConfig,
                properties: feature.properties
            });

            if (customHTML) {
                // Insert HTML and manually execute scripts
                customContainer.innerHTML = customHTML;

                // Extract and execute script tags
                const scripts = customContainer.querySelectorAll('script');
                scripts.forEach(oldScript => {
                    const newScript = document.createElement('script');
                    Array.from(oldScript.attributes).forEach(attr => {
                        newScript.setAttribute(attr.name, attr.value);
                    });
                    newScript.textContent = oldScript.textContent;
                    oldScript.parentNode.replaceChild(newScript, oldScript);
                });
            } else {
                customContainer.innerHTML = '';
            }
            customContainer.dataset.loaded = 'true';
        } catch (error) {
            console.error('[MapMarkerManager] Error loading handler:', error);
            customContainer.innerHTML = `<div style="color: #f87171; font-size: 10px; padding: 4px;">Error loading details</div>`;
        }
    },
};
