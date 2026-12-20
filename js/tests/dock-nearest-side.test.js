import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { dockSide } from '../map-marker-manager.js';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const moduleDir = path.join(rootDir, 'js/map-marker-manager');
const src = [path.join(rootDir, 'js/map-marker-manager.js'), ...fs.readdirSync(moduleDir).map(file => path.join(moduleDir, file))]
    .map(file => fs.readFileSync(file, 'utf8')).join('\n');

describe('docked marker panels dock on the side nearer their point', () => {
    it('picks the left column for points in the left half and the right column otherwise', () => {
        expect(dockSide(0, 1600)).toBe('left');
        expect(dockSide(799, 1600)).toBe('left');
        expect(dockSide(800, 1600)).toBe('right');
        expect(dockSide(1599, 1600)).toBe('right');
    });

    it('keeps a side per marker once docked and clears it on undock', () => {
        expect(src).toMatch(/m\.dockSide \|\|= dockSide\(/);
        expect(src).toMatch(/m\.docked = false;\s*m\.dockSide = null;/);
    });

    it('lays out, scrolls and reorders each column on its own', () => {
        expect(src).toMatch(/_layoutDockColumn\(side, column, geometry/);
        expect(src).not.toMatch(/this\._dockGeometry\b/);
        expect(src).not.toMatch(/this\._dockLayout\b/);
        expect(src).not.toMatch(/this\._dockMaxScroll\b/);
    });
});
