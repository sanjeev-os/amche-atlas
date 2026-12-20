export const iconsMethods = {
    /**
     * Ensure an icon is loaded into the map
     * @param {string|Array} iconImage - Path or URL to the icon image, or a Mapbox expression
     */
    async _ensureIconLoaded(iconImage) {
        if (!iconImage) return;

        const icons = this._extractIconsFromExpression(iconImage);
        for (const iconPath of icons) {
            if (!this._map.hasImage(iconPath)) {
                try {
                    const image = await this._loadImage(iconPath);
                    if (!this._map.hasImage(iconPath)) {
                        this._map.addImage(iconPath, image);
                    }
                } catch (error) {
                    console.error(`Failed to load icon: ${iconPath}`, error);
                }
            }
        }
    },

    /**
     * Extract all unique icon paths from a Mapbox expression or string
     * @param {string|Array} expression - The icon-image value
     * @returns {Set<string>} - Set of unique icon paths
     * @private
     */
    _extractIconsFromExpression(expression) {
        const icons = new Set();

        const traverse = (expr) => {
            if (typeof expr === 'string') {
                // Only treat as icon path if it looks like a path/URL
                if (expr.includes('/') || expr.includes('.') || expr.startsWith('http')) {
                    icons.add(expr);
                }
            } else if (Array.isArray(expr)) {
                // Skip the first element which is the operator (match, get, case, etc.)
                // Start from index 1 and traverse nested arrays or strings
                for (let i = 1; i < expr.length; i++) {
                    traverse(expr[i]);
                }
            }
        };

        traverse(expression);
        return icons;
    },

    async _loadAndRegisterIconImage(iconUrl) {
        if (!iconUrl || typeof iconUrl !== 'string') return iconUrl;

        if (!iconUrl.includes('/') && !iconUrl.includes('.')) {
            return iconUrl;
        }

        const imageName = iconUrl.split('/').pop().replace(/\.[^/.]+$/, '');

        if (this._map.hasImage(imageName)) {
            return imageName;
        }

        try {
            const img = await this._loadImage(iconUrl);
            this._map.addImage(imageName, img);
            return imageName;
        } catch (error) {
            return iconUrl;
        }
    },

    async _prepareSymbolLayerIcons(style) {
        if (!style || typeof style !== 'object') return style;

        const modifiedStyle = { ...style };

        if (modifiedStyle['icon-image']) {
            const iconImage = modifiedStyle['icon-image'];

            // Handle both simple strings and Mapbox expressions
            if (typeof iconImage === 'string') {
                modifiedStyle['icon-image'] = await this._loadAndRegisterIconImage(iconImage);
            } else if (Array.isArray(iconImage)) {
                // Handle expressions - load all icon paths within the expression
                await this._loadIconsFromExpression(iconImage);
                // Keep the expression as-is, just ensure all referenced icons are loaded
            }
        }

        return modifiedStyle;
    },

    async _loadIconsFromExpression(expression) {
        const traverse = async (expr) => {
            if (Array.isArray(expr)) {
                for (let i = 1; i < expr.length; i++) {
                    if (typeof expr[i] === 'string') {
                        const looksLikeIcon = expr[i].includes('.png') || expr[i].includes('.jpg') ||
                            expr[i].includes('.svg') || expr[i].includes('.jpeg') ||
                            expr[i].includes('.gif') || expr[i].startsWith('http://') ||
                            expr[i].startsWith('https://') || expr[i].startsWith('assets/') ||
                            expr[i].startsWith('data/') || expr[i].startsWith('images/');

                        if (looksLikeIcon) {
                            expr[i] = await this._loadAndRegisterIconImage(expr[i]);
                        }
                    } else if (Array.isArray(expr[i])) {
                        await traverse(expr[i]);
                    }
                }
            }
        };

        await traverse(expression);
    },
};
