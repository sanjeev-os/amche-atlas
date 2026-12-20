import {
    MARKER_LEADER_EXTENT,
    MARKER_LEADER_WIDTH,
    MARKER_LEADER_GRAB,
    MARKER_LEADER_INSET,
    MARKER_PANEL_BG,
    MARKER_PANEL_BORDER,
    MARKER_SELECTED_BORDER,
    LOCATION_LABEL_GAP
} from './constants.js';

export const leaderMethods = {
    /**
     * The leader that stands in for the old map pin: a tail running from the
     * point the marker describes to the nearest top corner of its panel,
     * tapering from nothing at the point to MARKER_LEADER_WIDTH where it meets
     * the panel, so the pair reads as one callout.
     *
     * A polygon rather than a stroked line, because a stroke cannot taper - and
     * not a fixed tail either, because the panel does not stay put: it can be
     * dragged clear of whatever sits under it (see _attachBalloonDragHandler),
     * so the shape is recomputed from wherever the panel ended up
     * (_syncMarkerLeader).
     *
     * The tail is also the handle the marker's *location* is dragged by - it
     * stands in for the pin in that too - so it is the one part of the
     * surrounding space that hit-tests, and it carries the move cursor to say
     * so. Nothing here stops the press: mapbox's marker drag listens on the map
     * container this marker sits in and checks whether the press landed inside
     * the marker element, so letting it bubble is what arms the drag.
     *
     * Live only while the marker is expanded, though (see _syncMarkerContent,
     * which flips `pointer-events` on `.marker-leader-line` between this and
     * 'auto') - `pointer-events: none` at rest here is what a collapsed chip
     * starts from, so a press glancing off it lands on the map underneath
     * instead of relocating the marker.
     *
     * The <svg> around the tail stays transparent to the pointer: it spans
     * MARKER_LEADER_EXTENT in every direction, and only the triangle actually
     * drawn inside it is the handle. The transparent stroke widens that handle
     * to something grabbable without widening what is painted.
     */
    _buildMarkerLeaderHTML() {
        const c = MARKER_LEADER_EXTENT;
        const size = c * 2;
        return `
            <svg class="marker-leader" width="${size}" height="${size}" aria-hidden="true"
                style="position: absolute; top: ${-c}px; left: ${-c}px; pointer-events: none;">
                <polygon class="marker-leader-line" points="${c},${c} ${c},${c} ${c},${c}"
                    fill="${MARKER_PANEL_BG}" stroke="transparent"
                    stroke-width="${MARKER_LEADER_GRAB}" stroke-linejoin="round"
                    style="pointer-events: none; cursor: move;"/>
                <polyline class="marker-leader-edge" points="" fill="none"
                    stroke="${MARKER_PANEL_BORDER}" stroke-width="1" style="pointer-events: none;"/>
            </svg>
        `;
    },

    /**
     * Joins the panel back to its point: finds whichever of the panel's two top
     * corners is nearer the point, and draws the tail running into it.
     *
     * The tail lands MARKER_LEADER_INSET inside that corner rather than on it,
     * so the panel covers where it terminates (see the constant).
     *
     * Only the top corners are candidates. A panel is a header that grows
     * downwards as it opens, so joining it at a bottom corner would put the tail
     * on the moving edge - the panel would have to grow upwards to keep it in
     * place, and the corner chosen would keep changing as it did. Anchoring at
     * the top means the panel always grows down, away from the join.
     *
     * Both rects are read from the DOM rather than tracked, so this stays
     * correct however the panel got where it is - the drag transform, the panel
     * growing from chip to menu, or the id being renamed to something wider.
     */
    _syncMarkerLeader(el) {
        const content = el.querySelector('.marker-content');
        const svg = el.querySelector('.marker-leader');
        if (!content || !svg) return;
        if (el.classList.contains('marker-docked')) {
            this._syncDockedLeader(el, content, svg);
            return;
        }

        // el's border box is anchored at the point (mapbox anchor 'top-left',
        // zero offset), and a child's transform never moves it - so the point is
        // the origin here whatever the panel does.
        const origin = el.getBoundingClientRect();
        const panel = content.getBoundingClientRect();
        if (!panel.width || !panel.height) return;

        const inset = Math.min(MARKER_LEADER_INSET, panel.width / 2, panel.height / 2);
        const left = panel.left - origin.left + inset;
        const top = panel.top - origin.top + inset;

        const corners = [
            { name: 'top-left', x: left, y: top },
            { name: 'top-right', x: left + panel.width - inset * 2, y: top }
        ];
        const nearest = corners.reduce((a, b) => (Math.hypot(a.x, a.y) <= Math.hypot(b.x, b.y) ? a : b));

        this._drawMarkerLeaderTail(svg, nearest);
        el.dataset.leaderCorner = nearest.name;
    },

    /**
     * The tail of a docked marker. The element sits at the container's origin
     * rather than at the point, so the tail is drawn in container coordinates
     * on a surface the size of the container, from the point (wherever it is,
     * even off screen) to the panel's nearer top corner.
     */
    _syncDockedLeader(el, content, svg) {
        // Drawn by _renderDockedLeaders into a layer of its own instead.
        svg.style.display = 'none';
    },

    /**
     * The callouts of docked markers, drawn into one overlay in container
     * coordinates, from each marker's point (wherever it is, even off screen) to
     * its panel's nearer top corner. Not inside the marker element: that is
     * pinned to the container's origin, so a tail living in it would have to be
     * sized and clipped by it. A plain dark line always joins the two, drawn
     * bold while the marker is hovered or selected, and each point (its pin, see
     * js/location-pins.js) carries its saved label so it can be found on the map. `lines: false` (Find covering
     * the column) keeps just the points and labels.
     */
    _renderDockedLeaders(container, markers, { lines = true } = {}) {
        let layer = container.querySelector(':scope > .marker-dock-leaders');
        if (!layer) {
            layer = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
            layer.setAttribute('class', 'marker-dock-leaders');
            layer.style.cssText = 'position:absolute;top:0;left:0;pointer-events:none;overflow:hidden;';
            const first = container.querySelector('.selection-marker');
            container.insertBefore(layer, first || null);
        }
        const box = container.getBoundingClientRect();
        const canvas = this._map.getCanvas?.().getBoundingClientRect() || box;
        layer.setAttribute('width', Math.round(Math.max(box.width, canvas.width)));
        layer.setAttribute('height', Math.round(Math.max(box.height, canvas.height)));

        const NS = 'http://www.w3.org/2000/svg';
        const leaders = [];
        const points = [];
        markers.forEach(m => {
            const el = m.marker.getElement();
            const point = this._map.project(m.marker.getLngLat());
            const shown = el.classList.contains('marker-selected') || el.dataset.markerHover === '1';
            const selected = el.classList.contains('marker-selected');
            const colour = selected ? MARKER_SELECTED_BORDER : 'rgba(255, 255, 255, 0.92)';

            // A row scrolled out of the column keeps its point, not its line
            const panel = lines && el.style.visibility !== 'hidden' ? m.contentEl.getBoundingClientRect() : null;
            if (panel?.width && panel.height) {
                const inset = Math.min(MARKER_LEADER_INSET, panel.width / 2, panel.height / 2);
                const left = panel.left - box.left + inset;
                const top = panel.top - box.top + inset;
                const corners = [{ x: left, y: top }, { x: left + panel.width - inset * 2, y: top }];
                const nearest = corners.reduce((a, b) =>
                    (Math.hypot(a.x - point.x, a.y - point.y) <= Math.hypot(b.x - point.x, b.y - point.y) ? a : b));
                const line = (stroke, width) => {
                    const node = document.createElementNS(NS, 'line');
                    node.setAttribute('x1', nearest.x);
                    node.setAttribute('y1', nearest.y);
                    node.setAttribute('x2', point.x);
                    node.setAttribute('y2', point.y);
                    node.setAttribute('stroke', stroke);
                    node.setAttribute('stroke-width', width);
                    node.setAttribute('stroke-linecap', 'round');
                    return node;
                };
                // A plain line with a dark casing, not the old tapering sliver: a
                // panel docked far from its point makes a taper far too faint to see.
                if (shown) leaders.push(line('rgba(17, 24, 39, 0.7)', 4.5), line(colour, 2));
                else leaders.push(line('rgba(0, 0, 0, 0.75)', 1.25));
            }

            // The point itself is the location's pin (js/location-pins.js)
            const label = this._savedLabelOf(m);
            if (!label) return;
            const text = document.createElementNS(NS, 'text');
            // Right of the point, level with it - clear of a stop's disc, and
            // with its route's time label just below (route-geojson.js's waypoints/)
            text.setAttribute('x', point.x + LOCATION_LABEL_GAP);
            text.setAttribute('y', point.y);
            text.setAttribute('dominant-baseline', 'middle');
            text.setAttribute('fill', selected ? MARKER_SELECTED_BORDER : '#111827');
            text.setAttribute('stroke', selected ? '#111827' : '#ffffff');
            text.setAttribute('stroke-width', 3);
            text.setAttribute('stroke-linejoin', 'round');
            text.setAttribute('paint-order', 'stroke');
            text.setAttribute('font-size', 12);
            text.setAttribute('font-weight', 700);
            text.setAttribute('font-family', 'system-ui, -apple-system, sans-serif');
            text.textContent = label;
            points.push(text);
        });
        layer.replaceChildren(...leaders, ...points);
    },

    /**
     * The tail as a triangle: apex at the point, base MARKER_LEADER_WIDTH wide
     * astride the panel corner and square to the direction of travel, so the
     * taper is even however the panel has been dragged.
     *
     * Drawn relative to the surface's centre, which is the point itself.
     */
    _drawMarkerLeaderTail(svg, corner) {
        const c = MARKER_LEADER_EXTENT;
        const len = Math.hypot(corner.x, corner.y);
        // A panel sitting on its point has nowhere to taper towards, so there is
        // no tail to draw - and normalising by zero would put it at NaN.
        const half = len ? MARKER_LEADER_WIDTH / 2 : 0;
        const nx = len ? (-corner.y / len) * half : 0;
        const ny = len ? (corner.x / len) * half : 0;

        const base = { x: c + corner.x, y: c + corner.y };
        const pt = (x, y) => `${Math.round(x * 100) / 100},${Math.round(y * 100) / 100}`;
        const points = `${pt(c, c)} ${pt(base.x + nx, base.y + ny)} ${pt(base.x - nx, base.y - ny)}`;

        svg.querySelectorAll('.marker-leader-line').forEach(tail => {
            tail.setAttribute('points', points);
        });

        const ux = len ? -corner.x / len : 0;
        const uy = len ? -corner.y / len : 0;
        const cut = MARKER_LEADER_INSET;
        const edge = `${pt(base.x + nx + ux * cut, base.y + ny + uy * cut)} ${pt(c, c)} ${pt(base.x - nx + ux * cut, base.y - ny + uy * cut)}`;
        svg.querySelector('.marker-leader-edge')?.setAttribute('points', edge);
    },
};
