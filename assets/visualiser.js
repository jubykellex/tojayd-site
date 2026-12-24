/* House and stay visualiser. Prices come only from TojaydPricing.quote / STAYS. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.TojaydVisualiser = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var STAY_ROOMS = {
    entire: { living: 1, dining: 1, master: 1, bed2: 1, bed3: 1, bed4: 1 },
    three: { living: 1, dining: 1, master: 1, bed2: 'maybe', bed3: 'maybe', bed4: 'maybe' },
    two: { living: 1, dining: 1, master: 1, bed2: 'maybe', bed3: 'maybe', bed4: 'maybe' },
    master: { living: 1, dining: 1, master: 1, bed2: 0, bed3: 0, bed4: 0 }
  };

  var ROOM_NOTE = {
    entire: '',
    three: 'Includes the master suite and two more bedrooms. We confirm which rooms when you book.',
    two: 'Includes the master suite and a second bedroom. We confirm which rooms when you book.',
    master: ''
  };

  function roomsFor(stay) {
    return STAY_ROOMS[stay] || STAY_ROOMS.entire;
  }

  function priceFrom(P, stay) {
    var s = P.STAYS[stay];
    if (!s) return null;
    return { gbp: s.gbp, ngn: s.ngn, guests: s.guests, bedrooms: s.bedrooms, name: s.name, depositGbp: s.depositGbp, depositNgn: s.depositNgn };
  }

  function quoteStay(P, stay, checkIn, checkOut, guests) {
    if (!checkIn || !checkOut) return { ok: false, from: priceFrom(P, stay) };
    return P.quote(stay, checkIn, checkOut, guests);
  }

  function fmt(n) { return '£' + Number(n).toLocaleString('en-GB'); }
  function fmtN(n) { return '₦' + Number(n).toLocaleString('en-GB'); }

  function tween(el, to, reduce) {
    if (!el) return;
    var from = parseFloat(el.getAttribute('data-n') || '0') || 0;
    el.setAttribute('data-n', String(to));
    if (reduce || from === to) { el.textContent = el.getAttribute('data-fmt') === 'ngn' ? fmtN(to) : (el.getAttribute('data-fmt') === 'gbp' ? fmt(to) : String(to)); return; }
    var t0 = performance.now();
    function frame(now) {
      var p = Math.min(1, (now - t0) / 200);
      var v = Math.round(from + (to - from) * p);
      el.textContent = el.getAttribute('data-fmt') === 'ngn' ? fmtN(v) : (el.getAttribute('data-fmt') === 'gbp' ? fmt(v) : String(v));
      if (p < 1) requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  }

  function boot() {
    var P = window.TojaydPricing;
    var root = document.querySelector('[data-visualiser]');
    if (!P || !root) return;
    var reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    var radios = Array.prototype.slice.call(root.querySelectorAll('input[name=viz-stay]'));
    var plan = root.querySelector('[data-plan]');
    var cap = root.querySelector('[data-cap]');
    var note = root.querySelector('[data-room-note]');
    var fromEl = root.querySelector('[data-from-rate]');
    var nightsEl = root.querySelector('[data-nights]');
    var totalEl = root.querySelector('[data-total]');
    var totalNEl = root.querySelector('[data-total-n]');
    var discEl = root.querySelector('[data-discount]');
    var depEl = root.querySelector('[data-deposit]');
    var cta = root.querySelector('[data-viz-cta]');
    var bookStay = document.querySelector('[data-widget] input[name=stay]');

    function currentStay() {
      var r = root.querySelector('input[name=viz-stay]:checked');
      return r ? r.value : 'entire';
    }

    function dates() {
      var ci = document.querySelector('.qbar [name=checkin], [data-widget] [name=checkin]');
      var co = document.querySelector('.qbar [name=checkout], [data-widget] [name=checkout]');
      var gu = document.querySelector('.qbar [name=guests], [data-widget] [name=guests]');
      return { ci: ci && ci.value, co: co && co.value, gu: gu ? +gu.value || 2 : 2 };
    }

    function paintRooms(stay) {
      var map = roomsFor(stay);
      Array.prototype.forEach.call(plan.querySelectorAll('[data-room]'), function (g) {
        var id = g.getAttribute('data-room');
        var st = map[id];
        g.classList.toggle('is-on', st === 1);
        g.classList.toggle('is-maybe', st === 'maybe');
        g.classList.toggle('is-off', st === 0);
        var lab = g.querySelector('[data-off]');
        if (lab) { if (st === 0) lab.removeAttribute('hidden'); else lab.setAttribute('hidden', ''); }
      });
      if (note) {
        note.textContent = ROOM_NOTE[stay] || '';
        note.hidden = !ROOM_NOTE[stay];
      }
      var offList = root.querySelector('[data-off-list]');
      if (offList) {
        var names = { bed2: 'Bedroom 2', bed3: 'Bedroom 3', bed4: 'Bedroom 4', master: 'Master suite' };
        var off = Object.keys(map).filter(function (id) { return map[id] === 0; }).map(function (id) { return names[id] || id; });
        offList.hidden = !off.length;
        offList.textContent = off.length ? (off.join(', ') + ': Not included in this stay') : '';
      }
    }

    function paintPrice(stay) {
      var s = P.STAYS[stay];
      var d = dates();
      if (cap) cap.textContent = s.name + ', sleeps ' + s.guests;
      if (fromEl) fromEl.innerHTML = 'From <b class="num" data-fmt="gbp">' + fmt(s.gbp) + '</b> a night <span>(' + fmtN(s.ngn) + ')</span>';
      var q = quoteStay(P, stay, d.ci, d.co, d.gu);
      var detail = root.querySelector('[data-quote-detail]');
      if (q && q.ok) {
        if (detail) detail.hidden = false;
        tween(nightsEl, q.nights, reduce);
        tween(totalEl, q.total, reduce);
        if (totalNEl) { totalNEl.setAttribute('data-fmt', 'ngn'); tween(totalNEl, q.totalNgn, reduce); }
        if (discEl) discEl.textContent = q.discount ? (q.discountLabel + ', −' + fmt(q.discount)) : 'No long-stay discount on these dates';
        if (depEl) depEl.textContent = 'Refundable caution deposit ' + fmt(q.deposit) + ' (' + fmtN(q.depositNgn) + '), paid separately';
      } else {
        if (detail) detail.hidden = true;
        if (depEl) depEl.textContent = 'Refundable caution deposit ' + fmt(s.depositGbp) + ' (' + fmtN(s.depositNgn) + '), paid separately';
        if (discEl) discEl.textContent = '';
      }
      if (cta) {
        var href = '/book/?stay=' + encodeURIComponent(stay);
        if (d.ci) href += '&checkin=' + encodeURIComponent(d.ci);
        if (d.co) href += '&checkout=' + encodeURIComponent(d.co);
        if (d.gu) href += '&guests=' + encodeURIComponent(d.gu);
        cta.setAttribute('href', href);
      }
    }

    function apply(stay, fromBook) {
      radios.forEach(function (r) { r.checked = r.value === stay; r.closest('label').classList.toggle('is-on', r.value === stay); });
      paintRooms(stay);
      paintPrice(stay);
      if (!fromBook) {
        var br = document.querySelector('[data-widget] input[name=stay][value="' + stay + '"]');
        if (br && !br.checked) { br.checked = true; br.dispatchEvent(new Event('change', { bubbles: true })); }
        var hero = document.querySelector('.qbar [name=stay]');
        if (hero && hero.value !== stay) { hero.value = stay; hero.dispatchEvent(new Event('change')); }
      }
    }

    radios.forEach(function (r, i) {
      r.addEventListener('change', function () { apply(r.value, false); });
      r.addEventListener('keydown', function (e) {
        var k = e.key, j = null;
        if (k === 'ArrowRight' || k === 'ArrowDown') j = (i + 1) % radios.length;
        if (k === 'ArrowLeft' || k === 'ArrowUp') j = (i - 1 + radios.length) % radios.length;
        if (k === 'Home') j = 0;
        if (k === 'End') j = radios.length - 1;
        if (j === null) return;
        e.preventDefault();
        radios[j].checked = true;
        radios[j].focus();
        apply(radios[j].value, false);
      });
    });

    document.addEventListener('change', function (e) {
      if (e.target && e.target.name === 'stay' && e.target.closest('[data-widget]')) apply(e.target.value, true);
      if (e.target && (e.target.name === 'checkin' || e.target.name === 'checkout' || e.target.name === 'guests' || e.target.name === 'stay')) paintPrice(currentStay());
    });

    var start = 'entire';
    var qs = new URLSearchParams(location.search).get('stay');
    var map = { 'entire-home': 'entire', 'three-bedrooms': 'three', 'two-bedrooms': 'two', 'master-suite': 'master' };
    if (qs) start = map[qs] || qs;
    if (!P.STAYS[start]) start = 'entire';
    var checked = document.querySelector('[data-widget] input[name=stay]:checked');
    if (checked) start = checked.value;
    apply(start, true);
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
    else boot();
  }

  return { STAY_ROOMS: STAY_ROOMS, roomsFor: roomsFor, priceFrom: priceFrom, quoteStay: quoteStay };
});
