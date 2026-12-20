import * as markerRegistry from '../marker-registry.js';
import { routeStore } from '../search/route-store.js';
import { stopMarkers } from '../marker-dock-links.js';
import { DOCK_GRIP_HEIGHT, loadDockOffsets, saveDockOffsets, clampDockPosition, renderDockGrip } from '../marker-dock-grip.js';
import {
    MARKER_ANCHOR_GAP,
    MARKER_LEADER_EXTENT,
    MARKER_DOCK_GAP,
    dockSide,
    dockOrder,
    MARKER_ID_MAX_WIDTH,
    MARKER_ID_EDIT_MAX_WIDTH
} from './constants.js';

export const dockLayoutMethods = {
    /**
     * Docked panels form one column under the map control bar, lined up with the
     * atlas button and search box above them: saved markers first, then any
     * blank new one at the bottom. Each panel's offset is worked out in pixels
     * from its point (projected, not read off the marker element, which mapbox
     * has not moved yet when this runs on a 'move'), so a docked panel holds its
     * place on screen through every pan and zoom with its tail stretching back
     * to the point. The slot is a place on this screen, so it is not written to
     * the marker registry; dragging a panel out of it undocks and saves it (see
     * _attachBalloonDragHandler).
     */
    _dockMarkerPanel(markerId) {
        const m = this._markers.get(markerId);
        if (!m?.contentEl) return;
        m.docked = true;
        m.dockSide ||= dockSide(this._map.project(m.marker.getLngLat()).x, this._map.getContainer().clientWidth);
        m.marker.getElement().classList.add('marker-docked');
        if (m.dockSeq == null) m.dockSeq = this._dockSeq = (this._dockSeq || 0) + 1;
        if (!m.dockObserver && typeof ResizeObserver === 'function') {
            m.dockObserver = new ResizeObserver(() => {
                if (this._dockLayoutFrame) return;
                this._dockLayoutFrame = requestAnimationFrame(() => {
                    this._dockLayoutFrame = null;
                    this._layoutDockedPanels();
                });
            });
            m.dockObserver.observe(m.contentEl);
        }
        this._layoutDockedPanels();
    },

    /**
     * Docked panels form a column on the side nearer their point - under the
     * map console on the left, beside the tool rail on the right:
     * unsaved markers first, staying put, then the saved ones, scrolling in
     * whatever height is left. A route's stops are not listed - their route's
     * card in Find shows them - unless one is selected or still unsaved; their
     * points and labels stay on the map.
     */
    _layoutDockedPanels() {
        const container = this._map?.getCanvasContainer?.();
        if (!container) return;
        this._markers.forEach((m, id) => {
            if (m.role === 'route-waypoint' && !m.docked && !m.undockedByUser && m.contentEl
                && !markerRegistry.get(m.urlId)?.offset) this._dockMarkerPanel(id);
        });
        const docked = [...this._markers.values()].filter(m => m.docked && m.contentEl && !m.routeHidden);
        if (!docked.length) {
            this._removeDockGrips(container);
            this._renderDockedLeaders(container, []);
            return;
        }
        // While Find is open the console fills the corner and the column is
        // hidden: the points keep their labels, only the lines go.
        const consoleEl = document.querySelector('.map-console');
        const head = consoleEl?.querySelector('.map-control-bar-head');
        if (!consoleEl || !head) return;
        if (consoleEl.dataset.mode === 'find') {
            this._removeDockGrips(container);
            this._renderDockedLeaders(container, docked, { lines: false });
            return;
        }
        const mainRect = head.getBoundingClientRect();
        if (!mainRect.width) return;
        const canvas = this._map.getCanvas().getBoundingClientRect();

        docked.sort(dockOrder);
        const stops = new Set(routeStore.routes.flatMap(route => stopMarkers(route, docked)).filter(Boolean));
        const listed = docked.filter(m => !stops.has(m) || !m.saved
            || m.marker.getElement().classList.contains('marker-selected'));
        docked.forEach(m => {
            m.marker.getElement().style.visibility = listed.includes(m) ? '' : 'hidden';
        });
        const rail = this._map.getContainer()
            .querySelector('.mapboxgl-ctrl-top-right, .maplibregl-ctrl-top-right');
        const railRect = rail?.getBoundingClientRect();
        const railLeft = railRect?.left || canvas.right - 52;
        const dockWidth = Math.max(0, Math.min(mainRect.width, railLeft - canvas.left - 2 * MARKER_DOCK_GAP));
        const columns = {
            left: { panelLeft: mainRect.left, width: dockWidth, top: consoleEl.getBoundingClientRect().bottom + MARKER_DOCK_GAP + DOCK_GRIP_HEIGHT },
            right: { panelLeft: railLeft - MARKER_DOCK_GAP - dockWidth, width: dockWidth, top: mainRect.top }
        };
        const narrow = columns.left.panelLeft + dockWidth + MARKER_DOCK_GAP > columns.right.panelLeft;
        this._dockGeometries = {};
        this._dockLayouts = {};
        this._dockMaxScrolls = {};
        this._dockScrolls ||= {};
        const containerBox = container.getBoundingClientRect();
        this._dockOffsets ||= loadDockOffsets();
        const bounds = {
            left: canvas.left + MARKER_DOCK_GAP, right: canvas.right - MARKER_DOCK_GAP,
            top: canvas.top + MARKER_DOCK_GAP, bottom: Math.min(canvas.bottom, window.innerHeight) - MARKER_DOCK_GAP
        };
        Object.entries(columns).forEach(([side, geometry]) => {
            const drag = this._dockDrag?.side === side ? this._dockDrag : null;
            const offset = drag?.offset || this._dockOffsets[side] || { dx: 0, dy: 0 };
            const origin = { panelLeft: geometry.panelLeft, top: geometry.top };
            Object.assign(geometry, clampDockPosition({
                panelLeft: origin.panelLeft + offset.dx, top: origin.top + offset.dy, width: geometry.width
            }, bounds));
            if (drag) drag.applied = { dx: geometry.panelLeft - origin.panelLeft, dy: geometry.top - origin.top };
            const column = listed.filter(m => (narrow ? 'right' : m.dockSide || 'right') === side);
            if (column.length) this._dockGeometries[side] = geometry;
            this._layoutDockColumn(side, column, geometry, canvas, containerBox);
            renderDockGrip(container, side, column.length ? geometry : null, this._dockGripHandlers(side));
        });
        this._renderDockedLeaders(container, docked);
    },

    _dockGripHandlers(side) {
        return {
            onMove: (dx, dy) => {
                const base = this._dockOffsets[side] || { dx: 0, dy: 0 };
                this._dockDrag = { side, offset: { dx: base.dx + dx, dy: base.dy + dy } };
                this._layoutDockedPanels();
            },
            onEnd: () => {
                if (this._dockDrag?.applied) this._dockOffsets[side] = this._dockDrag.applied;
                this._dockDrag = null;
                saveDockOffsets(this._dockOffsets);
                this._layoutDockedPanels();
            },
            onReset: () => {
                delete this._dockOffsets[side];
                saveDockOffsets(this._dockOffsets);
                this._layoutDockedPanels();
            }
        };
    },

    _removeDockGrips(container) {
        container.querySelectorAll(':scope > .marker-dock-grip').forEach(grip => grip.remove());
    },

    _layoutDockColumn(side, listed, { panelLeft, width: dockWidth, top }, canvas, containerBox) {
        const width = `${Math.round(dockWidth)}px`;
        this._dockLayouts[side] = { ordered: listed };
        const heights = listed.map(m => {
            const open = m.contentEl.querySelector('.marker-menu-body')?.style.display !== 'none';
            const editing = m.marker.getElement().dataset.idEditing === '1';
            const fitWidth = open && !editing ? width : '';
            const fitMax = editing ? `${MARKER_ID_EDIT_MAX_WIDTH}px` : (open ? width : `${MARKER_ID_MAX_WIDTH}px`);
            if (m.contentEl.style.width !== fitWidth) m.contentEl.style.width = fitWidth;
            if (m.contentEl.style.maxWidth !== fitMax) m.contentEl.style.maxWidth = fitMax;
            m.contentEl.style.alignSelf = 'flex-start';
            m.contentEl.style.touchAction = open ? '' : 'none';
            return m.contentEl.offsetHeight;
        });

        let fixedCount = 0;
        while (fixedCount < listed.length && !listed[fixedCount].saved) fixedCount++;
        const raws = [];
        for (let i = 0; i < fixedCount; i++) {
            raws[i] = top;
            top += heights[i] + MARKER_DOCK_GAP;
        }
        const regionTop = top;
        for (let i = fixedCount; i < listed.length; i++) {
            raws[i] = top;
            top += heights[i] + MARKER_DOCK_GAP;
        }
        const limit = Math.min(canvas.bottom, window.innerHeight) - MARKER_DOCK_GAP;
        const maxScroll = this._dockMaxScrolls[side] = Math.max(0, top - MARKER_DOCK_GAP - limit);
        const scroll = this._dockScrolls[side] = Math.min(Math.max(this._dockScrolls[side] || 0, 0), maxScroll);

        listed.forEach((m, i) => {
            const scrolls = i >= fixedCount;
            const y = scrolls ? raws[i] - scroll : raws[i];
            const h = heights[i];
            const hidden = scrolls && (y + h <= regionTop || y >= limit);
            const el = m.marker.getElement();
            m.dockColumn = side;
            if (hidden) el.style.visibility = 'hidden';
            const clipTop = scrolls ? Math.max(0, regionTop - y) : 0;
            const clipBottom = scrolls ? Math.max(0, y + h - limit) : 0;
            m.contentEl.style.clipPath = !hidden && (clipTop || clipBottom) ? `inset(${clipTop}px -24px ${clipBottom}px -24px)` : '';
            if (m.dragging) return;
            // A docked marker's element is pinned to the container's origin (see
            // .marker-docked in styles.css), so the panel's offset is just its slot
            // in the container - it never depends on where the point is, however
            // far a zoom has carried that off screen.
            m.panelOffset = {
                x: Math.round(panelLeft - containerBox.left - MARKER_ANCHOR_GAP),
                y: Math.round(y - containerBox.top - MARKER_ANCHOR_GAP)
            };
            m.panelAnchor = 'top-left';
            this._applyPanelTransform(m);
            this._syncMarkerLeader(el);
        });
    },

    _undockMarkerPanel(m) {
        m.docked = false;
        m.dockSide = null;
        m.undockedByUser = true;
        const leader = m.marker.getElement().querySelector('.marker-leader');
        m.marker.getElement().classList.remove('marker-docked');
        if (leader) {
            const c = MARKER_LEADER_EXTENT;
            leader.setAttribute('width', c * 2);
            leader.setAttribute('height', c * 2);
            leader.style.left = `${-c}px`;
            leader.style.top = `${-c}px`;
        }
        m.dockObserver?.disconnect();
        m.dockObserver = null;
        if (m.contentEl) {
            m.contentEl.style.width = '';
            m.contentEl.style.maxWidth = `${MARKER_ID_MAX_WIDTH}px`;
        }
    },

    /** Wheel over a docked panel scrolls the column when it overflows, instead of zooming the map. */
    _scrollDock(e) {
        const panel = e.target?.closest?.('.marker-content');
        const side = panel && [...this._markers.values()].find(m => m.docked && m.contentEl === panel)?.dockColumn;
        if (!side || !this._dockMaxScrolls?.[side]) return;
        const inner = e.target.closest('.marker-menu-body, .marker-summary-details');
        if (inner && inner.scrollHeight > inner.clientHeight) {
            const atTop = inner.scrollTop <= 0 && e.deltaY < 0;
            const atBottom = inner.scrollTop + inner.clientHeight >= inner.scrollHeight - 1 && e.deltaY > 0;
            if (!atTop && !atBottom) return;
        }
        e.preventDefault();
        e.stopPropagation();
        this._dockScrolls[side] = Math.min(Math.max((this._dockScrolls[side] || 0) + e.deltaY, 0), this._dockMaxScrolls[side]);
        this._layoutDockedPanels();
    },
};
