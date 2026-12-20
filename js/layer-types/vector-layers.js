import { LayerOrderManager } from '../layer-order-manager.js';

export const vectorLayersMethods = {
    async _addVectorLayers(groupId, config, sourceId, visible) {
        // Get default styles for checking what layer types should be created
        const defaultStyles = this._defaultStyles.vector || {};

        // Split the style object into one or more variants based on "prefix/prop" keys.
        // Each variant becomes its own set of map layers sharing the same source.
        const variants = this._parseStyleVariants(config.style);

        for (const variant of variants) {
            const variantStyle = variant.style;
            const variantSuffix = this._getVariantSuffix(variant.prefix);
            // Only the base variant gets defaults applied; secondary variants
            // are pure overlays driven by the properties the user supplied.
            const isBaseVariant = variant.prefix === '';

            // Check if user has explicitly defined any styles
            const userHasFillStyles = variantStyle['fill-color'] || variantStyle['fill-opacity'] || variantStyle['fill-pattern'];
            const userHasLineStyles = variantStyle['line-color'] || variantStyle['line-width'];
            const userHasTextStyles = variantStyle['text-field'];
            const userHasCircleStyles = variantStyle['circle-radius'] || variantStyle['circle-color'];
            const userHasFillExtrusionStyles =
                variantStyle['fill-extrusion-height'] !== undefined ||
                variantStyle['fill-extrusion-color'] !== undefined ||
                variantStyle['fill-extrusion-opacity'] !== undefined;

            // If user has line styles but no fill, don't apply default fill (circle properties are decorative, not indicative of fill intent)
            const userOnlyHasLineStyles = userHasLineStyles && !userHasFillStyles;

            // Check if fill layer should be created
            // If user only has line styles or fill-extrusion styles, don't create fill layer even if defaults exist
            const hasFillStyles = !userHasFillExtrusionStyles && (userHasFillStyles ||
                (isBaseVariant && !userOnlyHasLineStyles && defaultStyles.fill && (defaultStyles.fill['fill-color'] || defaultStyles.fill['fill-opacity'])));

            // Check if line layer should be created (user styles or defaults)
            const hasLineStyles = userHasLineStyles ||
                (isBaseVariant && defaultStyles.line && (defaultStyles.line['line-color'] || defaultStyles.line['line-width']));

            // Check if text layer should be created (user styles or defaults)
            const hasTextStyles = userHasTextStyles ||
                (isBaseVariant && defaultStyles.text && defaultStyles.text['text-field']);

            // Check if circle layer should be created (only if user explicitly defines circle properties)
            const hasCircleStyles = userHasCircleStyles;

            // Add fill-extrusion layer if extrusion properties are defined
            if (userHasFillExtrusionStyles) {
                const extrusionStyle = this._filterStyleForLayerType(variantStyle, 'fill-extrusion');

                const layerConfig = this._createLayerConfig({
                    id: `vector-layer-${groupId}${variantSuffix}`,
                    groupId: groupId,
                    type: 'fill-extrusion',
                    source: sourceId,
                    'source-layer': config.sourceLayer || 'default',
                    style: extrusionStyle,
                    filter: config.filter,
                    visible,
                    applyDefaults: isBaseVariant
                }, 'fill-extrusion');

                this._addLayerWithSlot(layerConfig, LayerOrderManager.getInsertPosition(this._map, 'vector', 'fill', config, this._orderedGroups));
            }

            // Add fill layer
            if (hasFillStyles) {
                // Filter style to only include fill-related properties
                const fillStyle = this._filterStyleForLayerType(variantStyle, 'fill');

                const layerConfig = this._createLayerConfig({
                    id: `vector-layer-${groupId}${variantSuffix}`,
                    groupId: groupId,
                    type: 'fill',
                    source: sourceId,
                    'source-layer': config.sourceLayer || 'default',
                    style: fillStyle,
                    filter: config.filter,
                    visible,
                    applyDefaults: isBaseVariant
                }, 'fill');

                this._addLayerWithSlot(layerConfig, LayerOrderManager.getInsertPosition(this._map, 'vector', 'fill', config, this._orderedGroups));
            }

            // Add line layer
            if (hasLineStyles) {
                // Filter style to only include line-related properties
                const lineStyle = this._filterStyleForLayerType(variantStyle, 'line');

                // Use feature-state for line-offset so hover/selection effects are instant
                // (base variant only — secondary variants should not impose interaction offsets)
                if (isBaseVariant && !lineStyle['line-offset']) {
                    lineStyle['line-offset'] = ['case',
                        ['boolean', ['feature-state', 'selected'], false], -1,
                        ['boolean', ['feature-state', 'hover'], false], 1,
                        0
                    ];
                }

                const layerConfig = this._createLayerConfig({
                    id: `vector-layer-${groupId}-outline${variantSuffix}`,
                    groupId: groupId,
                    type: 'line',
                    source: sourceId,
                    'source-layer': config.sourceLayer || 'default',
                    style: lineStyle,
                    filter: config.filter,
                    visible,
                    applyDefaults: isBaseVariant
                }, 'line');

                this._addLayerWithSlot(layerConfig, LayerOrderManager.getInsertPosition(this._map, 'vector', 'line', config, this._orderedGroups));
            }

            // Add circle layer if circle properties are defined
            if (hasCircleStyles) {
                // Filter style to only include circle-related properties
                const circleStyle = this._filterStyleForLayerType(variantStyle, 'circle');

                const layerConfig = this._createLayerConfig({
                    id: `vector-layer-${groupId}-circle${variantSuffix}`,
                    groupId: groupId,
                    type: 'circle',
                    source: sourceId,
                    'source-layer': config.sourceLayer || 'default',
                    style: circleStyle,
                    filter: config.filter,
                    visible,
                    applyDefaults: isBaseVariant
                }, 'circle');

                this._addLayerWithSlot(layerConfig, LayerOrderManager.getInsertPosition(this._map, 'vector', 'circle', config, this._orderedGroups));
            }

            // Add text layer
            if (hasTextStyles) {
                // Filter style to only include symbol/text-related properties
                let symbolStyle = this._filterStyleForLayerType(variantStyle, 'symbol');

                // Prepare custom icon images if present
                symbolStyle = await this._prepareSymbolLayerIcons(symbolStyle);

                const layerConfig = this._createLayerConfig({
                    id: `vector-layer-${groupId}-text${variantSuffix}`,
                    groupId: groupId,
                    type: 'symbol',
                    source: sourceId,
                    'source-layer': config.sourceLayer || 'default',
                    style: symbolStyle,
                    filter: config.filter,
                    visible,
                    applyDefaults: isBaseVariant
                }, 'symbol');

                this._addLayerWithSlot(layerConfig, LayerOrderManager.getInsertPosition(this._map, 'vector', 'symbol', config, this._orderedGroups));
            }
        }
    },

    /**
     * Apply the TimeControl's selected "as of" date as a filter on a vector
     * layer's numeric `timeProperty` (epoch ms), hiding features captured/
     * first-seen after that date. Unlike `urlTimeParam`, this filters
     * client-side rather than re-requesting tiles from a time-aware server.
     */
    _updateVectorLayerTime(groupId, config, timeString) {
        const asOfMs = new Date(timeString).getTime();
        if (Number.isNaN(asOfMs)) return;

        const timeFilter = ['<=', ['get', config.timeProperty], asOfMs];
        const combinedFilter = config.filter ? ['all', config.filter, timeFilter] : timeFilter;

        this._getVariantPrefixes(config).forEach(prefix => {
            const suffix = this._getVariantSuffix(prefix);
            const layers = [
                `vector-layer-${groupId}${suffix}`,
                `vector-layer-${groupId}-outline${suffix}`,
                `vector-layer-${groupId}-circle${suffix}`,
                `vector-layer-${groupId}-text${suffix}`
            ];

            layers.forEach(layerId => {
                if (this._map.getLayer(layerId)) {
                    this._map.setFilter(layerId, combinedFilter);
                }
            });
        });
    },

    _updateVectorLayerVisibility(groupId, config, visible) {
        if (visible && config.blink) {
            this._setupBlinking(groupId, config);
        } else {
            this._stopBlinking(groupId, config);
        }

        this._getVariantPrefixes(config).forEach(prefix => {
            const suffix = this._getVariantSuffix(prefix);
            const layers = [
                `vector-layer-${groupId}${suffix}`,
                `vector-layer-${groupId}-outline${suffix}`,
                `vector-layer-${groupId}-circle${suffix}`,
                `vector-layer-${groupId}-text${suffix}`
            ];

            layers.forEach(layerId => {
                if (this._map.getLayer(layerId)) {
                    this._map.setLayoutProperty(layerId, 'visibility', visible ? 'visible' : 'none');
                }
            });
        });

        return true;
    },

    _removeVectorLayer(groupId, config) {
        this._stopBlinking(groupId, config);

        this._vectorLayerIds(groupId, config).forEach(layerId => {
            if (this._map.getLayer(layerId)) {
                this._map.removeLayer(layerId);
            }
        });

        this._releaseVectorSource(groupId, config);

        return true;
    },

    _updateVectorLayerOpacity(groupId, config, opacity) {
        // Apply config.opacity as a multiplier if it exists
        const finalOpacity = (config.opacity !== undefined && config.opacity !== 1)
            ? opacity * config.opacity
            : opacity;

        this._getVariantPrefixes(config).forEach(prefix => {
            const suffix = this._getVariantSuffix(prefix);
            const fillId = `vector-layer-${groupId}${suffix}`;
            const outlineId = `vector-layer-${groupId}-outline${suffix}`;
            const circleId = `vector-layer-${groupId}-circle${suffix}`;
            const textId = `vector-layer-${groupId}-text${suffix}`;

            const fillLayer = this._map.getLayer(fillId);
            if (fillLayer) {
                const fillOpacityProp = fillLayer.type === 'fill-extrusion' ? 'fill-extrusion-opacity' : 'fill-opacity';
                this._setOpacityPaint(fillId, fillOpacityProp, finalOpacity);
            }
            if (this._map.getLayer(outlineId)) {
                this._setOpacityPaint(outlineId, 'line-opacity', finalOpacity);
            }
            if (this._map.getLayer(circleId)) {
                this._setOpacityPaint(circleId, 'circle-opacity', finalOpacity);
                this._setOpacityPaint(circleId, 'circle-stroke-opacity', finalOpacity);
            }
            if (this._map.getLayer(textId)) {
                this._setOpacityPaint(textId, 'text-opacity', finalOpacity);
                this._setOpacityPaint(textId, 'icon-opacity', finalOpacity);
            }
        });
        return true;
    },
};
