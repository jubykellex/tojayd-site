'use strict';
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.TOJAYDGuestPrefill = api;
})(typeof window !== 'undefined' ? window : null, function () {
  var STAY = { entire: 'Entire home', three: '3 bedrooms', two: '2 bedrooms', master: 'Master suite',
    'entire home': 'Entire home', '3 bedrooms': '3 bedrooms', '2 bedrooms': '2 bedrooms', 'master suite': 'Master suite' };
  var VIA = { direct: 1, airbnb: 2, booking: 3, agent: 4 };
  function safeText(value, max) { return String(value || '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, max || 120); }
  function validDate(value) {
    var s = safeText(value, 10), m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
    if (!m) return '';
    var d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
    return d.toISOString().slice(0, 10) === s ? s : '';
  }
  function parsePrefill(input) {
    var p = input instanceof URLSearchParams ? input : new URLSearchParams(String(input || '').replace(/^\?/, ''));
    var rawStay = safeText(p.get('stay') || p.get('rooms'), 40).toLowerCase();
    var via = safeText(p.get('via'), 20).toLowerCase();
    return { token: /^[\w-]{20,40}$/.test(p.get('b') || '') ? p.get('b') : '',
      ref: /^TJW-[0-9A-F]{12}$/.test(p.get('ref') || '') ? p.get('ref') : '',
      name: safeText(p.get('name'), 120), checkIn: validDate(p.get('checkin') || p.get('in')),
      checkOut: validDate(p.get('checkout') || p.get('out')), stay: STAY[rawStay] || '',
      via: Object.prototype.hasOwnProperty.call(VIA, via) ? via : '', agent: safeText(p.get('agent'), 30) };
  }
  function applyPrefill(form, parsed) {
    if (!form || !parsed) return;
    var fields = form.elements;
    if (parsed.stay && fields.stay) fields.stay.value = parsed.stay;
    if (parsed.checkIn && fields.arrive) fields.arrive.value = parsed.checkIn;
    if (parsed.checkOut && fields.depart) fields.depart.value = parsed.checkOut;
    if (parsed.name && fields.name) fields.name.value = parsed.name;
    if (parsed.agent && fields.agent) fields.agent.value = parsed.agent;
    if (parsed.via && fields.via) fields.via.selectedIndex = VIA[parsed.via] + 0;
  }
  return { parsePrefill: parsePrefill, applyPrefill: applyPrefill, safeText: safeText };
});
