// ==UserScript==
// @name         Genshin Impact Interactive World Map Enhancements
// @description  Makes everything markable, removes right sidebar & more
// @namespace    https://github.com/rainniel/tampermonkey-scripts
// @supportURL   https://github.com/rainniel/tampermonkey-scripts/issues
// @version      1.2.0
// @author       Rainniel
// @license      MIT
// @match        https://genshin-impact-map.appsample.com/*
// @icon         https://www.google.com/s2/favicons?sz=64&domain=genshin-impact-map.appsample.com
// @run-at       document-start
// @grant        none
// ==/UserScript==

(function () {
    'use strict';

    class Logger {
        static enabled = false;
        static tag = '3TG85D';

        static #log(type, args) {
            if (!Logger.enabled) return;
            console[type](`[${Logger.tag}]`, ...args);
        }

        static LogInfo(...args) { Logger.#log('info', args) }
        static LogWarn(...args) { Logger.#log('warn', args) }
        static LogError(...args) { Logger.#log('error', args) }
        static LogDebug(...args) { Logger.#log('debug', args) }
    }

    //#region Marker Data Patch

    const MARKER_EXCLUDE = new Set(['o2', 'o3', 'o154', 'o190']);
    const MARKER_LEVEL = 5;
    const MARKER_TYPE = /^o\d+$/;

    function getReactFiber() {
        for (const item of document.querySelectorAll('*')) {
            const fiberObj = Object.keys(item).find((x) => x.startsWith('__reactFiber$'));
            if (!fiberObj) continue;

            let fiber = item[fiberObj];
            while (fiber.return) fiber = fiber.return;
            return (fiber.tag === 3 && fiber.stateNode && fiber.stateNode.current) || fiber;
        }
        return null;
    }

    function updateMarkers(patch) {
        const root = getReactFiber();
        if (!root) return null;

        const res = { total: 0, patched: 0, failed: 0 };
        const seen = new Set();
        let budget = 1500000;

        const walk = (v, depth) => {
            if (!v || typeof v !== 'object' || depth > 8 || budget-- <= 0 || seen.has(v)) return;
            if (v === window || v.nodeType || v.$$typeof || v._leaflet_id || v._container) return;
            if ('stateNode' in v && 'return' in v) return;
            seen.add(v);

            if (!Array.isArray(v) && typeof v.type === 'string' && MARKER_TYPE.test(v.type) && 'id' in v) {
                res.total++;
                const lv = v.level;
                const numeric = typeof lv === 'number' || (typeof lv === 'string' && lv !== '');
                if (patch && !MARKER_EXCLUDE.has(v.type) && numeric && Number(lv) < MARKER_LEVEL) {
                    try { v.level = typeof lv === 'string' ? String(MARKER_LEVEL) : MARKER_LEVEL; res.patched++; }
                    catch (e) { res.failed++; }
                }
                return;
            }

            let keys;
            try { keys = Object.keys(v); } catch (e) { return; }
            const limit = Array.isArray(v) ? 200000 : 200;
            for (let i = 0; i < keys.length && i < limit; i++) {
                try { walk(v[keys[i]], depth + 1); } catch (e) { }
            }
        };

        const stack = [root];
        while (stack.length) {
            const f = stack.pop();
            if (f.memoizedProps) walk(f.memoizedProps, 0);
            if (f.memoizedState) walk(f.memoizedState, 0);
            if (f.sibling) stack.push(f.sibling);
            if (f.child) stack.push(f.child);
        }
        return res;
    }

    function patchMarkers() {
        const patched = updateMarkers(true);
        if (patched) {
            Logger.LogInfo(`${patched.total} total markers, ${patched.patched} updated, ${patched.failed} failed`);
        }
    }

    let markerPatchPolls = 0;
    const markerPatchTimer = setInterval(() => {
        if (++markerPatchPolls > 120) {
            clearInterval(markerPatchTimer);
            return;
        }

        const r = updateMarkers(false);
        if (r && r.total > 0) {
            clearInterval(markerPatchTimer);
            setTimeout(patchMarkers, 1500);
        }
    }, 500);

    window.__patchMarkers = patchMarkers;

    //#endregion

    //#region UI Modifications

    function addStyle(css) {
        const style = document.createElement('style');
        style.textContent = css;
        (document.head || document.documentElement).appendChild(style);
    }

    function childrenOf(parent, tag) {
        return Array.from(parent?.children ?? []).filter(el => el.tagName.toLowerCase() === tag.toLowerCase());
    }

    function onElementReady(parentPath, tag, index = 0, retry = 1, action, timeout = 20000) {
        if (typeof index === 'function') {
            timeout = retry ?? timeout;
            action = index;
            index = 0;
            retry = 1;
        } else if (typeof retry === 'function') {
            timeout = action ?? timeout;
            action = retry;
            retry = 1;
        }

        index = index ?? 0;
        retry = Math.max(1, retry ?? 1);

        const getMatches = () => {
            const parent = document.querySelector(parentPath);
            if (!parent) return [];
            return Array.from(parent.children).filter(el => el.tagName.toLowerCase() === tag.toLowerCase());
        };

        let runs = 0;
        let lastHandled = null;
        let countAtHandle = 0;
        let gone = false;
        let observer, timer;

        const finish = () => {
            observer.disconnect();
            clearTimeout(timer);
        };

        const startTimer = () => {
            clearTimeout(timer);
            timer = setTimeout(() => {
                observer.disconnect();

                if (runs === 0) {
                    Logger.LogError(`No <${tag}> at index ${index} under '${parentPath}' after ${timeout / 1000}s`);

                } else {
                    Logger.LogError(`<${tag}> at index ${index} under '${parentPath}' did not reappear after ${timeout / 1000}s (handled ${runs} of ${retry} times)`);
                }
            }, timeout);
        };

        const check = () => {
            const matches = getMatches();

            if (lastHandled && !lastHandled.isConnected) gone = true;
            if (lastHandled && !gone) return;

            const target = matches[index];
            if (!target) return;

            if (lastHandled && matches.length < countAtHandle) return;

            lastHandled = target;
            countAtHandle = matches.length;
            gone = false;
            runs++;

            action(target);

            if (runs >= retry) finish();
            else startTimer();
        };

        observer = new MutationObserver(check);
        observer.observe(document.documentElement, { childList: true, subtree: true });
        startTimer();
        check();
    }

    function makeCollapsible(section) {
        const div = childrenOf(section, 'div')[0];
        const h2 = childrenOf(div, 'h2')[0];
        const ul = childrenOf(section, 'ul')[0];

        if (!h2 || !ul) return;

        if (h2.dataset.collapsible) return;
        h2.dataset.collapsible = 'true';

        const toggle = document.createElement('span');
        toggle.style.display = 'inline-block';
        toggle.style.cursor = 'pointer';
        toggle.style.userSelect = 'none';

        const indicator = document.createElement('span');
        indicator.textContent = '▼';
        indicator.style.display = 'inline-block';
        indicator.style.marginRight = '6px';
        indicator.style.transition = 'transform 0.15s';

        Array.from(h2.childNodes).forEach(node => {
            const hasButton = node.nodeType === 1 &&
                (node.matches('button') || node.querySelector('button'));
            if (!hasButton) toggle.appendChild(node);
        });

        toggle.prepend(indicator);
        h2.prepend(toggle);

        let expanded = true;

        toggle.addEventListener('click', function () {
            expanded = !expanded;
            ul.style.display = expanded ? '' : 'none';
            indicator.style.transform = expanded ? '' : 'rotate(-90deg)';
        });
    }

    function clickElement(element) {
        if (!element) return;
        const clickEvent = new MouseEvent('click', { bubbles: true, cancelable: true });
        element.dispatchEvent(clickEvent);
    }

    const ParentSelectors = Object.freeze({
        MAP_DIV: 'body > main > div',
        RIGHT_SIDEBAR_ASIDE: 'body > main',
        MARKERS_DIV: 'body > main > aside > div > div',
        HIDE_FOUND_MARKERS_LABEL: 'body > main > aside > div:nth-of-type(1) > div > div:nth-of-type(3) > div:nth-of-type(1) > div:nth-of-type(2) > div',
        NAVIGATION_DIV: 'body > main > aside > nav > div:nth-of-type(1)'
    });

    onElementReady(ParentSelectors.MAP_DIV, 'div', 0, 2, function (element) {
        element.style.outline = 'none';
        Logger.LogInfo('Map focus outline removed');
    });

    onElementReady(ParentSelectors.RIGHT_SIDEBAR_ASIDE, 'aside', 1, 2, function (element) {
        element.remove();
        Logger.LogInfo('Right sidebar removed');
    });

    onElementReady(ParentSelectors.MARKERS_DIV, 'div', 2, 2, function (element) {
        const firstDiv = childrenOf(element, 'div')[0];
        const secondDiv = childrenOf(firstDiv, 'div')[1];

        if (!secondDiv) {
            Logger.LogError('The div for marker section not found');
            return;
        }

        childrenOf(secondDiv, 'section').forEach(makeCollapsible);
    });

    onElementReady(ParentSelectors.HIDE_FOUND_MARKERS_LABEL, 'label', 0, 1, function (label) {
        const navigationDiv = document.querySelector(ParentSelectors.NAVIGATION_DIV);
        const firstDiv = childrenOf(navigationDiv, 'div')[0];

        if (!firstDiv) {
            Logger.LogError('The first div in the navigation not found');
            return;
        }

        addStyle(`
            #toggle-hide-found-markers {
                background-color: #43a047;
                color: #fff;
            }
            #toggle-hide-found-markers:hover {
                background-color: #388e3c;
            }
            #toggle-hide-found-markers svg {
                fill: currentColor;
                margin: 5px;
            }
        `);

        firstDiv.insertAdjacentHTML('afterend', `
            <button id='toggle-hide-found-markers' type='button' title='Toggle Hide Found Markers' aria-label='Toggle Hide Found Markers' aria-pressed='false' class='btn btn-ghost btn-sm btn-square'>
                <svg viewBox='0 -960 960 960' fill='#fff'>
                    <path d='M482-160q-134 0-228-93t-94-227v-7l-64 64-56-56 160-160 160 160-56 56-64-64v7q0 100 70.5 170T482-240q26 0 51-6t49-18l60 60q-38 22-78 33t-82 11Zm278-161L600-481l56-56 64 64v-7q0-100-70.5-170T478-720q-26 0-51 6t-49 18l-60-60q38-22 78-33t82-11q134 0 228 93t94 227v7l64-64 56 56-160 160Z'/>
                </svg>
            </button>
        `);

        const toggleButton = document.querySelector('#toggle-hide-found-markers');
        toggleButton.addEventListener('click', (event) => {
            clickElement(label);
        });
    });

    //#endregion

    //#region Comment Pop-up Positioning

    const POPUP_PORTAL = 'div[data-base-ui-portal]';
    const POPUP_STRUCTURE = 'DIV,DIV,SPAN,DIV,SPAN';

    const knownPopup = new WeakSet();
    const lastSetPopup = new WeakMap();

    function fixPopupPosition(el) {
        const raw = el.style.left || getComputedStyle(el).left;
        if (!raw || raw === lastSetPopup.get(el)) return;
        const px = parseFloat(raw);
        if (!raw.endsWith('px') || !Number.isFinite(px)) return;
        const next = px / 2 + 'px';
        lastSetPopup.set(el, next);
        el.style.left = next;
    }

    function setupPopupDiv(portal) {
        if (knownPopup.has(portal)) return;
        knownPopup.add(portal);

        let target = null;
        const styleObs = new MutationObserver(() => { if (target) fixPopupPosition(target); });

        const sync = () => {
            if (POPUP_STRUCTURE && [...portal.children].map((c) => c.tagName).join() !== POPUP_STRUCTURE) return;
            const el = portal.querySelector(':scope > div:last-of-type');
            if (el && el !== target) {
                target = el;
                styleObs.disconnect();
                styleObs.observe(el, { attributes: true, attributeFilter: ['style'] });
            }
            if (target) fixPopupPosition(target);
        };

        new MutationObserver(sync).observe(portal, { childList: true });
        sync();
    }

    function initCommentPopup() {
        const body = document.body;
        body.querySelectorAll(':scope > ' + POPUP_PORTAL).forEach(setupPopupDiv);
        new MutationObserver((records) => {
            for (const r of records) {
                for (const n of r.addedNodes) {
                    if (n.nodeType === 1 && n.matches(POPUP_PORTAL)) setupPopupDiv(n);
                }
            }
        }).observe(body, { childList: true });
    }

    if (document.body) initCommentPopup();
    else document.addEventListener('DOMContentLoaded', initCommentPopup);

    //#endregion
})();
