// ==UserScript==
// @name         Dual Carrier Formatter
// @author       MomoSHL
// @namespace    ihk-bw-formatter
// @version      4.4.0
// @description  Zwei separate Carrier-Felder (bw_carrier_betrieb/schule), formatiert & verteilt
// @match        https://apps.ihk-berlin.de/tibrosBB/azubiHeftEditForm*
// @updateURL    https://github.com/MomoSHL/Dual-Carrier-Formatter/raw/refs/tags/v4.4.0/main.user.js
// @downloadURL  https://github.com/MomoSHL/Dual-Carrier-Formatter/raw/refs/tags/v4.4.0/main.user.js
// @run-at       document-idle
// @grant        none
// @license      MIT
// ==/UserScript==

(function () {
    'use strict';

    // Ziel-Textareas
    const NAMES = {
        betrieb: 'ausbinhalt1', // Betriebliche Tätigkeiten
        schule: 'ausbinhalt3', // Berufsschule (Unterrichtsthemen)
    };

    // Carrier-Felder – werden oben sichtbar injiziert, damit Bitwarden sie sicher erkennt
    const CARRIERS = {
        betrieb: { name: 'bw_carrier_betrieb', label: 'BETRIEB → ausbinhalt1' },
        schule: { name: 'bw_carrier_schule', label: 'SCHULE → ausbinhalt3' }
    };

    // Basis-Normalisierung ohne Datum (für manuelle Eingaben in Ziel-Textareas)
    function normalizeBasic(value) {
        if (value == null) return '';
        let out = String(value);
        out = out.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
        out = out.replace(/\|\|\|/g, '\n'); // empfohlener Absatz-Platzhalter
        out = out.replace(/\\n/g, '\n'); // wörtliches \n
        out = out.replace(/<br\s*\/?>(?![^]*<\/textarea>)/gi, '\n');
        out = out.replace(/\n{3,}/g, '\n\n'); // 3+ -> 2
        out = out.replace(/[ \t]+\n/g, '\n'); // trailing spaces vor NL
        return out.trim();
    }

    // Format: T.MM.JJJJ
    function formatDate(d) {
        const day = d.getDate();
        const month = String(d.getMonth() + 1).padStart(2, '0');
        const year = d.getFullYear();
        return `${day}.${month}.${year}`;
    }

    // Berechne vorhergehenden Werktag (Mo->Fr, So->Fr, Sa->Fr, sonst Vortag)
    function getPreviousWeekday(date) {
        const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
        const day = d.getDay();
        let backDays = 1;
        if (day === 1) backDays = 3;
        else if (day === 0) backDays = 2;
        else if (day === 6) backDays = 1;
        d.setDate(d.getDate() - backDays);
        d.setHours(0, 0, 0, 0);
        return d;
    }

    function getFallbackMonday(refDate = new Date()) {
        const d = new Date(refDate.getFullYear(), refDate.getMonth(), refDate.getDate());
        const day = d.getDay();
        const diff = day === 0 ? -6 : 1 - day;
        d.setDate(d.getDate() + diff);
        d.setHours(0, 0, 0, 0);
        return d;
    }

    function parseGermanDate(raw) {
        if (!raw || typeof raw !== 'string') return null;
        const m = raw.trim().match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})$/);
        if (!m) return null;
        const day = Number(m[1]);
        const month = Number(m[2]);
        const year = Number(m[3]);
        const d = new Date(year, month - 1, day);
        if (
            Number.isNaN(d.getTime()) ||
            d.getFullYear() !== year ||
            d.getMonth() !== month - 1 ||
            d.getDate() !== day
        ) {
            return null;
        }
        d.setHours(0, 0, 0, 0);
        return d;
    }

    function getCurrentMonday(refDate = new Date()) {
        if (typeof document !== 'undefined') {
            const inputEl = document.querySelector('[name="edtvon"]');
            const parsed = inputEl ? parseGermanDate(inputEl.value) : null;
            if (parsed) return parsed;
        }
        return getFallbackMonday(refDate);
    }

    // Vollständige Normalisierung MIT Datum (für Carrier-Autofill)
    function normalize(value, options = {}) {
        let out = normalizeBasic(value);
        if (!out) return '';

        const refDate = options.now instanceof Date ? options.now : new Date();
        const monday = options.monday instanceof Date
            ? new Date(options.monday.getFullYear(), options.monday.getMonth(), options.monday.getDate())
            : getCurrentMonday(refDate);
        monday.setHours(0, 0, 0, 0);

        const prevDateStr = formatDate(getPreviousWeekday(refDate));
        // Expliziter Platzhalter {{PREV_WORKDAY}}
        out = out.replace(/\{\{PREV_WORKDAY\}\}/g, prevDateStr);
        // Abwärtskompatibel: eigenständige "2025" ersetzen, nicht innerhalb von z. B. 01.09.2025
        out = out.replace(/2025/g, (match, offset, str) => {
            const prev = offset > 0 ? str[offset - 1] : '';
            const next = str[offset + 4] || '';
            if ((prev && /[\d.]/.test(prev)) || (next && /\d/.test(next))) return match;
            return prevDateStr;
        });

        const weekdays = ['montag', 'dienstag', 'mittwoch', 'donnerstag', 'freitag'];
        const weekdayLabels = ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag'];

        const lines = out.split('\n').map(line => {
            const m = line.match(/^(\s*[-–*•]?\s*)(montag|dienstag|mittwoch|donnerstag|freitag)\b/i);
            if (!m) return line;
            const leading = m[1] || '';
            const dayLower = (m[2] || '').toLowerCase();
            const i = weekdays.indexOf(dayLower);
            if (i === -1) return line;

            // DST-sichere Datumsarithmetik über lokale Kalendertage
            const dayDate = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + i);
            const dateStr = formatDate(dayDate);

            const afterDayStart = leading.length + m[2].length;
            let rest = line.slice(afterDayStart);
            // Falls bereits ein Datum folgt, entfernen (idempotent, inkl. Trennzeichen)
            rest = rest.replace(/^\s*\d{1,2}\.\d{2}\.\d{4}(?=[\s,:–-]|$)\s*(?:[,-]\s*)?/, '');
            if (rest && !/^[:\s]/.test(rest)) rest = ' ' + rest;

            return `${leading}${weekdayLabels[i]} ${dateStr}${rest}`;
        });

        return lines.join('\n').trim();
    }

    // Node-Test-Export (im Browser wirkungslos)
    if (typeof module !== 'undefined' && module.exports) {
        module.exports = {
            normalizeBasic,
            normalize,
            formatDate,
            getPreviousWeekday,
            parseGermanDate,
        };
    }

    if (typeof document === 'undefined' || typeof window === 'undefined') {
        return;
    }

    // Remove IHK Banner + Padding (null-sicher)
    const __content = document.querySelector('.content');
    if (__content) __content.style.paddingTop = '0';
    const __header = document.querySelector('.headerbereich');
    if (__header) __header.style.display = 'none';

    const nativeTASetter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set;

    function setTextAreaValue(el, value) {
        if (!el) return false;
        const next = String(value ?? '');
        if (el.value === next) return false;
        try {
            nativeTASetter.call(el, next);
        } catch (e) {
            el.value = next;
        }
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
        return true;
    }

    // --- UI: Carrier-Leiste oben rechts einfügen ---
    function ensureCarrierBar() {
        if (document.getElementById('__bw_carrier_bar__')) return;

        const bar = document.createElement('div');
        bar.id = '__bw_carrier_bar__';
        bar.style.position = 'fixed';
        bar.style.top = '10px';
        bar.style.right = '20%';
        bar.style.zIndex = '999999';
        bar.style.background = 'rgba(255,255,255,0.95)';
        bar.style.padding = '8px';
        bar.style.border = '1px solid #ccc';
        bar.style.borderRadius = '6px';
        bar.style.boxShadow = '0 2px 6px rgba(0,0,0,0.1)';
        bar.style.font = '12px system-ui, sans-serif';
        bar.style.display = 'flex';
        bar.style.flexDirection = 'row';
        bar.style.gap = '8px';
        bar.style.maxWidth = 'min(430px, calc(100vw - 40px))';
        bar.style.flexWrap = 'wrap';

        function makeCarrier({ name, label }) {
            const wrap = document.createElement('div');
            wrap.style.display = 'flex';
            wrap.style.flexDirection = 'column';
            wrap.style.gap = '2px';
            wrap.style.minWidth = '150px';
            wrap.style.flex = '1 1 auto';

            const inputId = `__bw_${name}__`;
            const lab = document.createElement('label');
            lab.htmlFor = inputId;
            lab.textContent = label;
            lab.style.color = '#444';
            lab.style.fontSize = '11px';
            lab.style.marginTop = '0px';

            const inp = document.createElement('input');
            inp.id = inputId;
            inp.type = 'text';
            inp.name = name;
            inp.placeholder = label;
            inp.style.width = '100%';
            inp.style.minWidth = '0';
            inp.style.maxWidth = '200px';
            inp.style.padding = '4px 6px';
            inp.style.border = '1px solid #bbb';
            inp.style.borderRadius = '4px';
            inp.style.boxSizing = 'border-box';
            inp.autocomplete = 'off';

            inp.addEventListener('input', () => {
                setTimeout(() => distributeFromCarriers(), 100);
            });
            inp.addEventListener('paste', () => {
                setTimeout(() => distributeFromCarriers(), 100);
            });

            wrap.appendChild(lab);
            wrap.appendChild(inp);
            return wrap;
        }

        bar.appendChild(makeCarrier(CARRIERS.betrieb));
        bar.appendChild(makeCarrier(CARRIERS.schule));

        const style = document.createElement('style');
        style.textContent = `
            @media (max-width: 600px) {
                #__bw_carrier_bar__ {
                    flex-direction: column !important;
                    max-width: calc(100vw - 20px) !important;
                    left: 10px !important;
                    right: auto !important;
                }
                #__bw_carrier_bar__ > div {
                    min-width: auto !important;
                }
                #__bw_carrier_bar__ input {
                    max-width: none !important;
                }
            }
            @media (max-width: 400px) {
                #__bw_carrier_bar__ {
                    font-size: 11px !important;
                    padding: 6px !important;
                }
                #__bw_carrier_bar__ input {
                    padding: 3px 5px !important;
                    font-size: 11px !important;
                }
            }
        `;
        document.head.appendChild(style);
        document.body.appendChild(bar);

        setTimeout(() => {
            const first = bar.querySelector(`input[name="${CARRIERS.betrieb.name}"]`);
            if (first) first.focus();
        }, 50);
    }

    // Fügt Normalisierungs-Listener direkt an den Ziel-Textareas an (ohne Datumsanpassung)
    function attachNormalizationToTargets() {
        [NAMES.betrieb, NAMES.schule].forEach(name => {
            findTextAreasByName(name).forEach(ta => {
                if (ta.__bwNormalized) return;
                ta.__bwNormalized = true;

                const applyNorm = () => {
                    const nv = normalizeBasic(ta.value);
                    if (nv !== ta.value) setTextAreaValue(ta, nv);
                };

                ta.addEventListener('paste', () => setTimeout(applyNorm, 0));
                ta.addEventListener('blur', applyNorm);
                ta.addEventListener('change', applyNorm);
            });
        });
    }

    // Suche Textareas – inkl. gleiche Herkunft iframes
    function findTextAreasByName(name) {
        const found = [];
        for (const el of document.getElementsByName(name)) {
            if (el.tagName === 'TEXTAREA') found.push(el);
        }
        for (const fr of document.querySelectorAll('iframe')) {
            try {
                const d = fr.contentDocument;
                if (!d) continue;
                for (const el of d.getElementsByName(name)) {
                    if (el.tagName === 'TEXTAREA') found.push(el);
                }
            } catch (_) { /* cross-origin – ignorieren */ }
        }
        return found;
    }

    function distributeFromCarriers() {
        const inB = document.querySelector(`input[name="${CARRIERS.betrieb.name}"]`);
        const inS = document.querySelector(`input[name="${CARRIERS.schule.name}"]`);
        let changed = false;

        if (inB && inB.value.trim()) {
            const taB = findTextAreasByName(NAMES.betrieb)[0];
            if (taB) {
                const newValue = normalize(inB.value);
                try {
                    nativeTASetter.call(taB, newValue);
                } catch (e) {
                    taB.value = newValue;
                }
                taB.dispatchEvent(new Event('input', { bubbles: true }));
                taB.dispatchEvent(new Event('change', { bubbles: true }));
                changed = true;
            }
        }

        if (inS && inS.value.trim()) {
            const taS = findTextAreasByName(NAMES.schule)[0];
            if (taS) {
                const newValue = normalize(inS.value);
                try {
                    nativeTASetter.call(taS, newValue);
                } catch (e) {
                    taS.value = newValue;
                }
                taS.dispatchEvent(new Event('input', { bubbles: true }));
                taS.dispatchEvent(new Event('change', { bubbles: true }));
                changed = true;
            }
        }

        return changed;
    }

    // Warte auf vollständiges Laden der Website und beende Observer sofort nach Erfolg oder Timeout
    function waitForTargetsAndDistribute(timeoutMs = 45000) {
        const start = Date.now();
        let completed = false;
        let timeoutTimer = null;
        let mo = null;

        const stopObserving = () => {
            completed = true;
            if (timeoutTimer) {
                clearTimeout(timeoutTimer);
                timeoutTimer = null;
            }
            if (mo) {
                mo.disconnect();
                mo = null;
            }
        };

        const tryOnce = () => {
            if (completed) return true;
            const did = distributeFromCarriers();
            if (did) {
                stopObserving();
                return true;
            }
            if (Date.now() - start > timeoutMs) {
                stopObserving();
                return true;
            }
            return false;
        };

        const ensureFullyLoaded = () => {
            return new Promise((resolve) => {
                if (document.readyState === 'complete') {
                    setTimeout(resolve, 1000);
                } else {
                    window.addEventListener('load', () => {
                        setTimeout(resolve, 1000);
                    }, { once: true });
                }
            });
        };

        ensureFullyLoaded().then(() => {
            if (tryOnce()) return;

            [100, 500, 1000, 2000, 4000, 8000].forEach(delay => {
                setTimeout(() => {
                    if (!completed) tryOnce();
                }, delay);
            });
            setTimeout(() => attachNormalizationToTargets(), 200);

            mo = new MutationObserver(() => {
                attachNormalizationToTargets();
                tryOnce();
            });
            mo.observe(document.documentElement, { subtree: true, childList: true });
            timeoutTimer = setTimeout(() => stopObserving(), timeoutMs);
        });
    }

    function start() {
        const initializeWhenReady = () => {
            setTimeout(() => {
                ensureCarrierBar();
                attachNormalizationToTargets();
                waitForTargetsAndDistribute(45000);
            }, 500);
        };

        if (document.readyState === 'complete') {
            initializeWhenReady();
        } else {
            window.addEventListener('load', initializeWhenReady, { once: true });
        }

        document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'visible') {
                setTimeout(() => distributeFromCarriers(), 200);
            }
        });
    }

    start();
})();
