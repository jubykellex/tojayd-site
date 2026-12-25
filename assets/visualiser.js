/* Stay configurator and real-photo showcase. Prices come only from TojaydPricing.quote / STAYS. */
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

  var STAY_SLUG = {
    entire: 'entire-home',
    three: 'three-bedrooms',
    two: 'two-bedrooms',
    master: 'master-suite'
  };

  var STAY_CAPTION = {
    entire: '4 bedrooms · Sleeps 8 · Whole house',
    three: '3 bedrooms · Sleeps 6 · Master suite included',
    two: '2 bedrooms · Sleeps 4 · Master suite included',
    master: '1 bedroom · Sleeps 2 · Master suite'
  };

  var CTA_LABEL = {
    entire: 'Reserve entire home',
    three: 'Reserve 3 bedrooms',
    two: 'Reserve 2 bedrooms',
    master: 'Reserve master suite'
  };

  /* Real house photographs already published on the stay pages. Area stock photos are never used here. */
  var STAY_PHOTOS = {
    entire: [
      { key: 'living-1', w: 1600, h: 1067, alt: 'Living room with a sofa, two blue armchairs, a round coffee table with a marble-effect top, a wall-mounted TV, a wood shelving unit and framed artwork' },
      { key: 'master-bed-2', w: 1600, h: 1067, alt: 'Bedroom with a wood-panelled wall, cream upholstered bed, bench at the foot, bedside tables and a wall-mounted TV in a white recessed unit' },
      { key: 'bed2-1', w: 1600, h: 1200, alt: 'Bedroom 2: bed with upholstered headboard, artwork and mirror' },
      { key: 'bed4-1', w: 1600, h: 1200, alt: 'Bedroom 4: bed with tall headboard and curtains' }
    ],
    three: [
      { key: 'bedroom-small', w: 1600, h: 1067, alt: 'Bedroom with a tall channel-tufted headboard, white pillows, grey curtains and a framed abstract print' },
      { key: 'master-bed-2', w: 1600, h: 1067, alt: 'Bedroom with a wood-panelled wall, cream upholstered bed, bench at the foot, bedside tables and a wall-mounted TV in a white recessed unit' },
      { key: 'living-2', w: 1600, h: 1067, alt: 'Living room seating: a sofa, a footstool, two blue armchairs and a round coffee table on a patterned rug' },
      { key: 'dining', w: 1600, h: 1067, alt: 'A round wood table and two upholstered chairs.' }
    ],
    two: [
      { key: 'bed2-1', w: 1600, h: 1200, alt: 'Bedroom 2: bed with upholstered headboard, artwork and mirror' },
      { key: 'master-bed-1', w: 1600, h: 1067, alt: 'Bedroom with a wood-panelled wall, two lit wall lights, a cream upholstered bed with white linen, a channel-tufted bench at the foot and framed art on the wall' },
      { key: 'living-1', w: 1600, h: 1067, alt: 'Living room with a sofa, two blue armchairs, a round coffee table with a marble-effect top, a wall-mounted TV, a wood shelving unit and framed artwork' },
      { key: 'dining', w: 1600, h: 1067, alt: 'A round wood table and two upholstered chairs.' }
    ],
    master: [
      { key: 'master-bed-2', w: 1600, h: 1067, alt: 'Bedroom with a wood-panelled wall, cream upholstered bed, bench at the foot, bedside tables and a wall-mounted TV in a white recessed unit' },
      { key: 'master-bath-1', w: 1600, h: 1067, alt: 'En suite bathroom with basin, mirror and glass shower screen' },
      { key: 'master-3', w: 1600, h: 1067, alt: 'Master suite TV wall with lit shelving' },
      { key: 'living-2', w: 1600, h: 1067, alt: 'Living room seating: a sofa, a footstool, two blue armchairs and a round coffee table on a patterned rug' }
    ]
  };

  var STAY_INCLUSIONS = {
    entire: [
      { icon: 'i-bed', text: '4 bedrooms, each en suite' },
      { icon: 'i-users', text: 'Sleeps up to 8' },
      { icon: 'i-utensils', text: 'Living room and kitchen' },
      { icon: 'i-sun', text: '24/7 solar power' },
      { icon: 'i-wifi', text: 'Wi-Fi' },
      { icon: 'i-shield', text: 'Secure private compound' }
    ],
    three: [
      { icon: 'i-bed', text: '3 bedrooms, each en suite, including the master suite' },
      { icon: 'i-users', text: 'Sleeps up to 6' },
      { icon: 'i-utensils', text: 'Living room and kitchen' },
      { icon: 'i-sun', text: '24/7 solar power' },
      { icon: 'i-wifi', text: 'Wi-Fi' },
      { icon: 'i-shield', text: 'Secure private compound' }
    ],
    two: [
      { icon: 'i-bed', text: '2 bedrooms, each en suite, including the master suite' },
      { icon: 'i-users', text: 'Sleeps up to 4' },
      { icon: 'i-utensils', text: 'Living room and kitchen' },
      { icon: 'i-sun', text: '24/7 solar power' },
      { icon: 'i-wifi', text: 'Wi-Fi' },
      { icon: 'i-shield', text: 'Secure private compound' }
    ],
    master: [
      { icon: 'i-bed', text: 'Master suite, en suite' },
      { icon: 'i-users', text: 'Sleeps up to 2' },
      { icon: 'i-utensils', text: 'Living room and kitchen' },
      { icon: 'i-sun', text: '24/7 solar power' },
      { icon: 'i-wifi', text: 'Wi-Fi' },
      { icon: 'i-shield', text: 'Secure private compound' }
    ]
  };

  function roomsFor(stay) {
    return STAY_ROOMS[stay] || STAY_ROOMS.entire;
  }

  function photosFor(stay) {
    return STAY_PHOTOS[stay] || STAY_PHOTOS.entire;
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

  function isoDate(d) {
    return d.toISOString().slice(0, 10);
  }

  function addDaysIso(iso, n) {
    return isoDate(new Date(Date.parse(iso + 'T00:00:00Z') + n * 864e5));
  }

  function todayIso() {
    var d = new Date();
    return isoDate(new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())));
  }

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
    var tabs = Array.prototype.slice.call(root.querySelectorAll('[role="tab"][data-stay]'));
    var heroPics = Array.prototype.slice.call(root.querySelectorAll('[data-hero-pic]'));
    var thumbs = root.querySelector('[data-thumbs]');
    var capPill = root.querySelector('[data-cap-pill]');
    var note = root.querySelector('[data-room-note]');
    var incl = root.querySelector('[data-incl]');
    var fromEl = root.querySelector('[data-from-rate]');
    var nightsEl = root.querySelector('[data-nights]');
    var nightsVal = root.querySelector('[data-nights-val]');
    var totalEl = root.querySelector('[data-total]');
    var totalNEl = root.querySelector('[data-total-n]');
    var discEl = root.querySelector('[data-discount]');
    var depEl = root.querySelector('[data-deposit]');
    var quoteNote = root.querySelector('[data-quote-note]');
    var cta = root.querySelector('[data-viz-cta]');
    var photoIndex = 0;
    var heroSlot = 0;
    var nights = 2;
    var nightBtns = Array.prototype.slice.call(root.querySelectorAll('[data-nights-pick]'));

    function currentStay() {
      var t = root.querySelector('[role="tab"][aria-selected="true"]');
      return t ? t.getAttribute('data-stay') : 'entire';
    }

    function dates() {
      var ci = document.querySelector('.qbar [name=checkin], [data-widget] [name=checkin]');
      var co = document.querySelector('.qbar [name=checkout], [data-widget] [name=checkout]');
      var gu = document.querySelector('.qbar [name=guests], [data-widget] [name=guests]');
      return { ci: ci && ci.value, co: co && co.value, gu: gu ? +gu.value || 2 : 2, ciEl: ci, coEl: co };
    }

    function srcSet(key, ext) {
      return '/img/' + key + '-480.' + ext + ' 480w, /img/' + key + '-960.' + ext + ' 960w, /img/' + key + '-1600.' + ext + ' 1600w';
    }

    function fillPic(pic, photo, decorative) {
      if (!pic || !photo) return;
      var webp = pic.querySelector('source[type="image/webp"]');
      var img = pic.querySelector('img');
      if (webp) webp.setAttribute('srcset', srcSet(photo.key, 'webp'));
      if (!img) return;
      img.src = '/img/' + photo.key + '-960.jpg';
      img.setAttribute('srcset', '/img/' + photo.key + '-960.jpg 960w, /img/' + photo.key + '-1600.jpg 1600w');
      img.alt = decorative ? '' : photo.alt;
      img.width = photo.w;
      img.height = photo.h;
    }

    function applyPhoto(photo, instant) {
      if (!heroPics.length || !photo) return;
      var nextSlot = heroPics.length > 1 ? heroSlot ^ 1 : 0;
      var next = heroPics[nextSlot];
      var prev = heroPics[heroSlot];
      function show() {
        fillPic(next, photo, false);
        if (instant || reduce || next === prev) {
          heroPics.forEach(function (pic) { pic.classList.toggle('is-on', pic === next); });
          heroSlot = nextSlot;
          return;
        }
        next.classList.add('is-on');
        if (prev && prev !== next) prev.classList.remove('is-on');
        heroSlot = nextSlot;
      }
      if (instant || reduce) { show(); return; }
      var probe = new Image();
      probe.onload = show;
      probe.onerror = show;
      probe.src = '/img/' + photo.key + '-960.jpg';
    }

    function paintThumbs(stay) {
      if (!thumbs) return;
      var photos = photosFor(stay);
      thumbs.innerHTML = '';
      photos.forEach(function (photo, i) {
        if (i === photoIndex) return;
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'viz-thumb';
        btn.setAttribute('aria-label', 'Show photo: ' + photo.alt);
        btn.setAttribute('aria-pressed', 'false');
        btn.innerHTML = '<picture><source type="image/webp" srcset="/img/' + photo.key + '-480.webp"><img src="/img/' + photo.key + '-960.jpg" width="' + photo.w + '" height="' + photo.h + '" alt="" loading="lazy" decoding="async"></picture>';
        btn.addEventListener('click', function () {
          photoIndex = i;
          paintThumbs(stay);
          applyPhoto(photo, false);
        });
        thumbs.appendChild(btn);
      });
    }

    function paintShowcase(stay, instant) {
      var photos = photosFor(stay);
      if (photoIndex >= photos.length) photoIndex = 0;
      if (capPill) capPill.textContent = STAY_CAPTION[stay] || STAY_CAPTION.entire;
      if (note) {
        note.textContent = ROOM_NOTE[stay] || '';
        note.hidden = !ROOM_NOTE[stay];
      }
      paintThumbs(stay);
      applyPhoto(photos[photoIndex], instant);
    }

    function paintInclusions(stay) {
      if (!incl) return;
      var rows = STAY_INCLUSIONS[stay] || STAY_INCLUSIONS.entire;
      incl.innerHTML = rows.map(function (row) {
        return '<li><svg class="i" aria-hidden="true"><use href="/assets/icons.svg#' + row.icon + '"/></svg><span>' + row.text + '</span></li>';
      }).join('');
    }

    function syncNightsUi() {
      if (nightsVal) nightsVal.textContent = String(nights);
      nightBtns.forEach(function (btn) {
        var n = +btn.getAttribute('data-nights-pick');
        btn.setAttribute('aria-pressed', n === nights ? 'true' : 'false');
        btn.classList.toggle('is-on', n === nights);
      });
    }

    function applyNightsToDates() {
      var d = dates();
      if (d.ci && d.coEl) {
        d.coEl.value = addDaysIso(d.ci, nights);
        d.coEl.dispatchEvent(new Event('change', { bubbles: true }));
      }
    }

    function paintPrice(stay) {
      var s = P.STAYS[stay];
      var d = dates();
      var checkIn = d.ci;
      var checkOut = d.co;
      var usedToday = false;
      if (!checkIn) {
        checkIn = todayIso();
        checkOut = addDaysIso(checkIn, nights);
        usedToday = true;
      } else if (checkOut) {
        var span = Math.round((Date.parse(checkOut + 'T00:00:00Z') - Date.parse(checkIn + 'T00:00:00Z')) / 864e5);
        if (span >= 2) nights = span;
      } else {
        checkOut = addDaysIso(checkIn, nights);
      }
      if (fromEl) fromEl.innerHTML = 'From <b class="num" data-fmt="gbp">' + fmt(s.gbp) + '</b> a night <span>(' + fmtN(s.ngn) + ')</span>';
      var q = quoteStay(P, stay, checkIn, checkOut, Math.min(d.gu, s.guests));
      var detail = root.querySelector('[data-quote-detail]');
      if (q && q.ok) {
        if (detail) detail.hidden = false;
        tween(nightsEl, q.nights, reduce);
        tween(totalEl, q.total, reduce);
        if (totalNEl) { totalNEl.setAttribute('data-fmt', 'ngn'); tween(totalNEl, q.totalNgn, reduce); }
        if (discEl) discEl.textContent = q.discount ? (q.discountLabel + ', −' + fmt(q.discount)) : 'No long-stay discount on these dates';
        if (depEl) depEl.textContent = 'Caution deposit ' + fmt(q.deposit) + ' (' + fmtN(q.depositNgn) + '), paid separately';
        if (quoteNote) {
          quoteNote.hidden = false;
          quoteNote.textContent = usedToday
            ? ('Quote for ' + q.nights + ' nights from today. Choose your dates on the booking page for the exact total.')
            : ('Quote for ' + q.nights + ' nights on the dates selected.');
        }
      } else {
        if (detail) detail.hidden = true;
        if (depEl) depEl.textContent = 'Caution deposit ' + fmt(s.depositGbp) + ' (' + fmtN(s.depositNgn) + '), paid separately';
        if (discEl) discEl.textContent = '';
        if (quoteNote) quoteNote.hidden = true;
      }
      if (cta) {
        var href = '/book/?stay=' + encodeURIComponent(STAY_SLUG[stay] || stay) + '&nights=' + encodeURIComponent(nights);
        if (d.ci) href += '&checkin=' + encodeURIComponent(d.ci);
        if (checkOut && d.ci) href += '&checkout=' + encodeURIComponent(checkOut);
        if (d.gu) href += '&guests=' + encodeURIComponent(Math.min(d.gu, s.guests));
        cta.setAttribute('href', href);
        cta.textContent = CTA_LABEL[stay] || CTA_LABEL.entire;
      }
      var chosen = document.querySelector('[data-stay-chosen]');
      if (chosen) chosen.textContent = 'Stay chosen above: ' + ((P.STAYS[stay] && P.STAYS[stay].name) || 'Entire home') + '. Change it with the photographs.';
      syncNightsUi();
    }

    function apply(stay, fromBook, instant) {
      tabs.forEach(function (tab) {
        var on = tab.getAttribute('data-stay') === stay;
        tab.setAttribute('aria-selected', on ? 'true' : 'false');
        tab.tabIndex = on ? 0 : -1;
        tab.classList.toggle('is-on', on);
      });
      photoIndex = 0;
      paintShowcase(stay, instant);
      paintInclusions(stay);
      paintPrice(stay);
      if (!fromBook) {
        var br = document.querySelector('[data-widget] input[name=stay][value="' + stay + '"]');
        if (br && !br.checked) { br.checked = true; br.dispatchEvent(new Event('change', { bubbles: true })); }
        var hero = document.querySelector('.qbar [name=stay]');
        if (hero && hero.value !== stay) { hero.value = stay; hero.dispatchEvent(new Event('change')); }
      }
    }

    tabs.forEach(function (tab, i) {
      tab.addEventListener('click', function () { apply(tab.getAttribute('data-stay'), false, false); });
      tab.addEventListener('keydown', function (e) {
        var k = e.key, j = null;
        if (k === 'ArrowRight' || k === 'ArrowDown') j = (i + 1) % tabs.length;
        if (k === 'ArrowLeft' || k === 'ArrowUp') j = (i - 1 + tabs.length) % tabs.length;
        if (k === 'Home') j = 0;
        if (k === 'End') j = tabs.length - 1;
        if (j === null) return;
        e.preventDefault();
        tabs[j].focus();
        apply(tabs[j].getAttribute('data-stay'), false, false);
      });
    });

    nightBtns.forEach(function (btn) {
      btn.addEventListener('click', function () {
        nights = Math.max(2, +btn.getAttribute('data-nights-pick') || 2);
        applyNightsToDates();
        paintPrice(currentStay());
      });
    });
    var minus = root.querySelector('[data-nights-step="-1"]');
    var plus = root.querySelector('[data-nights-step="1"]');
    if (minus) minus.addEventListener('click', function () {
      nights = Math.max(2, nights - 1);
      applyNightsToDates();
      paintPrice(currentStay());
    });
    if (plus) plus.addEventListener('click', function () {
      nights = Math.min(28, nights + 1);
      applyNightsToDates();
      paintPrice(currentStay());
    });

    document.addEventListener('change', function (e) {
      if (e.target && e.target.name === 'stay' && e.target.closest('[data-widget]')) apply(e.target.value, true, false);
      if (e.target && (e.target.name === 'checkin' || e.target.name === 'checkout' || e.target.name === 'guests' || e.target.name === 'stay')) paintPrice(currentStay());
    });

    var start = 'entire';
    var pageStay = document.body && document.body.getAttribute('data-stay');
    if (pageStay && P.STAYS[pageStay]) start = pageStay;
    var qs = new URLSearchParams(location.search);
    var stayQs = qs.get('stay');
    var map = { 'entire-home': 'entire', 'three-bedrooms': 'three', 'two-bedrooms': 'two', 'master-suite': 'master' };
    if (stayQs) start = map[stayQs] || stayQs;
    if (!P.STAYS[start]) start = 'entire';
    var checked = document.querySelector('[data-widget] input[name=stay]:checked');
    if (checked && !stayQs) start = checked.value;
    else if (checked && stayQs) start = map[stayQs] || stayQs;
    if (!P.STAYS[start]) start = checked ? checked.value : 'entire';
    var nQs = parseInt(qs.get('nights'), 10);
    if (nQs >= 2) nights = Math.min(28, nQs);
    apply(start, true, true);
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
    else boot();
  }

  return {
    STAY_ROOMS: STAY_ROOMS,
    STAY_PHOTOS: STAY_PHOTOS,
    STAY_SLUG: STAY_SLUG,
    STAY_CAPTION: STAY_CAPTION,
    roomsFor: roomsFor,
    photosFor: photosFor,
    priceFrom: priceFrom,
    quoteStay: quoteStay
  };
});
