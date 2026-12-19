const STORAGE_KEY = 'amche.markerDockOffsets';
export const DOCK_GRIP_HEIGHT = 14;
const DOCK_GRIP_WIDTH = 48;

export function loadDockOffsets() {
    try {
        const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
        return stored && typeof stored === 'object' ? stored : {};
    } catch {
        return {};
    }
}

export function saveDockOffsets(offsets) {
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(offsets));
    } catch {}
}

export function clampDockPosition({ panelLeft, top, width }, bounds) {
    const maxLeft = Math.max(bounds.left, bounds.right - width);
    const maxTop = Math.max(bounds.top + DOCK_GRIP_HEIGHT, bounds.bottom - DOCK_GRIP_HEIGHT * 3);
    return {
        panelLeft: Math.min(Math.max(panelLeft, bounds.left), maxLeft),
        top: Math.min(Math.max(top, bounds.top + DOCK_GRIP_HEIGHT), maxTop)
    };
}

export function renderDockGrip(container, side, geometry, { onMove, onEnd, onReset }) {
    const selector = `:scope > .marker-dock-grip[data-side="${side}"]`;
    let grip = container.querySelector(selector);
    if (!geometry) {
        grip?.remove();
        return;
    }
    if (!grip) {
        grip = document.createElement('div');
        grip.className = 'marker-dock-grip';
        grip.dataset.side = side;
        grip.title = 'Drag to move these panels. Double-click to put them back.';
        grip.innerHTML = '<sl-icon name="grip-horizontal"></sl-icon>';
        attachDrag(grip, () => grip.handlers);
        container.appendChild(grip);
    }
    grip.handlers = { onMove, onEnd, onReset };
    const box = container.getBoundingClientRect();
    grip.style.cssText = `position:absolute;z-index:3;display:flex;align-items:center;justify-content:center;`
        + `left:${Math.round(geometry.panelLeft - box.left)}px;top:${Math.round(geometry.top - box.top - DOCK_GRIP_HEIGHT)}px;`
        + `width:${Math.min(DOCK_GRIP_WIDTH, Math.round(geometry.width))}px;height:${DOCK_GRIP_HEIGHT}px;cursor:grab;touch-action:none;`
        + 'background:rgba(17,24,39,0.92);color:rgba(243,244,246,0.68);font-size:14px;';
}

function attachDrag(grip, handlers) {
    const stop = (e) => e.stopPropagation();
    ['mousedown', 'touchstart', 'click', 'wheel'].forEach(type => grip.addEventListener(type, stop));
    grip.addEventListener('dblclick', (e) => {
        e.stopPropagation();
        e.preventDefault();
        handlers().onReset();
    });
    grip.addEventListener('pointerdown', (down) => {
        if (down.button > 0) return;
        down.stopPropagation();
        down.preventDefault();
        grip.style.cursor = 'grabbing';
        let frame = null;
        let last = down;
        let moved = false;
        const move = (e) => {
            last = e;
            moved ||= Math.hypot(e.clientX - down.clientX, e.clientY - down.clientY) >= 4;
            if (frame) return;
            frame = requestAnimationFrame(() => {
                frame = null;
                handlers().onMove(last.clientX - down.clientX, last.clientY - down.clientY);
            });
        };
        const end = () => {
            window.removeEventListener('pointermove', move, true);
            window.removeEventListener('pointerup', end, true);
            window.removeEventListener('pointercancel', end, true);
            if (frame) cancelAnimationFrame(frame);
            grip.style.cursor = 'grab';
            if (moved) {
                const swallow = (e) => { e.stopPropagation(); e.preventDefault(); };
                document.addEventListener('click', swallow, true);
                setTimeout(() => document.removeEventListener('click', swallow, true), 0);
            }
            handlers().onMove(last.clientX - down.clientX, last.clientY - down.clientY);
            handlers().onEnd();
        };
        window.addEventListener('pointermove', move, true);
        window.addEventListener('pointerup', end, true);
        window.addEventListener('pointercancel', end, true);
    });
}
