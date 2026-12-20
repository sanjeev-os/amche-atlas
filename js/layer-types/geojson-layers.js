import { LayerOrderManager } from '../layer-order-manager.js';

export const geojsonLayersMethods = {
    async _addGeoJSONLayers(groupId, config, sourceId, visible, suffix = '') {
        if (visible && config.blink) {
            this._setupBlinking(groupId, config);
        }

        const segregateSuffix = suffix ? `-${suffix}` : '';
        // Get default styles for checking what layer types should be created
        const defaultStyles = this._defaultStyles.vector || {};

        // Common filter for non-clustered points if clustering is enabled
        const unclusteredFilter = config.clustered ? ['!', ['has', 'point_count']] : null;

        // Split the style into variants based on "prefix/prop" keys so each prefix
        // becomes its own map layer set sharing this source.
        const variants = this._parseStyleVariants(config.style);

        for (const variant of variants) {
            const variantStyle = variant.style;
            const variantSuffix = this._getVariantSuffix(variant.prefix);
            const idSuffix = `${segregateSuffix}${variantSuffix}`;
            const isBaseVariant = variant.prefix === '';

            // A "filter" key in the style scopes that variant's layers to a
            // subset of the source, e.g. "waypoints/filter" restricting circles
            // to Point features. Without it a circle layer draws at every
            // vertex of a line too, and a symbol layer labels each of them -
            // which is what mixing geometry types in one FeatureCollection
            // (see search/route-geojson.js) would otherwise do.
            const variantFilter = variantStyle.filter;
            delete variantStyle.filter;
            const layerFilter = this._composeFilters(config.filter, unclusteredFilter, variantFilter);

            // Check if user has explicitly defined any styles
            const userHasFillStyles = variantStyle['fill-color'] || variantStyle['fill-opacity'] || variantStyle['fill-pattern'];
            const userHasLineStyles = variantStyle['line-color'] || variantStyle['line-width'];
            const userHasTextStyles = variantStyle['text-field'];
            const userHasCircleStyles = variantStyle['circle-radius'] || variantStyle['circle-color'];
            const userHasIconStyles = variantStyle['icon-image'];
            const userHasFillExtrusionStyles =
                variantStyle['fill-extrusion-height'] !== undefined ||
                variantStyle['fill-extrusion-color'] !== undefined ||
                variantStyle['fill-extrusion-opacity'] !== undefined;

            // If user has line styles but no fill, don't apply default fill (circle/icon properties are decorative, not indicative of fill intent)
            const userOnlyHasLineStyles = userHasLineStyles && !userHasFillStyles;

            // Check if fill layer should be created (user styles or defaults — defaults only for base variant)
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

                const extrusionLayerConfig = this._createLayerConfig({
                    id: `${sourceId}-fill${idSuffix}`,
                    groupId: groupId,
                    type: 'fill-extrusion',
                    source: sourceId,
                    style: extrusionStyle,
                    visible,
                    applyDefaults: isBaseVariant,
                    ...(layerFilter && { filter: layerFilter })
                }, 'fill-extrusion');

                this._addLayerWithSlot(extrusionLayerConfig, LayerOrderManager.getInsertPosition(this._map, 'vector', 'fill', config, this._orderedGroups));
            }

            // Add fill layer
            if (hasFillStyles) {
                // Filter style to only include fill-related properties
                const fillStyle = this._filterStyleForLayerType(variantStyle, 'fill');

                const fillLayerConfig = this._createLayerConfig({
                    id: `${sourceId}-fill${idSuffix}`,
                    groupId: groupId,
                    type: 'fill',
                    source: sourceId,
                    style: fillStyle,
                    visible,
                    applyDefaults: isBaseVariant,
                    ...(layerFilter && { filter: layerFilter })
                }, 'fill');

                this._addLayerWithSlot(fillLayerConfig, LayerOrderManager.getInsertPosition(this._map, 'vector', 'fill', config, this._orderedGroups));
            }

            // Add line layer
            if (hasLineStyles) {
                // Filter style to only include line-related properties
                const lineStyle = this._filterStyleForLayerType(variantStyle, 'line');

                const lineLayerConfig = this._createLayerConfig({
                    id: `${sourceId}-line${idSuffix}`,
                    groupId: groupId,
                    type: 'line',
                    source: sourceId,
                    style: lineStyle,
                    visible,
                    applyDefaults: isBaseVariant,
                    ...(layerFilter && { filter: layerFilter })
                }, 'line');

                this._addLayerWithSlot(lineLayerConfig, LayerOrderManager.getInsertPosition(this._map, 'vector', 'line', config, this._orderedGroups));
            }

            // Add circle layer if circle properties are defined
            if (hasCircleStyles) {
                // Filter style to only include circle-related properties
                const circleStyle = this._filterStyleForLayerType(variantStyle, 'circle');

                const circleLayerConfig = this._createLayerConfig({
                    id: `${sourceId}-circle${idSuffix}`,
                    groupId: groupId,
                    type: 'circle',
                    source: sourceId,
                    style: circleStyle,
                    visible,
                    applyDefaults: isBaseVariant,
                    ...(layerFilter && { filter: layerFilter })
                }, 'circle');

                this._addLayerWithSlot(circleLayerConfig, LayerOrderManager.getInsertPosition(this._map, 'vector', 'circle', config, this._orderedGroups));
            }

            // Add text or icon layer if symbol properties are defined
            if (hasTextStyles || userHasIconStyles) {
                // Filter style to only include symbol/text-related properties
                let symbolStyle = this._filterStyleForLayerType(variantStyle, 'symbol');

                // Prepare custom icon images if present (handles both simple strings and expressions)
                symbolStyle = await this._prepareSymbolLayerIcons(symbolStyle);

                const symbolLayerConfig = this._createLayerConfig({
                    id: `${sourceId}-symbol${idSuffix}`,
                    groupId: groupId,
                    type: 'symbol',
                    source: sourceId,
                    style: symbolStyle,
                    visible,
                    applyDefaults: isBaseVariant,
                    ...(layerFilter && { filter: layerFilter })
                }, 'symbol');

                this._addLayerWithSlot(symbolLayerConfig, LayerOrderManager.getInsertPosition(this._map, 'vector', 'symbol', config, this._orderedGroups));
            }
        }

        // Restore idSuffix used below (for cluster layers) to the segregate suffix only —
        // cluster layers are not per-variant.
        const idSuffix = segregateSuffix;

        // Add cluster layers if enabled
        if (config.clustered) {
            // Cluster circles
            const clusterLayerConfig = this._createLayerConfig({
                id: `${sourceId}-clusters${idSuffix}`,
                groupId: groupId,
                type: 'circle',
                source: sourceId,
                filter: ['has', 'point_count'],
                style: {
                    'circle-color': config.clusterColor || [
                        'step',
                        ['get', 'point_count'],
                        '#51bbd6',
                        100,
                        '#f1f075',
                        750,
                        '#f28cb1'
                    ],
                    'circle-radius': [
                        'step',
                        ['get', 'point_count'],
                        20,
                        100,
                        30,
                        750,
                        40
                    ]
                },
                visible
            }, 'circle');

            this._addLayerWithSlot(clusterLayerConfig, LayerOrderManager.getInsertPosition(this._map, 'vector', 'circle', config, this._orderedGroups));

            // Cluster counts
            const clusterCountLayerConfig = this._createLayerConfig({
                id: `${sourceId}-cluster-count${idSuffix}`,
                groupId: groupId,
                type: 'symbol',
                source: sourceId,
                filter: ['has', 'point_count'],
                style: {
                    'text-field': '{point_count_abbreviated}',
                    'text-font': ['DIN Offc Pro Medium', 'Arial Unicode MS Bold'],
                    'text-size': 12
                },
                visible
            }, 'symbol');

            this._addLayerWithSlot(clusterCountLayerConfig, LayerOrderManager.getInsertPosition(this._map, 'vector', 'symbol', config, this._orderedGroups));
        }
    },
};
