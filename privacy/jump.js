/* Sticky jump bar: mark the section in view. Links work without this file. */
(function () {
  'use strict';
  var bar = document.querySelector('[data-jump]');
  if (!bar) return;
  var links = Array.prototype.slice.call(bar.querySelectorAll('a[href^="#"]'));
  var ids = links.map(function (a) { return a.getAttribute('href').slice(1); });
  function mark() {
    var current = ids[0];
    ids.forEach(function (id) {
      var el = document.getElementById(id);
      if (el && el.getBoundingClientRect().top <= 240) current = id;
    });
    links.forEach(function (a) {
      if (a.getAttribute('href') === '#' + current) a.setAttribute('aria-current', 'true');
      else a.removeAttribute('aria-current');
    });
  }
  function later() {
    requestAnimationFrame(function () { requestAnimationFrame(mark); });
    setTimeout(mark, 0);
    setTimeout(mark, 120);
    setTimeout(mark, 320);
  }
  mark();
  window.addEventListener('scroll', mark, { passive: true });
  window.addEventListener('hashchange', later);
  bar.addEventListener('click', later);
})();
