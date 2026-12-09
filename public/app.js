/* =========================================================
   LOKĀS — interactions
   ========================================================= */
(() => {
  'use strict';

  const body = document.body;
  const root = document.documentElement;
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ---------- Écran de chargement ---------- */
  const loader = document.getElementById('loader');
  const loaderBar = document.getElementById('loader-progress');
  const loaderPercent = document.getElementById('loader-percent');
  const loaderSkip = document.querySelector('[data-skip-loader]');
  let loaderDone = false;
  let loaderTimer = null;

  function setLoaderProgress(value) {
    const progress = Math.max(0, Math.min(100, Math.round(value)));
    if (loaderBar) loaderBar.style.width = `${progress}%`;
    if (loaderPercent) loaderPercent.textContent = String(progress).padStart(2, '0');
  }

  function finishLoader() {
    if (loaderDone) return;
    loaderDone = true;
    window.clearInterval(loaderTimer);
    setLoaderProgress(100);
    root.classList.remove('is-loading');
    if (!loader) return;

    loader.classList.add('is-done');
    loader.setAttribute('aria-hidden', 'true');
    window.setTimeout(() => {
      loader.hidden = true;
      loader.remove();
    }, reduceMotion ? 50 : 700);
  }

  if (loader) {
    let progress = 0;
    setLoaderProgress(0);
    loaderTimer = window.setInterval(() => {
      progress += Math.max(0.8, (92 - progress) * 0.12);
      if (progress > 92) progress = 92;
      setLoaderProgress(progress);
    }, 40);

    const minDelay = reduceMotion ? 250 : 1050;
    const startedAt = performance.now();
    const finishWhenReady = () => {
      const elapsed = performance.now() - startedAt;
      window.setTimeout(finishLoader, Math.max(0, minDelay - elapsed));
    };

    if (document.readyState === 'complete') {
      finishWhenReady();
    } else {
      window.addEventListener('load', finishWhenReady, { once: true });
    }

    // Filet de sécurité : on ne bloque jamais la page plus de 4 s.
    window.setTimeout(finishLoader, 4000);
    loaderSkip?.addEventListener('click', finishLoader);
  } else {
    root.classList.remove('is-loading');
  }

  /* ---------- Toast ---------- */
  const toast = document.getElementById('toast');
  let toastTimer = null;

  function showToast(message) {
    if (!toast) return;
    window.clearTimeout(toastTimer);
    toast.textContent = message;
    toast.classList.add('is-visible');
    toastTimer = window.setTimeout(() => {
      toast.classList.remove('is-visible');
    }, 3400);
  }

  /* ---------- Header / back to top ---------- */
  const header = document.getElementById('header');
  const backToTop = document.querySelector('.back-to-top');

  function onScroll() {
    const y = window.scrollY;
    if (header) header.classList.toggle('is-scrolled', y > 20);
    if (backToTop) backToTop.classList.toggle('is-visible', y > 720);
  }

  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  if (backToTop) {
    backToTop.addEventListener('click', () => {
      window.scrollTo({ top: 0, behavior: reduceMotion ? 'auto' : 'smooth' });
    });
  }

  /* ---------- Menu mobile ---------- */
  const mobileMenu = document.getElementById('mobile-menu');
  const menuToggle = document.querySelector('.menu-toggle');
  const menuClose = document.querySelector('.menu-close');
  let lastFocused = null;

  function openMenu() {
    if (!mobileMenu || !menuToggle) return;
    lastFocused = document.activeElement;
    mobileMenu.classList.add('is-open');
    mobileMenu.setAttribute('aria-hidden', 'false');
    menuToggle.setAttribute('aria-expanded', 'true');
    body.classList.add('menu-open');
    window.setTimeout(() => menuClose?.focus(), 40);
  }

  function closeMenu() {
    if (!mobileMenu || !menuToggle) return;
    if (!mobileMenu.classList.contains('is-open')) return;
    mobileMenu.classList.remove('is-open');
    mobileMenu.setAttribute('aria-hidden', 'true');
    menuToggle.setAttribute('aria-expanded', 'false');
    body.classList.remove('menu-open');
    if (lastFocused && typeof lastFocused.focus === 'function') lastFocused.focus();
  }

  if (menuToggle && mobileMenu) {
    menuToggle.addEventListener('click', () => {
      if (mobileMenu.classList.contains('is-open')) closeMenu();
      else openMenu();
    });

    menuClose?.addEventListener('click', closeMenu);

    mobileMenu.querySelectorAll('a[href]').forEach((link) => {
      link.addEventListener('click', closeMenu);
    });

    mobileMenu.addEventListener('keydown', (event) => {
      if (event.key !== 'Tab') return;
      const focusables = [...mobileMenu.querySelectorAll('a[href], button:not([disabled])')]
        .filter((el) => el.offsetParent !== null);
      if (!focusables.length) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];

      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    });

    window.addEventListener('resize', () => {
      if (window.innerWidth > 1000) closeMenu();
    });

    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') closeMenu();
    });
  }

  /* ---------- Reveal au scroll ---------- */
  const revealElements = document.querySelectorAll('.reveal');

  if ('IntersectionObserver' in window && !reduceMotion) {
    const observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-visible');
          observer.unobserve(entry.target);
        }
      });
    }, { threshold: 0.12, rootMargin: '0px 0px -40px 0px' });

    revealElements.forEach((el) => observer.observe(el));
  } else {
    revealElements.forEach((el) => el.classList.add('is-visible'));
  }

  /* ---------- Liens en construction ---------- */
  document.querySelectorAll('[data-placeholder]').forEach((link) => {
    link.addEventListener('click', (event) => {
      event.preventDefault();
      showToast(link.dataset.placeholder || 'Page à venir.');
    });
  });

  /* ---------- Année ---------- */
  const year = document.getElementById('year');
  if (year) year.textContent = String(new Date().getFullYear());
})();
