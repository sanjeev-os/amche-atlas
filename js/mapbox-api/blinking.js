export const blinkingMethods = {
    /**
     * Set up blinking for a layer
     * @param {string} groupId - Layer group identifier
     * @param {Object} config - Layer configuration
     * @private
     */
    _setupBlinking(groupId, config) {
        if (this._blinkTimers.has(groupId)) {
            return;
        }

        const blinkConfig = config.blink;
        if (!blinkConfig || !blinkConfig.condition) {
            return;
        }

        const interval = blinkConfig.interval || 500;
        let isVisible = true;

        const timer = setInterval(() => {
            isVisible = !isVisible;
            const opacity = isVisible ? 1 : 0;

            const layerIds = this.getLayerGroupIds(groupId, config);
            layerIds.forEach(layerId => {
                const layer = this._map.getLayer(layerId);
                if (layer) {
                    const type = layer.type;
                    let opacityProp;

                    switch (type) {
                        case 'fill': opacityProp = 'fill-opacity'; break;
                        case 'line': opacityProp = 'line-opacity'; break;
                        case 'symbol': opacityProp = 'icon-opacity'; break;
                        case 'circle': opacityProp = 'circle-opacity'; break;
                        default: return;
                    }

                    // Get base opacity from config or default to 1
                    const styleType = type === 'symbol' ? 'symbol' : type;
                    const baseOpacity = (config.style && config.style[opacityProp]) !== undefined
                        ? config.style[opacityProp]
                        : 1;

                    const expression = [
                        'case',
                        blinkConfig.condition,
                        opacity === 1 ? baseOpacity : 0,
                        baseOpacity // Default opacity for non-matching features
                    ];

                    try {
                        this._map.setPaintProperty(layerId, opacityProp, expression);

                        // If symbol layer, also handle text-opacity
                        if (type === 'symbol') {
                            const textBaseOpacity = (config.style && config.style['text-opacity']) !== undefined
                                ? config.style['text-opacity']
                                : 1;

                            const textExpression = [
                                'case',
                                blinkConfig.condition,
                                opacity === 1 ? textBaseOpacity : 0,
                                textBaseOpacity
                            ];
                            this._map.setPaintProperty(layerId, 'text-opacity', textExpression);
                        }
                    } catch (e) {
                        // Ignore errors if property is not supported by the layer type
                    }
                }
            });
        }, interval);

        this._blinkTimers.set(groupId, timer);
    },

    /**
     * Stop blinking for a layer
     * @param {string} groupId - Layer group identifier
     * @private
     */
    _stopBlinking(groupId, config = null) {
        if (this._blinkTimers.has(groupId)) {
            clearInterval(this._blinkTimers.get(groupId));
            this._blinkTimers.delete(groupId);

            // Reset opacity for all layers in this group if config is provided
            if (config) {
                const layerIds = this.getLayerGroupIds(groupId, config);
                layerIds.forEach(layerId => {
                    const layer = this._map.getLayer(layerId);
                    if (layer) {
                        const type = layer.type;
                        let opacityProp;

                        switch (type) {
                            case 'fill': opacityProp = 'fill-opacity'; break;
                            case 'line': opacityProp = 'line-opacity'; break;
                            case 'symbol': opacityProp = 'icon-opacity'; break;
                            case 'circle': opacityProp = 'circle-opacity'; break;
                            default: return;
                        }

                        try {
                            // Reset to config style or default (1)
                            const baseOpacity = (config.style && config.style[opacityProp]) !== undefined
                                ? config.style[opacityProp]
                                : 1;
                            this._map.setPaintProperty(layerId, opacityProp, baseOpacity);

                            if (type === 'symbol') {
                                const textBaseOpacity = (config.style && config.style['text-opacity']) !== undefined
                                    ? config.style['text-opacity']
                                    : 1;
                                this._map.setPaintProperty(layerId, 'text-opacity', textBaseOpacity);
                            }
                        } catch (e) { }
                    }
                });
            }
        }
    },
};
