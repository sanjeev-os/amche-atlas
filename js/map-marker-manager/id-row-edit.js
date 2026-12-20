import { sanitizeId } from '../shorthand-id-utils.js';
import {
    MARKER_PANEL_BG,
    MARKER_PANEL_BG_ACTIVE,
    idToLabel,
    MARKER_ID_PLACEHOLDER,
    MARKER_ID_TEXT_COLOR,
    MARKER_ID_INPUT_BORDER,
    MARKER_ID_ERROR_COLOR,
    MARKER_ID_MAX_WIDTH,
    MARKER_ID_EDIT_MAX_WIDTH
} from './constants.js';

export const idRowEditMethods = {
    _beginMarkerIdEdit(ctx, { initial = false } = {}) {
        const { el, markerId, input, badge, badgeText, inputWrap, saveBtn, deleteBtn, clearBtn } = ctx;
        if (el.dataset.idEditing === '1') return;
        // Captured before anything below touches the badge - true only for
        // the single-tap open off the placeholder (see the badge click
        // handler), never for the arm-then-edit path on an already-named one.
        const openedFromPlaceholder = badgeText.textContent === MARKER_ID_PLACEHOLDER;
        el.dataset.idEditing = '1';
        // A marker created by a map click opens straight into its editor and
        // has not been committed to yet, so abandoning that first edit
        // abandons the marker (see discard).
        if (initial) el.dataset.idInitialEdit = '1';
        ctx.pressWasInside = false;
        badge.style.display = 'none';
        if (inputWrap) inputWrap.style.display = 'inline-block';
        input.hidden = false;
        saveBtn.style.display = 'flex';
        deleteBtn.style.display = 'flex';
        clearBtn.style.display = 'flex';
        // Wider than the ordinary menu cap (see MARKER_ID_EDIT_MAX_WIDTH):
        // the header row also has to fit the save/delete/options buttons
        // and the clear icon alongside the textarea, which the ordinary
        // cap leaves it no room to grow into. Reset by endEdit.
        const contentEl = el.querySelector('.marker-content');
        if (contentEl) contentEl.style.maxWidth = `${MARKER_ID_EDIT_MAX_WIDTH}px`;
        const currentUrlId = this._markers.get(markerId)?.urlId ?? badgeText.textContent;
        // A plain auto-numbered id (see nextSerialId) hasn't been named yet -
        // lead with the reverse-geocoded address name, if one has come back
        // in time, rather than a bare "1" the user would just delete anyway.
        input.value = /^\d+$/.test(currentUrlId)
            ? this._defaultMarkerLabel(markerId)
            : idToLabel(currentUrlId);

        // Opening the placeholder's editor already commits that default
        // label - the point of the placeholder was to invite a name, and
        // the resolved address name (or the plain id, absent one) is as
        // good a name as asking the user to retype it. Save stays offered
        // regardless, in case they'd rather type over it right away.
        if (openedFromPlaceholder) {
            const markerData = this._markers.get(markerId);
            const sanitized = sanitizeId(input.value);
            if (markerData && sanitized
                && (sanitized === markerData.urlId || this.renameMarkerUrlId(markerId, sanitized))) {
                markerData.saved = true;
            }
        }
        this._sizeMarkerIdInput(ctx);
        this._syncIdValidity(ctx);
        this._syncIdActions(el);
        // Reveals the name-picker checkboxes and pre-checks whichever
        // rows the id already came from (see detectLabelPicks) - after
        // the placeholder auto-save above, so it reads the id that save
        // actually committed rather than the placeholder it replaced.
        el.querySelectorAll('.marker-summary-pick').forEach(cb => { cb.style.display = 'inline-block'; });
        this._detectIdLabelPicks(ctx);
        input.focus();
        // Selected, so typing replaces the id outright - renaming is the
        // common case here, appending to it is not.
        input.select();
        // Capture, so it still runs for a press the map would otherwise
        // consume before it bubbles anywhere useful.
        document.addEventListener('mousedown', ctx.dismissOutside, true);
        document.addEventListener('touchstart', ctx.dismissOutside, true);
    },

    _endMarkerIdEdit(ctx) {
        const { el, markerId, input, badge, badgeText, inputWrap, saveBtn, deleteBtn, clearBtn } = ctx;
        if (el.dataset.idEditing !== '1') return;
        // Cleared first, so the blur that follows knows the edit is already
        // resolved and doesn't discard on top of a save.
        delete el.dataset.idEditing;
        delete el.dataset.idInitialEdit;
        document.removeEventListener('mousedown', ctx.dismissOutside, true);
        document.removeEventListener('touchstart', ctx.dismissOutside, true);
        const urlId = this._markers.get(markerId)?.urlId ?? sanitizeId(input.value);
        badgeText.textContent = idToLabel(urlId);
        badge.title = idToLabel(urlId);
        // Once an edit has happened the badge always shows a real id, never
        // the placeholder again - so its muted color (set at first render,
        // see _buildMarkerMenuHeaderHTML) needs to brighten back up too.
        badge.style.color = MARKER_ID_TEXT_COLOR;
        input.hidden = true;
        if (inputWrap) inputWrap.style.display = 'none';
        saveBtn.style.display = 'none';
        saveBtn.disabled = false;
        saveBtn.title = 'Save id (Enter)';
        saveBtn.style.opacity = '1';
        saveBtn.style.cursor = 'pointer';
        input.style.borderColor = MARKER_ID_INPUT_BORDER;
        deleteBtn.style.display = 'none';
        clearBtn.style.display = 'none';
        badge.style.display = 'flex';
        this._syncIdActions(el);
        // Hides the name-picker checkboxes and forgets what was picked -
        // detectLabelPicks re-derives it from whatever the id ended up as
        // next time editing opens, rather than carrying stale picks
        // forward across a save that changed the feature list underneath.
        ctx.labelPickOrder = [];
        el.querySelectorAll('.marker-summary-pick').forEach(cb => {
            cb.style.display = 'none';
            cb.checked = false;
        });
        // Reapplies the ordinary (non-editing) width cap now that
        // MARKER_ID_EDIT_MAX_WIDTH's wider one no longer applies - inlined
        // rather than calling _syncMarkerContent itself, which would also
        // re-run its unsaved-marker cleanup check with `idEditing` already
        // cleared above, and read as this edit having abandoned the marker
        // even on a path (e.g. discard()'s "kept" branch) that didn't.
        const contentEl = el.querySelector('.marker-content');
        if (contentEl) {
            contentEl.style.maxWidth = `${MARKER_ID_MAX_WIDTH}px`;
            // Same reasoning as the width cap above: editing alone (not
            // just selection/hover) was enough to opt into the more
            // opaque fill, so ending it needs its own re-check too.
            const shown = el.classList.contains('marker-selected') || el.dataset.markerHover === '1';
            contentEl.style.background = shown ? MARKER_PANEL_BG_ACTIVE : MARKER_PANEL_BG;
        }
        input.blur();
    },

    /**
     * Renames the marker. A rejected id (empty, or already taken) keeps the
     * edit open with the text intact so it can be corrected - closing on a
     * rejection would throw away what was typed with nothing to show for it.
     */
    _saveMarkerIdEdit(ctx) {
        const { markerId, input } = ctx;
        const markerData = this._markers.get(markerId);
        if (!markerData) return this._endMarkerIdEdit(ctx);

        // Already flagged (disabled button, red outline, tooltip) by
        // syncValidity as the text was typed - Enter shouldn't slip a
        // duplicate past that just because the button itself is disabled.
        if (this._syncIdValidity(ctx)) {
            input.focus();
            return;
        }

        const sanitized = sanitizeId(input.value);
        if (sanitized !== markerData.urlId
            && (!sanitized || !this.renameMarkerUrlId(markerId, sanitized))) {
            input.style.borderColor = MARKER_ID_ERROR_COLOR;
            setTimeout(() => { input.style.borderColor = MARKER_ID_INPUT_BORDER; }, 800);
            input.focus();
            return;
        }

        // Naming a marker is what marks it as one to keep - accepting the id
        // it was given counts just as much as changing it.
        markerData.saved = true;
        this._endMarkerIdEdit(ctx);
        // The map console offers where to keep it: the link or the atlas config
        window.dispatchEvent(new CustomEvent('marker-saved', { detail: { urlId: markerData.urlId } }));
        // Naming is the last step of creating a marker, so hand the panel
        // back to hover: it stays open while the pointer is still on it and
        // closes when that leaves, rather than holding focus - and staying
        // open - until something elsewhere is pressed. Not on touch, which
        // has no hover to hand it to.
        if (!this._isTouch) this._selectMarker(null);
    },

    /**
     * Escape, or clicking away. Normally that just leaves the id as it was -
     * but abandoning a brand-new marker's first edit abandons the marker
     * itself: dropping one is a commit-or-cancel gesture, so a marker you
     * never got round to naming does not stay behind.
     */
    _discardMarkerIdEdit(ctx) {
        const { el, markerId, input } = ctx;
        // Staying within the marker just closes the editor - the rows, the
        // options and the feature tables all have to remain reachable on a
        // marker that has not been named yet.
        if (!ctx.pressWasInside
            && el.dataset.idInitialEdit === '1'
            && !this._markers.get(markerId)?.saved) {
            // Deferred out of the blur that triggered it: tearing the marker
            // out of the DOM while the browser is still dispatching a blur on
            // a node inside it throws NotFoundError ("the node to be removed
            // is no longer a child... Perhaps it was moved in a 'blur' event
            // handler?"). removeMarker is a no-op if something else got there
            // first, so a racing click that clears it is harmless.
            setTimeout(() => this.removeMarker(markerId), 0);
            return;
        }
        input.value = idToLabel(this._markers.get(markerId)?.urlId ?? input.value);
        this._sizeMarkerIdInput(ctx);
        this._endMarkerIdEdit(ctx);
    },

    /**
     * Pressing either button would otherwise blur the input first, and blur
     * discards - so the action would be thrown away by the very press asking
     * for it. preventDefault on the press keeps focus where it is.
     *
     * On touch that same preventDefault also cancels the synthesized click,
     * so these buttons were unreachable with a finger: the handler has to be
     * bound to touchend as well. Only one of the two ever fires - a
     * prevented touchstart produces no click - so there is no double-run.
     */
    _wireIdEditAction(button, run) {
        ['mousedown', 'touchstart'].forEach(type => {
            button.addEventListener(type, (e) => e.preventDefault());
        });
        const handler = (e) => {
            e.stopPropagation();
            run();
        };
        button.addEventListener('click', handler);
        button.addEventListener('touchend', handler);
    },

    _wireIdInput(ctx) {
        const { el, markerId, input, saveBtn, deleteBtn, clearBtn } = ctx;
        // Same reasoning as the comment textarea: without this, using the
        // field at all would drag the marker balloon out from under the cursor.
        ['mousedown', 'click'].forEach(type => input.addEventListener(type, (e) => e.stopPropagation()));

        input.addEventListener('input', () => {
            const cursor = input.selectionStart;
            // Spaces are allowed here and an underscore typed directly shows as
            // one: this field is the name, not the id. sanitizeId does the
            // reverse on commit, so what gets stored is still `a_b`.
            const shown = input.value.replace(/_/g, ' ').replace(/[^A-Za-z0-9 ]/g, '');
            if (shown !== input.value) {
                input.value = shown;
                if (cursor !== null) input.setSelectionRange(cursor, cursor);
            }
            this._sizeMarkerIdInput(ctx);
            this._syncIdValidity(ctx);
        });

        this._wireIdEditAction(saveBtn, () => this._saveMarkerIdEdit(ctx));
        this._wireIdEditAction(clearBtn, () => {
            input.value = '';
            this._sizeMarkerIdInput(ctx);
            input.focus();
        });
        this._wireIdEditAction(deleteBtn, () => {
            this._endMarkerIdEdit(ctx);
            this.removeMarker(markerId);
        });

        input.addEventListener('blur', () => {
            // endEdit clears this first, so a blur it triggers itself is inert
            // and cannot discard on top of a save.
            if (el.dataset.idEditing !== '1') return;
            this._discardMarkerIdEdit(ctx);
        });

        input.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                this._saveMarkerIdEdit(ctx);
            } else if (e.key === 'Escape') {
                e.preventDefault();
                // An explicit cancel, whatever was last pressed.
                ctx.pressWasInside = false;
                this._discardMarkerIdEdit(ctx);
            }
        });
    },
};
