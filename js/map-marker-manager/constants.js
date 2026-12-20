// These thumbnails are written into rows that are buttons themselves, and a button can't hold one (the change badge)
export const plainThumbnail = (thumbnail) => {
    thumbnail?.querySelectorAll('.layer-change-badge').forEach(badge => badge.remove());
    return thumbnail;
};

// Raster layer types whose tiles carry a baked-in colormap rather than
// vector properties — the only types a legendMap (see docs/API.md) can
// label via pixel-color matching.
export const RASTER_INSPECTABLE_TYPES = new Set(['tms', 'wmts', 'wms', 'cog']);

export const FEATURE_THUMBNAIL_SIZE = 28;
export const FEATURE_HERO_THUMBNAIL_SIZE = 72;

// Vector formats map-export.html offers that can write a single selected
// feature (see MapExportControl._handleExport's customSelectedFeatures).
export const GEOLIBRE_EXPORT_FORMAT = {
    value: 'geolibre',
    label: 'GeoLibre',
    icon: 'box-arrow-up-right',
    description: 'Web GIS for data analysis and processing'
};

export const FEATURE_EXPORT_FORMATS = [
    { value: 'geojson', label: 'GeoJSON', icon: 'filetype-json', description: 'For web development and GIS software' },
    { value: 'kml', label: 'KML', icon: 'filetype-xml', description: 'For Google Earth and mapping apps' },
    { value: 'csv', label: 'GeoCSV', icon: 'filetype-csv', description: 'For Excel and spreadsheets, with the feature\'s attributes and coordinates' },
    { value: 'dxf', label: 'DXF', icon: 'file-earmark-ruled', description: 'For AutoCAD and CAD software' }
];

// A raster pixel has no feature geometry to write; what can be exported is
// the raster layer itself, over the whole current view (see raster-layer-export.js).
export const RASTER_EXPORT_FORMATS = [
    { value: 'geotiff', label: 'GeoTIFF', icon: 'filetype-tiff', description: 'Georeferenced raster of the current view, this layer only' },
    { value: 'jpeg', label: 'JPEG', icon: 'filetype-jpg', description: 'Image of the current view at 100% quality, this layer only' }
];

// How long to ignore map clicks after a touch marker/balloon drag ends. Covers
// the browser's phantom click (fired from touch-to-mouse-event emulation,
// which mapbox-gl's Marker never suppresses — see `_suppressClickUntil` in
// MapFeatureStateManager) plus this app's own 60ms touchend tap-fallback timer.
export const MARKER_DRAG_CLICK_SUPPRESS_MS = 400;

// Nominatim's usage policy: no more than one request a second per origin.
export const ADDRESS_LOOKUP_GAP_MS = 1100;

// How long a feature row's hover preview (its filter and layer isolation)
// outlives the cursor leaving it, long enough to cross the gap to the next
// row without the map flashing back in between - see _endRowHover. Matches
// the same deferral in layer-stack-strip.js.
export const ROW_HOVER_END_DELAY_MS = 60;

// Gap between the id label and the actions beside it.
export const MARKER_ACTION_ROW_GAP = 4;

// How far the panel sits from the point it describes, leaving room for the
// leader line that joins the two (see _syncMarkerLeader).
export const MARKER_ANCHOR_GAP = 16;

// The panel's rounded corners - all but the one the leader line meets, which is
// squared off so the line reads as running into the panel.
export const MARKER_CORNER_RADIUS = 0;

// Half-extent of the leader line's drawing surface, centred on the point. The
// panel can be dragged to either side of the point, so the line has to be able
// to run in any direction - and an outermost <svg> does not reliably paint
// outside its own viewport, `overflow: visible` or not. So the surface is big
// enough to contain any drag instead, with the point at its centre.
export const MARKER_LEADER_EXTENT = 1200;

// How wide the leader is where it meets the panel. It tapers to nothing at the
// point itself, so the join reads as a speech-bubble tail rather than a wire.
export const MARKER_LEADER_WIDTH = 4;

// How wide the tail's invisible grab area is - a 4px triangle is too fine to
// aim at, so it is stroked transparently out to something a pointer can hit.
export const MARKER_LEADER_GRAB = 12;

// How far inside the panel the tail's base sits. The panel paints over the tail
// (it comes later in the DOM and is positioned), so tucking the base under the
// corner hides the base's own corners: the tail reads as emerging from the
// panel's edge rather than as a triangle parked against it.
export const MARKER_LEADER_INSET = 3;

// The panel's surface, shared with the tail that carries it back to its point so
// the two read as one callout. Matches the map console's surface, since docked
// panels hang beneath it as its Explore list. Translucent so the map
// underneath still reads through a collapsed chip - MARKER_PANEL_BG_ACTIVE
// (see _syncMarkerContent) opts a selected/hovered/edited panel into a more
// opaque fill instead, since that's the one actually being read.
export const MARKER_PANEL_BG_RGB = '17, 24, 39'; // #111827, the map console's surface (css/map-console.css)
export const MARKER_PANEL_BG = `rgba(${MARKER_PANEL_BG_RGB}, 0.82)`;
export const MARKER_PANEL_BG_ACTIVE = `rgba(${MARKER_PANEL_BG_RGB}, 0.96)`;
export const MARKER_PANEL_BORDER = 'rgba(255, 255, 255, 0.26)'; // --console-line-strong
export const MARKER_SELECTED_BORDER = '#facc15';

// Space between the map control bar and a marker panel docked beneath it.
export const MARKER_DOCK_GAP = 8;
// Separator between rows inside the panel (see _buildMarkerSummaryHTML) - the
// same hairline the console's own lists use.
export const MARKER_ROW_BORDER = 'var(--console-line)';

// The panel's resting shadow, the console's own - unaffected by hover/selection, see MARKER_GLOW_FILTER below.
export const MARKER_PANEL_SHADOW = 'var(--console-shadow)';

// A summary row or property row while it is the one open/picked - the console
// list's raised row (css/map-console.css) rather than a blue fill, since blue
// there only ever means a link or focus.
export const MARKER_ROW_ACTIVE_BG = 'var(--console-raised)';

// Hover/selected halo, the same yellow used for a hovered/selected feature
// everywhere else in the app (see the feature-state "hover"/"selected" colors
// in config/_defaults.json), so a marker being read glows the same way the
// feature it describes would.
//
// Applied as a `filter` on the marker element as a whole - the panel and the
// tail together - rather than as a `box-shadow` on the panel alone. The tail
// is a separate sibling that the panel already paints over (see
// _buildMarkerLeaderHTML's comment on MARKER_LEADER_INSET), so a box-shadow
// on the panel alone would sit in front of the tail and cut across it right
// where they meet. A `filter` is computed from the rendered result of the
// whole element it's applied to - tail and panel together, exactly as
// stacked - and painted behind that result, so the glow reads as one outline
// around the combined silhouette with the tail sitting in front of it, the
// same as everything else. Layered at two tight radii - a thin crisp edge
// plus a touch of soft falloff - so it reads as a subtle shadow rather than
// a glow.
export const MARKER_GLOW_FILTER = [
    'drop-shadow(0 0 1px rgba(255, 255, 0, 0.8))',
    'drop-shadow(0 0 2px rgba(255, 255, 0, 0.4))'
].join(' ');

// Height of the id header row, used to place things that sit below it without
// having to measure a marker that may not be laid out yet. Approximate, like
// the row itself: the header's own padding (see _buildMarkerMenuHeaderHTML)
// matches .shortcut-menu-item's 8px/10px so the label reads at the same size
// as the feature rows beneath it.
export const MARKER_ID_ROW_HEIGHT = 36;

// What the panel widens to once it opens into a menu. Matches .shortcut-menu's
// own min-width (css/styles.css) so the two read as the same kind of surface.
export const MARKER_MENU_MIN_WIDTH = 220;

// Cap on the marker menu body's height once it's open, so a marker with many
// selected features (or one with its accordion details expanded) scrolls
// internally instead of growing past the edge of the viewport - vh-relative
// so it adapts to a small/mobile screen, with a pixel ceiling so it doesn't
// stretch absurdly tall on a big desktop display.
export const MARKER_BODY_MAX_HEIGHT = 'min(60vh, 420px)';

// Mapbox gives marker elements no z-index of their own, so they stack in DOM
// order and a marker added later covers one added earlier. The one being read
// comes forward instead: hover wins over selection, so the marker actually
// under the pointer is always the one on top.
export const MARKER_Z_HOVERED = 3;
export const MARKER_Z_SELECTED = 2;

/**
 * How a `markers=` id reads on screen. Ids allow no spaces (see
 * shorthand-id-utils.js), so a name that had them is stored with underscores -
 * but "Assagao_Survey_17_1" is the storage form, not the name. Everywhere the
 * id is shown, and while it is being edited, underscores read as the spaces
 * they stand for; sanitizeId turns them back on the way in.
 */
export function idToLabel(urlId) {
    return String(urlId ?? '').replace(/_/g, ' ');
}

// Shown on the id badge in place of the real id until a fresh marker (a plain
// auto-numbered "1", "2", ... - see nextSerialId) is named for the first time.
// Also the signal _attachMarkerIdRowHandlers reads to let a single click open
// the editor directly, instead of the usual two-step arm-then-edit.
export const MARKER_ID_PLACEHOLDER = 'Save Location';
// The id badge's text color: muted while it is still showing the placeholder
// above, back to full brightness once it reads as a real name - see
// _buildMarkerMenuHeaderHTML's first render and endEdit's after-the-fact one.
export const MARKER_ID_TEXT_COLOR = '#f3f4f6';
export const MARKER_ID_MUTED_COLOR = '#6b7280';
// The id input's border at rest, and while its current text collides with
// another marker's id (see _attachMarkerIdRowHandlers's syncValidity).
export const MARKER_ID_INPUT_BORDER = '#374151';
export const MARKER_ID_ERROR_COLOR = '#ef4444';

/**
 * Which of a panel's corners faces its point, from where the panel has been
 * dragged to. The offset is that corner's position relative to the panel's
 * resting place beside the point, so a negative x means the panel lies to the
 * left of it - and the corner facing back is the opposite one.
 *
 * Only the two top corners are candidates, so a panel always grows downwards
 * from the corner its leader meets, whichever side of the point it sits on
 * (see _syncMarkerLeader).
 */
export function dockSide(x, width) {
    return x < width / 2 ? 'left' : 'right';
}

export function dockOrder(a, b) {
    return (Number(a.saved) - Number(b.saved)) || (a.dockSeq - b.dockSeq);
}

export function anchorFromOffset({ x = 0 } = {}) {
    return x < 0 ? 'top-right' : 'top-left';
}

// Width ceiling for the balloon and its id badge, whether collapsed to a chip
// or expanded into a menu (see labelStyle in _buildMarkerMenuHeaderHTML and
// _syncMarkerContent) - past it, a long id (a search-result one can run to 64
// characters, see shorthand-id-utils.labelToId) wraps onto another line
// rather than ellipsising or running off across the map.
export const MARKER_ID_MAX_WIDTH = 240;

// Wider ceiling for the balloon while the id is actively being edited: the
// header row also has to fit the save/delete/options buttons and the input's
// own clear icon alongside the textarea, which the ordinary MARKER_ID_MAX_WIDTH
// leaves it no room for (it works out to a textarea with no headroom to grow
// into at all before wrapping).
export const MARKER_ID_EDIT_MAX_WIDTH = 320;

// The id textarea's own max-width, sized to fit comfortably inside a balloon
// capped at MARKER_ID_EDIT_MAX_WIDTH alongside the header row's other
// furniture (the save/delete/options buttons and their gaps) - see
// _buildMarkerMenuHeaderHTML. Content-box (see "does not let padding eat into
// either label box" in map-marker-popup.test.js), so this is purely the text
// area itself - the icon-reserving padding-right and the rest of the
// textarea's own padding/border sit outside of it.
export const MARKER_ID_INPUT_MAX_WIDTH = 190;

// `data-badge-index` for the address row - the one summary chip shown when
// nothing was selected here (see _buildMarkerSummaryHTML). Real features index
// from 0, and -1 belonged to the coordinates badge that the address's own
// $coordinates field replaced, so the address takes -2.
export const ADDRESS_BADGE_INDEX = -2;

// Not a real layer: isolating it dims every overlay, leaving the basemap and the previewed address.
// A location's label sits this far right of its point (_renderDockedLeaders)
export const LOCATION_LABEL_GAP = 14;
export const ADDRESS_PREVIEW_ISOLATION = '__address-preview__';
