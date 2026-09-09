// ==UserScript==
// @name         Genshin Impact Interactive World Map Enhancements
// @description  Makes everything markable, removes right sidebar & more
// @namespace    https://github.com/rainniel/tampermonkey-scripts
// @supportURL   https://github.com/rainniel/tampermonkey-scripts/issues
// @version      1.1.1
// @author       Rainniel
// @license      MIT
// @match        https://genshin-impact-map.appsample.com/*
// @icon         https://www.google.com/s2/favicons?sz=64&domain=genshin-impact-map.appsample.com
// @run-at       document-start
// @grant        unsafeWindow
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

    //#region Markers XHR Request
    const MARKERS_URL_PATTERN = /markers_all\.[^/]+\.json(\?.*)?$/i;

    const win = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;
    const OriginalXHR = win.XMLHttpRequest;
    const originalOpen = OriginalXHR.prototype.open;
    const originalSend = OriginalXHR.prototype.send;

    OriginalXHR.prototype.open = function (method, url, ...rest) {
        this.__isMarkersUrl = MARKERS_URL_PATTERN.test(url);
        return originalOpen.call(this, method, url, ...rest);
    };

    OriginalXHR.prototype.open = function (method, url, ...rest) {
        this.__isMarkersUrl = MARKERS_URL_PATTERN.test(url);
        return originalOpen.call(this, method, url, ...rest);
    };

    OriginalXHR.prototype.send = function (...args) {
        if (this.__isMarkersUrl) {
            this.addEventListener('readystatechange', function onReadyStateChange() {
                if (this.readyState !== 4) return;
                if (this.status < 200 || this.status >= 300) return;

                Logger.LogInfo('Processing marking data');

                let json;
                try {
                    json = JSON.parse(this.responseText);
                } catch (e) {
                    Logger.LogError('Marking data JSON parsing failed,', e);
                    return;
                }

                const isValidData = (
                    json && typeof json === 'object'
                    && 'time' in json && 'code' in json
                    && Array.isArray(json.headers) && Array.isArray(json.data)
                );

                if (!isValidData) {
                    Logger.LogError('Marking data has an invalid JSON format');
                    return;
                }

                const excludeList = ['o2', 'o3', 'o154', 'o190'];
                for (const item of json.data) {
                    if (Array.isArray(item) && item.length > 3) {
                        if (!excludeList.includes(item[1]) && item[3] < 5) {
                            item[3] = 5;
                        }
                    }
                }

                const patchedData = JSON.stringify(json);
                Object.defineProperty(this, 'responseText', { configurable: true, get: () => patchedData });
                Object.defineProperty(this, 'response', { configurable: true, get: () => patchedData });
                Logger.LogInfo('Marking data updated');
            });
        }

        return originalSend.apply(this, args);
    };
    //#endregion

    //#region Class Names & Functions
    const EXPAND_ICON = '▼';
    const COLLAPSE_ICON = '►';

    const MAP_SIDEBAR_MENU = '.MapSidebarMenu';
    const MAP_SIDEBAR_TABS = '.MapSidebarTabs';
    const HIDE_FOUND_MARKERS = '.css-108jljv';
    const RIGHT_BAR = '.MapLayout_Rightbar';
    const ITEMS_FOUND = '.css-1bzbnva';
    const COMMENT_IMAGE = '.css-8ndowl';

    function onElementReady(selector, action) {
        const existing = document.querySelector(selector);
        if (existing) {
            action(existing);
            return;
        }

        const observer = new MutationObserver(() => {
            const element = document.querySelector(selector);
            if (element) {
                action(element);
                observer.disconnect();
            }
        });

        observer.observe(document.documentElement, { childList: true, subtree: true });
        setTimeout(() => observer.disconnect(), 30000);
    }

    function clickElement(element) {
        if (!element) return;
        const clickEvent = new MouseEvent('click', { bubbles: true, cancelable: true });
        element.dispatchEvent(clickEvent);
    }

    function toggleHideFoundMarkers() {
        const container = document.querySelector(HIDE_FOUND_MARKERS);
        if (!container) return;

        const checkbox = container.querySelector('.PrivateSwitchBase-input');
        clickElement(checkbox);
    }

    function makeCollapsible(markerDiv) {
        const markerGroup = markerDiv ? markerDiv.querySelector(':scope > div') : null;
        if (!markerGroup) return;

        const [firstDiv, secondDiv] = markerGroup.querySelectorAll(':scope > div');
        if (!firstDiv || !secondDiv) return;

        const span = firstDiv.querySelector(':scope > span');
        if (!span || span.querySelector('img')) return;

        const labelDiv = document.createElement('div');
        labelDiv.style.display = 'flex';
        labelDiv.style.alignItems = 'center';
        labelDiv.style.cursor = 'pointer';

        const collapseIcon = document.createElement('span');
        collapseIcon.textContent = EXPAND_ICON;
        collapseIcon.style.marginRight = '4px';
        collapseIcon.classList.add('text-gray');
        collapseIcon.style.fontSize = '10px';

        firstDiv.replaceChild(labelDiv, span);
        labelDiv.appendChild(collapseIcon);
        labelDiv.appendChild(span);

        let isExpanded = true;
        labelDiv.addEventListener('click', function () {
            isExpanded = !isExpanded;
            secondDiv.style.display = isExpanded ? '' : 'none';
            collapseIcon.textContent = isExpanded ? EXPAND_ICON : COLLAPSE_ICON;
        });
    }
    //#endregion

    const style = document.createElement('style');
    style.textContent = '.gm-style iframe + div { border:none!important; }';
    document.documentElement.appendChild(style);

    onElementReady(RIGHT_BAR, function (element) {
        element.remove();
        Logger.LogInfo('RIGHT_BAR removed');
    });

    onElementReady(MAP_SIDEBAR_TABS, function () {
        const tabs = document.querySelector(MAP_SIDEBAR_TABS);
        const markerTab = tabs ? tabs.querySelector(':scope > div') : null;
        if (!markerTab) return;

        const firstDiv = markerTab ? markerTab.querySelector(':scope > div') : null;
        if (!firstDiv) return;

        const markerDivs = firstDiv.querySelectorAll(':scope > div[id^="marker"]');
        markerDivs.forEach(function (markerDiv) { makeCollapsible(markerDiv) });
    });

    onElementReady(ITEMS_FOUND, function (element) {
        let lastText = element.textContent;

        const observer = new MutationObserver(function () {
            const currentText = element.textContent;
            if (currentText !== lastText) {
                lastText = currentText;
                observer.disconnect();

                toggleHideFoundMarkers();

                const firstDiv = document.querySelector(`${MAP_SIDEBAR_MENU} ul hr`);
                if (!firstDiv) return;

                firstDiv.insertAdjacentHTML('afterend', `
                    <li class="li-toggle-hide-found-markers" style="padding:4px; display:none" tabindex="-1">
                        <button class="toggle-hide-found-markers btn btn-success" style="width:100%" title="Toggle Hide Found Markers">
                            <svg viewBox="0 -960 960 960" fill="#fff">
                                <path d="M482-160q-134 0-228-93t-94-227v-7l-64 64-56-56 160-160 160 160-56 56-64-64v7q0 100 70.5 170T482-240q26 0 51-6t49-18l60 60q-38 22-78 33t-82 11Zm278-161L600-481l56-56 64 64v-7q0-100-70.5-170T478-720q-26 0-51 6t-49 18l-60-60q38-22 78-33t82-11q134 0 228 93t94 227v7l64-64 56 56-160 160Z"/>
                            </svg>
                        </button>
                    </li>
                `);

                document.addEventListener('click', function (e) {
                    if (e.target.closest('.toggle-hide-found-markers')) {
                        toggleHideFoundMarkers();
                    }
                });

                const li = document.querySelector('.li-toggle-hide-found-markers');
                if (li) li.style.display = '';
            }
        });

        observer.observe(element, { childList: true, characterData: true, subtree: true });
    });

    document.addEventListener('click', function (event) {
        const img = event.target.closest('img');
        if (!img) return;

        const imgElement = document.querySelector(`${COMMENT_IMAGE} img`);
        const iframeElement = document.querySelector(`${COMMENT_IMAGE} iframe`);

        const imgWidth = imgElement ? imgElement.offsetWidth : 0;
        const iframeWidth = iframeElement ? iframeElement.offsetWidth : 0;

        let width = 0;
        if (imgWidth > 0) {
            width = imgWidth;
        } else if (iframeWidth > 0) {
            width = iframeWidth;
        }

        const container = document.querySelector(COMMENT_IMAGE);
        if (container) {
            container.style.width = `${width + 40}px`;

            if (imgElement && !imgElement.complete) {
                const resizeObserver = new ResizeObserver(function (entries) {
                    for (const entry of entries) {
                        const updatedWidth = entry.contentRect.width;
                        if (updatedWidth > 0) container.style.width = `${updatedWidth + 40}px`;
                    }
                });

                resizeObserver.observe(imgElement);
                imgElement.addEventListener('load', function () { resizeObserver.disconnect() }, { once: true });
            }
        }
    });
})();
