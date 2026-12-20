import { CameraUtils } from '../map-camera-utils.js';

export const navigationMethods = {
    _navigateMarker(direction) {
        const markerArray = Array.from(this._markers.values());
        if (markerArray.length <= 1) return;

        this._currentMarkerIndex = (this._currentMarkerIndex + direction + markerArray.length) % markerArray.length;
        const targetMarker = markerArray[this._currentMarkerIndex];

        this._isProgrammaticZoom = true;
        this._map.flyTo({
            center: [targetMarker.lngLat.lng, targetMarker.lngLat.lat],
            duration: 500
        });
        // Reset flag after zoom completes
        setTimeout(() => {
            this._isProgrammaticZoom = false;
        }, 700);
    },

    /**
     * Fits the camera to a set of selected features — either just the marker
     * near `lngLat` (e.g. opened via that marker's own shortcut trigger) if
     * it has any, or every marker's features on the map otherwise. Markers
     * with no features (empty-map-click pins) still fold their point into the
     * bounds so a lone pin is at least centered/visible.
     */
    zoomToSelected(lngLat) {
        if (!this._map || this._markers.size === 0) return;

        let markers = [...this._markers.values()];
        if (lngLat) {
            const markerId = this.findMarkerNear(lngLat);
            const markerData = markerId ? this._markers.get(markerId) : null;
            if (markerData?.features.length > 0) {
                markers = [markerData];
            }
        }

        let bounds = null;
        markers.forEach(markerData => {
            if (markerData.features.length > 0) {
                markerData.features.forEach(f => {
                    bounds = CameraUtils.extendBbox(bounds, CameraUtils.computeGeojsonBbox(f.feature));
                });
            } else {
                const { lng, lat } = markerData.lngLat;
                bounds = CameraUtils.extendBbox(bounds, [lng, lat, lng, lat]);
            }
        });

        if (!bounds) return;
        CameraUtils.fitBounds(this._map, bounds, { duration: 1000 });
    },

    /**
     * The zoom button in a marker's header: frames the marker's features, or
     * for a bare point (a search result, an empty-map pin) centers on it and
     * zooms in to at least street level.
     */
    _zoomToMarker(markerId) {
        const markerData = this._markers.get(markerId);
        if (!this._map || !markerData) return;
        if (markerData.features.length > 0) {
            this.zoomToSelected(markerData.lngLat);
            return;
        }
        this._map.flyTo({ center: markerData.lngLat, zoom: Math.max(this._map.getZoom(), 17), duration: 1000, essential: true });
    },

    _zoomToFeature(feature) {
        if (!this._map || !feature) return;

        if (!feature.geometry || !feature.geometry.coordinates) {
            console.warn('[MapMarkerManager] Feature has no valid geometry');
            return;
        }

        const bbox = CameraUtils.computeGeojsonBbox(feature);
        if (!bbox) {
            console.warn('[MapMarkerManager] Could not compute bbox for feature');
            return;
        }

        // Override CameraUtils' default maxZoom (16, tuned for fitting a whole
        // newly-added layer) — a single feature is often much smaller than that,
        // so the cap would otherwise zoom OUT instead of in when already closer.
        CameraUtils.fitBounds(this._map, bbox, { duration: 1000, maxZoom: 20 });
    },
};
