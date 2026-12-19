import { describe, it, expect } from 'vitest';
import { mapboxRefusal } from '../mapbox-token-warning.js';

describe('Mapbox token refusal warning', () => {
    it('recognises refused and rate-limited Mapbox requests', () => {
        expect(mapboxRefusal({ status: 403, url: 'https://api.mapbox.com/v4/mapbox.satellite/1/0/0.jpg?access_token=pk.x' })?.status).toBe(403);
        expect(mapboxRefusal({ status: 401, url: 'https://api.mapbox.com/styles/v1/mapbox/streets-v12' })?.status).toBe(401);
        expect(mapboxRefusal({ status: 429, url: 'https://a.tiles.mapbox.com/v4/x.pbf' })?.status).toBe(429);
    });

    it('ignores other hosts, other statuses and missing errors', () => {
        expect(mapboxRefusal({ status: 404, url: 'https://backend.geonetra.tech/cog/tiles/1/0/0' })).toBeNull();
        expect(mapboxRefusal({ status: 403, url: 'https://notmapbox.com.evil.example/x' })).toBeNull();
        expect(mapboxRefusal({ status: 404, url: 'https://api.mapbox.com/v4/x.pbf' })).toBeNull();
        expect(mapboxRefusal(undefined)).toBeNull();
    });
});
