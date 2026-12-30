/*
 * Admin console table column resizing
 * -----------------------------------
 * Reusable column-width resizing for every `.data-table` in the admin console
 * (points / logs / recycle bin / users / dashboard detail modal / future tables).
 *
 * - Pointer events only (mouse + touch + pen), no mouse/touch duplication.
 * - Widths are kept per table in localStorage (guarded, corrupt data ignored).
 * - Dragging never triggers header click sorting: pointerdown stops propagation
 *   and clicks on the header are swallowed right after a drag.
 * - Keyboard accessible: handles are focusable separators, ArrowLeft/ArrowRight
 *   resize by 12px (48px with Shift).
 * - Minimum column width 60px; wide tables get a local horizontal scroll area.
 *
 * Integration: <script src="js/admin-table-resize.js?v=..."></script>
 *              <link rel="stylesheet" href="css/admin-table-resize.css?v=...">
 * The stylesheet is optional but recommended (handle + drag cursor visuals).
 */
(function (root, factory) {
    'use strict';

    var api = factory();
    if (typeof module !== 'undefined' && module.exports) {
        module.exports = api;
    }
    if (root && root.document && !root.AdminTableResize) {
        root.AdminTableResize = api.createResizer(root, root.document);
        api.autoInit(root, root.document, root.AdminTableResize);
    }
})(typeof window !== 'undefined' ? window : null, function () {
    'use strict';

    var MIN_WIDTH = 60;
    var MAX_WIDTH = 4000;
    var KEYBOARD_STEP = 12;
    var CLICK_SUPPRESS_MS = 350;
    var DRAG_THRESHOLD = 2;
    var SCAN_DELAY = 40;
    var STORAGE_KEY = 'gisApp.adminTableColumns.v1';
    var HANDLE_CLASS = 'table-resize-handle';
    var TABLE_CLASS = 'is-column-resizable';
    var WRAP_CLASS = 'table-resize-scroll';
    var BODY_DRAG_CLASS = 'is-column-resizing';

    /* ------------------------------------------------------------------ *
     * Pure helpers (also exported for tests)
     * ------------------------------------------------------------------ */

    function clampWidth(value, min, max) {
        var lo = typeof min === 'number' ? min : MIN_WIDTH;
        var hi = typeof max === 'number' ? max : MAX_WIDTH;
        var num = typeof value === 'number' ? value : parseFloat(value);
        if (!isFinite(num)) return null;
        return Math.round(Math.min(hi, Math.max(lo, num)));
    }

    function headerLabel(cell) {
        if (!cell) return '';
        var text = String(cell.textContent == null ? '' : cell.textContent)
            .replace(/\s+/g, ' ')
            .trim();
        if (text) return text;
        if (cell.getAttribute) {
            return cell.getAttribute('aria-label') || cell.getAttribute('data-label') || '';
        }
        return '';
    }

    function tableKey(table, labels) {
        if (!table) return 'cols:';
        var explicit = table.id || (table.dataset && table.dataset.tableResizeKey) || '';
        if (explicit) return 'id:' + explicit;
        return 'cols:' + (labels || []).join('\u001f');
    }

    function parseStoredWidths(entry, labels) {
        if (!entry || typeof entry !== 'object' || !Array.isArray(entry.widths)) return null;
        var widthList = labels || [];
        if (entry.widths.length !== widthList.length) return null;
        if (Array.isArray(entry.labels)) {
            if (entry.labels.length !== widthList.length) return null;
            // A single label may legitimately change (dashboard detail's dynamic
            // time column); more than that means the table was redesigned.
            var mismatches = 0;
            for (var i = 0; i < widthList.length; i += 1) {
                if (entry.labels[i] !== widthList[i]) mismatches += 1;
            }
            if (mismatches > 1) return null;
        }
        var widths = [];
        for (var j = 0; j < entry.widths.length; j += 1) {
            var width = clampWidth(entry.widths[j]);
            if (width === null) return null;
            widths.push(width);
        }
        return widths;
    }

    function safeStorage(win) {
        try {
            var storage = win && win.localStorage;
            if (!storage) return null;
            var probe = '__table_resize_probe__';
            storage.setItem(probe, '1');
            storage.removeItem(probe);
            return storage;
        } catch (err) {
            return null;
        }
    }

    function readStoredMap(storage) {
        if (!storage) return {};
        try {
            var raw = storage.getItem(STORAGE_KEY);
            if (!raw) return {};
            var parsed = JSON.parse(raw);
            if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
            return parsed;
        } catch (err) {
            return {};
        }
    }

    function writeStoredMap(storage, map) {
        if (!storage) return false;
        try {
            storage.setItem(STORAGE_KEY, JSON.stringify(map));
            return true;
        } catch (err) {
            return false;
        }
    }

    function isRegistrableTable(table) {
        if (!table || table.nodeType !== 1) return false;
        if (!table.classList || !table.classList.contains) return false;
        return table.classList.contains('data-table');
    }

    /* ------------------------------------------------------------------ *
     * Resizer factory (DOM bound, injectable window/document for tests)
     * ------------------------------------------------------------------ */

    function createResizer(win, doc, options) {
        var opts = options || {};
        var storage = opts.storage !== undefined ? opts.storage : safeStorage(win);
        var states = new Map();
        var observer = null;
        var scanTimer = null;
        var activeDrag = null;
        var started = false;
        var instance = {
            MIN_WIDTH: MIN_WIDTH,
            MAX_WIDTH: MAX_WIDTH,
            STORAGE_KEY: STORAGE_KEY,
            attach: attach,
            attachAll: attachAll,
            refresh: refresh,
            getWidths: getWidths,
            setColumnWidth: setColumnWidth,
            reset: reset,
            destroy: destroy
        };

        function clamp(value) {
            return clampWidth(value, MIN_WIDTH, MAX_WIDTH);
        }

        function headerRow(table) {
            if (table.tHead && table.tHead.rows && table.tHead.rows[0]) return table.tHead.rows[0];
            return table.querySelector ? table.querySelector('thead tr') : null;
        }

        function headerCells(table) {
            var row = headerRow(table);
            if (!row) return [];
            var cells = row.cells || row.children || [];
            return Array.prototype.slice.call(cells).filter(function (cell) {
                return cell && cell.tagName === 'TH';
            });
        }

        function labelsOf(table) {
            return headerCells(table).map(headerLabel);
        }

        function computedStyle(el) {
            try {
                if (typeof win.getComputedStyle === 'function') return win.getComputedStyle(el);
            } catch (err) { /* ignore */ }
            return null;
        }

        function isCellHidden(cell) {
            var style = computedStyle(cell);
            return !!(style && style.display === 'none');
        }

        function parentScrollsX(el) {
            if (!el) return false;
            var style = computedStyle(el);
            if (!style) return false;
            return /(auto|scroll)/.test(style.overflowX || '');
        }

        function isAttached(table) {
            if (table.isConnected === true) return true;
            if (typeof table.isConnected === 'boolean') return table.isConnected;
            return !!(doc.body && typeof doc.body.contains === 'function' && doc.body.contains(table));
        }

        function ensureState(table) {
            var state = states.get(table);
            if (state) return state;
            state = {
                table: table,
                handles: [],
                labels: [],
                widths: null,
                storageKey: '',
                drag: null,
                wrapper: null,
                suppressUntil: 0,
                saveTimer: null
            };
            states.set(table, state);
            bindTableGuards(state);
            syncHeaders(state);
            loadStored(state);
            return state;
        }

        function attach(table) {
            if (!isRegistrableTable(table)) return null;
            return ensureState(table);
        }

        function refreshWidths() {
            states.forEach(function (state) {
                if (state.widths) applyWidths(state);
            });
        }

        function refresh() {
            attachAll();
            refreshWidths();
        }

        function attachAll() {
            if (!doc || typeof doc.querySelectorAll !== 'function') return 0;
            var tables = doc.querySelectorAll('.data-table');
            for (var i = 0; i < tables.length; i += 1) {
                var known = states.get(tables[i]);
                if (known) syncHeaders(known);
                else attach(tables[i]);
            }
            return tables.length;
        }

        /* ------------------------- header handles ------------------------- */

        function syncHeaders(state) {
            var table = state.table;
            var cells = headerCells(table);
            if (!cells.length) return;
            var labels = cells.map(headerLabel);
            var handlesIntact = state.handles.length === cells.length &&
                state.handles.every(function (handle, index) {
                    return !handle || handle.parentNode === cells[index];
                });
            var sameShape = handlesIntact &&
                state.labels.length === labels.length &&
                state.labels.every(function (label, index) { return label === labels[index]; });

            table.classList.add(TABLE_CLASS);
            state.labels = labels;
            state.storageKey = tableKey(table, labels);

            if (state.widths && state.widths.length !== cells.length) {
                state.widths = null;
            }
            if (sameShape && state.handles.length === cells.length) {
                refreshHandleAria(state);
                return;
            }

            // Header layout changed (table re-rendered / column added): rebuild handles.
            state.handles.forEach(function (handle) {
                if (handle && handle.parentNode) handle.parentNode.removeChild(handle);
            });
            state.handles = [];

            cells.forEach(function (cell, index) {
                cell.classList.add('is-resizable-column');
                if (index === cells.length - 1) {
                    state.handles.push(null); // last column has no trailing divider
                    return;
                }
                var handle = buildHandle(state, cell, index, labels[index]);
                cell.appendChild(handle);
                state.handles.push(handle);
            });

            if (state.widths) applyWidths(state);
        }

        function buildHandle(state, cell, index, label) {
            var handle = doc.createElement('span');
            handle.className = HANDLE_CLASS;
            handle.setAttribute('role', 'separator');
            handle.setAttribute('aria-orientation', 'vertical');
            handle.setAttribute('aria-valuemin', String(MIN_WIDTH));
            handle.setAttribute('aria-valuemax', String(MAX_WIDTH));
            handle.setAttribute('aria-valuenow', String(currentWidth(state, index) || ''));
            handle.setAttribute('aria-label', (label ? '调整「' + label + '」列宽' : '调整列宽') + '（左右方向键）');
            handle.setAttribute('title', '拖动调整列宽');
            handle.setAttribute('draggable', 'false');
            handle.tabIndex = 0;
            handle.addEventListener('pointerdown', function (event) {
                onPointerDown(event, state, index, handle);
            });
            handle.addEventListener('keydown', function (event) {
                onKeyDown(event, state, index);
            });
            handle.addEventListener('click', function (event) {
                // A handle is never a header action (sorting / select all).
                event.stopPropagation();
            });
            return handle;
        }

        function currentWidth(state, index) {
            if (!state.widths || typeof state.widths[index] !== 'number') return 0;
            return state.widths[index];
        }

        function refreshHandleAria(state) {
            state.handles.forEach(function (handle, index) {
                if (!handle) return;
                var width = currentWidth(state, index);
                handle.setAttribute('aria-valuenow', width ? String(width) : '');
            });
        }

        /* --------------------------- measuring ---------------------------- */

        function measureWidths(state) {
            var cells = headerCells(state.table);
            if (!cells.length) return null;
            var widths = [];
            var measurable = false;
            cells.forEach(function (cell) {
                var rect = cell.getBoundingClientRect ? cell.getBoundingClientRect() : null;
                var width = rect && rect.width ? rect.width : (cell.offsetWidth || 0);
                if (width > 0) measurable = true;
                widths.push(width > 0 ? clamp(width) : MIN_WIDTH);
            });
            if (!measurable) return null;
            return widths;
        }

        function ensureWidths(state) {
            if (state.widths && state.widths.length) return state.widths;
            var measured = measureWidths(state);
            if (!measured) return null;
            state.widths = measured;
            return state.widths;
        }

        /* --------------------------- rendering ---------------------------- */

        function applyWidths(state) {
            var cells = headerCells(state.table);
            var widths = state.widths;
            if (!widths || !cells.length) return;
            var total = 0;
            cells.forEach(function (cell, index) {
                var width = widths[index];
                if (typeof width === 'number' && width > 0) {
                    cell.style.width = width + 'px';
                    cell.style.minWidth = width + 'px';
                    cell.style.maxWidth = width + 'px';
                    if (!isCellHidden(cell)) total += width;
                }
            });
            var table = state.table;
            table.style.tableLayout = 'fixed';
            if (total > 0) table.style.width = total + 'px';
            refreshHandleAria(state);
            syncScroll(state, total);
        }

        function sumWidths(state) {
            var cells = headerCells(state.table);
            var widths = state.widths || [];
            var total = 0;
            cells.forEach(function (cell, index) {
                var width = widths[index];
                if (typeof width === 'number' && width > 0 && !isCellHidden(cell)) total += width;
            });
            return total;
        }

        function availableWidth(state) {
            if (state.wrapper && typeof state.wrapper.clientWidth === 'number' && state.wrapper.clientWidth > 0) {
                return state.wrapper.clientWidth;
            }
            var parent = state.table.parentNode;
            if (!parent || typeof parent.clientWidth !== 'number' || parent.clientWidth <= 0) return 0;
            var client = parent.clientWidth;
            var style = computedStyle(parent);
            if (style) {
                // clientWidth includes padding; the table only has the content box.
                var padLeft = parseFloat(style.paddingLeft) || 0;
                var padRight = parseFloat(style.paddingRight) || 0;
                var content = client - padLeft - padRight;
                if (content > 0) return content;
            }
            return client;
        }

        function syncScroll(state, total) {
            var width = typeof total === 'number' ? total : sumWidths(state);
            if (!width) return;
            var available = availableWidth(state);
            if (!available) return;
            if (width > available + 1) ensureWrapper(state);
        }

        function ensureWrapper(state) {
            if (state.wrapper) return;
            var table = state.table;
            var parent = table.parentNode;
            if (!parent || typeof parent.insertBefore !== 'function') return;
            if (parent.classList && parent.classList.contains(WRAP_CLASS)) {
                state.wrapper = parent;
                return;
            }
            if (parentScrollsX(parent)) return; // parent already scrolls horizontally
            var wrapper = doc.createElement('div');
            wrapper.className = WRAP_CLASS;
            parent.insertBefore(wrapper, table);
            wrapper.appendChild(table);
            state.wrapper = wrapper;
        }

        function unwrap(state) {
            var wrapper = state.wrapper;
            if (!wrapper || !wrapper.parentNode) {
                state.wrapper = null;
                return;
            }
            var parent = wrapper.parentNode;
            parent.insertBefore(state.table, wrapper);
            parent.removeChild(wrapper);
            state.wrapper = null;
        }

        /* --------------------------- persistence -------------------------- */

        function loadStored(state) {
            var map = readStoredMap(storage);
            var entry = map[state.storageKey];
            var widths = parseStoredWidths(entry, state.labels);
            if (!widths) return;
            state.widths = widths.map(clamp);
            applyWidths(state);
        }

        function persist(state) {
            if (!state.widths || !state.storageKey) return;
            var map = readStoredMap(storage);
            map[state.storageKey] = {
                labels: state.labels.slice(),
                widths: state.widths.map(function (width) { return clamp(width); }),
                updatedAt: Date.now()
            };
            writeStoredMap(storage, map);
        }

        function schedulePersist(state) {
            if (state.saveTimer) {
                clearTimeout(state.saveTimer);
                state.saveTimer = null;
            }
            state.saveTimer = setTimeout(function () {
                state.saveTimer = null;
                persist(state);
            }, 180);
        }

        /* ----------------------------- dragging --------------------------- */

        function onPointerDown(event, state, index, handle) {
            if (!event) return;
            if (activeDrag) return; // one pointer at a time, even across tables
            if (event.button != null && event.button !== 0) return;
            if (event.isPrimary === false) return;
            event.preventDefault();
            event.stopPropagation();
            var widths = ensureWidths(state);
            if (!widths) return;
            syncScroll(state, sumWidths(state));
            state.drag = {
                pointerId: event.pointerId,
                index: index,
                startX: event.clientX,
                startWidth: widths[index],
                moved: false,
                handle: handle
            };
            activeDrag = state;
            try {
                if (handle.setPointerCapture && event.pointerId != null) {
                    handle.setPointerCapture(event.pointerId);
                }
            } catch (err) { /* pointer capture is best effort */ }
            if (doc.body && doc.body.classList) doc.body.classList.add(BODY_DRAG_CLASS);
            if (handle.classList) handle.classList.add('is-active');
            doc.addEventListener('pointermove', onPointerMove, true);
            doc.addEventListener('pointerup', onPointerUp, true);
            doc.addEventListener('pointercancel', onPointerUp, true);
        }

        function onPointerMove(event) {
            var state = activeDrag;
            if (!state || !state.drag) return;
            if (event.pointerId != null && state.drag.pointerId != null &&
                event.pointerId !== state.drag.pointerId) return;
            if (event.cancelable) event.preventDefault();
            var delta = event.clientX - state.drag.startX;
            if (Math.abs(delta) >= DRAG_THRESHOLD) state.drag.moved = true;
            var next = clamp(state.drag.startWidth + delta);
            if (next === null || next === state.widths[state.drag.index]) return;
            state.widths[state.drag.index] = next;
            applyWidths(state);
        }

        function onPointerUp(event) {
            var state = activeDrag;
            if (!state || !state.drag) return;
            if (event && event.pointerId != null && state.drag.pointerId != null &&
                event.pointerId !== state.drag.pointerId) return;
            var moved = state.drag.moved;
            var changed = state.widths && state.widths[state.drag.index] !== state.drag.startWidth;
            finishDrag(state);
            if (moved) state.suppressUntil = Date.now() + CLICK_SUPPRESS_MS;
            if (changed) persist(state);
        }

        function finishDrag(state) {
            var drag = state.drag;
            state.drag = null;
            if (activeDrag === state) activeDrag = null;
            doc.removeEventListener('pointermove', onPointerMove, true);
            doc.removeEventListener('pointerup', onPointerUp, true);
            doc.removeEventListener('pointercancel', onPointerUp, true);
            if (doc.body && doc.body.classList) doc.body.classList.remove(BODY_DRAG_CLASS);
            if (drag && drag.handle) {
                if (drag.handle.classList) drag.handle.classList.remove('is-active');
                try {
                    if (drag.handle.releasePointerCapture && drag.pointerId != null) {
                        drag.handle.releasePointerCapture(drag.pointerId);
                    }
                } catch (err) { /* ignore */ }
            }
        }

        function onKeyDown(event, state, index) {
            if (!event) return;
            var key = event.key;
            if (key !== 'ArrowLeft' && key !== 'ArrowRight') return;
            event.preventDefault();
            event.stopPropagation();
            var widths = ensureWidths(state);
            if (!widths) return;
            var step = event.shiftKey ? KEYBOARD_STEP * 4 : KEYBOARD_STEP;
            var next = clamp(widths[index] + (key === 'ArrowRight' ? step : -step));
            if (next === null || next === widths[index]) return;
            widthSet(state, index, next);
            syncScroll(state, sumWidths(state));
            schedulePersist(state);
        }

        /* ------------------------ header click guard ---------------------- */

        function bindTableGuards(state) {
            var table = state.table;
            // Capture phase: swallow header clicks produced by (or right after) a drag
            // so existing / future "click th to sort" handlers never fire.
            table.addEventListener('click', function (event) {
                if (!state.suppressUntil || Date.now() > state.suppressUntil) return;
                var target = event.target;
                var inHeader = false;
                if (target && typeof target.closest === 'function') {
                    inHeader = !!target.closest('thead');
                } else {
                    inHeader = true;
                }
                if (!inHeader) return;
                event.stopPropagation();
                if (event.preventDefault) event.preventDefault();
            }, true);
            table.addEventListener('dragstart', function (event) {
                if (event.target && event.target.classList &&
                    event.target.classList.contains(HANDLE_CLASS)) {
                    event.preventDefault();
                }
            }, true);
        }

        /* --------------------------- auto discovery ----------------------- */

        function startObserver() {
            if (observer) return;
            if (!win || typeof win.MutationObserver !== 'function' || !doc.body) return;
            observer = new win.MutationObserver(function (records) {
                var shouldScan = false;
                for (var i = 0; i < records.length; i += 1) {
                    var record = records[i];
                    if (record.type === 'attributes') {
                        if (states.has(record.target)) refreshWidths();
                        continue;
                    }
                    if (record.type === 'childList') {
                        if ((record.addedNodes && record.addedNodes.length) ||
                            (record.removedNodes && record.removedNodes.length)) {
                            shouldScan = true;
                        }
                    }
                }
                if (shouldScan) scheduleScan();
            });
            try {
                observer.observe(doc.body, {
                    childList: true,
                    subtree: true,
                    attributes: true,
                    attributeFilter: ['data-view-mode']
                });
            } catch (err) {
                observer = null;
            }
        }

        function scheduleScan() {
            if (scanTimer) return;
            scanTimer = setTimeout(function () {
                scanTimer = null;
                scanDocument();
            }, SCAN_DELAY);
        }

        function scanDocument() {
            attachAll();
            states.forEach(function (state, table) {
                if (!isAttached(table)) {
                    teardownState(state);
                    states.delete(table);
                }
            });
        }

        function teardownState(state) {
            finishDrag(state);
            if (state.saveTimer) {
                clearTimeout(state.saveTimer);
                state.saveTimer = null;
            }
            state.handles.forEach(function (handle) {
                if (handle && handle.parentNode) handle.parentNode.removeChild(handle);
            });
            state.handles = [];
        }

        function destroy() {
            if (observer) {
                try { observer.disconnect(); } catch (err) { /* ignore */ }
                observer = null;
            }
            if (scanTimer) {
                clearTimeout(scanTimer);
                scanTimer = null;
            }
            states.forEach(function (state) { teardownState(state); });
            states.clear();
        }

        /* ------------------------------ public ---------------------------- */

        function getWidths(table) {
            var state = states.get(table);
            if (state && state.widths) return state.widths.slice();
            var labels = labelsOf(table);
            var map = readStoredMap(storage);
            return parseStoredWidths(map[tableKey(table, labels)], labels);
        }

        function widthSet(state, index, width) {
            if (!state.widths) {
                var ensured = ensureWidths(state);
                if (!ensured) return false;
            }
            state.widths[index] = clamp(width);
            applyWidths(state);
            return true;
        }

        function setColumnWidth(table, index, width) {
            var state = ensureState(table);
            if (!state) return false;
            return widthSet(state, index, width);
        }

        function reset() {
            states.forEach(function (state) {
                if (state.saveTimer) {
                    clearTimeout(state.saveTimer);
                    state.saveTimer = null;
                }
                headerCells(state.table).forEach(function (cell) {
                    cell.style.width = '';
                    cell.style.minWidth = '';
                    cell.style.maxWidth = '';
                });
                state.table.style.width = '';
                state.table.style.tableLayout = '';
                unwrap(state);
                state.widths = null;
                refreshHandleAria(state);
            });
            if (storage) writeStoredMap(storage, {});
        }

        instance.start = function () {
            if (started) return instance;
            started = true;
            attachAll();
            startObserver();
            return instance;
        };

        return instance;
    }

    function autoInit(win, doc, instance) {
        if (!doc) return;
        var start = function () {
            if (instance) instance.start();
        };
        if (doc.readyState === 'loading') {
            doc.addEventListener('DOMContentLoaded', function handler() {
                doc.removeEventListener('DOMContentLoaded', handler);
                start();
            });
        } else {
            start();
        }
    }

    return {
        MIN_WIDTH: MIN_WIDTH,
        MAX_WIDTH: MAX_WIDTH,
        STORAGE_KEY: STORAGE_KEY,
        clampWidth: clampWidth,
        headerLabel: headerLabel,
        tableKey: tableKey,
        parseStoredWidths: parseStoredWidths,
        readStoredMap: readStoredMap,
        writeStoredMap: writeStoredMap,
        createResizer: createResizer,
        autoInit: autoInit
    };
});
