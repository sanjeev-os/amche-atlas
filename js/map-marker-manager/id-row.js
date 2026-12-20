import { sanitizeId } from '../shorthand-id-utils.js';
import * as markerRegistry from '../marker-registry.js';
import {
    MARKER_DRAG_CLICK_SUPPRESS_MS,
    MARKER_PANEL_BG,
    MARKER_PANEL_BG_ACTIVE,
    idToLabel,
    MARKER_ID_PLACEHOLDER,
    MARKER_ID_TEXT_COLOR,
    MARKER_ID_INPUT_BORDER,
    MARKER_ID_ERROR_COLOR,
    MARKER_ID_MAX_WIDTH,
    MARKER_ID_EDIT_MAX_WIDTH,
    ADDRESS_BADGE_INDEX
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
        const badgeText = badge.querySelector('.marker-id-text');
        const inputWrap = input.closest('.marker-id-input-wrap');

        // The label is sized to its text so it reads as a name next to the pin
        // rather than as a form field stretched to some arbitrary width. `ch` is
        // the width of a "0" - an id of capitals and underscores runs wider than
        // that and would be clipped - so measure the real string in the input's
        // own font instead of counting characters.
        const ruler = document.createElement('span');
        ruler.setAttribute('aria-hidden', 'true');
        ruler.style.cssText = 'position:absolute;left:-9999px;top:0;visibility:hidden;white-space:pre;pointer-events:none;';
        group.appendChild(ruler);

        const sizeToContent = () => {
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
        };
        sizeToContent();

        this._syncIdActions(el);

        if (!this._isTouch) {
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
        }

        // At rest the id is a badge; clicking it swaps in the input to rename,
        // and blurring swaps back. Both live in the DOM already (see
        // _buildMarkerMenuHeaderHTML), so this only flips which one is showing.
        // A press anywhere outside the marker ends the edit. That press is also a
        // map click, which would drop a new marker where the user was only trying
        // to dismiss the field - so swallow the click it is about to produce, the
        // same way a marker drag release does (see `_suppressClickUntil`).
        // Whether the press that is about to blur the input landed inside this
        // marker. Reaching for a feature row or the options button blurs the
        // field just as clicking the map does, but it is not walking away from
        // the marker - so a brand-new one must not be destroyed for it.
        let pressWasInside = false;

        const dismissOutside = (e) => {
            pressWasInside = el.contains(e.target);
            if (pressWasInside) return;
            // Not for a first edit: that marker is about to be discarded, so the
            // click should go through and drop the next one where it landed -
            // the marker follows your clicks until you name one.
            if (el.dataset.idInitialEdit === '1') return;
            this._stateManager._suppressClickUntil = Date.now() + MARKER_DRAG_CLICK_SUPPRESS_MS;
        };

        const saveBtn = group.querySelector('.marker-id-save');
        const deleteBtn = group.querySelector('.marker-id-delete');
        const clearBtn = group.querySelector('.marker-id-clear');

        /**
         * Checked on every keystroke rather than only at save time, so a
         * collision is flagged while it's still just text in the field instead
         * of surfacing only after a rejected Enter/click - see save() below,
         * which still guards against the same thing for the initial value
         * startEdit prefills (the resolved address name, or another marker's
         * id, could already collide before the user has typed anything).
         */
        const syncValidity = () => {
            const markerData = this._markers.get(markerId);
            const sanitized = sanitizeId(input.value);
            const duplicate = sanitized !== markerData?.urlId && markerRegistry.has(sanitized);
            saveBtn.disabled = duplicate;
            saveBtn.title = duplicate ? 'Cannot save duplicate label' : 'Save id (Enter)';
            saveBtn.style.opacity = duplicate ? '0.4' : '1';
            saveBtn.style.cursor = duplicate ? 'not-allowed' : 'pointer';
            input.style.borderColor = duplicate ? MARKER_ID_ERROR_COLOR : MARKER_ID_INPUT_BORDER;
            return duplicate;
        };

        // Name-picker widget: which badge indices are currently "picked" into
        // the id, in the order they were checked (see _applyLabelPick below).
        // Rebuilt fresh by detectLabelPicks every time editing opens, so this
        // only has to survive for the life of one edit session.
        let labelPickOrder = [];

        /**
         * Every pickable row, in the same order _buildMarkerSummaryHTML shows
         * them - the real features (inspector order), then the address last.
         * The address entry's label reads null until _resolveMarkerAddress
         * lands (see _renderMarkerAddress), same as its chip showing
         * "Locating…" until then - renderLabelPicks/detectLabelPicks both
         * treat a null label as "leave this one out" rather than picking the
         * placeholder text.
         */
        // A comma can't survive in an id (see shorthand-id-utils.js's
        // ID_FORBIDDEN_RE - sanitizeId strips it outright, along with the
        // whitespace either side of it collapsing to `_`), so joining picks
        // with one would leave no trace of where a name ended and the next
        // began. A hyphen is a plain, allowed id character, so it survives
        // sanitizeId untouched and reads as a name-piece separator - use it
        // as this widget's own delimiter, not a comma.
        const LABEL_PICK_SEPARATOR = '-';

        const orderedPickables = () => {
            const markerData = this._markers.get(markerId);
            const entries = this._featuresInInspectorOrder(markerData?.badgeFeatures || [])
                .map(({ f, index }) => ({ index, getLabel: () => this._getBadgeLabelInfo(f).value }));
            entries.push({ index: ADDRESS_BADGE_INDEX, getLabel: () => markerData?.address?.text });
            return entries;
        };

        /** A picked row's label text, read the same way its chip already shows it. */
        const labelForBadgeIndex = (index) => {
            const label = orderedPickables().find(e => e.index === index)?.getLabel();
            return label ? String(label) : null;
        };

        /**
         * Rebuilds the whole id field from labelPickOrder - never a splice
         * into the existing text - so unchecking a name can't leave a stray
         * or double separator behind for save's sanitizeId to trip on.
         */
        const renderLabelPicks = () => {
            input.value = labelPickOrder.map(labelForBadgeIndex).filter(Boolean).join(LABEL_PICK_SEPARATOR);
            sizeToContent();
            syncValidity();
        };

        /**
         * The name-picker widget itself: checking a feature row's box appends
         * its label to the id, hyphen-separated, in the order checked;
         * unchecking drops just that name. Exposed on `el` so
         * _attachMarkerSummaryHandlers (wired separately, before this) can
         * reach it once a checkbox actually changes.
         */
        el._applyLabelPick = (index, checked) => {
            labelPickOrder = labelPickOrder.filter(i => i !== index);
            if (checked) labelPickOrder.push(index);
            renderLabelPicks();
        };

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
        const detectLabelPicks = () => {
            const markerData = this._markers.get(markerId);
            const ordered = orderedPickables();
            const currentId = markerData?.urlId || '';

            labelPickOrder = [];
            for (let k = ordered.length; k > 0; k--) {
                const prefix = ordered.slice(0, k);
                const labels = prefix.map(e => e.getLabel());
                // An unresolved address can't have contributed to a saved id yet.
                if (labels.some(l => !l)) continue;
                const candidate = sanitizeId(labels.join(LABEL_PICK_SEPARATOR));
                if (candidate && candidate === currentId) {
                    labelPickOrder = prefix.map(e => e.index);
                    break;
                }
            }

            el.querySelectorAll('.marker-summary-pick').forEach(cb => {
                cb.checked = labelPickOrder.includes(parseInt(cb.dataset.badgeIndex, 10));
            });
        };

        const startEdit = ({ initial = false } = {}) => {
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
            pressWasInside = false;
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
            sizeToContent();
            syncValidity();
            this._syncIdActions(el);
            // Reveals the name-picker checkboxes and pre-checks whichever
            // rows the id already came from (see detectLabelPicks) - after
            // the placeholder auto-save above, so it reads the id that save
            // actually committed rather than the placeholder it replaced.
            el.querySelectorAll('.marker-summary-pick').forEach(cb => { cb.style.display = 'inline-block'; });
            detectLabelPicks();
            input.focus();
            // Selected, so typing replaces the id outright - renaming is the
            // common case here, appending to it is not.
            input.select();
            // Capture, so it still runs for a press the map would otherwise
            // consume before it bubbles anywhere useful.
            document.addEventListener('mousedown', dismissOutside, true);
            document.addEventListener('touchstart', dismissOutside, true);
        };

        // Exposed so other code (currently just tests) can drive the editor
        // without duplicating any of this closure's state.
        el._startIdEdit = startEdit;

        // Entry point for the shortcut menu's "Edit Label" (see
        // MapMarkerManager.startIdEdit) - selects the marker and jumps
        // straight into the editor, same as the label's own two-step
        // click-to-arm-then-edit ends up doing, but in one call since a menu
        // pick is already a deliberate "edit this" action.
        el._openIdEditor = () => {
            const openedFromPlaceholder = badgeText.textContent === MARKER_ID_PLACEHOLDER;
            this._selectMarker(markerId);
            startEdit({ initial: openedFromPlaceholder });
        };

        const endEdit = () => {
            if (el.dataset.idEditing !== '1') return;
            // Cleared first, so the blur that follows knows the edit is already
            // resolved and doesn't discard on top of a save.
            delete el.dataset.idEditing;
            delete el.dataset.idInitialEdit;
            document.removeEventListener('mousedown', dismissOutside, true);
            document.removeEventListener('touchstart', dismissOutside, true);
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
            labelPickOrder = [];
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
        };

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
        const openBadge = (e) => {
            e.stopPropagation();
            if (e.type === 'touchend') e.preventDefault();
            if (this._markers.get(markerId)?.docked && !el.classList.contains('marker-selected')) {
                this._selectMarker(markerId);
                return;
            }
            if (badgeText.textContent === MARKER_ID_PLACEHOLDER) {
                this._selectMarker(markerId);
                startEdit({ initial: true });
                return;
            }
            if (el.dataset.idArmed !== '1') {
                el.dataset.idArmed = '1';
                this._selectMarker(markerId);
                return;
            }
            startEdit();
        };
        badge.addEventListener('click', openBadge);
        if (this._isTouch) badge.addEventListener('touchend', openBadge);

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

        // Same reasoning as the comment textarea: without this, using the
        // field at all would drag the marker balloon out from under the cursor.
        ['mousedown', 'click'].forEach(type => input.addEventListener(type, (e) => e.stopPropagation()));

        /**
         * Renames the marker. A rejected id (empty, or already taken) keeps the
         * edit open with the text intact so it can be corrected - closing on a
         * rejection would throw away what was typed with nothing to show for it.
         */
        const save = () => {
            const markerData = this._markers.get(markerId);
            if (!markerData) return endEdit();

            // Already flagged (disabled button, red outline, tooltip) by
            // syncValidity as the text was typed - Enter shouldn't slip a
            // duplicate past that just because the button itself is disabled.
            if (syncValidity()) {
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
            endEdit();
            // The map console offers where to keep it: the link or the atlas config
            window.dispatchEvent(new CustomEvent('marker-saved', { detail: { urlId: markerData.urlId } }));
            // Naming is the last step of creating a marker, so hand the panel
            // back to hover: it stays open while the pointer is still on it and
            // closes when that leaves, rather than holding focus - and staying
            // open - until something elsewhere is pressed. Not on touch, which
            // has no hover to hand it to.
            if (!this._isTouch) this._selectMarker(null);
        };

        /**
         * Escape, or clicking away. Normally that just leaves the id as it was -
         * but abandoning a brand-new marker's first edit abandons the marker
         * itself: dropping one is a commit-or-cancel gesture, so a marker you
         * never got round to naming does not stay behind.
         */
        const discard = () => {
            // Staying within the marker just closes the editor - the rows, the
            // options and the feature tables all have to remain reachable on a
            // marker that has not been named yet.
            if (!pressWasInside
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
            sizeToContent();
            endEdit();
        };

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
            sizeToContent();
            syncValidity();
        });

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
        const wireEditAction = (button, run) => {
            ['mousedown', 'touchstart'].forEach(type => {
                button.addEventListener(type, (e) => e.preventDefault());
            });
            const handler = (e) => {
                e.stopPropagation();
                run();
            };
            button.addEventListener('click', handler);
            button.addEventListener('touchend', handler);
        };

        wireEditAction(saveBtn, save);
        wireEditAction(clearBtn, () => {
            input.value = '';
            sizeToContent();
            input.focus();
        });
        wireEditAction(deleteBtn, () => {
            endEdit();
            this.removeMarker(markerId);
        });

        input.addEventListener('blur', () => {
            // endEdit clears this first, so a blur it triggers itself is inert
            // and cannot discard on top of a save.
            if (el.dataset.idEditing !== '1') return;
            discard();
        });

        input.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                save();
            } else if (e.key === 'Escape') {
                e.preventDefault();
                // An explicit cancel, whatever was last pressed.
                pressWasInside = false;
                discard();
            }
        });
    },
};
