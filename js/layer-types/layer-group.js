export const layerGroupMethods = {
    // Layer group toggle methods
    _createLayerGroupToggle(groupId, config, visible) {
        if (config.groups) {
            config.groups.forEach(subGroup => {
                const allLayers = this._map.getStyle().layers
                    .map(layer => layer.id)
                    .filter(id =>
                        id === subGroup.id ||
                        id.startsWith(`${subGroup.id}-`) ||
                        id.startsWith(`${subGroup.id} `)
                    );
                this._updateLayerVisibility(allLayers, visible);
            });
        }
        return true;
    },

    _updateLayerGroupToggleVisibility(groupId, config, visible) {
        return this._createLayerGroupToggle(groupId, config, visible);
    },
};
