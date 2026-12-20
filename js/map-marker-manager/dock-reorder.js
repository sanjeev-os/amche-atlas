import { routeStore } from '../search/route-store.js';
import { routeTitle } from '../search/route-meta.js';
import { idToLabel } from './constants.js';

export const dockReorderMethods = {
    /**
     * A collapsed docked button is dragged vertically to reorder the column:
     * the others make way as it passes their midpoints, and releasing drops it
     * into the slot it reached. Dropped on another button it starts a route
     * between the two; dropped on a route's line on the map it joins that
     * route. Expanded panels are left to their own drag.
     */
    _attachDockReorderHandler(contentEl, markerId) {
        contentEl.addEventListener('pointerdown', (down) => {
            const m = this._markers.get(markerId);
            if (!m?.docked || down.button > 0) return;
            const body = contentEl.querySelector('.marker-menu-body');
            if (body && body.style.display !== 'none') return;

            const base = { ...m.panelOffset };
            let dragging = false;

            let intent = null;
            const move = (e) => {
                const dy = e.clientY - down.clientY;
                const dx = e.clientX - down.clientX;
                if (!dragging && Math.hypot(dx, dy) < 4) return;
                dragging = true;
                m.dragging = true;
                contentEl.style.transform = `translate(${base.x + dx}px, ${base.y + dy}px)`;
                intent = this._dockDropIntent(m, e);
                this._showDropIndicator(intent, m);
                this._syncMarkerLeader(m.marker.getElement());
                e.preventDefault();
            };
            const end = () => {
                window.removeEventListener('pointermove', move, true);
                window.removeEventListener('pointerup', end, true);
                window.removeEventListener('pointercancel', end, true);
                this._hideDropIndicator();
                if (!dragging) return;
                m.dragging = false;
                if (intent?.mode === 'route') this._createRouteBetween(intent.target, m);
                else if (intent?.mode === 'map-route') this._addToRouteOnMap(intent.route, m);
                else if (intent) this._applyDockOrder(m, intent.index);
                const swallow = (e) => { e.stopPropagation(); e.preventDefault(); };
                document.addEventListener('click', swallow, true);
                setTimeout(() => document.removeEventListener('click', swallow, true), 0);
                this._layoutDockedPanels();
            };
            window.addEventListener('pointermove', move, true);
            window.addEventListener('pointerup', end, true);
            window.addEventListener('pointercancel', end, true);
        });
    },

    /** The route whose line is under the pointer on the map, if `m` is not already one of its stops. */
    _routeUnderPointer(m, pointer) {
        const canvas = this._map.getCanvas().getBoundingClientRect();
        const x = pointer.clientX - canvas.left;
        const y = pointer.clientY - canvas.top;
        if (x < 0 || y < 0 || x > canvas.width || y > canvas.height) return null;
        if (Object.values(this._dockGeometries || {}).some(d =>
            pointer.clientX >= d.panelLeft && pointer.clientX <= d.panelLeft + d.width)) return null;
        const hits = this._map.queryRenderedFeatures([[x - 8, y - 8], [x + 8, y + 8]]);
        const ids = hits.map(f => f.properties?.kind === 'route' && f.properties?.routeId).filter(Boolean);
        return routeStore.routes.find(r => ids.includes(r.id) && !r.hidden && !r.markerIds.includes(m.id)) || null;
    },

    /**
     * What dropping the dragged button here would do. On a route's line on the
     * map it joins that route; over the middle of another button it makes a
     * route from that one to this; anywhere else it moves to the slot named by
     * `index`, drawn at `y`.
     */
    _dockDropIntent(m, pointer) {
        const route = this._routeUnderPointer(m, pointer);
        if (route) return { mode: 'map-route', route, x: pointer.clientX, y: pointer.clientY };
        const box = m.contentEl.getBoundingClientRect();
        const centre = box.top + box.height / 2;
        const others = (this._dockLayouts?.[m.dockColumn]?.ordered || []).filter(o => o !== m && o.contentEl
            && o.marker.getElement().style.visibility !== 'hidden');
        const rects = others.map(o => o.contentEl.getBoundingClientRect());
        const onto = rects.findIndex(r => centre > r.top + r.height * 0.25 && centre < r.bottom - r.height * 0.25);
        if (onto >= 0) return { mode: 'route', target: others[onto], rect: rects[onto] };

        const index = rects.filter(r => r.top + r.height / 2 < centre).length;
        const above = rects[index - 1];
        const below = rects[index];
        const y = above && below ? (above.bottom + below.top) / 2 : (above ? above.bottom + 4 : (below ? below.top - 4 : centre));
        return { mode: 'insert', index, y };
    },

    _showDropIndicator(intent, m) {
        const container = this._map?.getCanvasContainer?.();
        if (!container || !intent) return;
        let el = container.querySelector(':scope > .marker-dock-drop');
        if (!el) {
            el = document.createElement('div');
            el.className = 'marker-dock-drop';
            container.appendChild(el);
        }
        const box = container.getBoundingClientRect();
        const { panelLeft, width } = this._dockGeometries?.[m?.dockColumn] || { panelLeft: 0, width: 200 };
        const amber = '#f59e0b';
        this.hoverRoute(intent.mode === 'map-route' ? intent.route.id : null);
        if (intent.mode === 'map-route') {
            const name = routeTitle(intent.route, routeStore.routes);
            el.style.cssText = `position:absolute;pointer-events:none;z-index:2;left:${intent.x - box.left + 14}px;top:${intent.y - box.top - 22}px;padding:2px 8px;border-radius: 0;background:${amber};color:#111827;font:600 11px/16px system-ui, sans-serif;white-space:nowrap;box-shadow:0 2px 6px rgba(0,0,0,0.35);`;
            el.textContent = `Add to ${name}`;
        } else if (intent.mode === 'route') {
            const r = intent.rect;
            el.style.cssText = `position:absolute;pointer-events:none;z-index:2;box-sizing:border-box;left:${r.left - box.left - 3}px;top:${r.top - box.top - 3}px;width:${r.width + 6}px;height:${r.height + 6}px;border:2px dashed ${amber};border-radius: 0;background:rgba(245,158,11,0.14);`;
            el.innerHTML = `<span style="position:absolute;left:8px;bottom:100%;margin-bottom:2px;padding:1px 6px;border-radius: 0;background:${amber};color:#111827;font:600 10px/14px inherit;white-space:nowrap;">Create route from here</span>`;
        } else {
            el.style.cssText = `position:absolute;pointer-events:none;z-index:2;left:${panelLeft - box.left}px;top:${intent.y - box.top - 1.5}px;width:${width}px;height:3px;border-radius: 0;background:${amber};box-shadow:0 0 0 1px rgba(17,24,39,0.6);`;
            el.innerHTML = `<span style="position:absolute;left:-4px;top:-3px;width:9px;height:9px;border-radius: 0;background:${amber};"></span>`;
        }
    },

    _hideDropIndicator() {
        this._map?.getCanvasContainer?.()?.querySelector(':scope > .marker-dock-drop')?.remove();
        this.hoverRoute(null);
    },

    _applyDockOrder(m, index) {
        const others = (this._dockLayouts?.[m.dockColumn]?.ordered || []).filter(o => o !== m);
        others.splice(index, 0, m);
        others.forEach((o, i) => { o.dockSeq = i + 1; });
    },

    /** Dropping a button on a route's line on the map: the marker joins that route where it adds least. */
    _addToRouteOnMap(route, marker) {
        marker.saved = true;
        this._showSavedLabel(marker);
        routeStore.insertMarkerNearest(route.id, marker.id, marker.lngLat);
    },

    /**
     * Dropping one button on another: a new route from the one underneath to
     * the one dropped, opened in Find's Routes - its stops leave the dock
     * column for its card.
     */
    _createRouteBetween(base, dropped) {
        const point = (marker) => ({ lng: marker.lngLat.lng, lat: marker.lngLat.lat });
        const label = (marker) => (/^\d+$/.test(marker.urlId || '') ? '' : idToLabel(marker.urlId));
        routeStore.routeTo(point(base), label(base), point(dropped), label(dropped), { routeId: 'new' })
            .then(route => { if (route) window.mapConsole?.openRoute(route); })
            .catch(error => console.warn('[MarkerManager] Could not route between markers:', error));
    },
};
