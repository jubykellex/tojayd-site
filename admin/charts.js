/* Hand-built SVG charts for the staff portal. No chart library. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.TojaydCharts = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var INK = '#1C1A22', GOLD = '#B08D57', STONE = '#EFE8DC', WHITE = '#FFFDF8', IVORY = '#F6F1E8';
  var MUTED = '#5F5A66';

  function naira(n) { return '₦' + Math.round(Number(n) || 0).toLocaleString('en-GB'); }
  function esc(t) { return String(t == null ? '' : t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function monthLabel(ym) {
    var p = String(ym || '').split('-');
    if (p.length < 2) return ym || '';
    return new Date(Date.UTC(+p[0], +p[1] - 1, 1)).toLocaleDateString('en-GB', { month: 'short', timeZone: 'UTC' });
  }
  function dayLabel(iso) {
    if (!iso) return '';
    return new Date(String(iso).slice(0, 10) + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
  }
  function empty(title, detail, action) {
    var btn = action ? '<p><button class="btn" type="button" data-empty-tab="' + esc(action.tab) + '"' + (action.lead ? ' data-empty-lead="1"' : '') + '>' + esc(action.label) + '</button></p>' : '';
    return '<div class="chart-empty empty-card"><svg class="ico" width="16" height="16" aria-hidden="true"><use href="#i-layout-dashboard"/></svg><h3 class="ops-heading">' + esc(title) + '</h3><p class="small">' + esc(detail) + '</p>' + btn + '</div>';
  }
  function sparkline(values, w, h) {
    values = values || [];
    w = w || 120; h = h || 28;
    if (!values.length) return '';
    var max = Math.max.apply(null, values.concat([1]));
    var step = values.length > 1 ? (w - 4) / (values.length - 1) : 0;
    var pts = values.map(function (v, i) {
      var x = 2 + i * step;
      var y = h - 3 - ((Number(v) || 0) / max) * (h - 6);
      return x.toFixed(1) + ',' + y.toFixed(1);
    }).join(' ');
    return '<svg class="spark" viewBox="0 0 ' + w + ' ' + h + '" width="' + w + '" height="' + h + '" aria-hidden="true"><polyline fill="none" stroke="' + GOLD + '" stroke-width="1.5" points="' + pts + '"></polyline></svg>';
  }
  function deltaBadge(delta) {
    if (!delta) return '';
    var dir = delta.direction || 'flat';
    return '<span class="kpi-delta ' + esc(dir) + '">' + esc(delta.label || '0%') + '</span>';
  }
  function figures(headers, rows) {
    return '<details class="chart-figures"><summary>Show figures</summary><div class="table-wrap"><table><thead><tr>' +
      headers.map(function (h) { return '<th>' + esc(h) + '</th>'; }).join('') +
      '</tr></thead><tbody>' + rows.map(function (r) {
        return '<tr>' + r.map(function (c) { return '<td>' + esc(c) + '</td>'; }).join('') + '</tr>';
      }).join('') + '</tbody></table></div></details>';
  }
  function tipHost(card) {
    var tip = card.querySelector('[data-chart-tip]');
    if (!tip) {
      tip = document.createElement('div');
      tip.className = 'chart-tip';
      tip.setAttribute('data-chart-tip', '');
      tip.hidden = true;
      card.appendChild(tip);
    }
    return tip;
  }
  function showTip(card, text, x, y) {
    var tip = tipHost(card);
    tip.hidden = false;
    tip.textContent = text;
    var box = card.getBoundingClientRect();
    tip.style.left = Math.max(8, Math.min(box.width - 180, x - box.left + 12)) + 'px';
    tip.style.top = Math.max(8, y - box.top - 36) + 'px';
  }
  function hideTip(card) {
    var tip = card.querySelector('[data-chart-tip]');
    if (tip) tip.hidden = true;
  }
  function bindTips(card) {
    card.querySelectorAll('[data-tip]').forEach(function (el) {
      function on(ev) {
        var pt = ev.touches && ev.touches[0] ? ev.touches[0] : ev;
        showTip(card, el.getAttribute('data-tip'), pt.clientX || 0, pt.clientY || 0);
      }
      el.addEventListener('mouseenter', on);
      el.addEventListener('mousemove', on);
      el.addEventListener('focus', function () {
        var r = el.getBoundingClientRect();
        showTip(card, el.getAttribute('data-tip'), r.left + r.width / 2, r.top);
      });
      el.addEventListener('mouseleave', function () { hideTip(card); });
      el.addEventListener('blur', function () { hideTip(card); });
    });
  }

  function smoothPath(points) {
    if (!points.length) return '';
    if (points.length === 1) return 'M' + points[0][0] + ' ' + points[0][1];
    var d = 'M' + points[0][0] + ' ' + points[0][1];
    for (var i = 0; i < points.length - 1; i++) {
      var p0 = points[i === 0 ? 0 : i - 1];
      var p1 = points[i];
      var p2 = points[i + 1];
      var p3 = points[i + 2] || p2;
      var c1x = p1[0] + (p2[0] - p0[0]) / 6;
      var c1y = p1[1] + (p2[1] - p0[1]) / 6;
      var c2x = p2[0] - (p3[0] - p1[0]) / 6;
      var c2y = p2[1] - (p3[1] - p1[1]) / 6;
      d += ' C' + c1x + ' ' + c1y + ' ' + c2x + ' ' + c2y + ' ' + p2[0] + ' ' + p2[1];
    }
    return d;
  }

  function renderRevenue(host, monthly, today) {
    monthly = monthly || [];
    var has = monthly.some(function (m) { return m.revenueNgn || m.paidCount; });
    if (!has) {
      host.innerHTML = '<article class="chart-card"><h3 class="ops-heading">Monthly revenue and paid bookings</h3>' + empty('No paid stays in the last 12 months', 'Paid test booking 4 is left out of these figures.', { tab: 'prices', label: 'Open Pricing Simulator' }) + '</article>';
      return;
    }
    var w = 640, h = 240, padL = 44, padR = 28, padT = 16, padB = 36;
    var innerW = w - padL - padR, innerH = h - padT - padB;
    var maxRev = Math.max.apply(null, monthly.map(function (m) { return m.revenueNgn || 0; }).concat([1]));
    var maxPaid = Math.max.apply(null, monthly.map(function (m) { return m.paidCount || 0; }).concat([1]));
    var slot = innerW / monthly.length;
    var barW = Math.max(10, slot * 0.46);
    var current = String(today || '').slice(0, 7);
    var bars = '', hits = '', pts = [];
    monthly.forEach(function (m, i) {
      var x = padL + slot * i + (slot - barW) / 2;
      var bh = Math.round(((m.revenueNgn || 0) / maxRev) * innerH);
      var y = padT + innerH - bh;
      var fill = m.month === current ? GOLD : (i % 2 ? INK : '#45414D');
      bars += '<rect x="' + x + '" y="' + y + '" width="' + barW + '" height="' + Math.max(bh, 1) + '" fill="' + fill + '"></rect>';
      var cx = padL + slot * i + slot / 2;
      var cy = padT + innerH - ((m.paidCount || 0) / maxPaid) * innerH;
      pts.push([cx, cy]);
      var tip = monthLabel(m.month) + ' ' + m.month.slice(0, 4) + ': ' + naira(m.revenueNgn) + ', ' + m.paidCount + ' paid';
      hits += '<rect class="chart-hit" tabindex="0" role="img" aria-label="' + esc(tip) + '" data-tip="' + esc(tip) + '" x="' + (padL + slot * i) + '" y="' + padT + '" width="' + slot + '" height="' + innerH + '" fill="transparent"></rect>';
    });
    var labels = monthly.map(function (m, i) {
      var x = padL + slot * i + slot / 2;
      return '<text x="' + x + '" y="' + (h - 12) + '" text-anchor="middle" fill="' + MUTED + '" font-size="11">' + esc(monthLabel(m.month)) + '</text>';
    }).join('');
    var line = '<path d="' + smoothPath(pts) + '" fill="none" stroke="' + GOLD + '" stroke-width="1.5"></path>' +
      pts.map(function (p) { return '<circle cx="' + p[0] + '" cy="' + p[1] + '" r="3" fill="' + GOLD + '"></circle>'; }).join('');
    host.innerHTML = '<article class="chart-card"><h3>Monthly revenue and paid bookings</h3>' +
      '<p class="small">Stone and ink bars are revenue. The antique-gold line is paid bookings. This month is highlighted. Paid test booking 4 is left out.</p>' +
      '<svg class="chart-svg" viewBox="0 0 ' + w + ' ' + h + '" role="img" aria-label="Monthly revenue and paid bookings">' +
      '<line x1="' + padL + '" y1="' + (padT + innerH) + '" x2="' + (w - padR) + '" y2="' + (padT + innerH) + '" stroke="' + STONE + '"></line>' +
      bars + line + hits + labels + '</svg>' +
      figures(['Month', 'Revenue', 'Paid bookings'], monthly.map(function (m) { return [m.month, naira(m.revenueNgn), String(m.paidCount || 0)]; })) +
      '</article>';
    bindTips(host.querySelector('.chart-card'));
  }

  function renderFunnel(host, funnel) {
    funnel = funnel || [];
    var active = funnel.filter(function (s) { return s.stage !== 'lost'; });
    var lost = funnel.filter(function (s) { return s.stage === 'lost'; })[0] || { count: 0, valueNgn: 0, label: 'Lost' };
    var has = funnel.some(function (s) { return s.count; });
    if (!has) {
      host.innerHTML = '<article class="chart-card"><h3 class="ops-heading">Pipeline funnel</h3>' + empty('No pipeline records yet', 'Leads and enquiries will appear here once they are on the board.', { tab: 'pipeline', label: 'Add first lead', lead: true }) + '</article>';
      return;
    }
    var max = Math.max.apply(null, funnel.map(function (s) { return s.count || 0; }).concat([1]));
    var rows = active.map(function (s, i) {
      var pct = Math.round((s.count || 0) / max * 100);
      var next = active[i + 1];
      var conv = next ? ('Stage conversion ' + (s.conversionPct || 0) + '% to ' + next.label) : '';
      var fill = s.stage === 'booked' ? GOLD : INK;
      var tip = s.label + ': ' + s.count + ', ' + naira(s.valueNgn);
      return '<div class="funnel-row"><div class="funnel-lab"><span>' + esc(s.label) + '</span><span class="num">' + esc(String(s.count)) + ' · ' + naira(s.valueNgn) + '</span></div>' +
        '<div class="funnel-track" tabindex="0" data-tip="' + esc(tip) + '" aria-label="' + esc(tip) + '"><i style="width:' + pct + '%;background:' + fill + '"></i></div>' +
        (conv ? '<p class="small funnel-conv">' + esc(conv) + '</p>' : '') + '</div>';
    }).join('');
    host.innerHTML = '<article class="chart-card"><h3>Pipeline funnel</h3>' + rows +
      '<p class="funnel-lost">Lost · <span class="num">' + esc(String(lost.count || 0)) + '</span> · ' + naira(lost.valueNgn) + '</p>' +
      figures(['Stage', 'Count', 'Estimated value'], funnel.map(function (s) { return [s.label, String(s.count || 0), naira(s.valueNgn)]; })) +
      '</article>';
    bindTips(host.querySelector('.chart-card'));
  }

  function occClass(state) {
    if (state === 'booked') return 'occ-booked';
    if (state === 'blocked') return 'occ-blocked';
    if (state === 'held') return 'occ-held';
    return 'occ-open';
  }
  function occTip(cell) {
    var bits = [dayLabel(cell.date), cell.state];
    if (cell.staySize) bits.push(cell.staySize);
    if (cell.channel) bits.push(cell.channel);
    if (cell.reason) bits.push(cell.reason);
    return bits.join(' · ');
  }

  function renderOccupancy(host, occupancy, today) {
    occupancy = occupancy || [];
    if (occupancy.length !== 30) {
      host.innerHTML = '<article class="chart-card"><h3 class="ops-heading">Next 30 nights</h3>' + empty('Occupancy is not available yet', 'The next 30 nights will show here once bookings can be read.', { tab: 'web', label: 'Open website bookings' }) + '</article>';
      return;
    }
    var cells = occupancy.map(function (c, i) {
      var todayMark = c.date === today ? ' occ-today' : '';
      return '<button type="button" class="occ-cell ' + occClass(c.state) + todayMark + '" data-occ="' + i + '" data-tip="' + esc(occTip(c)) + '" aria-label="' + esc(occTip(c)) + '"><span>' + esc(String(c.date).slice(8)) + '</span></button>';
    }).join('');
    host.innerHTML = '<article class="chart-card"><h3>Next 30 nights</h3>' +
      '<p class="small">Booked nights are ink, blocked nights are stone with a hairline, held nights have an antique-gold outline, open nights are warm white. Today is underlined in gold. Paid test booking 4 is left out.</p>' +
      '<p class="occ-hint">Swipe sideways to see all 30 nights.</p>' +
      '<div class="occ-strip" data-occ-strip tabindex="0" role="list">' + cells + '</div>' +
      '<ul class="chart-legend"><li><i class="occ-booked"></i> Booked</li><li><i class="occ-blocked"></i> Blocked</li><li><i class="occ-held"></i> Held</li><li><i class="occ-open"></i> Open</li></ul>' +
      figures(['Date', 'State', 'Stay', 'Channel or reason'], occupancy.map(function (c) { return [c.date, c.state, c.staySize || '', c.channel || c.reason || '']; })) +
      '</article>';
    var card = host.querySelector('.chart-card');
    bindTips(card);
    var strip = card.querySelector('[data-occ-strip]');
    strip.addEventListener('keydown', function (e) {
      var btns = Array.prototype.slice.call(strip.querySelectorAll('.occ-cell'));
      var i = btns.indexOf(document.activeElement);
      if (e.key === 'ArrowRight') { e.preventDefault(); (btns[Math.min(btns.length - 1, Math.max(0, i) + 1)] || btns[0]).focus(); }
      if (e.key === 'ArrowLeft') { e.preventDefault(); (btns[Math.max(0, (i < 0 ? 0 : i) - 1)] || btns[0]).focus(); }
    });
  }

  function stackBar(label, parts) {
    var total = parts.reduce(function (s, p) { return s + (p.value || 0); }, 0) || 1;
    var segs = parts.map(function (p) {
      var pct = Math.round((p.value || 0) / total * 100);
      return '<i class="' + p.cls + '" style="width:' + pct + '%" title="' + esc(p.label) + '"></i>';
    }).join('');
    var legend = parts.map(function (p) {
      return '<li><i class="' + p.cls + '"></i> ' + esc(p.label) + ' · ' + esc(String(p.count || 0)) + ' · ' + naira(p.value) + '</li>';
    }).join('');
    return '<div class="stack-block"><p class="small">' + esc(label) + '</p><div class="stack-bar" tabindex="0" data-tip="' + esc(label) + '" aria-label="' + esc(label) + '">' + segs + '</div><ul class="chart-legend">' + legend + '</ul></div>';
  }

  function renderMix(host, mix) {
    mix = mix || { channel: {}, stay: {} };
    var ch = mix.channel || {}, st = mix.stay || {};
    var channelParts = [
      { label: 'Direct Paystack', cls: 'mix-ink', count: (ch.paystack && ch.paystack.count) || 0, value: (ch.paystack && ch.paystack.revenueNgn) || 0 },
      { label: 'Manual or WhatsApp', cls: 'mix-gold', count: (ch.manual && ch.manual.count) || 0, value: (ch.manual && ch.manual.revenueNgn) || 0 },
      { label: 'OTA blocks', cls: 'mix-stone', count: (ch.ota && ch.ota.count) || 0, value: (ch.ota && ch.ota.revenueNgn) || 0 }
    ];
    var stayParts = [
      { label: 'Entire home', cls: 'mix-ink', count: (st.entire && st.entire.count) || 0, value: (st.entire && st.entire.revenueNgn) || 0 },
      { label: '3 bedrooms', cls: 'mix-gold', count: (st.three && st.three.count) || 0, value: (st.three && st.three.revenueNgn) || 0 },
      { label: '2 bedrooms', cls: 'mix-stone', count: (st.two && st.two.count) || 0, value: (st.two && st.two.revenueNgn) || 0 },
      { label: 'Master suite', cls: 'mix-white', count: (st.master && st.master.count) || 0, value: (st.master && st.master.revenueNgn) || 0 }
    ];
    var has = channelParts.concat(stayParts).some(function (p) { return p.count || p.value; });
    if (!has) {
      host.innerHTML = '<article class="chart-card"><h3 class="ops-heading">Channel and stay share</h3>' + empty('No paid mix yet', 'Paid stays will fill these stacked bars. Paid test booking 4 is left out.', { tab: 'prices', label: 'Open Pricing Simulator' }) + '</article>';
      return;
    }
    host.innerHTML = '<article class="chart-card"><h3>Channel and stay share</h3>' +
      stackBar('Channel mix', channelParts) + stackBar('Stay mix', stayParts) +
      figures(['Share', 'Count', 'Revenue'], channelParts.concat(stayParts).map(function (p) { return [p.label, String(p.count), naira(p.value)]; })) +
      '</article>';
    bindTips(host.querySelector('.chart-card'));
  }

  function renderOverview(insights) {
    insights = insights || {};
    var rev = document.querySelector('[data-chart-revenue]');
    var fun = document.querySelector('[data-chart-funnel]');
    var occ = document.querySelector('[data-chart-occupancy]');
    var mix = document.querySelector('[data-mix]');
    if (rev) renderRevenue(rev, insights.monthly, insights.today);
    if (fun) renderFunnel(fun, insights.funnel);
    if (occ) renderOccupancy(occ, insights.occupancy, insights.today);
    if (mix) renderMix(mix, insights.mix);
  }

  return {
    naira: naira, renderOverview: renderOverview, renderRevenue: renderRevenue,
    renderFunnel: renderFunnel, renderOccupancy: renderOccupancy, renderMix: renderMix,
    sparkline: sparkline, deltaBadge: deltaBadge
  };
});
