import { MapContextMessagesControl } from '../map-context-messages-control.js';

export const notesMethods = {
    /**
     * Finds the notes layer's group index in map-layer-controls' _state.groups.
     * The shared 'notes' layer (defined once in index.atlas.json) keeps its bare
     * `id` there but is referenced elsewhere as 'index-notes' via `_prefixedId` —
     * match on either, plus `_originalId`, mirroring shortcut-menu.js's
     * `_getGroupElement`.
     */
    _getNotesGroupIndex() {
        const groups = window.layerControl?._state?.groups;
        if (!groups) return -1;
        return groups.findIndex(g => g.id === 'notes' || g._prefixedId === 'index-notes' || g._originalId === 'notes');
    },

    /**
     * Whether the notes layer is currently toggled on — same checkbox-based
     * check as `_isLayerActive`/shortcut-menu.js's `_isLayerVisible`, so the
     * comment box's activation state always matches what actually toggled the
     * layer on (the sidebar checkbox or the shortcut menu's "Comments" item).
     */
    _isNotesLayerActive() {
        const groupIndex = this._getNotesGroupIndex();
        if (groupIndex === -1) return false;
        return this._isLayerActive(groupIndex);
    },

    /**
     * The notes layer's active config (if currently toggled on), used to
     * resolve its exact layerId for excluding it from the "N more layers"
     * summary even when no notes feature was clicked (empty comment case).
     */
    _getActiveNotesLayer() {
        const groupIndex = this._getNotesGroupIndex();
        if (groupIndex === -1 || !this._isLayerActive(groupIndex)) return null;
        return window.layerControl._state.groups[groupIndex] || null;
    },

    /**
     * Finds the clicked feature (if any) that belongs to a writable notes-style
     * CSV layer — the one the special "Comment" rendering edits in place.
     */
    _findNoteEntry(features) {
        return (features || []).find(f => {
            const layerConfig = this._stateManager.getLayerConfig(f.layerId);
            return layerConfig?.type === 'csv' && (layerConfig.saveUrl || window.GOOGLE_SHEETS_SAVE_URL);
        });
    },

    /**
     * Format a note's ISO timestamp for display below the comment input:
     * "Added at 11:35 AM" if it was added today, otherwise "Added on 29 May 2026".
     */
    _formatCommentDate(isoString) {
        if (!isoString) return '';
        const date = new Date(isoString);
        if (isNaN(date.getTime())) return '';

        const now = new Date();
        const isSameDay = date.getFullYear() === now.getFullYear() &&
            date.getMonth() === now.getMonth() &&
            date.getDate() === now.getDate();

        if (isSameDay) {
            const time = date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true });
            return `Added at ${time}`;
        }

        const dateStr = date.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
        return `Added on ${dateStr}`;
    },

    /**
     * Every marker balloon leads with an inline "Comment" box in place of the
     * notes layer's normal badge, prefilled from a notes-layer feature already
     * selected at this point (if any) so an existing note is editable in place
     * instead of behind a separate form. Only shown while the notes layer
     * itself is active.
     */
    _buildCommentSectionHTML(noteEntry) {
        if (!this._isNotesLayerActive()) return '';

        const existingValue = String(noteEntry?.feature?.properties?.notes || '');
        const dateLabel = this._formatCommentDate(noteEntry?.feature?.properties?.timestamp);

        return `
            <div class="marker-comment-section" style="
                width: 100%;
                box-sizing: border-box;
                padding-bottom: 4px;
                margin-bottom: 4px;
                border-bottom: 1px solid var(--console-line);
            ">
                <span style="font-size: 10.5px; line-height: 1.1; font-weight: 700; color: var(--console-ink-3); text-transform: uppercase; letter-spacing: 0.1em; display: block; margin-bottom: 4px;">Comment</span>
                <textarea class="marker-comment-input" rows="1" placeholder="Add a comment..." style="
                    display: block;
                    width: 100%;
                    max-width: 100%;
                    box-sizing: border-box;
                    background: var(--console-raised);
                    color: var(--console-ink);
                    border: 1px solid var(--console-line-strong);
                    border-radius: 0;
                    padding: 6px 8px;
                    font-size: 12px;
                    font-family: inherit;
                    resize: none;
                    overflow: hidden;
                    line-height: 1.3;
                    cursor: text;
                ">${this._escapeHtml(existingValue)}</textarea>
                ${dateLabel ? `<span class="marker-comment-date" style="display: block; margin-top: 3px; font-size: 11px; color: var(--console-ink-3);">${this._escapeHtml(dateLabel)}</span>` : ''}
                <button type="button" class="marker-comment-save-btn" style="
                    display: none;
                    width: 100%;
                    margin-top: 4px;
                    background: var(--console-raised);
                    border: 1px solid var(--console-line-strong);
                    color: var(--console-ink);
                    padding: 6px 0;
                    border-radius: 0;
                    font-size: 12px;
                    font-weight: 600;
                    cursor: pointer;
                ">Save</button>
            </div>
        `;
    },

    /**
     * Wires the comment box that leads every marker balloon: auto-grows with
     * its content, reveals a Save button only once the text actually changes
     * from what was prefilled, and writes through to the notes sheet exactly
     * like the old "Add Note" popup form did.
     *
     * Editing an existing note (`noteEntry` set) updates that row in place —
     * matched server-side by its original latitude/longitude/timestamp, which
     * are unique per note — instead of appending a duplicate row.
     */
    _attachCommentSectionHandlers(el, lngLat, noteEntry) {
        const section = el.querySelector('.marker-comment-section');
        const textarea = section?.querySelector('.marker-comment-input');
        const saveBtn = section?.querySelector('.marker-comment-save-btn');
        if (!section || !textarea || !saveBtn) return;

        const existingProps = noteEntry?.feature?.properties;
        const match = existingProps ? {
            latitude: existingProps.latitude,
            longitude: existingProps.longitude,
            timestamp: existingProps.timestamp
        } : null;

        let originalValue = textarea.value;

        const resize = () => {
            textarea.style.height = 'auto';
            textarea.style.height = `${textarea.scrollHeight}px`;
        };
        resize();

        // The marker balloon itself is draggable; typing/clicking in the comment
        // box must not trigger that drag.
        ['mousedown', 'click'].forEach(type => {
            textarea.addEventListener(type, (e) => e.stopPropagation());
            saveBtn.addEventListener(type, (e) => e.stopPropagation());
        });

        textarea.addEventListener('input', () => {
            resize();
            const changed = textarea.value.trim() !== originalValue.trim();
            saveBtn.style.display = changed ? 'block' : 'none';
            if (changed) {
                saveBtn.disabled = false;
                saveBtn.textContent = 'Save';
            }
        });

        saveBtn.addEventListener('click', async () => {
            const notes = textarea.value.trim();
            if (!notes) return;

            const layerConfig = this._getWritableNotesLayer();
            const saveUrl = layerConfig?.saveUrl || window.GOOGLE_SHEETS_SAVE_URL;
            if (!saveUrl) {
                saveBtn.textContent = 'Click to Retry';
                return;
            }

            saveBtn.disabled = true;
            saveBtn.textContent = 'Saving…';

            try {
                const { saveRow, captureMapContext } = await import('../google-sheets-writer.js');
                await saveRow({
                    saveUrl,
                    url: layerConfig.url,
                    match,
                    values: match
                        ? { notes }
                        : {
                            latitude: lngLat.lat,
                            longitude: lngLat.lng,
                            notes,
                            timestamp: new Date().toISOString(),
                            ...captureMapContext()
                        }
                });

                originalValue = notes;
                saveBtn.style.display = 'none';
                MapContextMessagesControl.show('Comment saved', { duration: 3000 });

                const api = this._mapboxAPI || window.layerControl?._mapboxAPI;
                if (api?.refreshLayerNow) {
                    setTimeout(() => api.refreshLayerNow(layerConfig.id, layerConfig), 2000);
                }
            } catch (error) {
                console.error('[MapMarkerManager] Failed to save comment:', error);
                saveBtn.disabled = false;
                saveBtn.textContent = 'Click to Retry';
            }
        });
    },

    // Only layers configured for write-back (a saveUrl, or a global default) can receive notes.
    _getWritableNotesLayer() {
        const groups = window.layerControl?._state?.groups || [];
        const csvLayers = groups.filter(g => g.type === 'csv' && (g.saveUrl || window.GOOGLE_SHEETS_SAVE_URL));
        return csvLayers.find(g => g.id === 'notes') || csvLayers[0] || null;
    },

    /**
     * Focuses a marker's comment input, e.g. right after the shortcut menu's
     * "Comments" action creates or locates the marker for a given location.
     */
    focusCommentInput(markerId) {
        const textarea = this._markers.get(markerId)?.marker?.getElement()?.querySelector('.marker-comment-input');
        if (!textarea) return;
        textarea.focus();
        const len = textarea.value.length;
        textarea.setSelectionRange(len, len);
    },
};
