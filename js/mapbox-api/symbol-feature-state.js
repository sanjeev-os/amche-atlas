const ZERO_BY_DEFAULT = ['icon-halo-blur', 'text-halo-blur', 'icon-halo-width', 'text-halo-width'];
const ALWAYS_ZERO = ['case', ['boolean', ['feature-state', 'hover'], false], 0, 0];

export function withFeatureStateDependency(layer) {
    if (layer.type !== 'symbol') return layer;
    const paint = layer.paint || {};
    if (JSON.stringify(paint).includes('"feature-state"')) return layer;
    const property = ZERO_BY_DEFAULT.find(name => paint[name] === undefined);
    if (!property) return layer;
    return { ...layer, paint: { ...paint, [property]: ALWAYS_ZERO } };
}
