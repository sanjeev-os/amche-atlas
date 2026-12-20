import { sanitizeId, isValidId, nextSerialId, labelToId, uniqueId } from '../shorthand-id-utils.js';
import * as markerRegistry from '../marker-registry.js';
import { idToLabel } from './constants.js';

export const identityMethods = {
    /**
     * Location of the "current" marker — the one most recently added or
     * navigated to via _navigateMarker (see `_currentMarkerIndex`) — or null
     * if no marker is on the map. Used e.g. by the Street View toolbar button
     * to search for imagery near an existing selection instead of falling
     * back to the map center.
     */
    getCurrentMarkerLngLat() {
        if (this._markers.size === 0) return null;
        const markerArray = Array.from(this._markers.values());
        const idx = Math.min(this._currentMarkerIndex, markerArray.length - 1);
        return markerArray[idx]?.lngLat || null;
    },

    /**
     * Every marker currently on the map as plain {id, lngLat, label, urlId}
     * data — used by the "Markers" section of map-nearby-features-control.js's
     * header-nav list. `label` reuses the same feature-label logic
     * _updateSelectionLayer uses for its exported GeoJSON's `name` property.
     * `urlId` is the marker's own `markers=`/badge id (marker-registry.js) —
     * used by location-navigator-control.js, which labels its "Saved Markers"
     * list by id rather than by feature content.
     */
    getMarkers() {
        return Array.from(this._markers.entries()).map(([id, markerData]) => ({
            id,
            lngLat: markerData.lngLat,
            label: this._describeMarkerLabel(markerData),
            urlId: markerData.urlId
        }));
    },

    /**
     * The raw features a marker was created/upgraded with, or `null` if there
     * is no such marker - used by shortcut-menu-base.js's _ensureMarkerAt to
     * tell a still-empty placeholder apart from one that already has its own
     * selection/content before deciding whether to upgrade it.
     */
    getMarkerFeatures(markerId) {
        return this._markers.get(markerId)?.features || null;
    },

    /**
     * A marker's `markers=`/route-reference id (marker-registry.js), or
     * `null` if there is no such marker - used by search/route-store.js's
     * _write() to derive each waypoint's `route-<rid>:` shorthand argument
     * from live marker state rather than storing a second copy of it.
     */
    getMarkerUrlId(markerId) {
        return this._markers.get(markerId)?.urlId || null;
    },

    /**
     * The real map marker referenced by a `markers=`/route-waypoint shorthand
     * id (marker-registry.js), or `null` if none has that id right now -
     * used by url-manager.js's applyRouteWaypointStyling() to turn a
     * `route-<rid>:` layer's `_waypointMarkerIds` (see route-url-api.js) into
     * the real markers to recolor.
     */
    getMarkerByUrlId(urlId) {
        for (const markerData of this._markers.values()) {
            if (markerData.urlId === urlId) return markerData.id;
        }
        return null;
    },

    /**
     * Renames a marker's `markers=`/route-reference id (see
     * marker-registry.js), driven by the inline "ID" input in its popup
     * (_buildMarkerMenuHeaderHTML/_attachMarkerIdRowHandlers below). Rejects an
     * invalid or already-used id (the input reverts to the last good value in
     * that case). A route referencing this marker doesn't need to be told
     * separately - RouteStore._write() derives each waypoint's shorthand id
     * from the marker's live `urlId` every time it (re)writes the URL, so the
     * next `updateURL()` (triggered here) already reflects the rename; a
     * `route-<rid>:` layer resolved from the URL on load carries its
     * reference as a snapshot instead (route-url-api.js's
     * `_waypointMarkerIds`), so that snapshot is also patched in place here.
     * Returns true on success.
     */
    renameMarkerUrlId(markerId, newUrlId) {
        const markerData = this._markers.get(markerId);
        if (!markerData) return false;

        const sanitized = sanitizeId(newUrlId);
        if (!isValidId(sanitized)) return false;
        if (sanitized !== markerData.urlId && markerRegistry.has(sanitized)) return false;

        const oldUrlId = markerData.urlId;
        markerRegistry.remove(oldUrlId);
        markerData.urlId = sanitized;
        markerRegistry.set(sanitized, { id: sanitized, lng: markerData.lngLat.lng, lat: markerData.lngLat.lat, name: '', description: '' });

        window.layerControl?._state?.groups?.forEach(group => {
            if (!Array.isArray(group._waypointMarkerIds)) return;
            const idx = group._waypointMarkerIds.indexOf(oldUrlId);
            if (idx === -1) return;
            group._waypointMarkerIds[idx] = sanitized;
            if (typeof group._originalJson === 'string') {
                group._originalJson = group._originalJson.replace(
                    new RegExp(`(?<=[(,])${oldUrlId}(?=[,)])`),
                    sanitized
                );
            }
        });

        window.urlManager?.updateURL({ updateLayers: true });
        return true;
    },

    /**
     * Restoring markers from `?markers=` (url-manager.js's
     * restoreMarkersFromSelectionLayer, driven through the same click/
     * selection pipeline a real click uses) creates each marker with a fresh
     * auto-numbered `urlId` — it has no way to thread the original shared id
     * through that generic pipeline. This reconciles the two afterward: for
     * each `{id, lng, lat}` marker-registry.js parsed straight from the URL,
     * finds the real marker at that point and renames it back to the id the
     * link actually said, so a route referencing that id (route-url-api.js's
     * `_waypointMarkerIds`) resolves correctly once applyRouteWaypointStyling
     * runs right after this.
     */
    reconcileMarkerUrlIds(entries) {
        // Markers can share a location exactly (a link that pins several ids to
        // one point), and findMarkerNear always answers with the first match - so
        // without claiming them, every entry would rename the same marker in turn
        // and the rest would keep their auto-numbered ids.
        const claimed = new Set();

        (entries || []).forEach(({ id, lng, lat }) => {
            const markerId = this.findMarkerNear({ lng, lat }, 5, claimed);
            const markerData = markerId && this._markers.get(markerId);
            if (!markerData) return;

            claimed.add(markerId);
            if (markerData.urlId === id) return;

            markerRegistry.remove(markerData.urlId);
            markerData.urlId = id;
            markerRegistry.set(id, { id, lng: markerData.lngLat.lng, lat: markerData.lngLat.lat, name: '', description: '' });

            const el = markerData.marker.getElement();
            const badgeText = el?.querySelector('.marker-id-text');
            if (badgeText) {
                badgeText.textContent = idToLabel(id);
                badgeText.closest('.marker-id-badge').title = idToLabel(id);
            }
            const input = el?.querySelector('.marker-id-input');
            if (input) input.value = idToLabel(id);
        });
    },

    /**
     * The `markers=` id a new marker gets: a caller-supplied one - a chosen
     * search result's label (map-search-control.js's _addResultMarker), or the
     * id a shared link already named this marker by (restoreMarkersFromSelection
     * Layer) - turned into a valid id, or the next serial number when none was
     * given.
     *
     * A requested id only collides with ids held by *live* markers. An id that
     * only the registry holds is a placeholder hydrated from `?markers=` for a
     * marker not built yet (see map-init.js), and the marker being built for it
     * right now is exactly who should claim it - otherwise it would be pushed to
     * a `_2` suffix by its own placeholder. Serial numbering still steps over
     * both, so an auto-numbered marker never lands on a reserved id.
     */
    _resolveNewUrlId(requested) {
        const live = new Set([...this._markers.values()].map(m => m.urlId).filter(Boolean));

        if (requested) {
            const base = labelToId(requested);
            if (isValidId(base)) return uniqueId(base, live);
        }

        return nextSerialId([...new Set([...markerRegistry.allIds(), ...live])]);
    },

    /**
     * `{urlId, saved, ...registry fields}` for a marker that's about to be
     * rebuilt, or `null` if it never had an id - shared by _handleMarkerDragEnd
     * and removeMarkerKeepingIdentity below so a marker rebuilt either way
     * (dragged onto new features, or upgraded from feature-less by
     * shortcut-menu-base.js's _ensureMarkerAt) comes back with the same
     * `markers=` id and saved/name/description rather than a fresh
     * auto-numbered one.
     */
    _captureMarkerIdentity(markerId) {
        const markerData = this._markers.get(markerId);
        return markerData?.urlId
            ? { urlId: markerData.urlId, saved: !!markerData.saved, ...(markerRegistry.get(markerData.urlId) || {}) }
            : null;
    },

    /** Whether a given marker id is still present on the map. */
    hasMarker(markerId) {
        return this._markers.has(markerId);
    },
};
