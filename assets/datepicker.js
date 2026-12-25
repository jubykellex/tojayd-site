/* Tojayd Stays: branded date-range calendar. No dependencies.
   Hidden ISO YYYY-MM-DD fields stay wired to TojaydPricing and /book/ query params.
   Visible labels use DD MMM YYYY. Mobile (<=640px) opens a bottom sheet; desktop uses an anchored popover. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.TojaydDatepicker = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var MON_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  var DOW = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];
  var DAY = 864e5;

  function iso(d) { return d.toISOString().slice(0, 10); }
  function parseIso(s) {
    if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
    var p = s.split('-');
    return new Date(Date.UTC(+p[0], +p[1] - 1, +p[2]));
  }
  function addDays(s, n) {
    var d = parseIso(s);
    if (!d) return '';
    return iso(new Date(d.getTime() + n * DAY));
  }
  function todayIso() {
    var d = new Date();
    return iso(new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())));
  }
  function formatDisplay(s) {
    var d = parseIso(s);
    if (!d) return '';
    return d.getUTCDate() + ' ' + MON[d.getUTCMonth()] + ' ' + d.getUTCFullYear();
  }
  function formatUk(s) {
    var d = parseIso(s);
    if (!d) return '';
    var dd = String(d.getUTCDate()).padStart(2, '0');
    var mm = String(d.getUTCMonth() + 1).padStart(2, '0');
    return dd + '/' + mm + '/' + d.getUTCFullYear();
  }
  function nightsBetween(a, b) {
    if (!a || !b || b <= a) return 0;
    return Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / DAY);
  }
  function monthStart(s) { return (s || todayIso()).slice(0, 7) + '-01'; }
  function isMobile() {
    return typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(max-width: 640px)').matches;
  }
  function reduceMotion() {
    return typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  function enhancePair(ci, co, opts) {
    if (!ci || !co || ci.getAttribute('data-dp') === '1') return null;
    opts = opts || {};
    var minNights = opts.minNights == null ? 2 : +opts.minNights;
    var blockPast = opts.blockPast !== false;
    ci.setAttribute('data-dp', '1');
    co.setAttribute('data-dp', '1');
    if (ci.type === 'date') ci.type = 'hidden';
    if (co.type === 'date') co.type = 'hidden';

    var wrap = document.createElement('div');
    wrap.className = 'dp-pair';
    wrap.setAttribute('data-datepicker', '');
    var parent = ci.closest('label') || ci.parentNode;
    var host = parent && parent.parentNode && parent.parentNode.classList && parent.parentNode.classList.contains('row2')
      ? parent.parentNode
      : (ci.closest('.qbar') || parent.parentNode);
    if (ci.closest('.qbar')) {
      wrap.classList.add('dp-pair-qbar');
    }

    function fieldUi(input, labelText) {
      var box = document.createElement('div');
      box.className = 'dp-field';
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'dp-trigger';
      btn.setAttribute('aria-haspopup', 'dialog');
      btn.setAttribute('aria-expanded', 'false');
      btn.innerHTML = '<span class="dp-k">' + labelText + '</span><span class="dp-v" data-dp-val>Choose date</span>';
      box.appendChild(btn);
      input.parentNode.insertBefore(box, input);
      return btn;
    }

    var ciBtn = fieldUi(ci, 'Check-in');
    var coBtn = fieldUi(co, 'Check-out');
    [ci, co].forEach(function (inp) {
      var lab = inp.closest('label');
      if (lab) {
        var span = lab.querySelector('span');
        if (span) span.classList.add('vh');
      }
    });

    var sheet = document.createElement('div');
    sheet.className = 'dp-sheet';
    sheet.hidden = true;
    sheet.setAttribute('role', 'dialog');
    sheet.setAttribute('aria-modal', 'true');
    sheet.setAttribute('aria-label', 'Choose dates');
    sheet.innerHTML =
      '<div class="dp-scrim" data-dp-close tabindex="-1"></div>' +
      '<div class="dp-panel">' +
        '<div class="dp-top">' +
          '<button type="button" class="dp-nav" data-dp-nav="-1" aria-label="Previous month"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" stroke-width="1.5"/></svg></button>' +
          '<p class="dp-hint" data-dp-hint aria-live="polite">Choose your check-in date</p>' +
          '<button type="button" class="dp-nav" data-dp-nav="1" aria-label="Next month"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7" fill="none" stroke="currentColor" stroke-width="1.5"/></svg></button>' +
        '</div>' +
        '<div class="dp-months" data-dp-months></div>' +
        '<p class="dp-sum" data-dp-sum hidden></p>' +
        '<div class="dp-actions"><button type="button" class="btn line" data-dp-close>Done</button></div>' +
      '</div>';
    document.body.appendChild(sheet);

    var view = monthStart(ci.value || todayIso());
    var picking = 'in';
    var lastFocus = null;

    function syncLabels() {
      var cv = ciBtn.querySelector('[data-dp-val]');
      var ov = coBtn.querySelector('[data-dp-val]');
      cv.textContent = ci.value ? formatDisplay(ci.value) : 'Choose date';
      ov.textContent = co.value ? formatDisplay(co.value) : 'Choose date';
      ciBtn.classList.toggle('has-val', !!ci.value);
      coBtn.classList.toggle('has-val', !!co.value);
    }

    function monthHtml(start) {
      var y = +start.slice(0, 4), m = +start.slice(5, 7) - 1;
      var d0 = new Date(Date.UTC(y, m, 1));
      var pad = (d0.getUTCDay() + 6) % 7;
      var len = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
      var t = todayIso();
      var h = '<div class="dp-m"><h3>' + MON_LONG[m] + ' ' + y + '</h3><div class="dp-g" role="grid">';
      for (var i = 0; i < 7; i++) h += '<span>' + DOW[i] + '</span>';
      for (var p = 0; p < pad; p++) h += '<i></i>';
      for (var d = 1; d <= len; d++) {
        var s = iso(new Date(Date.UTC(y, m, d)));
        var past = blockPast && s < t;
        var cls = 'dp-d';
        if (s === t) cls += ' is-today';
        if (ci.value && s === ci.value) cls += ' is-in';
        if (co.value && s === co.value) cls += ' is-out';
        if (ci.value && co.value && s > ci.value && s < co.value) cls += ' is-range';
        var tooSoon = picking === 'out' && ci.value && s > ci.value && nightsBetween(ci.value, s) < minNights;
        var dis = past || tooSoon || (picking === 'out' && ci.value && s <= ci.value);
        h += '<button type="button" class="' + cls + '" data-day="' + s + '"' + (dis ? ' disabled' : '') +
          ' aria-label="' + d + ' ' + MON_LONG[m] + ' ' + y + (s === ci.value ? ', check-in' : '') + (s === co.value ? ', check-out' : '') + '">' + d + '</button>';
      }
      return h + '</div></div>';
    }

    function draw() {
      var months = sheet.querySelector('[data-dp-months]');
      var next = addDays(view, 32).slice(0, 7) + '-01';
      months.innerHTML = monthHtml(view) + (isMobile() ? '' : monthHtml(next));
      var prev = sheet.querySelector('[data-dp-nav="-1"]');
      prev.disabled = blockPast && view <= monthStart(todayIso());
      var hint = sheet.querySelector('[data-dp-hint]');
      hint.textContent = picking === 'out' && ci.value ? 'Now choose your check-out date' : 'Choose your check-in date';
      var sum = sheet.querySelector('[data-dp-sum]');
      var n = nightsBetween(ci.value, co.value);
      sum.hidden = !n;
      if (n) sum.textContent = formatDisplay(ci.value) + ' – ' + formatDisplay(co.value) + ' · ' + n + (n === 1 ? ' night' : ' nights');
    }

    function place() {
      sheet.classList.toggle('is-sheet', isMobile());
      sheet.classList.toggle('is-pop', !isMobile());
      if (isMobile()) {
        sheet.style.top = '';
        sheet.style.left = '';
        return;
      }
      var anchor = (picking === 'out' ? coBtn : ciBtn).getBoundingClientRect();
      var panel = sheet.querySelector('.dp-panel');
      var w = Math.min(640, window.innerWidth - 24);
      var left = Math.max(12, Math.min(anchor.left, window.innerWidth - w - 12));
      var top = anchor.bottom + 8;
      if (top + 420 > window.innerHeight) top = Math.max(12, anchor.top - 420);
      panel.style.width = w + 'px';
      panel.style.left = left + 'px';
      panel.style.top = top + 'px';
    }

    function open(which) {
      picking = which || (ci.value && !co.value ? 'out' : 'in');
      lastFocus = document.activeElement;
      view = monthStart(ci.value || todayIso());
      if (blockPast && view < monthStart(todayIso())) view = monthStart(todayIso());
      sheet.hidden = false;
      document.body.classList.add('dp-open');
      ciBtn.setAttribute('aria-expanded', 'true');
      coBtn.setAttribute('aria-expanded', 'true');
      draw();
      place();
      if (!reduceMotion()) sheet.classList.add('is-in');
      else sheet.classList.add('is-in');
      var focusDay = sheet.querySelector('.dp-d:not([disabled])');
      if (focusDay) focusDay.focus();
    }

    function close() {
      sheet.classList.remove('is-in');
      sheet.hidden = true;
      document.body.classList.remove('dp-open');
      ciBtn.setAttribute('aria-expanded', 'false');
      coBtn.setAttribute('aria-expanded', 'false');
      if (lastFocus && lastFocus.focus) lastFocus.focus();
    }

    function setRange(a, b) {
      ci.value = a || '';
      co.value = b || '';
      ci.dispatchEvent(new Event('change', { bubbles: true }));
      co.dispatchEvent(new Event('change', { bubbles: true }));
      syncLabels();
    }

    ciBtn.addEventListener('click', function () { open('in'); });
    coBtn.addEventListener('click', function () { open(ci.value ? 'out' : 'in'); });
    sheet.addEventListener('click', function (e) {
      if (e.target.closest('[data-dp-close]')) { close(); return; }
      var nav = e.target.closest('[data-dp-nav]');
      if (nav) {
        view = addDays(view, (+nav.getAttribute('data-dp-nav')) * 31).slice(0, 7) + '-01';
        if (blockPast && view < monthStart(todayIso())) view = monthStart(todayIso());
        draw();
        return;
      }
      var day = e.target.closest('[data-day]');
      if (!day || day.disabled) return;
      var s = day.getAttribute('data-day');
      if (picking === 'in' || !ci.value || s <= ci.value) {
        ci.value = s;
        co.value = '';
        picking = 'out';
        ci.dispatchEvent(new Event('change', { bubbles: true }));
        syncLabels();
        draw();
        return;
      }
      if (nightsBetween(ci.value, s) < minNights) s = addDays(ci.value, minNights);
      co.value = s;
      picking = 'in';
      co.dispatchEvent(new Event('change', { bubbles: true }));
      syncLabels();
      draw();
      close();
    });
    document.addEventListener('keydown', function (e) {
      if (sheet.hidden) return;
      if (e.key === 'Escape') { e.preventDefault(); close(); }
    });
    window.addEventListener('resize', function () { if (!sheet.hidden) place(); });
    ci.addEventListener('change', function () { setTimeout(syncLabels, 0); });
    co.addEventListener('change', function () { setTimeout(syncLabels, 0); });
    document.addEventListener('change', function (e) {
      if (e.target === ci || e.target === co) setTimeout(syncLabels, 0);
    });
    syncLabels();
    setTimeout(syncLabels, 0);
    return { open: open, close: close, setRange: setRange, sync: syncLabels };
  }

  function boot(scope) {
    if (typeof document === 'undefined') return;
    var rootEl = scope || document;
    var pairs = [];
    var forms = rootEl.querySelectorAll('form, .qbar, [data-widget] form');
    Array.prototype.forEach.call(forms, function (form) {
      var ci = form.querySelector('[name=checkin]');
      var co = form.querySelector('[name=checkout]');
      if (ci && co) pairs.push([ci, co, form]);
    });
    pairs.forEach(function (p) {
      var min = 2;
      if (p[2].classList && p[2].classList.contains('corp-form')) min = 1;
      if (p[0].closest && p[0].closest('#cf')) min = 1;
      enhancePair(p[0], p[1], { minNights: min, blockPast: true });
    });
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { boot(); });
    else boot();
  }

  return {
    formatDisplay: formatDisplay,
    formatUk: formatUk,
    todayIso: todayIso,
    addDays: addDays,
    nightsBetween: nightsBetween,
    enhancePair: enhancePair,
    boot: boot
  };
});
