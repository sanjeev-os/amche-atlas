import { sanitizeId } from '../shorthand-id-utils.js';
import * as markerRegistry from '../marker-registry.js';
import {
    MARKER_DRAG_CLICK_SUPPRESS_MS,
    MARKER_ID_PLACEHOLDER,
    MARKER_ID_INPUT_BORDER,
    MARKER_ID_ERROR_COLOR
} from './constants.js';

export const idRowMethods = {
    /**
     * Wires the header _buildMarkerMenuHeaderHTML renders: the underlined id,
     * and the options button that reveals to its right once the marker opens.
     *
     * The label itself sanitizes as the user types (spaces -> `_`, the
     * shorthand grammar's own `(),:` dropped and everything else kept, matching
     * shorthand-id-utils.sanitizeId), and commits
     * on blur or Enter (not a Save button - unlike the comment box, a bad
     * rename has an unambiguous, non-destructive fallback: just revert the
     * field to the last good id). A duplicate or otherwise-rejected id briefly
     * flashes a red outline and reverts rather than silently doing nothing.
     */
    _attachMarkerIdRowHandlers(el, markerId) {
        const group = el.querySelector('.marker-menu-header');
        const input = el.querySelector('.marker-id-input');
        if (!group || !input) return;

        const badge = group.querySelector('.marker-id-badge');
        const ctx = {
            el,
            markerId,
            group,
            input,
            badge,
            badgeText: badge.querySelector('.marker-id-text'),
            inputWrap: input.closest('.marker-id-input-wrap'),
            ruler: null,
            saveBtn: null,
            deleteBtn: null,
            clearBtn: null,
            // Whether the press that is about to blur the input landed inside this
            // marker. Reaching for a feature row or the options button blurs the
            // field just as clicking the map does, but it is not walking away from
            // the marker - so a brand-new one must not be destroyed for it.
            pressWasInside: false,
            // Name-picker widget: which badge indices are currently "picked" into
            // the id, in the order they were checked (see _applyLabelPick below).
            // Rebuilt fresh by detectLabelPicks every time editing opens, so this
            // only has to survive for the life of one edit session.
            labelPickOrder: [],
            dismissOutside: null
        };

        // The label is sized to its text so it reads as a name next to the pin
        // rather than as a form field stretched to some arbitrary width. `ch` is
        // the width of a "0" - an id of capitals and underscores runs wider than
        // that and would be clipped - so measure the real string in the input's
        // own font instead of counting characters.
        const ruler = document.createElement('span');
        ruler.setAttribute('aria-hidden', 'true');
        ruler.style.cssText = 'position:absolute;left:-9999px;top:0;visibility:hidden;white-space:pre;pointer-events:none;';
        group.appendChild(ruler);
        ctx.ruler = ruler;

        this._sizeMarkerIdInput(ctx);

        this._syncIdActions(el);

        if (!this._isTouch) this._wireIdBadgeHover(ctx);

        // At rest the id is a badge; clicking it swaps in the input to rename,
        // and blurring swaps back. Both live in the DOM already (see
        // _buildMarkerMenuHeaderHTML), so this only flips which one is showing.
        // A press anywhere outside the marker ends the edit. That press is also a
        // map click, which would drop a new marker where the user was only trying
        // to dismiss the field - so swallow the click it is about to produce, the
        // same way a marker drag release does (see `_suppressClickUntil`).
        ctx.dismissOutside = (e) => this._onIdEditOutsidePress(ctx, e);

        ctx.saveBtn = group.querySelector('.marker-id-save');
        ctx.deleteBtn = group.querySelector('.marker-id-delete');
        ctx.clearBtn = group.querySelector('.marker-id-clear');

        this._wireIdLabelPicks(ctx);

        // Exposed so other code (currently just tests) can drive the editor
        // without duplicating any of this closure's state.
        el._startIdEdit = (options) => this._beginMarkerIdEdit(ctx, options);

        // Entry point for the shortcut menu's "Edit Label" (see
        // MapMarkerManager.startIdEdit) - selects the marker and jumps
        // straight into the editor, same as the label's own two-step
        // click-to-arm-then-edit ends up doing, but in one call since a menu
        // pick is already a deliberate "edit this" action.
        el._openIdEditor = () => {
            const openedFromPlaceholder = ctx.badgeText.textContent === MARKER_ID_PLACEHOLDER;
            this._selectMarker(markerId);
            this._beginMarkerIdEdit(ctx, { initial: openedFromPlaceholder });
        };

        this._wireIdBadgeOpen(ctx);
        this._wireIdRowButtons(ctx);
        this._wireIdInput(ctx);
    },

    _sizeMarkerIdInput(ctx) {
        const { input, ruler } = ctx;
        const style = window.getComputedStyle(input);
        ruler.style.font = style.font;
        ruler.style.fontSize = style.fontSize;
        ruler.style.fontFamily = style.fontFamily;
        ruler.style.fontWeight = style.fontWeight;
        ruler.style.letterSpacing = style.letterSpacing;
        ruler.textContent = input.value || ' ';

        // Zero while the marker is still unlaid-out (or under a DOM that
        // doesn't lay out at all, e.g. jsdom) - fall back to the estimate.
        const measured = Math.ceil(ruler.getBoundingClientRect().width);
        input.style.width = measured > 0
            ? `${measured + 2}px`
            : `${Math.max(2, input.value.length + 1)}ch`;

        // The width above is what the text would take on one line - past
        // the textarea's own max-width (labelStyle) it wraps instead of
        // growing further, so the height has to follow along too. Reset
        // first: a textarea's scrollHeight only ever grows on its own,
        // never shrinks back down as content is deleted.
        input.style.height = 'auto';
        if (input.scrollHeight > 0) input.style.height = `${input.scrollHeight}px`;
    },

    _wireIdBadgeHover(ctx) {
        const { badge } = ctx;
        // Previews the input it is about to become: the same dark fill
        // `.marker-id-input` edits in, so hovering the label hints at the
        // click-to-rename affordance before the dotted underline (which
        // only shows once the marker is expanded) would.
        badge.addEventListener('mouseenter', () => {
            badge.style.background = '#111827';
        });
        badge.addEventListener('mouseleave', () => {
            badge.style.background = 'transparent';
        });
    },

    _onIdEditOutsidePress(ctx, e) {
        const { el } = ctx;
        ctx.pressWasInside = el.contains(e.target);
        if (ctx.pressWasInside) return;
        // Not for a first edit: that marker is about to be discarded, so the
        // click should go through and drop the next one where it landed -
        // the marker follows your clicks until you name one.
        if (el.dataset.idInitialEdit === '1') return;
        this._stateManager._suppressClickUntil = Date.now() + MARKER_DRAG_CLICK_SUPPRESS_MS;
    },

    /**
     * Checked on every keystroke rather than only at save time, so a
     * collision is flagged while it's still just text in the field instead
     * of surfacing only after a rejected Enter/click - see save() below,
     * which still guards against the same thing for the initial value
     * startEdit prefills (the resolved address name, or another marker's
     * id, could already collide before the user has typed anything).
     */
    _syncIdValidity(ctx) {
        const { input, saveBtn } = ctx;
        const markerData = this._markers.get(ctx.markerId);
        const sanitized = sanitizeId(input.value);
        const duplicate = sanitized !== markerData?.urlId && markerRegistry.has(sanitized);
        saveBtn.disabled = duplicate;
        saveBtn.title = duplicate ? 'Cannot save duplicate label' : 'Save id (Enter)';
        saveBtn.style.opacity = duplicate ? '0.4' : '1';
        saveBtn.style.cursor = duplicate ? 'not-allowed' : 'pointer';
        input.style.borderColor = duplicate ? MARKER_ID_ERROR_COLOR : MARKER_ID_INPUT_BORDER;
        return duplicate;
    },

    // Deliberately no mousedown guard of its own: the panel around the label
    // already stops the press (see _attachBalloonDragHandler), so dragging
    // the label repositions the panel like dragging anywhere else on it.
    //
    // The first click on the label focuses the marker; only a second one
    // opens the editor, so reaching for a marker can't rename it by
    // accident. Armed on the label itself rather than read off
    // `marker-selected`, because a marker is already selected the moment it
    // is created - which would otherwise make a fresh marker one stray click
    // from a rename. Enter on the focused label fires this same click
    // natively, so it needs no separate key handling.
    //
    // The one exception is the placeholder itself: "Save Location" is
    // already an instruction to click it, so a single tap opens the editor
    // right away instead of asking for a second one first.
    // Bound to both events, same reasoning as shortcutsBtn below: mapbox's
    // own touch handling on the marker element can swallow the synthetic
    // 'click' a tap would otherwise produce, leaving a touch user's first
    // (or only) tap on the badge doing nothing. `touchend`'s preventDefault
    // heads that phantom click off, so this still runs exactly once.
    _wireIdBadgeOpen(ctx) {
        const { el, markerId, badge, badgeText } = ctx;
        const openBadge = (e) => {
            e.stopPropagation();
            if (e.type === 'touchend') e.preventDefault();
            if (this._markers.get(markerId)?.docked && !el.classList.contains('marker-selected')) {
                this._selectMarker(markerId);
                return;
            }
            if (badgeText.textContent === MARKER_ID_PLACEHOLDER) {
                this._selectMarker(markerId);
                this._beginMarkerIdEdit(ctx, { initial: true });
                return;
            }
            if (el.dataset.idArmed !== '1') {
                el.dataset.idArmed = '1';
                this._selectMarker(markerId);
                return;
            }
            this._beginMarkerIdEdit(ctx);
        };
        badge.addEventListener('click', openBadge);
        if (this._isTouch) badge.addEventListener('touchend', openBadge);
    },

    _wireIdRowButtons(ctx) {
        const { group, markerId } = ctx;
        const shortcutsBtn = group.querySelector('.marker-id-shortcuts');
        const openShortcuts = (e) => {
            e.stopPropagation();
            if (e.type === 'touchend') e.preventDefault();
            if (!window.shortcutMenu) return;
            const p = e.touches?.[0] || e.changedTouches?.[0] || e;
            window.shortcutMenu._lngLat = this._markers.get(markerId)?.lngLat;
            window.shortcutMenu._show(p.clientX, p.clientY);
        };
        shortcutsBtn.addEventListener('click', openShortcuts);
        if (this._isTouch) shortcutsBtn.addEventListener('touchend', openShortcuts);

        const removeBtn = group.querySelector('.marker-id-remove');
        const removeMarker = (e) => {
            e.stopPropagation();
            if (e.type === 'touchend') e.preventDefault();
            this.deleteMarker(markerId);
        };
        removeBtn.addEventListener('click', removeMarker);
        if (this._isTouch) removeBtn.addEventListener('touchend', removeMarker);

        // An unsaved marker has nothing to keep, so closing it removes it.
        const closeBtn = group.querySelector('.marker-id-close');
        closeBtn.addEventListener('click', removeMarker);
        if (this._isTouch) closeBtn.addEventListener('touchend', removeMarker);

        const zoomBtn = group.querySelector('.marker-id-zoom');
        const zoomToMarker = (e) => {
            e.stopPropagation();
            if (e.type === 'touchend') e.preventDefault();
            this._zoomToMarker(markerId);
        };
        zoomBtn.addEventListener('click', zoomToMarker);
        if (this._isTouch) zoomBtn.addEventListener('touchend', zoomToMarker);

        const pinBtn = group.querySelector('.marker-id-pin');
        const togglePin = (e) => {
            e.stopPropagation();
            if (e.type === 'touchend') e.preventDefault();
            this._toggleMarkerPinned(markerId);
        };
        pinBtn.addEventListener('click', togglePin);
        if (this._isTouch) pinBtn.addEventListener('touchend', togglePin);
    },
};
