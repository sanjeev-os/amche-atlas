import { LayerOrderManager } from '../layer-order-manager.js';

export const imgMethods = {
    // Image layer methods
    async _createImageLayer(groupId, config, visible) {
        if (!this._map.getSource(groupId) && visible) {
            if (!config.url || !config.bounds) {
                console.error(`Image layer ${groupId} missing URL or bounds`);
                return false;
            }

            try {
                const url = config.refresh ?
                    (config.url.includes('?') ? `${config.url}&_t=${Date.now()}` : `${config.url}?_t=${Date.now()}`) :
                    config.url;

                await this._loadImage(url);

                const bounds = config.bounds || config.bbox;
                this._map.addSource(groupId, {
                    type: 'image',
                    url: url,
                    coordinates: [
                        [bounds[0], bounds[3]], // top-left
                        [bounds[2], bounds[3]], // top-right
                        [bounds[2], bounds[1]], // bottom-right
                        [bounds[0], bounds[1]]  // bottom-left
                    ],
                    ...(config.attribution && { attribution: config.attribution })
                });

                const layerConfig = this._createLayerConfig({
                    id: groupId,
                    source: groupId,
                    style: {
                        'raster-opacity': config.style?.['raster-opacity'] || config.opacity || 0.85,
                        'raster-fade-duration': 0
                    },
                    visible
                }, 'raster');

                this._addLayerWithSlot(layerConfig, LayerOrderManager.getInsertPosition(this._map, 'img', null, config, this._orderedGroups));

                if (config.refresh) {
                    this._setupImageRefresh(groupId, config);
                }
            } catch (error) {
                console.error(`Failed to load image for layer ${groupId}:`, error);
                return false;
            }
        } else {
            this._updateImageLayerVisibility(groupId, config, visible);
        }

        return true;
    },

    _loadImage(url) {
        return new Promise((resolve, reject) => {
            const img = new Image();
            img.crossOrigin = "Anonymous";
            img.onload = () => resolve(img);
            img.onerror = reject;
            img.src = url;
        });
    },

    _setupImageRefresh(groupId, config) {
        if (this._refreshTimers.has(groupId)) {
            clearInterval(this._refreshTimers.get(groupId));
        }

        const timer = setInterval(async () => {
            if (!this._map.getSource(groupId)) {
                clearInterval(timer);
                this._refreshTimers.delete(groupId);
                return;
            }

            try {
                const timestamp = Date.now();
                const url = config.url.includes('?') ?
                    `${config.url}&_t=${timestamp}` :
                    `${config.url}?_t=${timestamp}`;

                await this._loadImage(url);

                const source = this._map.getSource(groupId);
                source.updateImage({
                    url: url,
                    coordinates: source.coordinates
                });
            } catch (error) {
                console.error(`Error refreshing image layer ${groupId}:`, error);
            }
        }, config.refresh);

        this._refreshTimers.set(groupId, timer);
    },

    _updateImageLayerVisibility(groupId, config, visible) {
        if (this._map.getLayer(groupId)) {
            this._map.setLayoutProperty(groupId, 'visibility', visible ? 'visible' : 'none');
        }

        if (visible && config.refresh && !this._refreshTimers.has(groupId)) {
            this._setupImageRefresh(groupId, config);
        } else if (!visible && this._refreshTimers.has(groupId)) {
            clearInterval(this._refreshTimers.get(groupId));
            this._refreshTimers.delete(groupId);
        }

        return true;
    },

    _removeImageLayer(groupId, config) {
        if (this._map.getLayer(groupId)) {
            this._map.removeLayer(groupId);
        }
        if (this._map.getSource(groupId)) {
            this._map.removeSource(groupId);
        }
        return true;
    },

    _updateImageLayerOpacity(groupId, config, opacity) {
        // Apply config.opacity as a multiplier if it exists
        const finalOpacity = (config.opacity !== undefined && config.opacity !== 1)
            ? opacity * config.opacity
            : opacity;

        if (this._map.getLayer(groupId)) {
            this._setOpacityPaint(groupId, 'raster-opacity', finalOpacity);
        }
        return true;
    },

    /**
     * Update Image layer with new time-based URL
     */
    _updateImageLayerTime(groupId, config, newUrl) {
        const source = this._map.getSource(groupId);

        if (source && source.updateImage) {
            // For image layers, update the image source
            const bounds = config.bounds || config.bbox;

            source.updateImage({
                url: newUrl,
                coordinates: [
                    [bounds[0], bounds[3]], // top-left
                    [bounds[2], bounds[3]], // top-right
                    [bounds[2], bounds[1]], // bottom-right
                    [bounds[0], bounds[1]]  // bottom-left
                ]
            });

        }
    },
};
