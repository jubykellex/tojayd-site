/* Tojayd Stays: scroll progress and header scrolled state. Content stays visible without this file. */
(function () {
  'use strict';
  var reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var hdr = document.querySelector('.hdr');
  var bar = document.createElement('div');
  bar.className = 'scroll-progress';
  bar.setAttribute('aria-hidden', 'true');
  var fill = document.createElement('i');
  bar.appendChild(fill);
  document.body.insertBefore(bar, document.body.firstChild);

  function progress() {
    var max = document.documentElement.scrollHeight - window.innerHeight;
    var p = max > 0 ? Math.min(1, Math.max(0, window.scrollY / max)) : 0;
    fill.style.transform = 'scaleX(' + p + ')';
  }

  function header() {
    if (!hdr) return;
    hdr.classList.toggle('is-scrolled', window.scrollY > 8);
  }

  var ticking = false;
  function onScroll() {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(function () {
      header();
      if (!CSS.supports('animation-timeline: scroll(root)')) progress();
      ticking = false;
    });
  }

  header();
  if (!CSS.supports('animation-timeline: scroll(root)')) progress();
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', onScroll, { passive: true });
  if (reduce) fill.style.transition = 'none';
})();
