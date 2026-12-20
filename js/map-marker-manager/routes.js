import { WAYPOINT_PIN_COLOR, routeStore } from '../search/route-store.js';
import { fitToFeature, restoreFeatureFit } from '../feature-camera-fit.js';
import { setActiveRouteBadge } from '../search/route-badge.js';
import { ROW_HOVER_END_DELAY_MS, idToLabel, MARKER_ID_PLACEHOLDER, MARKER_ID_TEXT_COLOR } from './constants.js';

export const routesMethods = {
    /**
     * Hover-isolates a route's layer while its card (js/console/route-card.js)
     * is pointed at. Letting go waits a beat, so passing from one card to the
     * next doesn't flash the whole map back in between.
     */
    hoverRoute(id) {
        clearTimeout(this._routeHoverTimer);
        const apply = () => {
            this._routeHover = id;
            setActiveRouteBadge(this._map, 'card', id);
            this._locationPins?.sync();
            const route = id ? routeStore.routes.find(r => r.id === id) : null;
            if (route) window.layerControl?.isolation?.hoverIsolate(route.groupId, false);
            else window.layerControl?.isolation?.clearHover();
        };
        if (id) apply();
        else this._routeHoverTimer = setTimeout(apply, ROW_HOVER_END_DELAY_MS);
    },

    /**
     * Opening a route's card: its layer is isolated and the map fits it, clear
     * of the console. While it is selected a click on the map adds a stop to it
     * (see _addClickedMarker).
     */
    selectRoute(id) {
        const route = routeStore.routes.find(r => r.id === id);
        if (!route) return;
        this._routeFilter = id;
        setActiveRouteBadge(this._map, 'open', id);
        this._locationPins?.sync();
        window.layerControl?.isolation?.isolate(route.groupId, false);
        const geometry = route.geojson?.features?.find(f => f.properties?.kind === 'route')?.geometry;
        const rect = document.querySelector('.map-console')?.getBoundingClientRect();
        const avoid = rect ? { left: rect.left, right: rect.right, width: rect.width } : null;
        if (geometry) fitToFeature(this._map, geometry, avoid, { padding: 48 });
    },

    /** The route whose stops the pins show (js/location-pins.js): the one pointed at, else the open one. */
    activeRoute() {
        const id = this._routeHover || this._routeFilter;
        return id ? routeStore.routes.find(r => r.id === id) || null : null;
    },

    /** Closing the card of the selected route (any route when `id` is omitted). */
    clearRouteSelection(id = null) {
        if (!this._routeFilter || (id && this._routeFilter !== id)) return;
        this._routeFilter = null;
        setActiveRouteBadge(this._map, 'open', null);
        this._locationPins?.sync();
        window.layerControl?.isolation?.clear();
        restoreFeatureFit(this._map);
    },

    /** Delete a route, leaving its stops as ordinary markers (its card's Delete, the console's Routes list). */
    deleteRoute(id) {
        this.clearRouteSelection(id);
        routeStore.removeRoute(id);
        this._layoutDockedPanels();
    },

    /** Delete a marker and take it out of any route it is a stop on (its header's trash, the console's Locations list). */
    deleteMarker(markerId) {
        routeStore.removeMarkerFromRoutes(markerId, this._markers.get(markerId)?.lngLat);
        this.removeMarker(markerId);
    },

    /**
     * A location's pin clicked (js/location-pins.js): its panel opens where it
     * lives - in the dock column under the console in Explore (Find, covering
     * that column, closes), else beside its point, and the map centres on it.
     * An unsaved marker - one a
     * map click left, not named or pinned, and no route's stop - is removed.
     */
    openLocation(markerId) {
        const m = this._markers.get(markerId);
        if (!m) return;
        // A marker left by a click on the map and never saved goes again on a
        // second click, in case the first was a mistake
        if (!m.saved && !m.role) {
            this.removeMarker(markerId);
            return;
        }
        if (document.querySelector('.map-console')?.dataset.mode === 'find') {
            window.mapConsole?.setMode('explore', { keepMarker: true });
        }
        this._selectMarker(markerId);
        this._layoutDockedPanels();
        this._centerOnMarker(markerId);
    },

    /** Eases the map to a marker's point, keeping the zoom. */
    _centerOnMarker(markerId) {
        const lngLat = this._markers.get(markerId)?.lngLat;
        if (lngLat) this._map.easeTo({ center: [lngLat.lng, lngLat.lat], duration: 500 });
    },

    /** A location chosen in Find: selected, so its pin is outlined, without leaving Find. */
    selectLocation(markerId) {
        if (!this._markers.has(markerId)) return;
        this._selectMarker(markerId);
        this._layoutDockedPanels();
    },

    /** Hides a pin with its route (route-store.js's setRouteHidden), or shows it again. */
    setMarkerHidden(markerId, hidden) {
        const m = this._markers.get(markerId);
        if (!m) return;
        m.routeHidden = !!hidden;
        m.marker.getElement().style.display = hidden ? 'none' : '';
        this._locationPins?.sync();
        this._layoutDockedPanels();
    },

    /** The name a marker was saved under, as its badge shows it; null until it is saved. */
    savedLabel(markerId) {
        return this._savedLabelOf(this._markers.get(markerId));
    },

    _savedLabelOf(markerData) {
        return markerData?.saved && markerData.urlId ? idToLabel(markerData.urlId) : null;
    },

    _showSavedLabel(markerData) {
        const el = markerData.marker.getElement();
        const label = idToLabel(markerData.urlId);
        const badgeText = el.querySelector('.marker-id-text');
        if (badgeText?.textContent === MARKER_ID_PLACEHOLDER) {
            badgeText.textContent = label;
            const badge = badgeText.closest('.marker-id-badge');
            if (badge) {
                badge.title = label;
                badge.style.color = MARKER_ID_TEXT_COLOR;
            }
            const input = el.querySelector('.marker-id-input');
            if (input) input.value = label;
        }
        this._syncIdActions(el);
    },

    /**
     * Recolors/labels every real marker referenced by a `route-<rid>:` URL
     * shorthand layer's waypoint ids (route-url-api.js's
     * `_waypointMarkerIds`) as a route waypoint - the same look
     * search/route-store.js gives a drawn route's waypoints (adoptAsWaypoint's
     * pin recolor, setMarkerRefLabel's badge) - reusing those two methods
     * rather than a third copy of the styling. Markers restore from
     * `markers=` after routes are already resolved (see map-init.js's
     * ordering note in route-url-api.js's docstring), so this runs once,
     * right after that restoration, from url-manager.js - which is also when
     * those routes can first be bound to their stops' markers.
     */
    applyRouteWaypointStyling() {
        const groups = window.layerControl?._state?.groups || [];
        groups.forEach(group => {
            const waypointIds = group._waypointMarkerIds;
            if (!Array.isArray(waypointIds)) return;

            waypointIds.forEach((urlId, index) => {
                const markerId = this.getMarkerByUrlId(urlId);
                if (!markerId) return;
                this.adoptAsWaypoint(markerId, { pinColor: WAYPOINT_PIN_COLOR });
                this.setMarkerRefLabel(markerId, group.id, `${group.id}-${index + 1}`, { color: WAYPOINT_PIN_COLOR });
            });
        });
        routeStore.resolveWaypointMarkers();
    },

    /**
     * Hands an existing marker over to a route as one of its waypoints: it
     * takes the route's pin colour and reports drags and its own removal back,
     * rather than being re-queried from whatever sits under it. Lets the marker
     * a destination click already dropped become that route's waypoint instead
     * of stacking a second pin on the same spot (see search/route-store.js).
     *
     * Also marks the marker saved: an unsaved marker is removed the moment it
     * loses focus (see _syncMarkerContent), which would otherwise delete a
     * brand-new marker - and the route pinned to it - the instant the route
     * pick's own menu/selection closes.
     */
    adoptAsWaypoint(markerId, { pinColor, onDrag, onDragEnd, onRemove } = {}) {
        const markerData = this._markers.get(markerId);
        if (!markerData) return;

        markerData.role = 'route-waypoint';
        markerData.saved = true;
        markerData.onDrag = onDrag;
        markerData.onDragEnd = onDragEnd;
        markerData.onRemove = onRemove;
        this._layoutDockedPanels();

        if (pinColor) {
            markerData.pinColor = pinColor;
            const el = markerData.marker.getElement();
            const tail = el?.querySelector('.marker-tail polygon');
            if (tail) tail.setAttribute('stroke', pinColor);
        }
        this._locationPins?.sync();
    },

    /**
     * The inverse of adoptAsWaypoint for one route: a marker dropped off
     * `routeId` (see search/route-store.js's removeMarkerFromRoute) loses
     * that route's own ref badge, but only reverts to a plain
     * marker - pin color reset, drag/close/rename handlers dropped - once it
     * isn't a stop on any *other* route either (a marker shared by several
     * routes keeps behaving/looking like a waypoint, and keeps whichever
     * other routes' badges it still has, until the last one lets go of it).
     */
    releaseWaypoint(markerId, routeId) {
        const markerData = this._markers.get(markerId);
        if (!markerData) return;

        this.setMarkerRefLabel(markerId, routeId, null);
        if (markerData.routeRefs?.size) return;

        markerData.role = null;
        markerData.pinColor = null;
        markerData.onDrag = null;
        markerData.onDragEnd = null;
        markerData.onRemove = null;

        const tail = markerData.marker.getElement()?.querySelector('.marker-tail polygon');
        if (tail) tail.setAttribute('stroke', '');
    },
};
