import { GeoUtils } from '../map-utils.js';
import { OverpassLoader } from '../overpass-loader.js';
import { OSMApi } from '../osm-url-api.js';
import { MapContextMessagesControl, LOADING_ICON_HTML } from '../map-context-messages-control.js';
import { OVERPASS_CACHE_LIMIT } from '../mapbox-api/providers.js';

export const overpassMethods = {
    // Overpass layer methods — delegate rendering to the GeoJSON pipeline,
    // own only the OverpassLoader lifecycle.
    async _createOverpassLayer(groupId, config, visible) {
        const sourceId = `geojson-${groupId}`;

        // `feature.id` is the canonical "type/id" OSM ref (see OverpassLoader),
        // so it's always a reliable feature identifier — default inspect.id to
        // it, same as OSMApi.createConfig does for the "osm()" dynamic layer.
        config.inspect = { id: 'id', ...config.inspect };

        if (!this._map.getSource(sourceId) && visible) {
            this._map.addSource(sourceId, {
                type: 'geojson',
                data: { type: 'FeatureCollection', features: [] },
                // Same promoteId rule the geojson/csv sources use, so
                // setFeatureState targets features by their inspect id rather
                // than relying on osmtogeojson happening to mirror the OSM ref
                // into both `feature.id` and `properties.id`.
                ...(config.inspect?.id ? { promoteId: config.inspect.id } : {}),
                ...(config.attribution ? { attribution: config.attribution } : {})
            });
            // Paint layers (fill/line/circle) are created lazily on the first
            // batch of data — see _startOverpassLoader's onData handler —
            // since which of them are relevant depends on the geometry types
            // actually returned by the query, unknown before the first fetch.
        }

        this._startOverpassLoader(groupId, config, visible);
        return true;
    },

    _updateOverpassLayerVisibility(groupId, config, visible) {
        const sourceId = `geojson-${groupId}`;

        if (visible && !this._map.getSource(sourceId)) {
            return this._createOverpassLayer(groupId, config, visible);
        }

        this._updateGeoJSONLayerVisibility(groupId, config, visible);
        this._startOverpassLoader(groupId, config, visible);
        return true;
    },

    _removeOverpassLayer(groupId, config) {
        const loader = this._overpassLoaders.get(groupId);
        if (loader) {
            // Keep the fetched features around rather than dropping them with
            // the loader: the creator tears this layer down and rebuilds it on
            // every style tweak, and re-querying Overpass for data we already
            // have is both slow and rude to a free API.
            this._overpassCaches.delete(groupId);
            this._overpassCaches.set(groupId, loader.getCache());
            if (this._overpassCaches.size > OVERPASS_CACHE_LIMIT) {
                this._overpassCaches.delete(this._overpassCaches.keys().next().value);
            }
            loader.destroy();
            this._overpassLoaders.delete(groupId);
        }
        this._overpassPaintSignatures.delete(groupId);
        this._overpassConfigs.delete(groupId);
        MapContextMessagesControl.close(this._overpassZoomGateMessageId(groupId));
        return this._removeGeoJSONLayer(groupId, config);
    },

    _startOverpassLoader(groupId, config, visible) {
        let loader = this._overpassLoaders.get(groupId);
        this._overpassConfigs.set(groupId, config);

        if (!visible) {
            if (loader) loader.stop();
            return;
        }

        if (!loader) {
            const sourceId = `geojson-${groupId}`;
            loader = new OverpassLoader({
                map: this._map,
                groupId,
                config,
                onData: (geojson, style) => {
                    const source = this._map.getSource(sourceId);
                    if (!source) return;
                    source.setData(geojson);

                    // Which paint layers a query needs - and the style they get
                    // built with - depends on the geometry it actually returned:
                    // OSMApi.mergeStyleForGeometryTypes drops every fill-* key
                    // when no polygon is present, every circle-* key when no
                    // point is. So an empty batch is not something to build
                    // from at all, and a batch whose geometry mix differs from
                    // the one already on the map has to rebuild - otherwise the
                    // first batch latches the layer into a style missing the
                    // config's own colours (polygons stuck on the bare
                    // _defaults.json white) for the rest of the session.
                    if (!geojson.features?.length) return;

                    const signature = this._overpassGeometrySignature(geojson);
                    if (this._overpassPaintSignatures.get(groupId) === signature) return;
                    if (this._overpassPaintSignatures.has(groupId)) {
                        this._removeLayersForSource(sourceId);
                    }
                    this._overpassPaintSignatures.set(groupId, signature);
                    this._addGeoJSONLayers(groupId, { ...config, style }, sourceId, visible);
                },
                onZoomGate: (belowMinZoom) => this._handleOverpassZoomGate(groupId, config, belowMinZoom)
            });
            this._overpassLoaders.set(groupId, loader);
            loader.restore(this._overpassCaches.get(groupId));
        }
        loader.start();
    },

    // Which of point/line/polygon a batch contains, as a comparable key -
    // the only thing that decides which paint layers an overpass layer needs.
    _overpassGeometrySignature(geojson) {
        const { hasPoint, hasLine, hasPolygon } = OSMApi.detectGeometryTypes(geojson);
        return `${hasPoint ? 'P' : '-'}${hasLine ? 'L' : '-'}${hasPolygon ? 'A' : '-'}`;
    },

    // Drops every style layer drawing from a source, leaving the source itself
    // in place - used to rebuild an overpass layer's paint without touching its
    // loaded data.
    _removeLayersForSource(sourceId) {
        const style = this._map.getStyle();
        (style?.layers || [])
            .filter(layer => layer.source === sourceId)
            .forEach(layer => {
                if (this._map.getLayer(layer.id)) this._map.removeLayer(layer.id);
            });
    },

    _overpassZoomGateMessageId(groupId) {
        return `overpass-zoom-gate-${groupId}`;
    },

    // Shared markup for the zoom-gate message so the idle "Refresh Data" /
    // "Zoom In" links and the in-flight spinner (refreshOverpassLayer) stay in
    // sync.
    _overpassZoomGateMessageHtml(groupId, config, { loading = false } = {}) {
        const title = GeoUtils.escapeXml(config.title || groupId);
        if (loading) {
            return `${title} &middot; Loading ${LOADING_ICON_HTML}`;
        }
        const jsEscapedGroupId = groupId.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
        const api = 'window.layerControl?._mapboxAPI';
        const refresh = `<button type="button" class="map-context-message__action" onclick="${api}?.refreshOverpassLayer('${jsEscapedGroupId}')">Refresh Data</button>`;
        const zoomIn = `<button type="button" class="map-context-message__action" onclick="${api}?.zoomToOverpassMinZoom('${jsEscapedGroupId}')">Zoom In</button>`;
        return `${title}: ${refresh} or ${zoomIn} to auto refresh`;
    },

    zoomToOverpassMinZoom(groupId) {
        const config = this._overpassConfigs.get(groupId) || {};
        const current = this._map.getZoom();
        const target = config.minzoom != null ? Math.max(config.minzoom, current) : current + 2;
        this._map.easeTo({ zoom: target });
    },

    // Below the layer's minzoom, OverpassLoader stops auto-refreshing (to
    // avoid huge queries) - surface that as a dismissible message with a
    // manual refresh link rather than silently doing nothing.
    _handleOverpassZoomGate(groupId, config, belowMinZoom) {
        const messageId = this._overpassZoomGateMessageId(groupId);
        if (!belowMinZoom) {
            MapContextMessagesControl.close(messageId);
            return;
        }
        MapContextMessagesControl.show(
            this._overpassZoomGateMessageHtml(groupId, config),
            { id: messageId, duration: 0 }
        );
    },

    // Makes an Overpass layer load the current viewport, bypassing the minzoom
    // gate - used by the zoom-gate message's "Refresh Data" link, and by the
    // creator's live preview. `ignoreCache: false` skips the call entirely when
    // the viewport is already covered, so a style tweak reuses what's loaded.
    // Swaps the link for a spinner while in flight, then closes the message
    // once a response (success or error) comes back.
    refreshOverpassLayer(groupId, { ignoreCache = true } = {}) {
        const loader = this._overpassLoaders.get(groupId);
        if (!loader) return;
        if (!ignoreCache && !loader.needsFetch()) return;

        const config = this._overpassConfigs.get(groupId) || {};
        const messageId = this._overpassZoomGateMessageId(groupId);
        MapContextMessagesControl.show(
            this._overpassZoomGateMessageHtml(groupId, config, { loading: true }),
            { id: messageId, duration: 0 }
        );

        loader.refreshNow({ ignoreCache }).then(() => {
            MapContextMessagesControl.close(messageId);
        });
    },
};
