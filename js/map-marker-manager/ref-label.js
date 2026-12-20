import { sanitizeRouteRefPrefix, isValidRouteRefId } from '../shorthand-id-utils.js';
import { WAYPOINT_PIN_COLOR } from '../search/route-store.js';

export const refLabelMethods = {
    /**
     * Renders (updates, or removes when `refLabel` is falsy) one route's ref
     * badge on a marker's id label - used for a route waypoint's `ref`
     * (`{mode}-{distanceText}:{stop_no}`, e.g. "walking-1.2km:3" - see
     * search/route-geojson.js's buildRouteFeatureCollection and
     * search/route-store.js's _syncMarkers, which keeps it current as
     * waypoints are added, removed, or reordered), so each stop along a
     * route can be pointed at visually by a short code rather than only by
     * position.
     *
     * Keyed by `routeId` (not a single value) because a marker can be a stop
     * on more than one route at once - each gets its own badge
     * (markerData.routeRefs tracks all of them), all living together inline
     * in a `.marker-id-refs` row of their own below the id text (badge is
     * flex-direction: column - see _buildMarkerMenuHeaderHTML), rather than
     * sharing a line with the id itself. That row only wraps onto a further
     * line once it runs past the badge's own max-width - the same as a long
     * id label wraps on its own. `options.color` becomes that badge's
     * background - the same color as the route's own line (see
     * search/route-store.js's WAYPOINT_PIN_COLOR) - so a badge reads as
     * belonging to that route even with several shown at once.
     *
     * The prefix (everything before the last `:`) is editable the same way
     * the marker id is - click to rename, Enter/blur to save, Escape to
     * cancel (see _startRefLabelEdit) - via `options.onRenameRef`. The
     * `:stop_no` suffix is never user-typed: it tracks the waypoint's
     * position in its route, so renaming only ever touches the prefix.
     */
    setMarkerRefLabel(markerId, routeId, refLabel, { color = WAYPOINT_PIN_COLOR, onRenameRef = null } = {}) {
        const markerData = this._markers.get(markerId);
        if (!markerData) return;
        if (!markerData.routeRefs) markerData.routeRefs = new Map();
        queueMicrotask(() => this._layoutDockedPanels());

        const badge = markerData.marker.getElement()?.querySelector('.marker-id-badge');

        if (!refLabel) {
            markerData.routeRefs.delete(routeId);
            const existing = badge && this._findRefLabelEl(badge, routeId);
            existing?.remove();
            // No stops left to show - drop the now-empty row rather than
            // leaving a blank line under the marker's id.
            if (badge && markerData.routeRefs.size === 0) badge.querySelector('.marker-id-refs')?.remove();
            return;
        }

        markerData.routeRefs.set(routeId, { label: refLabel, color, onRenameRef });
        // The route stack carries the route now, so a stop's ref is no longer
        // drawn inside the marker itself.
        return;

        let row = badge.querySelector('.marker-id-refs');
        if (!row) {
            row = document.createElement('span');
            row.className = 'marker-id-refs';
            // Its own line below the id text (badge is flex-direction:
            // column - see _buildMarkerMenuHeaderHTML) - every route's badge
            // lives inline together within this row, wrapping onto a further
            // line only once the row itself runs past the badge's own
            // max-width, the same as a long id label wraps on its own.
            row.style.cssText = `
                display: flex;
                flex-wrap: wrap;
                align-items: center;
                row-gap: 2px;
                column-gap: 4px;
                margin-top: 2px;
            `;
            badge.appendChild(row);
        }

        let label = this._findRefLabelEl(badge, routeId);
        if (!label) {
            label = document.createElement('span');
            label.className = 'marker-id-ref';
            label.dataset.routeId = routeId;
            label.title = 'Click to rename';
            label.style.cssText = `
                display: inline-flex;
                align-items: center;
                justify-content: center;
                min-width: 16px;
                height: 16px;
                padding: 0 4px;
                border-radius: 0;
                font-size: 10px;
                font-weight: 700;
                line-height: 1;
                color: #fff;
                flex-shrink: 0;
                cursor: pointer;
            `;
            row.appendChild(label);
            label.addEventListener('click', (e) => {
                e.stopPropagation();
                this._startRefLabelEdit(markerId, routeId);
            });
        }
        label.style.background = color;
        label.textContent = refLabel;
    },

    /** The `.marker-id-ref` badge for one specific route, if the marker's badge has one. */
    _findRefLabelEl(badge, routeId) {
        return Array.from(badge.querySelectorAll('.marker-id-ref')).find(el => el.dataset.routeId === String(routeId)) || null;
    },

    /**
     * Swaps a route waypoint's ref badge for a small inline input, seeded
     * with just the prefix (the part before the last `:`) - the stop_no
     * suffix is shown as static text alongside it and never enters the
     * field, so there is nothing for the user to type that could change it.
     * Enter or blur sanitizes and saves via the marker's onRenameRef handler
     * (see search/route-store.js's _waypointHandlers); Escape reverts.
     */
    _startRefLabelEdit(markerId, routeId) {
        const markerData = this._markers.get(markerId);
        const entry = markerData?.routeRefs?.get(routeId);
        if (!entry?.onRenameRef) return;

        const badge = markerData.marker.getElement()?.querySelector('.marker-id-badge');
        const label = badge && this._findRefLabelEl(badge, routeId);
        if (!label) return;
        if (label.querySelector('input')) return; // already editing

        const currentRef = entry.label || '';
        const sepIndex = currentRef.lastIndexOf(':');
        const prefix = sepIndex === -1 ? currentRef : currentRef.slice(0, sepIndex);
        const stopSuffix = sepIndex === -1 ? '' : currentRef.slice(sepIndex);

        label.textContent = '';
        label.style.cursor = 'text';

        const input = document.createElement('input');
        input.type = 'text';
        input.value = prefix;
        input.spellcheck = false;
        input.autocomplete = 'off';
        input.style.cssText = `
            width: ${Math.max(3, prefix.length + 1)}ch;
            min-width: 24px;
            background: #111827;
            border: 1px solid #6b7280;
            border-radius: 0;
            color: #fff;
            font: inherit;
            font-size: 10px;
            font-weight: 700;
            padding: 0 2px;
        `;
        ['mousedown', 'click'].forEach(type => input.addEventListener(type, (e) => e.stopPropagation()));

        const suffixEl = document.createElement('span');
        suffixEl.textContent = stopSuffix;
        suffixEl.style.cssText = 'pointer-events: none; margin-left: 1px;';

        label.appendChild(input);
        label.appendChild(suffixEl);
        input.focus();
        input.select();

        let settled = false;
        const finish = (save) => {
            if (settled) return;
            settled = true;
            label.style.cursor = 'pointer';

            if (save) {
                const sanitized = sanitizeRouteRefPrefix(input.value);
                const candidate = `${sanitized}:${stopSuffix.slice(1) || '1'}`;
                if (sanitized && isValidRouteRefId(candidate)) {
                    entry.onRenameRef(sanitized);
                    return; // onRenameRef -> setMarkerRefLabel rebuilds the badge
                }
            }
            // Rejected or cancelled: just restore the badge text.
            this.setMarkerRefLabel(markerId, routeId, currentRef, entry);
        };

        input.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') { e.preventDefault(); finish(true); }
            else if (e.key === 'Escape') { e.preventDefault(); finish(false); }
        });
        input.addEventListener('blur', () => finish(true));
    },
};
