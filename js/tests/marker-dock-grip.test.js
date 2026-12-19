// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest';
import { clampDockPosition, loadDockOffsets, saveDockOffsets, DOCK_GRIP_HEIGHT } from '../marker-dock-grip.js';

const bounds = { left: 8, right: 1592, top: 8, bottom: 892 };

describe('movable marker dock', () => {
    beforeEach(() => localStorage.clear());

    it('keeps a dragged column and its grip inside the map', () => {
        expect(clampDockPosition({ panelLeft: -500, top: -500, width: 300 }, bounds))
            .toEqual({ panelLeft: 8, top: 8 + DOCK_GRIP_HEIGHT });
        expect(clampDockPosition({ panelLeft: 5000, top: 5000, width: 300 }, bounds))
            .toEqual({ panelLeft: 1292, top: 892 - DOCK_GRIP_HEIGHT * 3 });
        expect(clampDockPosition({ panelLeft: 400, top: 300, width: 300 }, bounds))
            .toEqual({ panelLeft: 400, top: 300 });
    });

    it('remembers each column\'s offset and survives bad stored data', () => {
        expect(loadDockOffsets()).toEqual({});
        saveDockOffsets({ right: { dx: -400, dy: 300 } });
        expect(loadDockOffsets()).toEqual({ right: { dx: -400, dy: 300 } });
        localStorage.setItem('amche.markerDockOffsets', '{not json');
        expect(loadDockOffsets()).toEqual({});
    });
});