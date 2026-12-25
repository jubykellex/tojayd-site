/* UK/Nigeria DD/MM/YYYY date fields for the staff portal.
   Visible text stays day/month/year. Hidden values stay ISO YYYY-MM-DD for the API. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.TojaydDates = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function pad(n) { return (n < 10 ? '0' : '') + n; }

  function isIso(v) {
    return typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !isNaN(Date.parse(v + 'T00:00:00Z'));
  }

  function isoToUk(iso) {
    if (!isIso(String(iso || '').slice(0, 10))) return '';
    var p = String(iso).slice(0, 10).split('-');
    return p[2] + '/' + p[1] + '/' + p[0];
  }

  function ukToIso(uk) {
    var s = String(uk || '').trim();
    if (!s) return '';
    if (isIso(s)) return s;
    var m = s.match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{4})$/);
    if (!m) return '';
    var d = Number(m[1]), mo = Number(m[2]), y = Number(m[3]);
    if (mo < 1 || mo > 12 || d < 1 || d > 31) return '';
    var iso = y + '-' + pad(mo) + '-' + pad(d);
    var dt = new Date(iso + 'T00:00:00Z');
    if (dt.getUTCFullYear() !== y || dt.getUTCMonth() + 1 !== mo || dt.getUTCDate() !== d) return '';
    return iso;
  }

  function formatTyping(raw) {
    var digits = String(raw || '').replace(/\D/g, '').slice(0, 8);
    if (digits.length <= 2) return digits;
    if (digits.length <= 4) return digits.slice(0, 2) + '/' + digits.slice(2);
    return digits.slice(0, 2) + '/' + digits.slice(2, 4) + '/' + digits.slice(4);
  }

  function daysInMonth(year, month) {
    return new Date(Date.UTC(year, month, 0)).getUTCDate();
  }

  function monthGrid(year, month) {
    var first = new Date(Date.UTC(year, month - 1, 1));
    var startDow = (first.getUTCDay() + 6) % 7;
    var count = daysInMonth(year, month);
    var cells = [];
    var i;
    for (i = 0; i < startDow; i++) cells.push(null);
    for (i = 1; i <= count; i++) cells.push(year + '-' + pad(month) + '-' + pad(i));
    while (cells.length % 7) cells.push(null);
    return cells;
  }

  function bindValue(hidden, visible, onChange) {
    var iso = isIso(hidden.getAttribute('value') || hidden.value) ? String(hidden.value || '').slice(0, 10) : ukToIso(hidden.value);
    function write(next) {
      iso = isIso(String(next || '').slice(0, 10)) ? String(next).slice(0, 10) : ukToIso(next);
      hidden.setAttribute('value', iso);
      visible.value = isoToUk(iso);
      if (onChange) onChange(iso);
    }
    Object.defineProperty(hidden, 'value', {
      configurable: true,
      get: function () { return iso; },
      set: function (v) { write(v); }
    });
    write(iso);
    return { write: write, read: function () { return iso; } };
  }

  function closePickers(except) {
    if (typeof document === 'undefined') return;
    Array.prototype.forEach.call(document.querySelectorAll('.uk-cal'), function (el) {
      if (el !== except) el.hidden = true;
    });
  }

  function renderCal(host, year, month, selected, onPick) {
    var cells = monthGrid(year, month);
    var title = new Date(Date.UTC(year, month - 1, 1)).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
    host.innerHTML = '<div class="uk-cal-head"><button type="button" data-uk-prev aria-label="Previous month">Prev</button><b>' + title + '</b><button type="button" data-uk-next aria-label="Next month">Next</button></div>' +
      '<div class="uk-cal-dow"><span>Mo</span><span>Tu</span><span>We</span><span>Th</span><span>Fr</span><span>Sa</span><span>Su</span></div>' +
      '<div class="uk-cal-grid">' + cells.map(function (iso) {
        if (!iso) return '<span></span>';
        return '<button type="button" data-uk-day="' + iso + '"' + (iso === selected ? ' aria-pressed="true"' : '') + '>' + Number(iso.slice(8)) + '</button>';
      }).join('') + '</div>';
    host.querySelector('[data-uk-prev]').onclick = function (e) {
      e.preventDefault();
      var m = month - 1, y = year;
      if (m < 1) { m = 12; y -= 1; }
      renderCal(host, y, m, selected, onPick);
    };
    host.querySelector('[data-uk-next]').onclick = function (e) {
      e.preventDefault();
      var m = month + 1, y = year;
      if (m > 12) { m = 1; y += 1; }
      renderCal(host, y, m, selected, onPick);
    };
    Array.prototype.forEach.call(host.querySelectorAll('[data-uk-day]'), function (btn) {
      btn.onclick = function (e) { e.preventDefault(); onPick(btn.getAttribute('data-uk-day')); };
    });
  }

  function enhanceInput(input) {
    if (!input || input.getAttribute('data-uk-ready')) return null;
    var name = input.getAttribute('name') || '';
    var required = input.required;
    var iso = isIso(input.value) ? input.value : ukToIso(input.value);
    var wrap = document.createElement('span');
    wrap.className = 'uk-date';
    var visible = document.createElement('input');
    visible.type = 'text';
    visible.inputMode = 'numeric';
    visible.autocomplete = 'off';
    visible.placeholder = 'DD/MM/YYYY';
    visible.setAttribute('aria-label', (input.getAttribute('aria-label') || name || 'Date') + ', day month year');
    visible.setAttribute('data-uk-visible', name);
    if (required) visible.required = true;
    var hidden = document.createElement('input');
    hidden.type = 'hidden';
    if (name) hidden.name = name;
    hidden.value = iso;
    hidden.setAttribute('data-uk-iso', name);
    var cal = document.createElement('div');
    cal.className = 'uk-cal';
    cal.hidden = true;
    wrap.appendChild(visible);
    wrap.appendChild(hidden);
    wrap.appendChild(cal);
    input.replaceWith(wrap);
    wrap.setAttribute('data-uk-ready', '1');
    var bound = bindValue(hidden, visible);
    visible.addEventListener('input', function () {
      visible.value = formatTyping(visible.value);
      var next = ukToIso(visible.value);
      if (next || !visible.value) bound.write(next);
    });
    visible.addEventListener('blur', function () {
      var next = ukToIso(visible.value);
      if (visible.value && !next) visible.setCustomValidity('Use DD/MM/YYYY.');
      else visible.setCustomValidity('');
      bound.write(next);
    });
    function openCal() {
      closePickers(cal);
      cal.hidden = false;
      var cur = bound.read() || new Date(Date.now() + 36e5).toISOString().slice(0, 10);
      renderCal(cal, Number(cur.slice(0, 4)), Number(cur.slice(5, 7)), bound.read(), function (picked) {
        bound.write(picked);
        cal.hidden = true;
      });
    }
    visible.addEventListener('focus', openCal);
    visible.addEventListener('click', openCal);
    var form = wrap.closest('form');
    if (form && !form.getAttribute('data-uk-reset')) {
      form.setAttribute('data-uk-reset', '1');
      form.addEventListener('reset', function () {
        setTimeout(function () { enhanceAll(form); }, 0);
      });
    }
    return hidden;
  }

  function enhanceAll(root) {
    if (typeof document === 'undefined') return [];
    var scope = root || document;
    var list = Array.prototype.slice.call(scope.querySelectorAll('input[type="date"]'));
    return list.map(enhanceInput).filter(Boolean);
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { enhanceAll(document); });
    else enhanceAll(document);
    document.addEventListener('click', function (e) {
      if (!e.target.closest('.uk-date')) closePickers();
    });
  }

  return {
    isIso: isIso,
    isoToUk: isoToUk,
    ukToIso: ukToIso,
    formatTyping: formatTyping,
    monthGrid: monthGrid,
    enhanceInput: enhanceInput,
    enhanceAll: enhanceAll
  };
});
