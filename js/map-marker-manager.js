/**
 * MapMarkerManager - Manages selection markers on the map
 * Creates markers at selection locations with badges showing selected features
 */
import { LocationPins } from './location-pins.js';
import { installMethods } from './mapbox-api/install.js';
import { dockLayoutMethods } from './map-marker-manager/dock-layout.js';
import { dockReorderMethods } from './map-marker-manager/dock-reorder.js';
import { routesMethods } from './map-marker-manager/routes.js';
import { panelPositionMethods } from './map-marker-manager/panel-position.js';
import { activeLayersMethods } from './map-marker-manager/active-layers.js';
import { selectionMethods } from './map-marker-manager/selection.js';
import { inspectionMethods } from './map-marker-manager/inspection.js';
import { badgeHtmlMethods } from './map-marker-manager/badge-html.js';
import { layerMenuMethods } from './map-marker-manager/layer-menu.js';
import { layerActionsMethods } from './map-marker-manager/layer-actions.js';
import { notesMethods } from './map-marker-manager/notes.js';
import { leaderMethods } from './map-marker-manager/leader.js';
import { summaryHtmlMethods } from './map-marker-manager/summary-html.js';
import { addressMethods } from './map-marker-manager/address.js';
import { summaryHandlersMethods } from './map-marker-manager/summary-handlers.js';
import { summaryDetailsMethods } from './map-marker-manager/summary-details.js';
import { featureActionsMethods } from './map-marker-manager/feature-actions.js';
import { featureFilterMethods } from './map-marker-manager/feature-filter.js';
import { idRowMethods } from './map-marker-manager/id-row.js';
import { idRowLabelsMethods } from './map-marker-manager/id-row-labels.js';
import { idRowEditMethods } from './map-marker-manager/id-row-edit.js';
import { contentSyncMethods } from './map-marker-manager/content-sync.js';
import { identityMethods } from './map-marker-manager/identity.js';
import { markerApiMethods } from './map-marker-manager/marker-api.js';
import { refLabelMethods } from './map-marker-manager/ref-label.js';
import { badgesMethods } from './map-marker-manager/badges.js';
import { hoverMethods } from './map-marker-manager/hover.js';
import { addMarkerMethods } from './map-marker-manager/add-marker.js';
import { dragMethods } from './map-marker-manager/drag.js';
import { featureExportMethods } from './map-marker-manager/feature-export.js';
import { navigationMethods } from './map-marker-manager/navigation.js';
import { removalMethods } from './map-marker-manager/removal.js';
import { restoreMethods } from './map-marker-manager/restore.js';

export { dockSide } from './map-marker-manager/constants.js';

export class MapMarkerManager {
    constructor(map, stateManager, mapboxAPI = null) {
        this._map = map;
        this._stateManager = stateManager;
        this._mapboxAPI = mapboxAPI;
        this._markers = new Map();
        this._hoverMarker = null;
        this._currentMarkerIndex = 0;
        // Set while a rebuild re-queries a point through the selection pipeline,
        // so that pass doesn't clear the markers around it (see
        // _clearUnsavedMarkers).
        this._suppressReplaceClear = false;
        this._isMapMoving = false;
        this._isProgrammaticZoom = false; // Track programmatic zooms
        this._selectionLayerId = 'locations'; // The locations layer: every marker, saved or a route stop
        this._locationPins = new LocationPins(this);
        this._selectedBadges = new Set(); // Expanded (selected) feature badges
        // Marker select mode: the marker last clicked or created (see _selectMarker).
        this._selectedMarkerId = null;
        // Identity a dragged marker hands to the marker replacing it (see
        // _handleMarkerDragEnd), since that rebuild goes through the generic
        // selection pipeline and can't be passed options directly.
        this._adoptedIdentity = null;
        this._isTouch = ('ontouchstart' in window) || navigator.maxTouchPoints > 0;
        this._markerAddedListeners = new Set();

        this._setupEventListeners();
        this._setupMapMovementTracking();
    }

    /**
     * Set the MapboxAPI reference (can be called after construction)
     */
    setMapboxAPI(mapboxAPI) {
        this._mapboxAPI = mapboxAPI;
    }

    /**
     * Notified as `(markerId, lngLat)` whenever addMarker() creates a marker,
     * regardless of what triggered it (feature click, empty-map click,
     * programmatic call). Used by map-nearby-features-control.js's "Choose
     * from Map" waypoint option to bind the next marker the user places to a
     * route endpoint.
     */
    onMarkerAdded(callback) {
        this._markerAddedListeners.add(callback);
    }

    offMarkerAdded(callback) {
        this._markerAddedListeners.delete(callback);
    }

    /**
     * Focus belongs to the marker you are working with, so a press anywhere that
     * isn't a marker gives it up - otherwise the last marker created stays open
     * for the rest of the session. Capture phase, and on the press rather than
     * the click, so this lands before whatever that press goes on to do: a map
     * click that drops a new marker still selects that one afterwards.
     */
    _setupOutsidePressListener() {
        if (this._onOutsidePress) return;
        this._onOutsidePress = (e) => {
            if (!this._selectedMarkerId) return;
            if (e.target.closest?.('.selection-marker, .location-pin')) return;
            // The shortcut menu (route-from/route-to among its items) lives
            // outside the marker's own DOM, so a press on it would otherwise
            // read as "outside" and deselect - discarding an unsaved marker
            // (see _syncMarkerContent) before its own click handler ever runs.
            if (e.target.closest?.('.shortcut-menu')) return;
            this._selectMarker(null);
        };
        document.addEventListener('mousedown', this._onOutsidePress, true);
        document.addEventListener('touchstart', this._onOutsidePress, true);
    }

    _setupEventListeners() {
        this._setupOutsidePressListener();

        this._stateManager.addEventListener('state-change', (event) => {
            const { eventType, data } = event.detail;

            if (eventType === 'feature-click' || eventType === 'feature-click-multiple' || eventType === 'empty-map-click') {
                console.log('[TapDebug] markerManager received', { eventType, isTouch: this._isTouch });
            }

            if (eventType === 'feature-click' || eventType === 'feature-click-multiple') {
                this._handleSelection(data);
            }

            if (eventType === 'empty-map-click') {
                this._handleEmptyMapClick(data);
            }

            if (eventType === 'features-batch-hover') {
                this._handleBatchHover(data);
            }

            if (eventType === 'map-mouse-leave') {
                this._clearHoverMarker();
                this._clearAllMarkerHoverStates();
            }

            if (eventType === 'selections-cleared') {
                this.clearAllMarkers();
            }

            if (eventType === 'selection-cleared') {
                const clearedLayerId = data.layerId;
                this._markers.forEach((markerData) => {
                    markerData.features = markerData.features.filter(f => f.layerId !== clearedLayerId);
                });
                this._updateSelectionLayer();
            }
        });

    }

    _setupMapMovementTracking() {
        this._map.on('movestart', () => {
            this._isMapMoving = true;
            this._markPanelAnchors();
        });

        this._map.on('move', () => {
            this._holdSelectedPanels();
            this._layoutDockedPanels();
        });

        window.addEventListener('layer-toggled', () => this._layoutDockedPanels());
        // Docked panels hide while the console's Find list covers their column
        // (see .console-find in css/map-console.css) and settle back below the
        // console when it closes.
        window.addEventListener('mapConsoleModeChanged', () => requestAnimationFrame(() => this._layoutDockedPanels()));
        window.addEventListener('mapConsoleResized', () => requestAnimationFrame(() => this._layoutDockedPanels()));
        document.addEventListener('wheel', (e) => this._scrollDock(e), { passive: false, capture: true });
        window.addEventListener('routes-changed', () => requestAnimationFrame(() => this._layoutDockedPanels()));
        this._map.on('idle', () => this._layoutDockedPanels());

        window.addEventListener('resize', () => {
            this._layoutDockedPanels();
        });

        this._map.on('moveend', () => {
            this._isMapMoving = false;
            this._settleHeldPanels();
        });
    }
}

installMethods(MapMarkerManager.prototype, [
    dockLayoutMethods,
    dockReorderMethods,
    routesMethods,
    panelPositionMethods,
    activeLayersMethods,
    selectionMethods,
    inspectionMethods,
    badgeHtmlMethods,
    layerMenuMethods,
    layerActionsMethods,
    notesMethods,
    leaderMethods,
    summaryHtmlMethods,
    addressMethods,
    summaryHandlersMethods,
    summaryDetailsMethods,
    featureActionsMethods,
    featureFilterMethods,
    idRowMethods,
    idRowLabelsMethods,
    idRowEditMethods,
    contentSyncMethods,
    identityMethods,
    markerApiMethods,
    refLabelMethods,
    badgesMethods,
    hoverMethods,
    addMarkerMethods,
    dragMethods,
    featureExportMethods,
    navigationMethods,
    removalMethods,
    restoreMethods
]);
