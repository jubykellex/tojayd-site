/* FAQ search, category filter and accordion. Questions stay visible without this file. */
(function () {
  'use strict';
  var root = document.querySelector('[data-faq]');
  if (!root) return;
  var reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var input = document.querySelector('[data-faq-search]');
  var pills = Array.prototype.slice.call(document.querySelectorAll('[data-faq-cat]'));
  var items = Array.prototype.slice.call(root.querySelectorAll('details[data-cat]'));
  var countEl = document.querySelector('[data-faq-count]');
  var empty = document.querySelector('[data-faq-empty]');
  var cat = 'all';

  function norm(s) { return String(s || '').toLowerCase().replace(/\s+/g, ' ').trim(); }

  function apply() {
    var q = norm(input && input.value);
    var n = 0;
    items.forEach(function (el) {
      var hay = norm(el.textContent);
      var okCat = cat === 'all' || el.getAttribute('data-cat') === cat;
      var okQ = !q || hay.indexOf(q) !== -1;
      var show = okCat && okQ;
      el.hidden = !show;
      if (show) n += 1;
    });
    if (countEl) countEl.textContent = n === 1 ? '1 question' : n + ' questions';
    if (empty) empty.hidden = n !== 0;
  }

  function setOpen(el, open) {
    var panel = el.querySelector('.faq-a');
    if (reduce || !panel) {
      el.open = open;
      return;
    }
    if (open) {
      el.open = true;
      panel.style.opacity = '0';
      panel.style.transform = 'translateY(-6px)';
      requestAnimationFrame(function () {
        panel.style.transition = 'opacity 200ms ease, transform 200ms ease';
        panel.style.opacity = '1';
        panel.style.transform = 'none';
      });
    } else {
      panel.style.transition = 'opacity 200ms ease, transform 200ms ease';
      panel.style.opacity = '0';
      panel.style.transform = 'translateY(-6px)';
      setTimeout(function () {
        el.open = false;
        panel.style.opacity = '';
        panel.style.transform = '';
        panel.style.transition = '';
      }, 200);
    }
  }

  items.forEach(function (el) {
    var summary = el.querySelector('summary');
    if (!summary) return;
    summary.addEventListener('click', function (e) {
      e.preventDefault();
      setOpen(el, !el.open);
    });
    summary.addEventListener('keydown', function (e) {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      e.preventDefault();
      setOpen(el, !el.open);
    });
  });

  pills.forEach(function (btn) {
    btn.addEventListener('click', function () {
      cat = btn.getAttribute('data-faq-cat') || 'all';
      pills.forEach(function (b) { b.setAttribute('aria-pressed', String(b === btn)); });
      apply();
    });
  });

  if (input) {
    input.addEventListener('input', apply);
    input.addEventListener('search', apply);
  }
  apply();
})();
