/* Stay pages: keep the visualiser on this page's stay after it boots. */
(function () {
  'use strict';
  var stay = document.body && document.body.getAttribute('data-stay');
  if (!stay) return;
  function apply() {
    var radio = document.querySelector('[data-visualiser] input[name="viz-stay"][value="' + stay + '"]');
    if (!radio) return;
    if (!radio.checked) {
      radio.checked = true;
      radio.dispatchEvent(new Event('change', { bubbles: true }));
    }
  }
  function boot() {
    apply();
    setTimeout(apply, 0);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();

  var bar = document.querySelector('[data-stay-cta]');
  var book = document.getElementById('book');
  if (bar && book && 'IntersectionObserver' in window) {
    new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) { bar.classList.toggle('is-away', entry.isIntersecting); });
    }, { threshold: 0.15 }).observe(book);
  }
})();
