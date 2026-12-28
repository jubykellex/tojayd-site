/* Sticky live-quote bar for the home page and stay pages. Prices come from TojaydPricing only. */
(function () {
  'use strict';
  var P = window.TojaydPricing;
  if (!P) return;
  var bar = document.querySelector('[data-quote-bar]');
  if (!bar) return;
  var reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var stayMap = { entire: 'entire-home', three: 'three-bedrooms', two: 'two-bedrooms', master: 'master-suite' };
  var stayName = { entire: 'Entire home', three: '3 bedrooms', two: '2 bedrooms', master: 'Master suite' };

  function $(s, r) { return (r || document).querySelector(s); }
  function iso(d) { return d.toISOString().slice(0, 10); }
  function todayIso() {
    var d = new Date();
    return iso(new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())));
  }
  function addDays(s, n) {
    return iso(new Date(Date.parse(s + 'T00:00:00Z') + n * 864e5));
  }
  function fmtDay(s) {
    if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return '';
    var p = s.split('-');
    var d = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2]));
    var mon = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    return d.getUTCDate() + ' ' + mon[d.getUTCMonth()];
  }
  function fmtN(n) { return '₦' + Number(n).toLocaleString('en-GB'); }

  function currentStay() {
    var page = document.body && document.body.getAttribute('data-stay');
    if (page && P.STAYS[page]) return page;
    var tab = $('[data-visualiser] [role="tab"][aria-selected="true"]');
    if (tab) return tab.getAttribute('data-stay') || 'entire';
    var radio = $('[data-widget] input[name=stay]:checked');
    if (radio) return radio.value;
    var hidden = $('[data-widget] input[name=stay]');
    if (hidden && hidden.value) return hidden.value;
    var hero = $('.qbar [name=stay]');
    if (hero && hero.value) return hero.value;
    return 'entire';
  }

  function dates() {
    var ci = $('.qbar [name=checkin], [data-widget] [name=checkin]');
    var co = $('.qbar [name=checkout], [data-widget] [name=checkout]');
    var gu = $('.qbar [name=guests], [data-widget] [name=guests]');
    return {
      ci: ci && ci.value,
      co: co && co.value,
      gu: gu ? +gu.value || 2 : 2
    };
  }

  function bookHref(stay, d, nights) {
    var href = '/book/?stay=' + encodeURIComponent(stayMap[stay] || stay);
    if (d.ci) href += '&checkin=' + encodeURIComponent(d.ci);
    if (d.co) href += '&checkout=' + encodeURIComponent(d.co);
    if (nights) href += '&nights=' + encodeURIComponent(nights);
    if (d.gu) href += '&guests=' + encodeURIComponent(d.gu);
    return href;
  }

  function paint() {
    var stay = currentStay();
    var s = P.STAYS[stay] || P.STAYS.entire;
    var d = dates();
    var nameEl = $('[data-qb-stay]', bar);
    var datesEl = $('[data-qb-dates]', bar);
    var totalEl = $('[data-qb-total]', bar);
    var cta = $('[data-qb-cta]', bar);
    if (nameEl) nameEl.textContent = stayName[stay] || s.name;
    var nights = 0;
    var checkIn = d.ci;
    var checkOut = d.co;
    if (checkIn && checkOut && checkOut > checkIn) {
      nights = Math.round((Date.parse(checkOut + 'T00:00:00Z') - Date.parse(checkIn + 'T00:00:00Z')) / 864e5);
    }
    if (datesEl) {
      if (checkIn && checkOut && nights) datesEl.textContent = fmtDay(checkIn) + ' – ' + fmtDay(checkOut);
      else if (nights) datesEl.textContent = nights + ' nights';
      else datesEl.textContent = 'Choose dates';
    }
    var guests = Math.min(d.gu || 2, s.guests);
    if (checkIn && checkOut && nights >= 2) {
      var q = P.quote(stay, checkIn, checkOut, guests);
      if (q && q.ok) {
        if (totalEl) totalEl.textContent = fmtN(q.totalNgn);
        if (datesEl) datesEl.textContent = fmtDay(checkIn) + ' – ' + fmtDay(checkOut) + ' · ' + q.nights + ' nights';
      } else if (totalEl) totalEl.textContent = q && q.error ? q.error : 'Check dates';
    } else if (totalEl) {
      totalEl.textContent = 'From ' + fmtN(s.ngn);
    }
    if (cta) {
      cta.setAttribute('href', bookHref(stay, d, nights || 2));
      cta.textContent = 'Reserve';
    }
    var closePrice = $('[data-close-price]');
    var closeBook = $('[data-close-book]');
    if (closeBook) closeBook.setAttribute('href', bookHref(stay, d, nights || 2));
    if (closePrice) {
      if (checkIn && checkOut && nights >= 2) {
        var closeQ = P.quote(stay, checkIn, checkOut, guests);
        closePrice.hidden = false;
        if (closeQ && closeQ.ok) closePrice.textContent = closeQ.nights + ' nights, ' + fmtN(closeQ.totalNgn);
        else closePrice.textContent = (closeQ && closeQ.error) || 'Check dates';
      } else {
        closePrice.hidden = true;
        closePrice.textContent = '';
      }
    }
  }

  function setOn(on) {
    bar.hidden = false;
    bar.classList.toggle('is-on', on);
    document.body.classList.toggle('qb-on', on);
    var cbar = document.getElementById('cbar');
    if (cbar && on) {
      cbar.classList.remove('is-on');
      document.body.classList.remove('cbar-on');
    }
  }

  function homeActive() {
    var d = dates();
    return !!(d.ci && d.co);
  }

  function scrolledPastHero() {
    var hero = $('.hero6, .stay-hero');
    if (!hero) return window.scrollY > 80;
    return hero.getBoundingClientRect().bottom < 80;
  }

  function updateVisibility() {
    var mobile = window.matchMedia('(max-width: 640px)').matches;
    var isHome = document.body.classList.contains('home6');
    var isStay = document.body.classList.contains('stay-page');
    if (isHome) {
      if (!homeActive()) { setOn(false); bar.hidden = true; return; }
      var qbar = $('.qbar');
      var qbarVisible = qbar && qbar.getBoundingClientRect().bottom > 80 && qbar.getBoundingClientRect().top < window.innerHeight;
      if (qbarVisible) { setOn(false); return; }
      var close = $('.close6');
      if (close) {
        var cr = close.getBoundingClientRect();
        if (cr.top < window.innerHeight - 40 && cr.bottom > 80) { setOn(false); return; }
      }
      setOn(mobile ? true : scrolledPastHero());
      return;
    }
    if (isStay) {
      setOn(mobile ? true : scrolledPastHero());
    }
  }

  paint();
  updateVisibility();
  document.addEventListener('change', function () { paint(); updateVisibility(); });
  document.addEventListener('click', function (e) {
    if (e.target.closest('[data-visualiser], .dp-sheet, .qbar')) setTimeout(function () { paint(); updateVisibility(); }, 0);
  });
  window.addEventListener('scroll', updateVisibility, { passive: true });
  window.addEventListener('resize', updateVisibility);
  if (reduce) bar.classList.add('is-still');
})();
