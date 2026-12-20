import { registerPMTilesProvider, pmtilesSourceUrl } from '../mapbox-api/providers.js';

export const vectorMethods = {
    // Vector layer methods
    async _createVectorLayer(groupId, config, visible) {
        if (visible && config.blink) {
            this._setupBlinking(groupId, config);
        }

        if (/\.pmtiles(\?|$)/.test(config.url)) await registerPMTilesProvider();

        const sourceId = this._acquireVectorSource(groupId, config);

        // The source may be shared with other groups, so "already built?" has to
        // ask about this group's own style layers rather than about the source.
        const alreadyBuilt = this._vectorLayerIds(groupId, config).some(id => this._map.getLayer(id));

        if (alreadyBuilt) {
            this._updateVectorLayerVisibility(groupId, config, visible);
        } else {
            await this._addVectorLayers(groupId, config, sourceId, visible);
        }

        return true;
    },

    /**
     * Every style layer id `_addVectorLayers` can mint for a group, across all
     * of its style variants. The canonical list - the four call sites that used
     * to spell it out inline all read it from here.
     */
    _vectorLayerIds(groupId, config) {
        const ids = [];
        this._getVariantPrefixes(config).forEach(prefix => {
            const suffix = this._getVariantSuffix(prefix);
            ids.push(
                `vector-layer-${groupId}${suffix}`,
                `vector-layer-${groupId}-outline${suffix}`,
                `vector-layer-${groupId}-circle${suffix}`,
                `vector-layer-${groupId}-text${suffix}`
            );
        });
        return ids;
    },

    /**
     * Identifies a vector source by what it actually fetches, so two layers that
     * would produce byte-identical tile requests can share one. An OSM atlas
     * routinely has a dozen layers (roads, paths, water, landuse, places, ...)
     * reading different `source-layer`s out of a single tileset; a source each
     * means the same tile is requested, decoded and held in memory a dozen times
     * over.
     *
     * The zoom range is part of the identity, not just the URL: it changes which
     * tiles get requested and how they overzoom.
     */
    _vectorSourceKey(config) {
        return `${config.url}|${config.minzoom || 0}|${config.maxzoom || 22}|${config.proxyUrl || ''}|${config.proxyReferer || ''}`;
    },

    /**
     * The `promoteId` a shared source should carry: the union of every
     * configured layer's `{sourceLayer: inspect.id}` entry for that source.
     *
     * It has to be settled when the source is created - `promoteId` can't be
     * changed afterwards - which is why this reads ahead over all of
     * `_orderedGroups` instead of accumulating as layers are switched on.
     *
     * Two layers claiming the same `source-layer` with different id properties
     * can't be reconciled; the conflicting `source-layer` is left out here and
     * `_acquireVectorSource` gives those layers their own source instead.
     */
    _collectSharedPromoteIds(key) {
        const promoteId = {};
        const conflicting = new Set();

        for (const group of this._orderedGroups || []) {
            if (!group || group.type !== 'vector' || !group.url) continue;
            if (this._vectorSourceKey(group) !== key) continue;

            const sourceLayer = group.sourceLayer;
            const idProperty = group.inspect?.id;
            if (!sourceLayer || !idProperty) continue;

            if (promoteId[sourceLayer] !== undefined && promoteId[sourceLayer] !== idProperty) {
                conflicting.add(sourceLayer);
                continue;
            }
            promoteId[sourceLayer] = idProperty;
        }

        conflicting.forEach(sourceLayer => delete promoteId[sourceLayer]);
        return { promoteId, conflicting };
    },

    _buildVectorSourceConfig(config, promoteId) {
        const sourceConfig = {
            type: 'vector',
            minzoom: config.minzoom || 0,
            maxzoom: config.maxzoom || 22
        };

        if (config.url.startsWith('mapbox://')) {
            sourceConfig.url = config.url;
        } else if (/\.pmtiles(\?|$)/.test(config.url)) {
            Object.assign(sourceConfig, pmtilesSourceUrl(config));
            delete sourceConfig.minzoom;
            delete sourceConfig.maxzoom;
            if (config.minzoom !== undefined) sourceConfig.minzoom = config.minzoom;
            if (config.maxzoom !== undefined) sourceConfig.maxzoom = config.maxzoom;
        } else if (config.proxyUrl) {
            const encodedTileUrl = encodeURIComponent(config.url)
                .replace(/%7Bz%7D/g, '{z}')
                .replace(/%7Bx%7D/g, '{x}')
                .replace(/%7By%7D/g, '{y}');
            let tileUrl = `${config.proxyUrl}?url=${encodedTileUrl}`;
            if (config.proxyReferer) {
                tileUrl += `&referer=${encodeURIComponent(config.proxyReferer)}`;
            }
            sourceConfig.tiles = [tileUrl];
        } else {
            sourceConfig.tiles = [config.url];
        }

        if (promoteId && Object.keys(promoteId).length > 0) {
            sourceConfig.promoteId = promoteId;
        }

        // Attribution is normally rendered from each layer's own config by
        // MapAttributionControl; this is only the fallback for an unmanaged
        // source, so the first consumer's is enough.
        if (config.attribution) {
            sourceConfig.attribution = config.attribution;
        }

        return sourceConfig;
    },

    /**
     * The map source a layer group renders from, for callers that can't derive
     * it from the group id any more - a group sharing a source renders from one
     * named after whichever group created it. See
     * MapFeatureStateManager._sourceIdFor.
     * @returns {string|undefined}
     */
    getSourceIdForGroup(groupId) {
        return this._vectorSourceByGroup.get(groupId);
    },

    /**
     * The source id this group should render from, creating the source if it
     * doesn't exist yet and joining an existing one when the tiles match.
     *
     * Recorded against the group id rather than on `config`: createLayerGroup
     * hands every loader a fresh copy of the config (ConfigManager
     * .applyDefaultMetadata), so anything written onto it here is invisible to
     * the removal path and to the state manager.
     */
    _acquireVectorSource(groupId, config) {
        const key = this._vectorSourceKey(config);
        let entry = this._sharedVectorSources.get(key);

        // A setStyle() wipes every source out from under this bookkeeping.
        if (entry && !this._map.getSource(entry.sourceId)) {
            this._sharedVectorSources.delete(key);
            entry = null;
        }

        if (entry) {
            const idProperty = config.inspect?.id;
            const shareable = !idProperty ||
                entry.promoteId[config.sourceLayer] === idProperty;

            if (shareable) {
                entry.consumers.add(groupId);
                this._vectorSourceByGroup.set(groupId, entry.sourceId);
                return entry.sourceId;
            }

            // Can't share: this layer needs a promoteId the shared source
            // doesn't carry, and promoteId is fixed at creation. Fall through
            // to a private source so feature identity stays correct.
            const privateId = `vector-${groupId}`;
            if (!this._map.getSource(privateId)) {
                this._map.addSource(privateId, this._buildVectorSourceConfig(
                    config,
                    { [config.sourceLayer]: idProperty }
                ));
            }
            this._vectorSourceByGroup.set(groupId, privateId);
            return privateId;
        }

        // First consumer names the source, so ids stay readable in the
        // inspector rather than becoming hashes.
        const sourceId = `vector-${groupId}`;
        const { promoteId } = this._collectSharedPromoteIds(key);

        if (!this._map.getSource(sourceId)) {
            this._map.addSource(sourceId, this._buildVectorSourceConfig(config, promoteId));
        }

        this._sharedVectorSources.set(key, { sourceId, consumers: new Set([groupId]), promoteId });
        this._vectorSourceByGroup.set(groupId, sourceId);
        return sourceId;
    },

    /**
     * Drop this group's claim on its vector source, removing the source only
     * once no other layer is still rendering from it.
     */
    _releaseVectorSource(groupId, config) {
        const key = this._vectorSourceKey(config);
        const entry = this._sharedVectorSources.get(key);
        const sourceId = this._vectorSourceByGroup.get(groupId) || `vector-${groupId}`;
        this._vectorSourceByGroup.delete(groupId);

        if (entry && entry.sourceId === sourceId) {
            entry.consumers.delete(groupId);
            if (entry.consumers.size > 0) return;
            this._sharedVectorSources.delete(key);
        }

        if (this._map.getSource(sourceId)) {
            this._map.removeSource(sourceId);
        }
    },
};
