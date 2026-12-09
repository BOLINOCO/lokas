/* =========================================================
   LOKĀS — plateforme : annonces, compte, paiements
   ========================================================= */
(() => {
  'use strict';

  const $ = (selector, scope = document) => scope.querySelector(selector);
  const $$ = (selector, scope = document) => [...scope.querySelectorAll(selector)];
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const body = document.body;

  const state = {
    user: null,
    listings: [],
    myListings: [],
    orders: [],
    filter: 'all',
    activeListing: null,
    checkout: null,
    pendingListingId: null
  };

  const OFFER = {
    location: { label: 'À LOUER', short: 'LOCATION', detail: 'Louer' },
    vente: { label: 'À VENDRE', short: 'VENTE', detail: 'Vendre' },
    both: { label: 'LOUER & VENDRE', short: 'LES DEUX', detail: 'Louer & vendre' }
  };

  /* ---------- Helpers ---------- */
  function esc(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function money(value) {
    if (value == null || value === '') return '—';
    return new Intl.NumberFormat('fr-FR').format(Number(value)) + ' €';
  }

  function money2(value) {
    return new Intl.NumberFormat('fr-FR', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    }).format(Number(value) || 0) + ' €';
  }

  function safePhoto(src) {
    if (typeof src !== 'string') return '/assets/boards/placeholder.svg';
    if (src.startsWith('/assets/') || src.startsWith('/uploads/') || src.startsWith('data:image/') || /^https:\/\//.test(src)) return src;
    return '/assets/boards/placeholder.svg';
  }

  function initials(name) {
    return String(name || '?').trim().charAt(0).toUpperCase() || '?';
  }

  function isoDate(date) {
    return date.toISOString().slice(0, 10);
  }

  function addDays(days) {
    const date = new Date();
    date.setDate(date.getDate() + days);
    return isoDate(date);
  }

  function daysBetween(start, end) {
    if (!start || !end) return 0;
    const from = Date.parse(`${start}T00:00:00Z`);
    const to = Date.parse(`${end}T00:00:00Z`);
    if (!Number.isFinite(from) || !Number.isFinite(to) || to < from) return 0;
    return Math.round((to - from) / 86400000) + 1;
  }

  async function api(path, options = {}) {
    const response = await fetch(path, {
      credentials: 'same-origin',
      ...options
    });
    let payload = {};
    try {
      payload = await response.json();
    } catch (error) {
      payload = {};
    }
    if (!response.ok) {
      const error = new Error(payload.error || 'Erreur réseau. Réessaie.');
      error.status = response.status;
      throw error;
    }
    return payload;
  }

  /* ---------- Toast ---------- */
  const toast = $('#toast');
  let toastTimer = null;

  function showToast(message) {
    if (!toast) return;
    window.clearTimeout(toastTimer);
    toast.textContent = message;
    toast.classList.add('is-visible');
    toastTimer = window.setTimeout(() => toast.classList.remove('is-visible'), 3800);
  }

  /* ---------- Dialogues ---------- */
  function syncModalState() {
    body.classList.toggle('modal-open', $$('dialog.modal[open]').length > 0);
  }

  function openDialog(dialog) {
    if (!dialog) return;
    if (!dialog.open) dialog.showModal();
    syncModalState();
    window.setTimeout(() => dialog.querySelector('.modal-close')?.focus(), 60);
  }

  function closeDialog(dialog) {
    if (!dialog || !dialog.open) return;
    dialog.close();
  }

  $$('dialog.modal').forEach((dialog) => {
    dialog.addEventListener('close', syncModalState);
    dialog.addEventListener('cancel', syncModalState);
    dialog.addEventListener('click', (event) => {
      if (event.target === dialog) closeDialog(dialog);
    });
  });

  $$('[data-close]').forEach((button) => {
    button.addEventListener('click', () => closeDialog(button.closest('dialog')));
  });

  /* ---------- Header / scroll ---------- */
  const header = $('#header');
  const backToTop = $('.back-to-top');

  function onScroll() {
    if (header) header.classList.toggle('is-scrolled', window.scrollY > 20);
    if (backToTop) backToTop.classList.toggle('is-visible', window.scrollY > 620);
  }

  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  backToTop?.addEventListener('click', () => {
    window.scrollTo({ top: 0, behavior: reduceMotion ? 'auto' : 'smooth' });
  });

  /* ---------- Vue marché / compte ---------- */
  const marketView = $('#view-market');
  const accountView = $('#view-account');
  const accountAuth = $('#account-auth');
  const accountDashboard = $('#account-dashboard');

  function currentView() {
    return location.hash === '#compte' ? 'account' : 'market';
  }

  function showView() {
    const view = currentView();
    if (marketView) marketView.hidden = view !== 'market';
    if (accountView) accountView.hidden = view !== 'account';

    $$('.pf-nav [data-view-link]').forEach((link) => {
      link.classList.toggle('is-active', link.dataset.viewLink === view);
    });

    if (view === 'account' && state.user) loadAccountData();

    window.scrollTo({ top: 0, behavior: 'auto' });
  }

  window.addEventListener('hashchange', showView);

  /* ---------- Auth ---------- */
  const headerAccount = $('#header-account');
  const loginForm = $('#login-form');
  const signupForm = $('#signup-form');
  const loginError = $('#login-error');
  const signupError = $('#signup-error');

  function showAuthError(element, message) {
    if (!element) return;
    element.textContent = message;
    element.hidden = !message;
  }

  function updateAuthUI() {
    const logged = Boolean(state.user);

    if (headerAccount) {
      headerAccount.innerHTML = logged
        ? 'MON COMPTE <svg class="icon"><use href="#icon-user"/></svg>'
        : 'CONNEXION <svg class="icon"><use href="#icon-user"/></svg>';
    }

    if (accountAuth) accountAuth.hidden = logged;
    if (accountDashboard) accountDashboard.hidden = !logged;

    if (logged) {
      const pseudo = $('#account-pseudo');
      if (pseudo) pseudo.textContent = state.user.pseudo;
    }
  }

  function afterAuth() {
    updateAuthUI();
    loadSessionListings();
    showView();

    if (state.pendingListingId) {
      const id = state.pendingListingId;
      state.pendingListingId = null;
      window.setTimeout(() => {
        if (location.hash !== '#annonces') location.hash = '#annonces';
        window.setTimeout(() => openDetail(id), 120);
      }, 120);
    }
  }

  async function loadSession() {
    try {
      const data = await api('/api/auth/me');
      state.user = data.user;
    } catch (error) {
      state.user = null;
    }
    updateAuthUI();
  }

  async function login(event) {
    event.preventDefault();
    if (!loginForm) return;
    showAuthError(loginError, '');

    const data = new FormData(loginForm);
    const email = String(data.get('email') || '').trim();
    const password = String(data.get('password') || '');

    if (!email || !password) {
      showAuthError(loginError, 'Renseigne ton email et ton mot de passe.');
      return;
    }

    const button = loginForm.querySelector('button[type="submit"]');
    const label = button.innerHTML;
    button.disabled = true;
    button.textContent = 'CONNEXION…';

    try {
      const result = await api('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password })
      });
      state.user = result.user;
      loginForm.reset();
      afterAuth();
      showToast(`Bienvenue ${state.user.pseudo}. Wax on.`);
    } catch (error) {
      showAuthError(loginError, error.message);
    } finally {
      button.disabled = false;
      button.innerHTML = label;
    }
  }

  async function signup(event) {
    event.preventDefault();
    if (!signupForm) return;
    showAuthError(signupError, '');

    const data = new FormData(signupForm);
    const pseudo = String(data.get('pseudo') || '').trim();
    const email = String(data.get('email') || '').trim();
    const password = String(data.get('password') || '');

    if (pseudo.length < 2) return showAuthError(signupError, 'Pseudo trop court (2 caractères minimum).');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return showAuthError(signupError, 'Email invalide.');
    if (password.length < 6) return showAuthError(signupError, 'Mot de passe trop court (6 caractères minimum).');

    const button = signupForm.querySelector('button[type="submit"]');
    const label = button.innerHTML;
    button.disabled = true;
    button.textContent = 'CRÉATION…';

    try {
      const result = await api('/api/auth/signup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pseudo, email, password })
      });
      state.user = result.user;
      signupForm.reset();
      afterAuth();
      showToast('Compte créé. Tu peux publier ta première planche.');
    } catch (error) {
      showAuthError(signupError, error.message);
    } finally {
      button.disabled = false;
      button.innerHTML = label;
    }
  }

  loginForm?.addEventListener('submit', login);
  signupForm?.addEventListener('submit', signup);

  $$('[data-auth-tab]').forEach((tab) => {
    tab.addEventListener('click', () => {
      const mode = tab.dataset.authTab;
      $$('[data-auth-tab]').forEach((item) => {
        const active = item === tab;
        item.classList.toggle('is-active', active);
        item.setAttribute('aria-selected', String(active));
      });
      if (loginForm) loginForm.hidden = mode !== 'login';
      if (signupForm) signupForm.hidden = mode !== 'signup';
      showAuthError(loginError, '');
      showAuthError(signupError, '');
    });
  });

  $('[data-logout]')?.addEventListener('click', async () => {
    try {
      await api('/api/auth/logout', { method: 'POST' });
    } catch (error) {
      // On déconnecte quand même côté interface.
    }
    state.user = null;
    state.myListings = [];
    state.orders = [];
    updateAuthUI();
    showView();
    showToast('Déconnecté. À la prochaine session.');
  });

  /* ---------- Données ---------- */
  async function loadListings() {
    try {
      const data = await api('/api/listings');
      state.listings = data.listings || [];
      renderMarket();
    } catch (error) {
      showToast(error.message);
    }
  }

  async function loadSessionListings() {
    if (!state.user) {
      state.myListings = [];
      renderAccount();
      return;
    }
    try {
      const [mine, orders] = await Promise.all([
        api('/api/listings/mine'),
        api('/api/orders/mine')
      ]);
      state.myListings = mine.listings || [];
      state.orders = orders.orders || [];
    } catch (error) {
      state.myListings = [];
      state.orders = [];
    }
    renderAccount();
  }

  async function loadAccountData() {
    if (!state.user) {
      renderAccount();
      return;
    }
    await loadSessionListings();
  }

  /* ---------- Rendu marché ---------- */
  const grid = $('#listings-grid');
  const marketEmpty = $('#market-empty');
  const marketCount = $('#market-count');

  function offerFlag(type, extra = '') {
    if (type === 'both') {
      return `<span class="offer-flag offer-flag--both ${extra}"><span>À LOUER</span><span>À VENDRE</span></span>`;
    }
    return `<span class="offer-flag offer-flag--${type} ${extra}">${OFFER[type]?.label || 'OFFRE'}</span>`;
  }

  function setOfferFlag(element, type, extra = '') {
    if (!element) return;
    element.className = `offer-flag offer-flag--${type} ${extra}`.trim();
    element.innerHTML = type === 'both'
      ? '<span>À LOUER</span><span>À VENDRE</span>'
      : (OFFER[type]?.label || 'OFFRE');
  }

  function priceBlocks(listing) {
    const blocks = [];
    if (listing.offerType !== 'vente') {
      blocks.push(`<div class="price-block"><span>LOCATION</span><strong>${money(listing.rentPrice)}</strong><em>/ jour</em></div>`);
    }
    if (listing.offerType !== 'location') {
      blocks.push(`<div class="price-block"><span>VENTE</span><strong>${money(listing.salePrice)}</strong><em>prix ferme</em></div>`);
    }
    return blocks.join('');
  }

  function matchesFilter(listing, filter) {
    if (filter === 'all') return true;
    if (filter === 'both') return listing.offerType === 'both';
    return listing.offerType === filter || listing.offerType === 'both';
  }

  function renderMarket() {
    if (!grid) return;

    const filtered = state.listings.filter((listing) => matchesFilter(listing, state.filter));

    grid.innerHTML = filtered.map((listing) => `
      <article class="listing-card" data-id="${listing.id}">
        <span class="listing-tape" aria-hidden="true"></span>
        <div class="listing-photo-wrap">
          ${offerFlag(listing.offerType)}
          <img class="listing-photo" src="${safePhoto(listing.photo)}" alt="Planche ${esc(listing.title)}" loading="lazy" width="440" height="1120">
          <span class="listing-ref">#${String(listing.id).padStart(3, '0')} · ${esc(listing.spot.toUpperCase())}</span>
        </div>

        <div class="listing-body">
          <div class="listing-top">
            <h3>${esc(listing.title)}</h3>
            <span class="verified"><svg class="icon"><use href="#icon-check"/></svg> LOKĀS VERIFIED</span>
          </div>
          <p class="listing-meta">${esc(listing.shape.toUpperCase())} · ${esc(listing.size)} · ${esc(listing.volume || 'VOLUME N/C')} · ÉTAT ${esc(listing.condition)}</p>
          <p class="listing-desc">${esc(listing.description)}</p>

          <div class="listing-prices">${priceBlocks(listing)}</div>

          <div class="listing-foot">
            <span class="listing-owner"><span class="owner-avatar">${esc(initials(listing.owner))}</span><span>${esc(listing.owner)}<small>rider local</small></span></span>
            <button class="listing-link" type="button" data-open-listing="${listing.id}">VOIR L'ANNONCE <svg class="icon"><use href="#icon-arrow"/></svg></button>
          </div>
        </div>
      </article>
    `).join('');

    const counts = {
      all: state.listings.length,
      location: state.listings.filter((listing) => listing.offerType === 'location' || listing.offerType === 'both').length,
      vente: state.listings.filter((listing) => listing.offerType === 'vente' || listing.offerType === 'both').length,
      both: state.listings.filter((listing) => listing.offerType === 'both').length
    };

    Object.entries(counts).forEach(([key, value]) => {
      const element = $(`#count-${key}`);
      if (element) element.textContent = String(value);
    });

    const stat = $('#stat-listings');
    if (stat) stat.textContent = String(counts.all).padStart(2, '0');

    if (marketEmpty) marketEmpty.hidden = filtered.length > 0;
    if (grid) grid.hidden = filtered.length === 0;
    if (marketCount) {
      marketCount.textContent = filtered.length === 0
        ? 'Aucune annonce avec ce filtre'
        : `${filtered.length} annonce${filtered.length > 1 ? 's' : ''} affichée${filtered.length > 1 ? 's' : ''}`;
    }
  }

  $$('.offer-filter').forEach((button) => {
    button.addEventListener('click', () => {
      state.filter = button.dataset.offer || 'all';
      $$('.offer-filter').forEach((item) => {
        const active = item === button;
        item.classList.toggle('is-active', active);
        item.setAttribute('aria-pressed', String(active));
      });
      renderMarket();
    });
  });

  grid?.addEventListener('click', (event) => {
    const button = event.target.closest('[data-open-listing]');
    if (!button) return;
    openDetail(Number(button.dataset.openListing));
  });

  /* ---------- Détail annonce ---------- */
  const boardModal = $('#board-modal');
  const detailFlag = $('#detail-flag');
  const detailPhoto = $('#detail-photo');
  const detailRef = $('#detail-ref');
  const detailOwnerKicker = $('#detail-owner-kicker');
  const detailTitle = $('#detail-title');
  const detailType = $('#detail-type');
  const detailDesc = $('#detail-desc');
  const detailSize = $('#detail-size');
  const detailVolume = $('#detail-volume');
  const detailShape = $('#detail-shape');
  const detailCondition = $('#detail-condition');
  const detailSpot = $('#detail-spot');
  const detailOffer = $('#detail-offer');
  const detailPrices = $('#detail-prices');
  const detailRentDates = $('#detail-rent-dates');
  const detailFrom = $('#detail-from');
  const detailTo = $('#detail-to');
  const detailTotalLine = $('#detail-total-line');
  const detailRentButton = $('#detail-rent');
  const detailBuyButton = $('#detail-buy');

  function updateRentTotal() {
    if (!state.activeListing) return 0;
    const days = daysBetween(detailFrom?.value, detailTo?.value);
    const total = days * Number(state.activeListing.rentPrice || 0);

    if (detailTotalLine) {
      detailTotalLine.innerHTML = days > 0
        ? `${days} jour${days > 1 ? 's' : ''} · <b>${money(total)}</b>`
        : 'Choisis des dates valides.';
    }
    if (detailRentButton) {
      detailRentButton.innerHTML = days > 0
        ? `RÉSERVER · ${money(total)} <svg class="icon"><use href="#icon-arrow"/></svg>`
        : 'RÉSERVER <svg class="icon"><use href="#icon-arrow"/></svg>';
    }
    return total;
  }

  function setDefaultDates() {
    if (!detailFrom || !detailTo) return;
    const today = addDays(0);
    detailFrom.min = today;
    detailTo.min = today;
    detailFrom.value = addDays(1);
    detailTo.value = addDays(2);
    updateRentTotal();
  }

  function openDetail(id) {
    const listing = state.listings.find((item) => item.id === id);
    if (!listing) return;
    state.activeListing = listing;

    if (detailFlag) setOfferFlag(detailFlag, listing.offerType, 'offer-flag--modal');    if (detailPhoto) {
      detailPhoto.src = safePhoto(listing.photo);
      detailPhoto.alt = `Planche ${listing.title}`;
    }
    if (detailRef) detailRef.textContent = `#${String(listing.id).padStart(3, '0')}`;
    if (detailOwnerKicker) detailOwnerKicker.textContent = listing.owner;
    if (detailTitle) detailTitle.textContent = listing.title;
    if (detailType) detailType.textContent = `${listing.shape.toUpperCase()} · ${listing.spot.toUpperCase()}`;
    if (detailDesc) detailDesc.textContent = listing.description;
    if (detailSize) detailSize.textContent = listing.size;
    if (detailVolume) detailVolume.textContent = listing.volume || 'N/C';
    if (detailShape) detailShape.textContent = listing.shape;
    if (detailCondition) detailCondition.textContent = listing.condition;
    if (detailSpot) detailSpot.textContent = listing.spot;
    if (detailOffer) detailOffer.textContent = OFFER[listing.offerType]?.detail || '—';
    if (detailPrices) detailPrices.innerHTML = priceBlocks(listing);

    const canRent = listing.offerType !== 'vente';
    const canBuy = listing.offerType !== 'location';

    if (detailRentDates) detailRentDates.hidden = !canRent;
    if (detailRentButton) detailRentButton.hidden = !canRent;
    if (detailBuyButton) {
      detailBuyButton.hidden = !canBuy;
      detailBuyButton.innerHTML = `ACHETER · ${money(listing.salePrice)} <svg class="icon"><use href="#icon-arrow"/></svg>`;
    }

    if (canRent) setDefaultDates();

    openDialog(boardModal);
  }

  function requireUser() {
    if (state.user) return true;
    if (state.activeListing) state.pendingListingId = state.activeListing.id;
    closeDialog(boardModal);
    if (location.hash !== '#compte') location.hash = '#compte';
    showToast('Crée un compte ou connecte-toi pour continuer.');
    return false;
  }

  detailFrom?.addEventListener('change', () => {
    if (detailTo) {
      detailTo.min = detailFrom.value || addDays(0);
      if (detailTo.value && detailTo.value < detailTo.min) detailTo.value = detailTo.min;
    }
    updateRentTotal();
  });
  detailTo?.addEventListener('change', updateRentTotal);

  detailRentButton?.addEventListener('click', () => {
    if (!requireUser()) return;
    const days = daysBetween(detailFrom?.value, detailTo?.value);
    if (!days) {
      showToast('Choisis des dates de location valides.');
      return;
    }
    openPayment('rent');
  });

  detailBuyButton?.addEventListener('click', () => {
    if (!requireUser()) return;
    openPayment('buy');
  });

  /* ---------- Paiement ---------- */
  const paymentModal = $('#payment-modal');
  const paymentFlow = $('#payment-flow');
  const paySuccess = $('#pay-success');
  const payTitle = $('#pay-title');
  const payBoard = $('#pay-board');
  const payDatesRow = $('#pay-dates-row');
  const payDates = $('#pay-dates');
  const payTotal = $('#pay-total');
  const payConfirm = $('#pay-confirm');
  const payConfirmAmount = $('#pay-confirm-amount');
  const cashPanel = $('#cash-panel');
  const stripePanel = $('#stripe-panel');
  const payCommissionRow = $('#pay-commission-row');
  const payCommission = $('#pay-commission');
  const payNetRow = $('#pay-net-row');
  const payNet = $('#pay-net');
  const paySuccessStamp = $('#pay-success-stamp');
  const paySuccessTitle = $('#pay-success-title');
  const paySuccessText = $('#pay-success-text');
  const paySuccessRef = $('#pay-success-ref');

  function selectedMethod() {
    return $('input[name="pay-method"]:checked')?.value || 'cash';
  }

  function syncPaymentPanels() {
    const method = selectedMethod();
    const stripe = method === 'stripe';
    if (cashPanel) cashPanel.hidden = stripe;
    if (stripePanel) stripePanel.hidden = !stripe;

    const total = Number(state.checkout?.total || 0);
    const commission = stripe ? Math.round(total * 2) / 100 : 0;
    const net = total - commission;

    if (payCommissionRow) payCommissionRow.hidden = !stripe;
    if (payNetRow) payNetRow.hidden = !stripe;
    if (payCommission) payCommission.textContent = money2(commission);
    if (payNet) payNet.textContent = money2(net);
  }

  $$('input[name="pay-method"]').forEach((input) => {
    input.addEventListener('change', syncPaymentPanels);
  });

  function resetPayment() {
    if (paymentFlow) paymentFlow.hidden = false;
    if (paySuccess) paySuccess.hidden = true;
    $$('input[name="pay-method"]').forEach((input) => { input.checked = input.value === 'cash'; });
    syncPaymentPanels();
    if (payConfirm) {
      payConfirm.disabled = false;
      payConfirm.innerHTML = `CONFIRMER — <span id="pay-confirm-amount">—</span>`;
    }
  }

  function openPayment(mode) {
    const listing = state.activeListing;
    if (!listing) return;

    let startDate = null;
    let endDate = null;
    let days = 1;
    let total = 0;

    if (mode === 'rent') {
      startDate = detailFrom?.value;
      endDate = detailTo?.value;
      days = daysBetween(startDate, endDate);
      total = days * Number(listing.rentPrice || 0);
    } else {
      total = Number(listing.salePrice || 0);
    }

    state.checkout = { listing, mode, startDate, endDate, days, total };
    resetPayment();

    if (payTitle) payTitle.textContent = mode === 'rent' ? 'RÉSERVER.' : 'ACHETER.';
    if (payBoard) payBoard.textContent = listing.title;
    if (payDatesRow) payDatesRow.hidden = mode !== 'rent';
    if (payDates) payDates.textContent = mode === 'rent' ? `${startDate} → ${endDate} · ${days} j` : '';
    if (payTotal) payTotal.textContent = money(total);
    const amount = $('#pay-confirm-amount');
    if (amount) amount.textContent = money(total);

    closeDialog(boardModal);
    openDialog(paymentModal);
  }

  async function confirmPayment() {
    if (!state.checkout) return;
    const { listing, mode, startDate, endDate, total } = state.checkout;
    const method = selectedMethod();

    if (method === 'stripe') {
      resetPayment();
      showToast('Le paiement en ligne arrive bientôt. Choisis le paiement en liquide.');
      return;
    }

    if (payConfirm) {
      payConfirm.disabled = true;
      payConfirm.textContent = 'ENREGISTREMENT…';
    }

    try {
      const data = await api('/api/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          listingId: listing.id,
          mode,
          startDate,
          endDate,
          paymentMethod: method
        })
      });

      if (paymentFlow) paymentFlow.hidden = true;
      if (paySuccess) paySuccess.hidden = false;

      if (paySuccessStamp) paySuccessStamp.innerHTML = 'RÉSERVATION<br>ENREGISTRÉE';
      if (paySuccessTitle) paySuccessTitle.textContent = 'C\'EST DANS LA BOÎTE.';
      if (paySuccessText) {
        paySuccessText.textContent = `La demande pour ${listing.title} est enregistrée. Le rider te contacte pour la remise et le paiement en liquide (${money(data.order.total)}).`;
      }
      if (paySuccessRef) paySuccessRef.textContent = data.order.reference;

      showToast('Réservation enregistrée. Paiement à la remise.');
      loadSessionListings();
    } catch (error) {
      showToast(error.message);
      resetPayment();
      if (payConfirm) {
        payConfirm.innerHTML = `CONFIRMER — <span id="pay-confirm-amount">${money(total)}</span>`;
      }
    }
  }

  payConfirm?.addEventListener('click', confirmPayment);

  paymentModal?.addEventListener('close', () => {
    state.checkout = null;
    resetPayment();
  });

  /* ---------- Nouvelle annonce ---------- */
  const listingModal = $('#listing-modal');
  const listingForm = $('#listing-form');
  const listingError = $('#listing-error');
  const rentFields = $('#listing-rent-fields');
  const saleFields = $('#listing-sale-fields');

  function selectedOfferType() {
    return $('input[name="offerType"]:checked')?.value || 'location';
  }

  function syncOfferFields() {
    const type = selectedOfferType();
    const rentInput = listingForm?.querySelector('input[name="rentPrice"]');
    const saleInput = listingForm?.querySelector('input[name="salePrice"]');

    if (rentFields) rentFields.hidden = type === 'vente';
    if (saleFields) saleFields.hidden = type === 'location';

    if (rentInput) {
      rentInput.required = type !== 'vente';
      rentInput.disabled = type === 'vente';
    }
    if (saleInput) {
      saleInput.required = type !== 'location';
      saleInput.disabled = type === 'location';
    }
  }

  $$('input[name="offerType"]').forEach((input) => {
    input.addEventListener('change', syncOfferFields);
  });

  function openListingForm(type = 'both') {
    if (!state.user) {
      if (location.hash !== '#compte') location.hash = '#compte';
      showToast('Connecte-toi pour publier une annonce.');
      return;
    }
    if (!listingForm) return;

    listingForm.reset();
    showAuthError(listingError, '');
    const radio = listingForm.querySelector(`input[name="offerType"][value="${type}"]`);
    if (radio) radio.checked = true;
    syncOfferFields();
    openDialog(listingModal);
  }

  $$('[data-create]').forEach((button) => {
    button.addEventListener('click', () => openListingForm(button.dataset.create || 'both'));
  });

  async function submitListing(event) {
    event.preventDefault();
    if (!listingForm) return;
    showAuthError(listingError, '');

    syncOfferFields();
    if (!listingForm.reportValidity()) return;

    const formData = new FormData(listingForm);
    formData.set('offerType', selectedOfferType());

    const photo = listingForm.querySelector('input[name="photo"]')?.files?.[0];
    if (photo && photo.size > 4 * 1024 * 1024) {
      showAuthError(listingError, 'Image trop lourde (4 Mo maximum).');
      return;
    }

    const button = listingForm.querySelector('button[type="submit"]');
    const label = button.innerHTML;
    button.disabled = true;
    button.textContent = 'PUBLICATION…';

    try {
      await api('/api/listings', {
        method: 'POST',
        body: formData
      });
      closeDialog(listingModal);
      listingForm.reset();
      await loadListings();
      await loadSessionListings();
      showToast('Annonce publiée. Elle est visible dans le marché.');
      if (location.hash !== '#compte') location.hash = '#compte';
    } catch (error) {
      showAuthError(listingError, error.message);
    } finally {
      button.disabled = false;
      button.innerHTML = label;
    }
  }

  listingForm?.addEventListener('submit', submitListing);

  /* ---------- Rendu compte ---------- */
  const myGrid = $('#my-listings-grid');
  const myEmpty = $('#my-listings-empty');
  const ordersList = $('#my-orders-list');

  function renderAccount() {
    if (!state.user) return;

    const total = state.myListings.length;
    const rent = state.myListings.filter((listing) => listing.offerType !== 'vente').length;
    const sale = state.myListings.filter((listing) => listing.offerType !== 'location').length;

    const totalEl = $('#account-total');
    const rentEl = $('#account-rent');
    const saleEl = $('#account-sale');
    if (totalEl) totalEl.textContent = String(total).padStart(2, '0');
    if (rentEl) rentEl.textContent = String(rent).padStart(2, '0');
    if (saleEl) saleEl.textContent = String(sale).padStart(2, '0');

    if (myGrid) {
      myGrid.innerHTML = state.myListings.map((listing) => `
        <article class="my-listing" data-id="${listing.id}">
          <div class="my-listing-photo">
            ${offerFlag(listing.offerType)}
            <img src="${safePhoto(listing.photo)}" alt="Planche ${esc(listing.title)}" loading="lazy">
          </div>
          <div class="my-listing-body">
            <span class="my-listing-ref">#${String(listing.id).padStart(3, '0')} · ${esc(listing.spot.toUpperCase())}</span>
            <h3>${esc(listing.title)}</h3>
            <p>${esc(listing.shape)} · ${esc(listing.size)} · ${esc(listing.condition)}</p>
            <div class="my-listing-prices">${priceBlocks(listing)}</div>
            <button class="my-listing-delete" type="button" data-delete="${listing.id}">
              <svg class="icon"><use href="#icon-trash"/></svg> SUPPRIMER
            </button>
          </div>
        </article>
      `).join('');
    }

    if (myEmpty) myEmpty.hidden = total > 0;

    if (ordersList) {
      ordersList.innerHTML = state.orders.length
        ? state.orders.map((order) => `
          <div class="order-row">
            <div>
              <strong>${esc(order.listingTitle)}</strong>
              <span>${order.mode === 'rent' ? 'Location' : 'Achat'} · ${order.paymentMethod === 'stripe' ? 'Stripe' : 'Liquide'}${order.paymentMethod === 'stripe' ? ` · commission ${money2(order.commission)}` : ' · 0 % commission'}</span>
            </div>
            <div class="order-meta">
              <strong>${money(order.total)}</strong>
              <span>${esc(order.reference)}</span>
            </div>
          </div>
        `).join('')
        : '<p class="orders-empty">Aucune demande pour l\'instant. Le marché t\'attend.</p>';
    }
  }

  myGrid?.addEventListener('click', async (event) => {
    const button = event.target.closest('[data-delete]');
    if (!button) return;

    if (button.dataset.confirm !== 'yes') {
      button.dataset.confirm = 'yes';
      button.innerHTML = '<svg class="icon"><use href="#icon-trash"/></svg> CONFIRMER ?';
      window.setTimeout(() => {
        if (!button.isConnected) return;
        button.dataset.confirm = 'no';
        button.innerHTML = '<svg class="icon"><use href="#icon-trash"/></svg> SUPPRIMER';
      }, 3200);
      return;
    }

    const id = Number(button.dataset.delete);
    button.disabled = true;
    button.textContent = 'SUPPRESSION…';

    try {
      await api(`/api/listings/${id}`, { method: 'DELETE' });
      await loadListings();
      await loadSessionListings();
      showToast('Annonce supprimée.');
    } catch (error) {
      showToast(error.message);
      button.disabled = false;
      button.innerHTML = '<svg class="icon"><use href="#icon-trash"/></svg> SUPPRIMER';
    }
  });

  /* ---------- Démarrage ---------- */
  (async function init() {
    await loadSession();
    updateAuthUI();
    await loadListings();
    if (state.user) await loadSessionListings();
    showView();
  })();
})();
