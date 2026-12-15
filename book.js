/* Payment on the booking widget. The server works out the amount. This file never sends one. */
(function () {
  'use strict';
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var widgets = Array.prototype.slice.call(document.querySelectorAll('[data-widget]'));
  if (!widgets.length) return;
  var promo = window.TOJAYD_PROMO || {};
  var esc = function (t) { return String(t == null ? '' : t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); };
  var ngn = function (n) { return '₦' + Number(n).toLocaleString('en-GB'); };
  var gbp = function (n) { return '£' + Number(n).toLocaleString('en-GB'); };

  function ensure(w) {
    if (w.querySelector('[data-pay]')) return;
    var quote = $('[data-quote]', w);
    var box = document.createElement('form');
    box.className = 'pay-box';
    box.setAttribute('data-pay', '');
    box.hidden = true;
    box.setAttribute('novalidate', '');
    box.innerHTML = '<label class="fld"><span>Full name</span><input name="name" autocomplete="name" required></label>' +
      '<label class="fld"><span>Email</span><input type="email" name="email" autocomplete="email" required></label>' +
      '<label class="fld"><span>WhatsApp or phone</span><input type="tel" name="phone" autocomplete="tel" required></label>' +
      '<label class="fld"><span>' + esc(promo.codeFieldLabel || 'Code, if we gave you one') + '</span><input name="code" autocomplete="off" spellcheck="false"></label>' +
      '<button class="btn" type="submit">Continue to payment</button>' +
      '<p class="small" data-pay-msg hidden></p>';
    quote.insertAdjacentElement('afterend', box);
    var note = document.createElement('p');
    note.className = 'certainty';
    note.setAttribute('data-certainty', '');
    note.textContent = promo.certainty || 'The full price, night by night, before you pay.';
    box.insertAdjacentElement('afterend', note);
    var trust = document.createElement('ul');
    trust.className = 'trustpay';
    (promo.trust || ['Secure payment by Paystack', 'Paid only to the Tojayd business account', 'Confirmation in writing']).forEach(function (t) {
      var li = document.createElement('li'); li.textContent = t; trust.appendChild(li);
    });
    note.insertAdjacentElement('afterend', trust);
    box.addEventListener('submit', function (e) { e.preventDefault(); pay(w, box); });
    box.elements.code.addEventListener('change', function () { refresh(w); });
  }

  function msg(w, text) {
    var el = $('[data-pay-msg]', w);
    if (!el) return;
    el.hidden = !text;
    el.textContent = text || '';
  }

  function render(w, q) {
    var box = $('[data-quote]', w);
    var h = '<p class="msg">' + esc(q.stayName) + ', ' + q.nights + ' nights</p><table><tbody>';
    q.lines.forEach(function (l) {
      h += '<tr><td>' + esc(l.label) + ', ' + ngn(l.ngn) + ' × ' + l.count + '</td><td>' + ngn(l.ngn * l.count) + '</td></tr>';
    });
    (q.discounts || []).forEach(function (d) {
      h += '<tr class="less"><td>' + esc(d.label) + '</td><td>' + (d.ngn > 0 ? '−' : '+') + ngn(Math.abs(d.ngn)) + '</td></tr>';
    });
    h += '<tr class="tot"><td>To pay</td><td>' + ngn(q.totalNgn) + (q.totalGbp ? '<small>' + gbp(q.totalGbp) + '</small>' : '<small>Naira total</small>') + '</td></tr>';
    h += '<tr class="dep"><td>Refundable caution deposit, paid separately</td><td>' + ngn(q.depositNgn) + '</td></tr></tbody></table>';
    if (q.floor && q.floor.note) h += '<p class="small">' + esc(q.floor.note) + '</p>';
    if (q.code && q.code.accepted === false) h += '<p class="small">That code is not one we can use. The price above does not include it.</p>';
    box.innerHTML = h;
    var pay = $('[data-pay]', w);
    pay.hidden = false;
    w._serverQuote = q;
  }

  var timers = new WeakMap();
  function refresh(w) {
    var d = w._detail;
    if (!d || !d.checkIn || !d.checkOut) return;
    clearTimeout(timers.get(w));
    timers.set(w, setTimeout(function () { fetchQuote(w, d); }, 250));
  }

  function fetchQuote(w, d) {
    var code = ($('[data-pay]', w).elements.code.value || '').trim();
    fetch('/api/quote/', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ stay: d.stay, checkIn: d.checkIn, checkOut: d.checkOut, guests: d.guests, code: code })
    }).then(function (r) { return r.json().then(function (j) { return { ok: r.ok, status: r.status, body: j }; }); }).then(function (res) {
      if (res.body && res.body.ok) { render(w, res.body); msg(w, ''); return; }
      var pay = $('[data-pay]', w);
      pay.hidden = true;
      if (res.body && res.body.error === 'unavailable') {
        $('[data-quote]', w).innerHTML = '<p class="msg err" role="alert">Those dates are already booked.</p>';
      } else if (res.status === 503) {
        msg(w, '');
      } else if (res.body && res.body.error) {
        msg(w, 'We could not price those dates. You can still send them on WhatsApp.');
      }
    }).catch(function () { $('[data-pay]', w).hidden = true; });
  }

  function pay(w, box) {
    var d = w._detail, q = w._serverQuote;
    if (!d || !q || !q.ok) return;
    if (box.reportValidity && !box.reportValidity()) return;
    var btn = $('button', box);
    btn.disabled = true;
    msg(w, '');
    var body = {
      stay: d.stay, checkIn: d.checkIn, checkOut: d.checkOut, guests: d.guests,
      name: box.elements.name.value.trim(),
      email: box.elements.email.value.trim(),
      phone: box.elements.phone.value.trim(),
      code: box.elements.code.value.trim()
    };
    fetch('/api/checkout/', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
      .then(function (res) {
        btn.disabled = false;
        if (res.ok && res.body.authorization_url) { location.href = res.body.authorization_url; return; }
        var err = res.body && res.body.error;
        var text = err === 'unavailable' ? 'Those dates are already booked.'
          : err === 'unknown_code' || err === 'code_expired' || err === 'code_min_nights' ? 'That code cannot be used for these dates.'
          : err === 'live_key_refused' || err === 'not_configured' || err === 'not_test_key' ? 'Payment on the site is not ready yet. Please message us on WhatsApp.'
          : 'That payment could not be started. Please try again, or message us on WhatsApp.';
        msg(w, text);
      }).catch(function () { btn.disabled = false; msg(w, 'That payment could not be started. Please try again.'); });
  }

  function detailFrom(w) {
    var f = w.querySelector('form');
    if (!f || !f.elements.checkin || !f.elements.checkin.value || !f.elements.checkout.value) return null;
    var fixed = w.querySelector('.stay-fixed');
    var radio = w.querySelector('input[name=stay]:checked');
    return { stay: fixed ? fixed.value : (radio ? radio.value : 'entire'), checkIn: f.elements.checkin.value, checkOut: f.elements.checkout.value, guests: f.elements.guests.value, client: { ok: true } };
  }

  widgets.forEach(function (w) {
    ensure(w);
    w.addEventListener('tj-quote', function (e) {
      w._detail = e.detail;
      if (!e.detail.checkIn || !e.detail.checkOut || !e.detail.client || !e.detail.client.ok) {
        $('[data-pay]', w).hidden = true;
        return;
      }
      refresh(w);
    });
    var seeded = detailFrom(w);
    if (seeded) { w._detail = seeded; refresh(w); }
  });
})();
