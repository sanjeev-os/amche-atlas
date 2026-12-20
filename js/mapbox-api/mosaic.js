export const mosaicMethods = {
    /**
     * Debounce a Planetary Computer mosaic search re-registration so dragging
     * the time-control range sliders doesn't fire a `mosaic/register` POST
     * per tick (see CLAUDE.md's debounced-updates pattern).
     */
    _updatePlanetaryComputerMosaicRange(groupId, config, startIso, endIso) {
        if (!startIso || !endIso) return;
        this._mosaicDateRanges.set(groupId, { startIso, endIso });

        if (!this._pcMosaicDebounceTimers) this._pcMosaicDebounceTimers = new Map();
        clearTimeout(this._pcMosaicDebounceTimers.get(groupId));

        const timer = setTimeout(() => {
            this._registerPlanetaryComputerMosaicRange(groupId, config, startIso, endIso)
                .catch(error => console.warn('[MapboxAPI] Failed to update Planetary Computer mosaic range:', error));
        }, 400);
        this._pcMosaicDebounceTimers.set(groupId, timer);
    },

    /**
     * Re-register every visible layer whose `pcMosaicSearch.viewportBbox` is
     * set, using the map's current viewport instead of a fixed `bbox` — so
     * panning/zooming keeps the mosaic search scoped to what's on screen
     * rather than baking one area in at layer-creation time. Debounced on
     * `moveend` the same way date-range changes are debounced above, and
     * skipped entirely when the current view is already covered by the last
     * registered (padded) bbox — see `_registerPlanetaryComputerMosaicRange` —
     * so zooming in or nudging around inside an already-loaded area doesn't
     * fire another `mosaic/register` request.
     */
    _setupMosaicViewportListener() {
        this._map.on('moveend', () => {
            clearTimeout(this._mosaicViewportDebounceTimer);
            this._mosaicViewportDebounceTimer = setTimeout(() => {
                const bounds = this._map.getBounds();
                const viewportBbox = [Math.max(bounds.getWest(), -180), Math.max(bounds.getSouth(), -90), Math.min(bounds.getEast(), 180), Math.min(bounds.getNorth(), 90)];

                this._timeBasedLayers.forEach((layerInfo, groupId) => {
                    const { config, visible } = layerInfo;
                    if (!visible || !config.pcMosaicSearch?.viewportBbox) return;

                    const registeredBbox = this._mosaicRegisteredBbox.get(groupId);
                    if (registeredBbox && this._bboxContains(registeredBbox, viewportBbox)) return;

                    const range = this._mosaicDateRanges.get(groupId);
                    if (!range) return; // no date range known yet (createLayerGroup's seed fetch is still in flight)

                    this._registerPlanetaryComputerMosaicRange(groupId, config, range.startIso, range.endIso)
                        .catch(error => console.warn('[MapboxAPI] Failed to update Planetary Computer mosaic viewport:', error));
                });
            }, 400);
        });
    },

    /** True if `inner` [w,s,e,n] lies entirely within `outer` [w,s,e,n]. */
    _bboxContains(outer, inner) {
        return inner[0] >= outer[0] && inner[1] >= outer[1] && inner[2] <= outer[2] && inner[3] <= outer[3];
    },

    /**
     * Seed `_mosaicDateRanges` for a newly created `pcMosaicSearch` layer from
     * the `datetime` range baked into its current search id, so a viewport pan
     * before the user ever touches the time-control range still has a date
     * range to re-register with. Fire-and-forget — a failure just means the
     * layer won't respond to viewport moves until the time control is used.
     */
    async _seedMosaicDateRange(groupId, config) {
        if (this._mosaicDateRanges.has(groupId)) return;
        const match = config.url.match(/\/mosaic\/([^/]+)\/tiles\//);
        if (!match) return;
        try {
            const response = await fetch(`https://planetarycomputer.microsoft.com/api/data/v1/mosaic/${match[1]}/info`);
            const info = response.ok ? await response.json() : null;
            const datetime = info?.search?.search?.datetime;
            const [startIso, endIso] = typeof datetime === 'string' ? datetime.split('/') : [];
            if (startIso && endIso) this._mosaicDateRanges.set(groupId, { startIso, endIso });
        } catch (error) {
            console.warn('[MapboxAPI] Failed to seed Planetary Computer mosaic date range:', error);
        }
        if (!this._timeBasedLayers.has(groupId) || this._mosaicDateRanges.has(groupId)) return;
        const end = new Date();
        const start = new Date(end);
        start.setUTCFullYear(end.getUTCFullYear() - 1);
        const [startIso, endIso] = config.pcMosaicSearch.datetime?.split('/') ?? [start.toISOString(), end.toISOString()];
        await this._registerPlanetaryComputerMosaicRange(groupId, config, startIso, endIso)
            .catch(error => console.warn('[MapboxAPI] Failed to register Planetary Computer mosaic search:', error));
    },

    /**
     * Re-register the layer's Planetary Computer mosaic search with a new
     * `datetime` range, then swap the TMS source to the new search id's tile
     * URL. See js/planetary-computer-api.js for the mosaic search shape.
     */
    async _registerPlanetaryComputerMosaicRange(groupId, config, startIso, endIso) {
        const search = config.pcMosaicSearch;
        if (!search) return;

        // `viewportBbox: true` scopes the search to what's currently on screen instead
        // of a fixed area — see _setupMosaicViewportListener. Otherwise `pcMosaicSearch.bbox`
        // is normally omitted (see planetary-computer-api.js) since it would just duplicate
        // the layer's own top-level `bbox` — fall back to that, then to the active atlas's
        // own bbox (config/*.atlas.json `bbox`, or derived from `map.bounds`/`geojson` by
        // LayerRegistry._extractBbox).
        // A viewport search is registered against a *padded* bbox — 1x the current
        // viewport size on each side (i.e. a 3x3 area centered on the view) — so
        // subsequent zoom-ins or small pans inside that margin (checked in
        // _setupMosaicViewportListener via _bboxContains) reuse this same search
        // instead of firing another register call.
        let bbox;
        if (search.viewportBbox) {
            const bounds = this._map.getBounds();
            const w = bounds.getWest(), s = bounds.getSouth(), e = bounds.getEast(), n = bounds.getNorth();
            const padX = (e - w), padY = (n - s);
            bbox = [Math.max(w - padX, -180), Math.max(s - padY, -90), Math.min(e + padX, 180), Math.min(n + padY, 90)];
        } else {
            const atlasBbox = window.layerRegistry?.getAtlasMetadata?.(window.layerRegistry.getCurrentAtlas?.())?.bbox;
            bbox = search.bbox || config.bbox || atlasBbox;
        }

        const request = {};
        this._mosaicRequests.set(groupId, request);
        const response = await fetch('https://planetarycomputer.microsoft.com/api/data/v1/mosaic/register', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                collections: search.collections,
                ...(bbox && { bbox: Array.isArray(bbox) ? bbox : String(bbox).split(',').map(Number) }),
                ...(search.query && { query: search.query }),
                ...(search.sortby && { sortby: search.sortby }),
                datetime: `${startIso}/${endIso}`
            })
        });
        if (!response.ok) return;

        const result = await response.json();
        const searchId = result.searchid || result.id;
        if (!searchId || this._mosaicRequests.get(groupId) !== request) return;

        this._mosaicDateRanges.set(groupId, { startIso, endIso });
        if (search.viewportBbox) this._mosaicRegisteredBbox.set(groupId, bbox);

        const newUrl = config.url.replace(/\/mosaic\/[^/]+\/tiles\//, `/mosaic/${searchId}/tiles/`);
        config.url = newUrl;

        this._updateTMSLayerTime(groupId, config, newUrl);
    },

    async _registerStaticPlanetaryComputerMosaic(groupId, config) {
        try {
            const collections = new URL(config.url.replace(/[{}]/g, '')).searchParams.getAll('collection');
            if (!collections.length) return;
            const request = {};
            this._mosaicRequests.set(groupId, request);
            const response = await fetch('https://planetarycomputer.microsoft.com/api/data/v1/mosaic/register', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ collections })
            });
            if (!response.ok) return;
            const result = await response.json();
            const searchId = result.searchid || result.id;
            if (!searchId || this._mosaicRequests.get(groupId) !== request) return;
            const newUrl = config.url.replace(/\/mosaic\/[^/]+\/tiles\//, `/mosaic/${searchId}/tiles/`);
            config.url = newUrl;
            this._updateTMSLayerTime(groupId, config, newUrl);
        } catch (error) {
            console.warn('[MapboxAPI] Failed to register Planetary Computer mosaic search:', error);
        }
    },
};
