export const timeMethods = {
    /**
     * Set up time change event listener
     */
    _setupTimeChangeListener() {
        // Listen for time change events from TimeControl
        const timeChangeHandler = (event) => {
            this._updateTimeBasedLayers(event.detail);
        };

        // Listen on both map container and window for maximum compatibility
        this._map.getContainer().addEventListener('timechange', timeChangeHandler);
        window.addEventListener('timechange', timeChangeHandler);

        // Store handler for cleanup
        this._timeChangeHandler = timeChangeHandler;
    },

    /**
     * Update all time-based layers with the new time selection
     * @param {Object} detail - `timechange` event detail (selectedDate, isoString,
     *   urlFormat, and for range-capable layers startIso/endIso)
     */
    _updateTimeBasedLayers(detail) {

        this._timeBasedLayers.forEach((layerInfo, groupId) => {
            const { config, visible } = layerInfo;

            if (!visible) {
                return;
            }

            try {
                this._updateLayerTime(groupId, config, detail);
            } catch (error) {
            }
        });
    },

    /**
     * Update a specific layer's time parameter
     * @param {string} groupId - Layer group identifier
     * @param {Object} config - Layer configuration
     * @param {Object} detail - `timechange` event detail
     */
    _updateLayerTime(groupId, config, detail) {
        const { urlFormat, startIso, endIso } = detail;

        if (config.timeProperty) {
            this._updateVectorLayerTime(groupId, config, urlFormat);
        }

        if (config.pcMosaicSearch) {
            this._updatePlanetaryComputerMosaicRange(groupId, config, startIso, endIso);
        }

        if (!config.urlTimeParam) {
            return;
        }

        // Generate new URL with time parameter
        const newUrl = this._generateTimeBasedUrl(config.url, config.urlTimeParam, urlFormat);

        // Update the source based on layer type
        switch (config.type) {
            case 'wmts':
                this._updateWMTSLayerTime(groupId, config, newUrl);
                break;
            case 'tms':
                this._updateTMSLayerTime(groupId, config, newUrl);
                break;
            case 'wms':
                this._updateWMSLayerTime(groupId, config, newUrl);
                break;
            case 'img':
                this._updateImageLayerTime(groupId, config, newUrl);
                break;
        }
    },

    /**
     * Generate a new URL with time parameter
     * @param {string} baseUrl - Original URL
     * @param {string} timeParam - Time parameter template (e.g., "TIME={time}")
     * @param {string} timeString - Time value to insert
     * @returns {string} Updated URL
     */
    _generateTimeBasedUrl(baseUrl, timeParam, timeString) {
        // Convert ISO string to YYYY-MM-DD format for GIBS layers
        let formattedTimeString = timeString;
        if (baseUrl.includes('gibs.earthdata.nasa.gov') || baseUrl.includes('earthdata.nasa.gov')) {
            // GIBS layers expect YYYY-MM-DD format
            const date = new Date(timeString);
            const year = date.getFullYear();
            const month = String(date.getMonth() + 1).padStart(2, '0');
            const day = String(date.getDate()).padStart(2, '0');
            formattedTimeString = `${year}-${month}-${day}`;
        }

        // Replace the time placeholder in the timeParam with the formatted time
        const timeValue = timeParam.replace('{time}', formattedTimeString);

        // If the base URL already has the time parameter, replace it
        if (baseUrl.includes(timeParam.split('=')[0] + '=')) {
            // Find and replace existing time parameter
            const timeParamKey = timeParam.split('=')[0];
            const urlParts = baseUrl.split('&');
            const updatedParts = urlParts.map(part => {
                if (part.includes(timeParamKey + '=')) {
                    return timeValue;
                }
                return part;
            });
            return updatedParts.join('&');
        } else {
            // Add new time parameter
            const separator = baseUrl.includes('?') ? '&' : '?';
            return `${baseUrl}${separator}${timeValue}`;
        }
    },
};
