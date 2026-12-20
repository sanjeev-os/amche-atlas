import { reverseGeocodeAddress, fetchNominatimAddressParts, lookupNominatimPlaces } from '../nominatim-search.js';
import { showAddressPreview, clearAddressPreview } from '../address-preview.js';
import { routeStore } from '../search/route-store.js';
import { ADDRESS_LOOKUP_GAP_MS, ROW_HOVER_END_DELAY_MS, ADDRESS_PREVIEW_ISOLATION } from './constants.js';

export const addressMethods = {
    /**
     * The address row: the place this marker sits in, as one more property
     * after the features selected here. The signpost icon carries the meaning,
     * so the row is just that and the value - the `$address` property name is
     * only how it travels in the data (see _updateSelectionLayer).
     *
     * Rendered empty and hidden, then filled
     * in by _resolveMarkerAddress when the reverse geocode returns - the
     * balloon shouldn't wait on a network round trip to appear.
     *
     * Clicking it expands the one-line address into its full hierarchy, each
     * level linked to the OSM object it came from (see
     * nominatim-search.js's fetchNominatimAddressParts). Those links are a
     * second request, so they're fetched on that first expand rather than for
     * every marker dropped.
     */
    _createAddressBadgeHTML() {
        return `
            <div class="feature-badge address-badge" style="
                display: none;
                flex-direction: column;
                align-items: flex-start;
                width: 100%;
                box-sizing: border-box;
                background: transparent;
                border-radius: 0;
                padding: 4px 8px;
                cursor: pointer;
                transition: background 0.15s;
            ">
                <div class="feature-badge-header" style="display: flex; flex-direction: row; align-items: center; gap: 4px; width: 100%;">
                    <sl-icon name="signpost" style="font-size: 11px; color: #9ca3af;"></sl-icon>
                    <span class="address-badge-value" style="font-size: 11px; font-weight: 700; color: #f3f4f6; flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;"></span>
                    <sl-icon class="address-badge-chevron" name="chevron-down" style="font-size: 10px; color: #6b7280; flex-shrink: 0;"></sl-icon>
                </div>
                <div class="address-badge-details" style="display:none;width:100%;margin-top:3px;border-top:1px solid #374151;padding-top:3px;max-height:180px;overflow-y:auto;"></div>
            </div>
        `;
    },

    /**
     * Reverse geocodes a marker's point and hangs the result off its data as
     * `$address`, so it travels with the marker into the selection layer's
     * feature properties like any other attribute. Silent on failure: an
     * address is a nicety, and Nominatim is rate limited (the module backs off
     * on its own, see isNominatimBackedOff).
     */
    _resolveMarkerAddress(markerId) {
        const markerData = this._markers.get(markerId);
        if (!markerData || markerData.address) return;

        const { lng, lat } = markerData.lngLat;
        // Always Nominatim's finest detail, whatever the map is showing - its
        // zoom parameter picks how coarse an answer to give, so feeding it the
        // map zoom returned a city when the map happened to be zoomed out.
        this._queueAddressLookup(() => reverseGeocodeAddress(lat, lng))
            .then(address => {
                if (!address) return;
                const current = this._markers.get(markerId);
                if (!current) return;
                current.address = address;
                this._renderMarkerAddress(current);
                this.nameStopFromAddress(markerId);
                this._updateSelectionLayer();
            })
            .catch(error => console.warn('[MarkerManager] Address lookup failed:', error.message));
    },

    /**
     * A route's stop still under a serial id ("1", "2" - nextSerialId) takes
     * the name its address lookup found, as saving a location would (see the
     * placeholder in _attachMarkerIdRowHandlers): a bare number reads as one
     * of the route's own stop numbers. Only a saved stop - a temporary one
     * (routeStore.extendWithTemporaryStop) is not kept until it is saved -
     * and only once the lookup has a name to give.
     */
    nameStopFromAddress(markerId) {
        const m = this._markers.get(markerId);
        if (!m?.saved || !/^\d+$/.test(m.urlId || '')) return;
        if (!routeStore.routes.some(route => route.markerIds.includes(markerId))) return;
        const name = m.address?.name || m.address?.displayName?.split(',')[0]?.trim();
        if (!name) return;
        this.setDefaultMarkerLabel(markerId, name);
        this._locationPins?.sync();
        routeStore.relinkLocation(markerId);
    },

    _renderMarkerAddress(markerData) {
        const el = markerData.marker?.getElement();
        const text = markerData.address?.text;
        if (!el || !text) return;

        // The stacked badge only exists on the hover marker, which still uses the
        // old layout - a selection marker has the row below instead, so this
        // must not gate on finding it.
        const badge = el.querySelector('.address-badge');
        if (badge) {
            badge.querySelector('.address-badge-value').textContent = text;
            badge.style.display = 'flex';
        }

        // The address row started life as the raw coordinates - now it can say
        // where the point actually is.
        const chip = el.querySelector('.marker-summary-chip--address');
        const chipValue = chip?.querySelector('.marker-summary-chip__value');
        if (chip && chipValue) {
            chipValue.textContent = this._truncateName(text, 34);
            chip.title = text;
        }
    },

    /**
     * Expands the address row into one row per level, each linking to its own
     * OSM object where it has one (a postcode or country often doesn't).
     */
    _attachAddressBadgeHandler(el, markerId) {
        const badge = el.querySelector('.address-badge');
        if (!badge) return;

        const details = badge.querySelector('.address-badge-details');
        ['wheel', 'touchmove', 'touchstart', 'touchend', 'mousedown'].forEach(type => {
            details.addEventListener(type, (e) => e.stopPropagation());
        });
        // Let a link through, but never let its click collapse the row.
        details.addEventListener('click', (e) => e.stopPropagation());

        const toggle = (e) => {
            e.stopPropagation();
            if (e.type === 'touchend') e.preventDefault();

            const isOpen = details.style.display !== 'none';
            details.style.display = isOpen ? 'none' : 'block';
            badge.querySelector('.address-badge-chevron')?.setAttribute('name', isOpen ? 'chevron-down' : 'chevron-up');
            if (isOpen || details.dataset.loaded) return;

            details.dataset.loaded = '1';
            this._fillAddressDetails(details, markerId);
        };

        badge.addEventListener('click', toggle);
        if (this._isTouch) badge.addEventListener('touchend', toggle);
    },

    _fillAddressDetails(details, markerId) {
        const markerData = this._markers.get(markerId);
        const address = markerData?.address;
        if (!address) return;

        // The point itself leads the hierarchy it sits in - the most specific
        // thing known about it, and the only place the coordinates are shown.
        const coords = this._coordinateField(markerData.lngLat);

        // The flat name-only components are shown straight away; the linked
        // hierarchy replaces them once the second request lands.
        details.innerHTML = this._addressRowsHTML([coords,
            ...(address.parts || []).map(part => ({ name: part.value, category: part.key, url: null }))
        ]);

        this._wireAddressRowPreview(details, markerId);

        this._queueAddressLookup(() => fetchNominatimAddressParts(address.osmType, address.osmId))
            .then(async parts => {
                if (parts.length === 0) return;
                details.innerHTML = this._addressRowsHTML([coords, ...parts]);
                const places = await this._queueAddressLookup(() => lookupNominatimPlaces(parts));
                const current = this._markers.get(markerId);
                if (current) current.addressPlaces = places;
            })
            .catch(error => console.warn('[MarkerManager] Address detail lookup failed:', error.message));
    },

    /**
     * Pointing at an address row isolates the map to where that address part
     * is: its point, or its bounding box where it has one. The point itself
     * (the coordinates row) shows the marker's own location.
     */
    _wireAddressRowPreview(details, markerId) {
        if (details._previewWired || this._isTouch) return;
        details._previewWired = true;

        details.addEventListener('mouseover', (e) => {
            const row = e.target.closest('.address-detail-row');
            if (!row || !details.contains(row)) return;
            const markerData = this._markers.get(markerId);
            if (!markerData) return;
            if (row.dataset.addrPoint) {
                const { lng, lat } = markerData.lngLat;
                this._beginAddressPreview({ lng, lat });
                return;
            }
            const letter = { node: 'N', way: 'W', relation: 'R' }[row.dataset.osmType] || row.dataset.osmType;
            const place = markerData.addressPlaces?.get(`${letter}${row.dataset.osmId}`);
            if (place) this._beginAddressPreview({ lng: place.lon, lat: place.lat, bbox: place.boundingbox });
        });
        details.addEventListener('mouseout', (e) => {
            const row = e.target.closest('.address-detail-row');
            if (row && !row.contains(e.relatedTarget)) this._endAddressPreview();
        });
    },

    _beginAddressPreview(place) {
        clearTimeout(this._addressPreviewEndTimer);
        showAddressPreview(this._map, place);
        window.layerControl?.isolation?.hoverIsolate(ADDRESS_PREVIEW_ISOLATION, false);
    },

    _endAddressPreview() {
        clearTimeout(this._addressPreviewEndTimer);
        this._addressPreviewEndTimer = setTimeout(() => {
            clearAddressPreview(this._map);
            window.layerControl?.isolation?.clearHover();
        }, ROW_HOVER_END_DELAY_MS);
    },

    /**
     * Nominatim asks for at most one request a second, and restoring a shared
     * link can bring back a dozen markers at once - firing those together
     * would earn a 429 and put the whole module into its shared backoff, which
     * the search control draws on too. So address lookups run one at a time,
     * spaced out; they're a nicety that can afford to arrive late.
     */
    _queueAddressLookup(task) {
        this._addressQueue = (this._addressQueue || Promise.resolve())
            .catch(() => {})
            .then(async () => {
                const since = Date.now() - (this._lastAddressLookupAt || 0);
                if (since < ADDRESS_LOOKUP_GAP_MS) {
                    await new Promise(resolve => setTimeout(resolve, ADDRESS_LOOKUP_GAP_MS - since));
                }
                this._lastAddressLookupAt = Date.now();
                return task();
            });
        return this._addressQueue;
    },

    /**
     * The point's own coordinates, shaped like one of the address's components
     * so it reads as one more field of it. `lng,lat` in one string and at full
     * map precision, because what it is for is being copied somewhere else.
     *
     * `$` marks it as belonging to the marker rather than to Nominatim's
     * answer, the same way `$address` does where the marker travels as data
     * (see _updateSelectionLayer).
     */
    _coordinateField(lngLat) {
        return {
            category: '$coordinates',
            name: `${lngLat.lng.toFixed(6)},${lngLat.lat.toFixed(6)}`,
            url: null
        };
    },

    _addressRowsHTML(parts) {
        return parts.map(part => {
            const label = String(part.category || '').replace(/_/g, ' ');
            const place = part.category === '$coordinates'
                ? 'data-addr-point="1"'
                : (part.osmType && part.osmId ? `data-osm-type="${part.osmType}" data-osm-id="${part.osmId}"` : '');
            const name = part.url
                ? `<a href="${part.url}" target="_blank" rel="noopener" style="color:var(--console-blue);text-decoration:none;">${part.name}</a>`
                : `<span style="color:#f3f4f6;">${part.name}</span>`;
            return `
                <div class="address-detail-row" ${place} style="display:flex;align-items:center;gap:6px;padding:2px 0;font-size:11px;">
                    <span style="color:#6b7280;flex-shrink:0;min-width:74px;">${label}</span>
                    <span style="font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${name}</span>
                </div>
            `;
        }).join('');
    },
};
