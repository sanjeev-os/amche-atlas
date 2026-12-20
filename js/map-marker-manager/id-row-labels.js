import { sanitizeId } from '../shorthand-id-utils.js';
import { ADDRESS_BADGE_INDEX } from './constants.js';

// A comma can't survive in an id (see shorthand-id-utils.js's
// ID_FORBIDDEN_RE - sanitizeId strips it outright, along with the
// whitespace either side of it collapsing to `_`), so joining picks
// with one would leave no trace of where a name ended and the next
// began. A hyphen is a plain, allowed id character, so it survives
// sanitizeId untouched and reads as a name-piece separator - use it
// as this widget's own delimiter, not a comma.
const LABEL_PICK_SEPARATOR = '-';

export const idRowLabelsMethods = {
    /**
     * Every pickable row, in the same order _buildMarkerSummaryHTML shows
     * them - the real features (inspector order), then the address last.
     * The address entry's label reads null until _resolveMarkerAddress
     * lands (see _renderMarkerAddress), same as its chip showing
     * "Locating…" until then - renderLabelPicks/detectLabelPicks both
     * treat a null label as "leave this one out" rather than picking the
     * placeholder text.
     */
    _orderedIdPickables(markerId) {
        const markerData = this._markers.get(markerId);
        const entries = this._featuresInInspectorOrder(markerData?.badgeFeatures || [])
            .map(({ f, index }) => ({ index, getLabel: () => this._getBadgeLabelInfo(f).value }));
        entries.push({ index: ADDRESS_BADGE_INDEX, getLabel: () => markerData?.address?.text });
        return entries;
    },

    /** A picked row's label text, read the same way its chip already shows it. */
    _labelForIdPickIndex(markerId, index) {
        const label = this._orderedIdPickables(markerId).find(e => e.index === index)?.getLabel();
        return label ? String(label) : null;
    },

    /**
     * Rebuilds the whole id field from labelPickOrder - never a splice
     * into the existing text - so unchecking a name can't leave a stray
     * or double separator behind for save's sanitizeId to trip on.
     */
    _renderIdLabelPicks(ctx) {
        ctx.input.value = ctx.labelPickOrder
            .map(index => this._labelForIdPickIndex(ctx.markerId, index))
            .filter(Boolean)
            .join(LABEL_PICK_SEPARATOR);
        this._sizeMarkerIdInput(ctx);
        this._syncIdValidity(ctx);
    },

    /**
     * The name-picker widget itself: checking a feature row's box appends
     * its label to the id, hyphen-separated, in the order checked;
     * unchecking drops just that name. Exposed on `el` so
     * _attachMarkerSummaryHandlers (wired separately, before this) can
     * reach it once a checkbox actually changes.
     */
    _wireIdLabelPicks(ctx) {
        ctx.el._applyLabelPick = (index, checked) => {
            ctx.labelPickOrder = ctx.labelPickOrder.filter(i => i !== index);
            if (checked) ctx.labelPickOrder.push(index);
            this._renderIdLabelPicks(ctx);
        };
    },

    /**
     * Pre-checks whichever rows the current id could have come from this
     * same picker, so reopening a label it already built lets you add or
     * drop a name instead of starting over. Only an exact match counts:
     * tries the longest inspector-ordered prefix of the feature list
     * whose picked-and-sanitized join equals the id exactly - a partial
     * or reordered match can't be told apart from a hand-typed
     * coincidence, so it's left alone (empty picks) rather than guessed
     * at. `sanitizeId` normalizes both sides the way a save would (spaces
     * to `_` - see shorthand-id-utils.js), which is what lets this
     * compare a hyphen-joined candidate against a hand-typed id that
     * happens to use the same separator.
     */
    _detectIdLabelPicks(ctx) {
        const markerData = this._markers.get(ctx.markerId);
        const ordered = this._orderedIdPickables(ctx.markerId);
        const currentId = markerData?.urlId || '';

        ctx.labelPickOrder = [];
        for (let k = ordered.length; k > 0; k--) {
            const prefix = ordered.slice(0, k);
            const labels = prefix.map(e => e.getLabel());
            // An unresolved address can't have contributed to a saved id yet.
            if (labels.some(l => !l)) continue;
            const candidate = sanitizeId(labels.join(LABEL_PICK_SEPARATOR));
            if (candidate && candidate === currentId) {
                ctx.labelPickOrder = prefix.map(e => e.index);
                break;
            }
        }

        ctx.el.querySelectorAll('.marker-summary-pick').forEach(cb => {
            cb.checked = ctx.labelPickOrder.includes(parseInt(cb.dataset.badgeIndex, 10));
        });
    },
};
