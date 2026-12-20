export const styleMergeMethods = {
    /**
     * Slot a user-provided value into a default style expression's fallback
     * branch, so the expression's feature-state (hover/selected) branches
     * survive. Works for any paint property, not just colors - a pinned
     * `line-width` or `fill-opacity` would otherwise flatten the highlight.
     * @param {*} userValue - User-provided value (color, number, or expression)
     * @param {*} defaultStyleExpression - Default style expression (may contain feature-state logic)
     * @returns {*} - Combined style expression
     */
    _combineWithDefaultStyle(userValue, defaultStyleExpression) {
        // No user value: keep the default untouched. Checked explicitly rather
        // than by falsiness, since 0 is a legitimate width/opacity.
        if (userValue === undefined || userValue === null || userValue === '') {
            return defaultStyleExpression;
        }

        // If default style is not an expression (just a simple value), return the user value
        if (!Array.isArray(defaultStyleExpression)) return userValue;

        // If the user value contains a zoom expression (interpolate/step with zoom), use it directly
        if (Array.isArray(userValue) && this._hasZoomExpression(userValue)) {
            return userValue;
        }

        // A value that brings its own hover/selected branches (the style editor's
        // state overrides) wins outright: nested inside the default's fallback it
        // would never be reached, since the default's state branches match first.
        if (Array.isArray(userValue) && this._hasFeatureState(userValue)) {
            return userValue;
        }

        // Clone the default style expression to avoid modifying the original
        const result = JSON.parse(JSON.stringify(defaultStyleExpression));

        // Handle different types of expressions
        if (result[0] === 'case') {
            // Simple case expression - replace the fallback value (last value)
            result[result.length - 1] = userValue;
        } else if (result[0] === 'interpolate' && result[2] && Array.isArray(result[2]) && result[2][0] === 'zoom') {
            // Interpolate expression with zoom - replace fallback values in nested case expressions
            this._replaceColorsInInterpolateExpression(result, userValue);
        } else {
            // For other expression types, return the user value directly
            return userValue;
        }

        return result;
    },

    /**
     * Whether an expression branches on feature-state anywhere inside it -
     * i.e. whether overwriting it would cost the layer its hover/selection
     * highlight.
     * @param {*} expression - The expression to check
     * @returns {boolean}
     */
    _hasFeatureState(expression) {
        if (!Array.isArray(expression)) return false;
        if (expression[0] === 'feature-state') return true;
        return expression.some(part => Array.isArray(part) && this._hasFeatureState(part));
    },

    /**
     * Check if an expression contains zoom-based logic
     * @param {*} expression - The expression to check
     * @returns {boolean} - True if expression has zoom logic
     */
    _hasZoomExpression(expression) {
        if (!Array.isArray(expression)) return false;

        // Check if this is an interpolate or step expression with zoom
        if ((expression[0] === 'interpolate' || expression[0] === 'step') &&
            expression.length > 2 &&
            Array.isArray(expression[2]) &&
            expression[2][0] === 'zoom') {
            return true;
        }

        // Recursively check nested expressions
        for (let i = 1; i < expression.length; i++) {
            if (Array.isArray(expression[i]) && this._hasZoomExpression(expression[i])) {
                return true;
            }
        }

        return false;
    },

    /**
     * Replace colors in interpolate expressions while preserving structure
     * @param {Array} interpolateExpr - The interpolate expression to modify
     * @param {*} newColor - The new color to use
     */
    _replaceColorsInInterpolateExpression(interpolateExpr, newColor) {
        // For interpolate expressions like: ["interpolate", ["linear"], ["zoom"], 6, caseExpr1, 16, caseExpr2]
        // We need to replace the fallback color in each case expression
        for (let i = 4; i < interpolateExpr.length; i += 2) {
            const valueExpr = interpolateExpr[i];
            if (Array.isArray(valueExpr) && valueExpr[0] === 'case') {
                // Replace the fallback color (last value) in the case expression
                valueExpr[valueExpr.length - 1] = newColor;
            }
        }
    },

    /**
     * Intelligently merge user styles with default styles
     * @param {Object} userStyles - User-provided styles
     * @param {Object} defaultStyles - Default styles with feature-state logic
     * @returns {Object} - Merged styles
     */
    _intelligentStyleMerge(userStyles, defaultStyles) {
        if (!defaultStyles || typeof defaultStyles !== 'object') {
            return userStyles || {};
        }
        if (!userStyles || typeof userStyles !== 'object') {
            return defaultStyles;
        }

        const mergedStyles = {};

        // First, add all default styles
        Object.keys(defaultStyles).forEach(property => {
            mergedStyles[property] = defaultStyles[property];
        });

        // Then, intelligently merge user styles
        Object.keys(userStyles).forEach(property => {
            const userValue = userStyles[property];
            const defaultValue = defaultStyles[property];

            // A default that branches on feature-state carries this layer's
            // hover/selection highlight, so fold the user value into its
            // fallback branch rather than overwriting it. This used to be
            // gated on `-color`, which silently cost any layer pinning a
            // `line-width` or `fill-opacity` (OSM/Overpass layers, notably)
            // its highlight on those properties.
            if (this._hasFeatureState(defaultValue)) {
                mergedStyles[property] = this._combineWithDefaultStyle(userValue, defaultValue);
            } else {
                mergedStyles[property] = userValue;
            }
        });

        // Special handling for text-halo-color: use fill-color as fallback if text-halo-color not provided
        if (!userStyles['text-halo-color'] && userStyles['fill-color'] && defaultStyles['text-halo-color']) {
            mergedStyles['text-halo-color'] = this._combineWithDefaultStyle(
                userStyles['fill-color'],
                defaultStyles['text-halo-color']
            );
        }

        return mergedStyles;
    },
};
