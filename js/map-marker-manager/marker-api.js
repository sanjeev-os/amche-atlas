import { labelToId, uniqueId } from '../shorthand-id-utils.js';
import * as markerRegistry from '../marker-registry.js';
import { idToLabel, MARKER_ID_TEXT_COLOR } from './constants.js';

export const markerApiMethods = {
    /**
     * What a not-yet-named marker's id editor opens pre-filled with: the
     * reverse-geocoded address's own name (see nominatim-search.js's
     * reverseGeocodeAddress and _resolveMarkerAddress, which stashes the
     * result on `markerData.address`) rather than the bare auto-numbered id -
     * "Assagao Church" is worth keeping as-is, "3" is not. A point that
     * matched no named POI has no `name` - `displayName`'s own leading part
     * (Nominatim's most-specific component, same idea as `parts[0]`) is the
     * next best thing. Falls back to the id itself if the address hasn't
     * resolved yet, or carries neither.
     */
    _defaultMarkerLabel(markerId) {
        const markerData = this._markers.get(markerId);
        const address = markerData?.address;
        const fromDisplayName = address?.displayName?.split(',')[0]?.trim();
        return markerData?.suggestedLabel || address?.name || fromDisplayName || idToLabel(markerData?.urlId ?? '');
    },

    _describeMarkerLabel(markerData) {
        const featureLabel = this.describeFeatures(markerData.features);
        if (featureLabel) return featureLabel;
        // No features here to name it after — the reverse-geocoded address
        // (see _resolveMarkerAddress) is already just its first two parts
        // (reverseGeocodeAddress's default `detail`), so it reads like "Panaji,
        // Goa" rather than a full postal address.
        if (markerData.address?.text) return markerData.address.text;
        return `${markerData.lngLat.lat.toFixed(4)}, ${markerData.lngLat.lng.toFixed(4)}`;
    },

    /**
     * A label for a set of selected features - the same "first field of each
     * feature, joined" rule _describeMarkerLabel uses for a marker already on
     * the map, exposed standalone so callers that only have a fresh feature
     * query (not yet a marker) - e.g. shortcut-menu-base.js naming a route
     * endpoint - can reuse it. Returns null (not a fallback string) when there
     * are no features, so callers know to fall back to something else, like a
     * geocoded address.
     */
    describeFeatures(features) {
        if (!features || features.length === 0) return null;
        return features.map(f => {
            const layerConfig = this._stateManager.getLayerConfig(f.layerId);
            const inspectConfig = layerConfig?.inspect || {};
            const labelField = inspectConfig.label || inspectConfig.id || 'id';
            return this._localizedValue(f.feature.properties, labelField) || f.featureId;
        }).join(', ');
    },

    /**
     * Centers/fits the map on one marker (reusing zoomToSelected's
     * features-bbox-or-point logic) — used to jump to a marker chosen from
     * the "Markers" section of map-nearby-features-control.js's list rather
     * than by clicking it directly on the map.
     */
    focusMarker(markerId) {
        const markerData = this._markers.get(markerId);
        if (!markerData) return;
        this.zoomToSelected(markerData.lngLat);
    },

    /**
     * Finds a marker within pixel tolerance of a lngLat, so callers like the
     * long-press shortcut menu can reuse a marker pressed directly on
     * it instead of creating a duplicate at (almost) the same spot.
     *
     * `exclude` skips marker ids already spoken for, so a caller walking a list
     * of co-located points pairs each one with a different marker instead of
     * every lookup answering with the same first match (see
     * reconcileMarkerUrlIds).
     */
    findMarkerNear(lngLat, thresholdPx = 40, exclude = null) {
        const point = this._map.project(lngLat);
        for (const [id, data] of this._markers) {
            if (exclude?.has(id)) continue;
            const markerPoint = this._map.project(data.lngLat);
            if (Math.hypot(markerPoint.x - point.x, markerPoint.y - point.y) <= thresholdPx) {
                return id;
            }
        }
        return null;
    },

    /**
     * Opens a marker's id editor from outside its own popup - e.g. the
     * shortcut menu's "Edit Label" (see shortcut-menu-base.js), which resolves
     * a markerId via findMarkerNear and hands it here rather than duplicating
     * the editor's own state.
     */
    startIdEdit(markerId) {
        const el = this._markers.get(markerId)?.marker?.getElement();
        el?._openIdEditor?.();
    },

    /**
     * Find's pin action on a feature result (js/console/feature-sync.js):
     * selects the feature as a click on it would, then opens the new marker's
     * label editor with `label` - the result's own label - as its name.
     */
    pinFeature(selection, label = '') {
        if (!selection?.feature) return null;
        const before = new Set(this._markers.keys());
        this._stateManager.handleFeatureClicks([selection]);
        const markerId = [...this._markers.keys()].find(id => !before.has(id));
        const markerData = markerId ? this._markers.get(markerId) : null;
        if (!markerData) return null;
        if (label) markerData.suggestedLabel = label;
        this.startIdEdit(markerId);
        return markerId;
    },

    /** Moves an existing marker, e.g. to follow the waypoint it stands for. */
    moveMarker(markerId, lngLat) {
        const markerData = this._markers.get(markerId);
        if (!markerData) return;
        markerData.lngLat = lngLat;
        markerData.marker.setLngLat([lngLat.lng, lngLat.lat]);
        // The old address describes where it used to be; look the new one up.
        markerData.address = null;
        this._resolveMarkerAddress(markerId);
        if (markerData.urlId) {
            const entry = markerRegistry.get(markerData.urlId);
            markerRegistry.set(markerData.urlId, { ...(entry || { id: markerData.urlId, name: '', description: '' }), lng: lngLat.lng, lat: lngLat.lat });
        }
        this._updateSelectionLayer();
    },

    /**
     * Names a marker after something meaningful - a route endpoint's
     * resolved address/feature label (see shortcut-menu-base.js's
     * _resolveEndpointLabel, search/route-store.js's route.names) - instead
     * of leaving its badge on the auto-numbered id "saved" quietly gave it
     * (see adoptAsWaypoint), which would otherwise still read as a bare
     * number or, worse, the "Click to save label" placeholder. Only touches
     * a marker that hasn't already been given a real name: one already
     * `saved` under a non-numeric id was either typed by the user or named
     * by an earlier call here, and either way outranks this default.
     */
    setDefaultMarkerLabel(markerId, label) {
        const markerData = this._markers.get(markerId);
        if (!markerData || !label) return;
        if (markerData.saved && !/^\d+$/.test(markerData.urlId)) return;

        const live = new Set([...this._markers.values()]
            .map(m => m.urlId)
            .filter(id => id !== markerData.urlId));
        const newUrlId = uniqueId(labelToId(label), live);

        // Anything else the entry carries (colour, pinned, panel offset) moves with it
        const previous = markerRegistry.get(markerData.urlId) || {};
        markerRegistry.remove(markerData.urlId);
        markerData.urlId = newUrlId;
        markerData.saved = true;
        markerRegistry.set(newUrlId, { name: '', description: '', ...previous, id: newUrlId, lng: markerData.lngLat.lng, lat: markerData.lngLat.lat });

        const el = markerData.marker.getElement();
        const badgeText = el?.querySelector('.marker-id-text');
        if (badgeText) {
            badgeText.textContent = idToLabel(newUrlId);
            const badge = badgeText.closest('.marker-id-badge');
            if (badge) {
                badge.title = idToLabel(newUrlId);
                badge.style.color = MARKER_ID_TEXT_COLOR;
            }
        }
        const input = el?.querySelector('.marker-id-input');
        if (input) input.value = idToLabel(newUrlId);
    },

    /**
     * Moves an existing marker to a new location in place, keeping its
     * features/badges untouched — e.g. for a marker whose location tracks
     * something external (see streetview-control.js's "Pin Location"
     * checkbox, which glues a marker to the currently viewed Mapillary photo).
     */
    updateMarkerLocation(markerId, lngLat) {
        const markerData = this._markers.get(markerId);
        if (!markerData) return;
        markerData.lngLat = lngLat;
        markerData.marker.setLngLat([lngLat.lng, lngLat.lat]);
        this._updateSelectionLayer();
    },
};
