// ═══════════════════════════════════════════════════════════════
// THELIX STREET OS v3 — app.js
// Customer · Vendor · Rider · Auth · Maps · Payments · Real-time
// ═══════════════════════════════════════════════════════════════
'use strict';

// ── SOCKET ────────────────────────────────────────────────────
const socket = io();

// ── GLOBAL CONFIG ──────────────────────────────────────────────
let CONFIG = { googleMapsKey: '', razorpayKeyId: '', demoMode: true };
let mapsLoaded = false;

async function loadConfig() {
  try {
    const res = await fetch('/api/config');
    CONFIG = await res.json();
    if (CONFIG.googleMapsKey) loadGoogleMaps(CONFIG.googleMapsKey);
  } catch(e) {}
}

function loadGoogleMaps(key) {
  if (mapsLoaded) return;

  const script = document.createElement('script');

  script.src = `https://maps.googleapis.com/maps/api/js?key=${key}&libraries=places`;

  script.async = true;
  script.defer = true;

  script.onload = () => {
    mapsLoaded = true;
    console.log("Google Maps loaded");
  };

  document.head.appendChild(script);
}

// ── SESSION STORE ─────────────────────────────────────────────
const SESSION = {
  // localStorage is per-tab — each tab gets its own login session
  save(role, token, user, extra) {
    localStorage.setItem(`thelix_${role}_token`, token);
    localStorage.setItem(`thelix_${role}_user`, JSON.stringify(user));
    if (extra) localStorage.setItem(`thelix_${role}_extra`, JSON.stringify(extra));
    localStorage.setItem('thelix_tab_role', role);
  },
  load(role) {
    const token = localStorage.getItem(`thelix_${role}_token`);
    const user = JSON.parse(localStorage.getItem(`thelix_${role}_user`) || 'null');
    const extra = JSON.parse(localStorage.getItem(`thelix_${role}_extra`) || 'null');
    return token ? { token, user, extra } : null;
  },
  clear(role) {
    ['token','user','extra'].forEach(k => localStorage.removeItem(`thelix_${role}_${k}`));
    localStorage.removeItem('thelix_tab_role');
  },
  getToken(role) { return localStorage.getItem(`thelix_${role}_token`); }
};

// ── API HELPER ────────────────────────────────────────────────
async function api(method, path, body, role) {
  const headers = {
    'Content-Type': 'application/json'
  };

  const token = role ? SESSION.getToken(role) : null;

  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const res = await fetch(path, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined
  });

  const data = await res.json();

  if (!res.ok) {
    throw new Error(data.error || "Request failed");
  }

  return data;
}

// ── SCREEN MANAGER ────────────────────────────────────────────
const Screen = {
  show(id) {
    document.querySelectorAll('.screen').forEach(s => s.classList.add('hidden'));
    document.getElementById(id)?.classList.remove('hidden');
  }
};

// ── APP INIT ──────────────────────────────────────────────────
window.App = {
  currentRole: null,

  async init() {
    await loadConfig();
    const savedLang = localStorage.getItem('thelix_lang') || 'en';
    setLang(savedLang);

    // Tab-isolated auto-login: check this tab's stored role
    const tabRole = localStorage.getItem('thelix_tab_role');
    if (tabRole && SESSION.load(tabRole)) {
      this.currentRole = tabRole;
      if (tabRole === 'customer') { await CustomerApp.init(); return; }
      if (tabRole === 'vendor')   { await VendorApp.init();   return; }
      if (tabRole === 'rider')    { await RiderApp.init();    return; }
    }

    document.getElementById('loading-screen').classList.add('hidden');
    Screen.show('role-select-screen');
  },

  selectRole(role) {
    this.currentRole = role;
    const icons = { customer: '🛍️', vendor: '👨‍🍳', rider: '🛵' };
    const labels = { customer: 'Customer', vendor: 'Vendor', rider: 'Rider' };
    document.getElementById('auth-role-icon').textContent = icons[role];
    document.getElementById('auth-role-label').textContent = labels[role];

    // Show/hide role-specific signup fields
    document.getElementById('vendor-signup-fields').classList.toggle('hidden', role !== 'vendor');
    document.getElementById('rider-signup-fields').classList.toggle('hidden', role !== 'rider');

    // Accent colors
    const colors = { customer: '#FF6B35', vendor: '#00C864', rider: '#FFD60A' };
    document.getElementById('auth-role-badge').style.background = `rgba(${role==='customer'?'255,107,53':role==='vendor'?'0,200,100':'255,214,10'},.1)`;
    document.getElementById('auth-role-badge').style.color = colors[role];

    Screen.show('auth-screen');
    Auth.showTab('login');
  },

  goBack() { Screen.show('role-select-screen'); }
};

// ── AUTH ──────────────────────────────────────────────────────
window.Auth = {
  showTab(tab) {
    document.getElementById('login-form').classList.toggle('hidden', tab !== 'login');
    document.getElementById('signup-form').classList.toggle('hidden', tab !== 'signup');
    document.getElementById('tab-login').classList.toggle('active', tab === 'login');
    document.getElementById('tab-signup').classList.toggle('active', tab === 'signup');
    document.getElementById('auth-error').classList.add('hidden');
    document.getElementById('auth-title').textContent = tab === 'login' ? 'WELCOME BACK' : 'CREATE ACCOUNT';
    document.getElementById('auth-subtitle').textContent = tab === 'login' ? 'Login to continue' : 'Join the street commerce revolution';
  },

  async login(e) {
    e.preventDefault();
    const role = App.currentRole;
    const phone = document.getElementById('l-phone').value.trim();
    const password = document.getElementById('l-password').value;
    const btn = document.getElementById('login-btn');

    if (!phone || !password) return this.error('All fields required');
    if (phone.length < 10) return this.error('Enter valid 10-digit number');

    btn.textContent = 'Logging in...'; btn.disabled = true;
    try {
      const data = await api('POST', `/api/auth/${role}/login`, { phone, password });
      SESSION.save(role, data.token, data.user, data.stall || null);
      if (role === 'customer') await CustomerApp.init();
      else if (role === 'vendor') await VendorApp.init();
      else if (role === 'rider') await RiderApp.init();
    } catch(err) {
      this.error(err.message);
      btn.textContent = 'Login →'; btn.disabled = false;
    }
  },

  async signup(e) {
    e.preventDefault();
    const role = App.currentRole;
    const name = document.getElementById('s-name').value.trim();
    const phone = document.getElementById('s-phone').value.trim();
    const password = document.getElementById('s-password').value;
    const btn = document.getElementById('signup-btn');

    if (!name || !phone || !password) return this.error('All fields required');
    if (phone.length < 10) return this.error('Enter valid 10-digit number');
    if (password.length < 4) return this.error('Password must be at least 4 characters');

    const body = { name, phone, password };
    if (role === 'vendor') {
      body.stallName = document.getElementById('s-stall').value.trim();
      body.category = document.getElementById('s-category').value;
      body.location = document.getElementById('s-location').value.trim();
      if (!body.stallName) return this.error('Stall name is required');
    }
    if (role === 'rider') {
      const licenseEl = document.getElementById('s-license');
      const vehicleEl = document.querySelector('input[name="vehicle"]:checked');

      const license = licenseEl?.value?.trim();
      const vehicle = vehicleEl?.value;

      if (!license) return this.error('License number required');
      if (!vehicle) return this.error('Select vehicle type');

      body.licenseNumber = license;
      body.vehicleType = vehicle;
    }

    btn.textContent = 'Creating account...'; btn.disabled = true;
    try {
      const data = await api('POST', `/api/auth/${role}/signup`, body);
      SESSION.save(role, data.token, data.user, data.stall || null);
      if (role === 'customer') await CustomerApp.init();
      else if (role === 'vendor') await VendorApp.init();
      else if (role === 'rider') await RiderApp.init();
    } catch(err) {
      this.error(err.message);
      btn.textContent = 'Create Account →'; btn.disabled = false;
    }
  },

  error(msg) {
    const el = document.getElementById('auth-error');
    el.textContent = msg; el.classList.remove('hidden');
  }
};

// ══════════════════════════════════════════════════════════════
// CUSTOMER APP
// ══════════════════════════════════════════════════════════════
const CustomerApp = {
  user: null, token: null,
  cart: [], allStalls: [], vegOnly: false, activeCat: 'all',
  activeOrderId: null, appliedCoupon: null, riderMap: null, riderMarker: null,

  async init() {
    const sess = SESSION.load('customer');
    if (!sess) return;
    this.user = sess.user; this.token = sess.token;

    document.getElementById('loading-screen').classList.add('hidden');
    Screen.show('customer-app');

    // Set avatar & location
    const initials = this.user.name.split(' ').map(w=>w[0]).join('').toUpperCase().slice(0,2);
    document.getElementById('c-avatar').textContent = initials;

    // Set saved location
    const savedLoc = localStorage.getItem('c_location_text');
    if (savedLoc) {
      document.getElementById('c-location-text').textContent = savedLoc;
      document.getElementById('c-location-banner').classList.add('hidden');
    }

    // Subscribe to order updates
    socket.on(`customer-${this.user.id}-update`, (data) => this.handleOrderUpdate(data));
    socket.on(`customer-${this.user.id}-location`, (data) => this.updateRiderLocation(data));

    await this.loadStalls();
    this.setupCategoryChips();
  },

  async loadStalls() {
    try {
      this.allStalls = await api('GET', '/api/stalls');
      this.renderStalls(this.allStalls);
      this.renderTrending(this.allStalls);
      document.getElementById('vendor-count').textContent = `${this.allStalls.filter(s=>s.status==='Online').length} open`;
    } catch(e) {
      document.getElementById('c-vendor-list').innerHTML = `<p class="text-center py-8 text-sm" style="color:#555">Failed to load vendors. Is server running?</p>`;
    }
  },

  setupCategoryChips() {
    document.querySelectorAll('#c-cat-chips .chip').forEach(chip => {
      chip.addEventListener('click', () => {
        document.querySelectorAll('#c-cat-chips .chip').forEach(c => c.classList.remove('active'));
        chip.classList.add('active');
        this.activeCat = chip.dataset.cat;
        this.filterAndRender();
      });
    });
  },

  search(q) { this.filterAndRender(q); },
  toggleVeg(v) { this.vegOnly = v; document.getElementById('veg-icon').textContent = v ? '🥦' : '🥗'; this.filterAndRender(); },

  filterAndRender(q='') {
    const query = document.getElementById('dishSearch')?.value.toLowerCase() || '';
    let filtered = this.allStalls.filter(s => {
      if (this.activeCat !== 'all' && s.category !== this.activeCat) return false;
      if (query) {
        const inName = s.name.toLowerCase().includes(query);
        const inMenu = (s.menu||[]).some(m => m.item.toLowerCase().includes(query));
        if (!inName && !inMenu) return false;
      }
      if (this.vegOnly) {
        s = { ...s, menu: (s.menu||[]).filter(m => m.isVeg !== false) };
        if (!s.menu.length) return false;
      }
      return true;
    });
    this.renderStalls(filtered);
  },

  renderTrending(stalls) {
    const container = document.getElementById('trending-scroll');
    const allItems = stalls.flatMap(s => (s.menu||[]).map(m => ({ ...m, stallName: s.name, stallId: s.id, stallStatus: s.status })));
    const trending = allItems.filter(i => i.available !== false).slice(0, 10);
    const FOOD_EMOJIS = { 'chai': '☕', 'tea': '🍵', 'dosa': '🥞', 'samosa': '🥟', 'shawarma': '🌯', 'biryani': '🍛', 'idli': '🫓', 'vada': '🍩', 'coffee': '☕', 'juice': '🧃' };
    const getEmoji = (name) => {
      const n = name.toLowerCase();
      return Object.keys(FOOD_EMOJIS).find(k => n.includes(k)) ? FOOD_EMOJIS[Object.keys(FOOD_EMOJIS).find(k => n.includes(k))] : '🍽️';
    };
    container.innerHTML = trending.map(item => `
      <div class="trending-card" onclick="CustomerApp.addToCart('${item.item.replace(/'/g,"\\'")}',${item.price},'${item.stallId}',${item.isVeg!==false})">
        <div class="trending-thumb" style="background:linear-gradient(135deg,#1a1200,#0d0d0d)">${getEmoji(item.item)}</div>
        <div class="trending-info">
          <p class="trending-name">${item.item}</p>
          <p class="trending-price">₹${item.price}</p>
          <p class="text-[9px] mt-0.5" style="color:#666">${item.stallName}</p>
        </div>
      </div>`).join('');
  },

  renderStalls(stalls) {
    const list = document.getElementById('c-vendor-list');
    const online = stalls.filter(s => s.status === 'Online');
    const offline = stalls.filter(s => s.status !== 'Online');
    const sorted = [...online, ...offline];

    if (!sorted.length) {
      list.innerHTML = `<div class="app-card text-center py-10" style="color:#555"><p class="text-3xl mb-2">🍽️</p><p>No vendors found</p></div>`;
      return;
    }

    list.innerHTML = sorted.map(stall => {
      const isOpen = stall.status === 'Online';
      const menu = (stall.menu||[]).filter(m => m.available !== false && (!this.vegOnly || m.isVeg !== false));
      return `
      <div class="vendor-stall-card ${isOpen?'':'opacity-60'}">
        <div class="flex justify-between items-start mb-3">
          <div>
            <div class="flex items-center gap-2 mb-1">
              ${isOpen ? '<div class="online-dot"></div>' : ''}
              <h3 class="font-bold text-base">${stall.name}</h3>
            </div>
            <div class="flex flex-wrap gap-1.5 mb-1">
              <span class="badge-muted">${stall.category||'Street Food'}</span>
              <span class="${isOpen?'badge-green':'badge-red'}">${isOpen?'OPEN':'CLOSED'}</span>
              ${stall.rating ? `<span style="font-size:11px;color:#FFD60A">★ ${stall.rating}</span>` : ''}
            </div>
            ${stall.location ? `<p class="text-[10px]" style="color:#666">📍 ${stall.location}</p>` : ''}
          </div>
          <div class="text-right text-[10px]" style="color:#555">${stall.totalOrders||0} orders</div>
        </div>
        ${menu.length ? `
        <div style="border-top:1px solid rgba(255,255,255,0.05);padding-top:8px">
          ${menu.map(item => `
            <div class="menu-item-row">
              <div class="flex items-center gap-2 flex-1 min-w-0 mr-3">
                <span class="veg-dot ${item.isVeg===false?'nonveg':'veg'}"></span>
                <span class="text-sm truncate">${item.item}</span>
                ${item.qty ? `<span class="text-[9px] mono" style="color:#555">(${item.qty})</span>` : ''}
              </div>
              <div class="flex items-center gap-2 flex-shrink-0">
                <span class="mono font-bold text-sm" style="color:#FF6B35">₹${item.price}</span>
                ${isOpen ? this._renderAddBtn(item, stall.id) : '<span class="text-[9px]" style="color:#555">Closed</span>'}
              </div>
            </div>`).join('')}
        </div>` : `<p class="text-xs pt-2" style="color:#555;border-top:1px solid rgba(255,255,255,0.05)">Menu not available</p>`}
      </div>`;
    }).join('');
  },

  _renderAddBtn(item, stallId) {
    const ci = this.cart.find(c => c.item === item.item && c.stallId === stallId);
    if (ci) {
      return `<div class="qty-row">
        <button class="qty-btn-sm" onclick="CustomerApp.updateQty('${item.item.replace(/'/g,"\\'")}','${stallId}',-1)">−</button>
        <span class="mono font-bold text-sm" style="min-width:16px;text-align:center">${ci.qty}</span>
        <button class="qty-btn-sm" onclick="CustomerApp.updateQty('${item.item.replace(/'/g,"\\'")}','${stallId}',1)">+</button>
      </div>`;
    }
    return `<div class="add-item-btn" onclick="CustomerApp.addToCart('${item.item.replace(/'/g,"\\'")}',${item.price},'${stallId}',${item.isVeg!==false})">+</div>`;
  },

  addToCart(item, price, stallId, isVeg=true) {
    const existing = this.cart.find(c => c.item === item && c.stallId === stallId);
    if (existing) { existing.qty++; }
    else {
      // Warn if mixing stalls
      if (this.cart.length && this.cart[0].stallId !== stallId) {
        if (!confirm('Your cart has items from another stall. Clear cart and add this item?')) return;
        this.cart = [];
      }
      const stall = this.allStalls.find(s => s.id === stallId);
      const menuItem = (stall?.menu||[]).find(m => m.item === item);
      this.cart.push({ item, price: menuItem?.price || price, qty: 1, stallId, isVeg: menuItem?.isVeg !== false });
    }
    this.updateCartBadge();
    showToast(`✓ ${item} added`, 'success');
    // Re-render stall cards to update qty buttons
    this.filterAndRender();
  },

  updateQty(item, stallId, delta) {
    const idx = this.cart.findIndex(c => c.item === item && c.stallId === stallId);
    if (idx < 0) return;
    this.cart[idx].qty += delta;
    if (this.cart[idx].qty <= 0) this.cart.splice(idx, 1);
    this.updateCartBadge();
    this.filterAndRender();
    if (document.getElementById('cart-modal') && !document.getElementById('cart-modal').classList.contains('hidden')) {
      this.renderCartModal();
    }
  },

  updateCartBadge() {
    const count = this.cart.reduce((a,c) => a+c.qty, 0);
    const badge = document.getElementById('c-cart-count');
    badge.textContent = count;
    badge.classList.toggle('hidden', count === 0);
  },

  openCart() {
    document.getElementById('cart-modal').classList.remove('hidden');
    this.renderCartModal();
  },

  closeCart() { document.getElementById('cart-modal').classList.add('hidden'); },

  renderCartModal() {
    const container = document.getElementById('cart-items-list');
    if (!this.cart.length) {
      container.innerHTML = `<div class="text-center py-8" style="color:#555"><p class="text-3xl mb-2">🛒</p><p>Your cart is empty</p></div>`;
    } else {
      container.innerHTML = this.cart.map((item, idx) => `
        <div class="flex justify-between items-center p-3 rounded-xl mb-1" style="background:#181818">
          <div class="flex items-center gap-2 flex-1 min-w-0 mr-2">
            <span class="veg-dot ${item.isVeg?'veg':'nonveg'}"></span>
            <div class="min-w-0">
              <p class="font-bold text-sm truncate">${item.item}</p>
              <p class="text-xs" style="color:#666">₹${item.price} each</p>
            </div>
          </div>
          <div class="qty-row flex-shrink-0">
            <button class="qty-btn-sm" onclick="CustomerApp.cartQty(${idx},-1)">−</button>
            <span class="mono font-bold text-sm w-5 text-center">${item.qty}</span>
            <button class="qty-btn-sm" onclick="CustomerApp.cartQty(${idx},1)">+</button>
            <span class="mono font-bold text-sm ml-2" style="color:#FF6B35;min-width:36px;text-align:right">₹${item.price*item.qty}</span>
          </div>
        </div>`).join('');
    }
    this.recalcCart();
  },

  cartQty(idx, delta) {
    this.cart[idx].qty += delta;
    if (this.cart[idx].qty <= 0) this.cart.splice(idx, 1);
    this.updateCartBadge();
    this.renderCartModal();
  },

  recalcCart() {
    const sub = this.cart.reduce((a,c) => a + c.price*c.qty, 0);
    let delivery = sub < 199 ? 25 : 0;
    let discount = 0;

    if (this.appliedCoupon) {
      const cp = this.appliedCoupon;
      if (cp.type === 'flat') discount = Math.min(cp.value, sub);
      else if (cp.type === 'percent') discount = Math.floor(sub * cp.value / 100);
      else if (cp.type === 'delivery') delivery = 0;
    }

    document.getElementById('cart-subtotal').textContent = `₹${sub}`;
    document.getElementById('cart-delivery').textContent = delivery === 0 ? 'FREE 🎉' : `₹${delivery}`;
    document.getElementById('delivery-fee-row').querySelector('span:last-child').textContent = delivery === 0 ? 'FREE 🎉' : `₹${delivery}`;
    if (discount > 0) {
      document.getElementById('discount-row').style.display = 'flex';
      document.getElementById('cart-discount').textContent = `-₹${discount}`;
    } else {
      document.getElementById('discount-row').style.display = 'none';
    }
    const total = sub + 5 + delivery - discount;
    document.getElementById('cart-total').textContent = `₹${total}`;
    return { sub, delivery, discount, total };
  },

  async applyCoupon() {
    const code = document.getElementById('coupon-input').value.trim();
    const msgEl = document.getElementById('coupon-msg');
    if (!code) return;
    const { sub } = this.recalcCart();
    try {
      const data = await api('POST', '/api/coupons/validate', { code, orderTotal: sub }, 'customer');
      this.appliedCoupon = data.coupon;
      msgEl.textContent = `✓ ${data.coupon.description}`;
      msgEl.style.color = '#00C864';
      msgEl.classList.remove('hidden');
      this.recalcCart();
      showToast('Coupon applied!', 'success');
    } catch(err) {
      this.appliedCoupon = null;
      msgEl.textContent = `✗ ${err.message}`;
      msgEl.style.color = '#ff4757';
      msgEl.classList.remove('hidden');
      this.recalcCart();
    }
  },

  async checkout() {
    if (!this.cart.length) { showToast('Cart is empty', 'error'); return; }
    const method = document.querySelector('input[name="pay-method"]:checked')?.value || 'upi';
    const { sub, delivery, discount, total } = this.recalcCart();
    const stall = this.allStalls.find(s => s.id === this.cart[0].stallId);
    const customerLoc = JSON.parse(localStorage.getItem('c_location') || 'null');

    if (method === 'cod') {
      await this.placeOrder(null, 'cod', total, delivery, discount, stall, customerLoc);
    } else {
      this.closeCart();
      await this.initiateRazorpay(total, delivery, discount, stall, customerLoc);
    }
  },

  async initiateRazorpay(total, delivery, discount, stall, customerLoc) {
    document.getElementById('payment-modal').classList.remove('hidden');
    try {
      const tempOrderId = `TXN${Date.now()}`;
      const rzpOrder = await api('POST', '/api/payment/create-order', { amount: total * 100, orderId: tempOrderId }, 'customer');

      if (rzpOrder.demo) {
        // Demo mode: simulate payment
        document.getElementById('payment-content').innerHTML = `
          <div class="p-4 rounded-xl mb-4" style="background:#0a1a0a;border:1px solid rgba(0,200,100,0.3)">
            <p class="text-sm font-bold mb-1" style="color:#00C864">Demo Mode</p>
            <p class="text-xs" style="color:#888">Add Razorpay keys in .env for real payments</p>
          </div>
          <div class="flex gap-2 mb-2">
            <div class="flex-1 p-3 rounded-xl text-center" style="background:#111;border:1px solid #222">
              <p class="text-lg">📱</p><p class="text-xs font-bold mt-1">UPI</p>
            </div>
            <div class="flex-1 p-3 rounded-xl text-center" style="background:#111;border:1px solid #222">
              <p class="text-lg">💳</p><p class="text-xs font-bold mt-1">Card</p>
            </div>
          </div>
          <p class="text-center text-sm mb-4" style="color:#888">Total: <strong style="color:#FF6B35">₹${total}</strong></p>
          <button onclick="CustomerApp.completeDemoPayment(${total},${delivery},${discount})" class="btn-primary w-full">Simulate Payment ✓</button>
        `;
        return;
      }

      document.getElementById('payment-modal').classList.add('hidden');
      // Real Razorpay checkout
      const options = {
        key: rzpOrder.key,
        amount: rzpOrder.amount,
        currency: 'INR',
        name: 'THELIX Street OS',
        description: `Order from ${stall?.name || 'Street Stall'}`,
        order_id: rzpOrder.id,
        prefill: { name: this.user.name, contact: this.user.phone },
        theme: { color: '#FF6B35' },
        handler: async (response) => {
          try {
            await api('POST', '/api/payment/verify', { ...response, orderId: tempOrderId }, 'customer');
            await this.placeOrder(response.razorpay_payment_id, 'upi', total, delivery, discount, stall, customerLoc);
          } catch(e) { showToast('Payment verification failed', 'error'); }
        }
      };
      const rzp = new window.Razorpay(options);
      rzp.open();
    } catch(e) {
      document.getElementById('payment-modal').classList.add('hidden');
      showToast('Payment init failed: ' + e.message, 'error');
    }
  },

  async completeDemoPayment(total, delivery, discount) {
    document.getElementById('payment-modal').classList.add('hidden');
    const stall = this.allStalls.find(s => s.id === this.cart[0]?.stallId);
    const customerLoc = JSON.parse(localStorage.getItem('c_location') || 'null');
    await this.placeOrder(`demo_pay_${Date.now()}`, 'upi', total, delivery, discount, stall, customerLoc);
  },

  async placeOrder(paymentId, method, total, delivery, discount, stall, customerLoc) {
    try {
      const data = await api('POST', '/api/orders', {
        items: this.cart,
        stallId: this.cart?.[0]?.stallId,
        paymentMethod: method,
        paymentId,
        total,
        deliveryFee: delivery,
        platformFee: 5,
        discount,
        customerLocation: customerLoc,
        couponCode: this.appliedCoupon?.code || null
      }, 'customer');

      this.activeOrderId = data.order.id;
      this.cart = [];
      this.appliedCoupon = null;
      this.updateCartBadge();
      document.getElementById('cart-modal').classList.add('hidden');
      document.getElementById('payment-modal').classList.add('hidden');

      // Show success modal
      document.getElementById('success-order-num').textContent = `Order #${data.order.orderId}`;
      document.getElementById('success-order-summary').innerHTML = `
        <p class="text-xs font-bold mb-2" style="color:#888">ORDER SUMMARY</p>
        ${data.order.items.map(i => `<div class="flex justify-between text-sm mb-1"><span>${i.item} ×${i.qty}</span><span>₹${i.price*i.qty}</span></div>`).join('')}
        <div class="flex justify-between font-bold pt-2 mt-1" style="border-top:1px solid #222">
          <span>Total Paid</span><span style="color:#FF6B35">₹${total}</span>
        </div>
        <p class="text-xs mt-2" style="color:#888">Payment: ${method==='cod'?'Cash on Delivery':'UPI/Online'}</p>`;
      document.getElementById('order-success-modal').classList.remove('hidden');

      // Show tracking
      document.getElementById('c-tracking-banner').classList.remove('hidden');
      document.getElementById('customer-main-scroll').scrollTop = 0;
      this.filterAndRender();
    } catch(e) {
      showToast('Order failed: ' + e.message, 'error');
    }
  },

  handleOrderUpdate({ orderId, status, message, riderName, riderPhone }) {
    const steps = { placed: 0, accepted: 1, ready: 2, 'rider-assigned': 2, 'picked-up': 3, delivered: 4 };
    const icons = { placed: '🕐', accepted: '👨‍🍳', ready: '✅', 'rider-assigned': '🛵', 'picked-up': '🏃', delivered: '🎉' };
    const stepIds = ['ts-placed','ts-accepted','ts-ready','ts-picked','ts-delivered'];
    const lineIds = ['tl-1','tl-2','tl-3','tl-4'];

    document.getElementById('c-tracking-banner').classList.remove('hidden');
    document.getElementById('c-tracking-status').textContent = message;
    document.getElementById('c-tracking-icon').textContent = icons[status] || '📦';

    const step = steps[status] ?? 0;
    stepIds.forEach((id, i) => {
      const el = document.getElementById(id);
      if (!el) return;
      if (i < step) { el.className = 'track-step done'; el.textContent = '✓'; }
      else if (i === step) { el.className = 'track-step active'; }
      else { el.className = 'track-step'; }
    });
    lineIds.forEach((id, i) => {
      const el = document.getElementById(id);
      if (el) el.classList.toggle('done', i < step);
    });

    if (riderName) {
      const ri = document.getElementById('c-rider-info');
      ri.textContent = `🛵 ${riderName} · ${riderPhone}`;
      ri.classList.remove('hidden');
    }

    showToast(message, status === 'delivered' ? 'success' : 'default');

    if (status === 'delivered') {
      if (CONFIG.googleMapsKey) this.hideMap();
      setTimeout(() => document.getElementById('c-tracking-banner').classList.add('hidden'), 5000);
    }
  },

  updateRiderLocation({ lat, lng }) {
    if (!mapsLoaded || !lat || !lng) return;
    const mapEl = document.getElementById('c-live-map');
    if (!this.riderMap) {
      this.riderMap = new google.maps.Map(mapEl, { zoom: 15, center: { lat, lng }, disableDefaultUI: true, styles: darkMapStyle });
      this.riderMarker = new google.maps.Marker({ map: this.riderMap, position: { lat, lng }, title: 'Rider', label: '🛵' });
    } else {
      const pos = new google.maps.LatLng(lat, lng);
      this.riderMarker.setPosition(pos);
      this.riderMap.panTo(pos);
    }
  },

  viewOrderDetails() { showToast('Track your order in the tracking card above'); },
  closeSuccessModal() { document.getElementById('order-success-modal').classList.add('hidden'); },

  showLocationModal() { document.getElementById('location-modal').classList.remove('hidden'); },

  detectLocation() {
    if (!navigator.geolocation) { showToast('GPS not available', 'error'); return; }
    showToast('Getting location...');
    navigator.geolocation.getCurrentPosition(async (pos) => {
      const { latitude: lat, longitude: lng } = pos.coords;
      let address = `${lat.toFixed(4)}, ${lng.toFixed(4)}`;

      if (CONFIG.googleMapsKey && mapsLoaded) {
        try {
          const gc = new google.maps.Geocoder();
          const result = await new Promise(res => gc.geocode({ location: { lat, lng } }, (r, s) => res(r)));
          if (result?.[0]) address = result[0].formatted_address.split(',').slice(0,2).join(',');
        } catch(e) {}
      }

      localStorage.setItem('c_location', JSON.stringify({ lat, lng, address }));
      localStorage.setItem('c_location_text', address);
      document.getElementById('c-location-text').textContent = address;
      document.getElementById('c-location-banner').classList.add('hidden');
      document.getElementById('location-modal').classList.add('hidden');
      showToast('📍 Location set!', 'success');

      await api('PATCH', '/api/auth/customer/location', { lat, lng, address }, 'customer');
    }, () => showToast('Location denied. Type your area.', 'error'));
  },

  setManualLocation() {
    const val = document.getElementById('manual-location').value.trim();
    if (!val) return;
    localStorage.setItem('c_location_text', val);
    document.getElementById('c-location-text').textContent = val;
    document.getElementById('c-location-banner').classList.add('hidden');
    document.getElementById('location-modal').classList.add('hidden');
    showToast('📍 Location set!', 'success');
  },

  async openOrders() {
    // Inline orders view for now
    try {
      const orders = await api('GET', '/api/orders/customer', null, 'customer');
      if (!orders.length) { showToast('No orders yet'); return; }
      const latest = orders[0];
      showToast(`Latest order #${latest.orderId}: ${latest.status}`);
    } catch(e) {}
  },

  openProfile() {
    const panel = document.getElementById('c-profile-panel');
    if (!panel) return;
    const opening = panel.classList.contains('hidden');
    panel.classList.toggle('hidden', !opening);
    if (opening) {
      const sess = SESSION.load('customer');
      const initials = sess.user.name.split(' ').map(w=>w[0]).join('').toUpperCase().slice(0,2);
      document.getElementById('c-profile-avatar').textContent = initials;
      document.getElementById('c-profile-name').textContent = sess.user.name;
      document.getElementById('c-profile-phone').textContent = sess.user.phone;
      document.querySelectorAll('#customer-app .bnav-item').forEach((b,i) => b.classList.toggle('active', i===3));
    }
  },

  logout() {
    SESSION.clear('customer');
    location.reload();
  },

  goHome() {
    document.getElementById('customer-main-scroll').scrollTop = 0;
    document.querySelectorAll('#customer-app .bnav-item').forEach((b,i) => b.classList.toggle('active', i===0));
  }
};

// ══════════════════════════════════════════════════════════════
// VENDOR APP
// ══════════════════════════════════════════════════════════════
const VendorApp = {
  user: null, token: null, stall: null,
  orders: [], pendingAlertOrder: null, orderFilter: 'new',

  async init() {
    const sess = SESSION.load('vendor');
    if (!sess) return;
    this.user = sess.user; this.token = sess.token;

    document.getElementById('loading-screen').classList.add('hidden');
    Screen.show('vendor-app');

    const initials = this.user.name.split(' ').map(w=>w[0]).join('').toUpperCase().slice(0,2);
    document.getElementById('v-avatar').textContent = initials;
    document.getElementById('v-name-nav').textContent = this.user.name;

    await this.loadStall();

    // Subscribe to own orders
    socket.on(`vendor-${this.user.id}-new-order`, (order) => this.onNewOrder(order));
    VoiceAssistant.init(this);
  },

  async loadStall() {
    try {
      this.stall = await api('GET', '/api/stalls/mine', null, 'vendor');
      this.renderStallInfo();
      await this.loadOrders();
    } catch(e) {
      console.error('loadStall failed:', e);
    }
  },

  renderStallInfo() {
    if (!this.stall) return;
    document.getElementById('v-stall-name').textContent = this.stall.name;
    document.getElementById('v-stall-cat').textContent = this.stall.category;
    document.getElementById('v-stall-loc').textContent = `📍 ${this.stall.location}`;
    const isOnline = this.stall.status === 'Online';
    document.getElementById('v-stall-toggle').checked = isOnline;
    document.getElementById('v-status-dot').style.background = isOnline ? '#00c864' : '#666';
    document.getElementById('v-status-label').textContent = isOnline ? 'OPEN' : 'OFFLINE';
    document.getElementById('v-stall-toggle').closest('.app-card').style.borderTopColor = isOnline ? '#00c864' : '#ff4757';

    const earn = this.stall.todayEarnings || 0;
    const orders = this.stall.todayOrders || 0;
    document.getElementById('v-today-earn').textContent = `₹${earn}`;
    document.getElementById('v-today-orders').textContent = `${orders} orders`;
    document.getElementById('v-total-earn').textContent = `₹${this.stall.earnings||0}`;
    document.getElementById('v-total-orders').textContent = `${this.stall.totalOrders||0} orders`;
    this.renderMenu();
    this.updateAnalytics();
  },

  async toggleStall(isOpen) {
    try {
      await api('PATCH', '/api/stalls/status', { status: isOpen ? 'Online' : 'Offline' }, 'vendor');
      if (this.stall) this.stall.status = isOpen ? 'Online' : 'Offline';
      document.getElementById('v-status-dot').style.background = isOpen ? '#00c864' : '#666';
      document.getElementById('v-status-label').textContent = isOpen ? 'OPEN' : 'OFFLINE';
      document.getElementById('v-stall-toggle').closest('.app-card').style.borderTopColor = isOpen ? '#00c864' : '#ff4757';
      document.getElementById('v-stall-name-nav')?.textContent;
      showToast(isOpen ? t('openStall') + ' ✅' : t('closeStall') + ' 🔴', isOpen ? 'success' : 'default');
    } catch(e) { showToast('Failed to update status', 'error'); }
  },

  async addMenuItem() {
    const name = document.getElementById('mi-name').value.trim();
    const price = parseFloat(document.getElementById('mi-price').value);
    const qty = document.getElementById('mi-qty').value || null;
    const isVeg = document.querySelector('input[name="mi-type"]:checked')?.value !== 'nonveg';

    if (!name || isNaN(price)) { showToast('Name and price are required', 'error'); return; }
    try {
      const data = await api('POST', '/api/stalls/menu-item', { name, price, qty, isVeg }, 'vendor');
      if (!this.stall.menu) this.stall.menu = [];
      this.stall.menu.push(data.item);
      this.renderMenu();
      document.getElementById('mi-name').value = '';
      document.getElementById('mi-price').value = '';
      document.getElementById('mi-qty').value = '';
      showToast('Item added!', 'success');
    } catch(e) { showToast('Failed: ' + e.message, 'error'); }
  },

  renderMenu() {
    const list = document.getElementById('v-menu-list');
    if (!this.stall?.menu?.length) {
      list.innerHTML = `<p class="text-center text-sm py-6" style="color:#555">No items. Add some above!</p>`;
      return;
    }
    list.innerHTML = this.stall.menu.map(item => `
      <div class="v-menu-item ${item.available===false?'unavailable':''}">
        <div class="flex items-center gap-2 flex-1 min-w-0 mr-2">
          <span class="veg-dot ${item.isVeg===false?'nonveg':'veg'}"></span>
          <div class="min-w-0">
            <p class="text-sm font-bold truncate">${item.item}</p>
            <p class="text-xs mono" style="color:#FF6B35">₹${item.price}${item.qty?` · ${item.qty}`:''}</p>
          </div>
        </div>
        <div class="flex items-center gap-2 flex-shrink-0">
          <label class="toggle-sm">
            <input type="checkbox" ${item.available!==false?'checked':''} onchange="VendorApp.toggleItem('${item.id}',this.checked)">
            <span class="toggle-slider-sm"></span>
          </label>
          <button onclick="VendorApp.deleteItem('${item.id}')" class="text-xs" style="color:#555">✕</button>
        </div>
      </div>`).join('');
  },

  async toggleItem(id, avail) {
    try {
      await api('PATCH', `/api/stalls/menu-item/${id}`, { available: avail }, 'vendor');
      const item = this.stall.menu.find(m => m.id === id);
      if (item) item.available = avail;
      this.renderMenu();
      showToast(avail ? 'Item available' : 'Item unavailable');
    } catch(e) {}
  },

  async deleteItem(id) {
    try {
      await api('DELETE', `/api/stalls/menu-item/${id}`, null, 'vendor');
      this.stall.menu = this.stall.menu.filter(m => m.id !== id);
      this.renderMenu();
      showToast('Item removed');
    } catch(e) {}
  },

  async scanMenu(input) {
    const file = input.files[0];
    if (!file) return;
    const scanResult = document.getElementById('ai-scan-result');
    scanResult.classList.remove('hidden');
    scanResult.innerHTML = `<div class="flex items-center gap-2 py-2"><div class="w-4 h-4 border-2 rounded-full spin" style="border-color:#FF6B35;border-top-color:transparent"></div><span class="text-xs" style="color:#888">Gemini AI scanning menu...</span></div>`;

    const reader = new FileReader();
    reader.onload = async (ev) => {
      try {
        const items = await api('POST', '/api/extract-menu', { image: ev.target.result }, 'vendor');
        window._scannedItems = items;
        scanResult.innerHTML = items.map(i => `
          <div class="flex items-center gap-2 p-2 rounded-lg" style="background:#111;border:1px solid #222">
            <span class="veg-dot ${i.isVeg===false?'nonveg':'veg'}"></span>
            <span class="text-sm flex-1">${i.item}</span>
            <span class="mono text-sm font-bold" style="color:#FF6B35">₹${i.price}</span>
          </div>`).join('');
        document.getElementById('add-scanned-btn').classList.remove('hidden');
        showToast(`AI found ${items.length} items!`, 'success');
      } catch(e) {
        scanResult.innerHTML = `<p class="text-xs" style="color:#ff4757">AI scan failed. Try a clearer photo.</p>`;
      }
    };
    reader.readAsDataURL(file);
  },

  async addScannedItems() {
    if (!window._scannedItems?.length) return;
    let added = 0;
    for (const item of window._scannedItems) {
      try {
        const data = await api('POST', '/api/stalls/menu-item', { name: item.item, price: item.price, isVeg: item.isVeg !== false }, 'vendor');
        if (!this.stall.menu) this.stall.menu = [];
        this.stall.menu.push(data.item);
        added++;
      } catch(e) {}
    }
    this.renderMenu();
    document.getElementById('add-scanned-btn').classList.add('hidden');
    showToast(`${added} items added to menu!`, 'success');
  },

  async loadOrders() {
    try {
      this.orders = await api('GET', '/api/orders/vendor', null, 'vendor');
      this.renderOrders();
    } catch(e) {}
  },

  filterOrders(filter, btn) {
    this.orderFilter = filter;
    document.querySelectorAll('.order-filter-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    this.renderOrders();
  },

  renderOrders() {
    const container = document.getElementById('v-orders-list');
    const statusMap = { new: ['placed'], accepted: ['accepted'], ready: ['ready'], delivered: ['delivered', 'picked-up', 'rider-assigned'] };
    const targetStatuses = statusMap[this.orderFilter] || ['placed'];
    const filtered = this.orders.filter(o => targetStatuses.includes(o.status));

    if (!filtered.length) {
      container.innerHTML = `<div class="text-center py-10" style="color:#555"><p class="text-3xl mb-2">📭</p><p class="text-sm">No ${this.orderFilter} orders</p></div>`;
      return;
    }

    container.innerHTML = filtered.map(order => `
      <div class="order-card-v ${order.status}" id="vc-order-${order.id}">
        <div class="flex justify-between items-start mb-2">
          <div>
            <div class="flex items-center gap-2 mb-1">
              <span class="badge-${order.status==='placed'?'orange':order.status==='accepted'?'muted':order.status==='ready'?'green':'muted'}">${order.status.toUpperCase()}</span>
              <span class="text-xs mono" style="color:#555">#${order.orderId}</span>
            </div>
            <p class="text-sm font-bold">${order.items.map(i=>`${i.item} ×${i.qty}`).join(', ')}</p>
            <p class="text-xs mt-0.5" style="color:#888">Customer: ${order.customerName} · ${order.customerPhone}</p>
            ${order.customerLocation ? `<p class="text-[10px] mt-0.5" style="color:#666">📍 ${order.customerLocation.address||'Location set'}</p>` : ''}
          </div>
          <div class="text-right">
            <p class="font-black mono" style="color:#FF6B35">₹${order.total}</p>
            <p class="text-[9px] mono mt-1" style="color:#555">${order.paymentMethod?.toUpperCase()}</p>
          </div>
        </div>
        <p class="text-[10px] mb-2" style="color:#555">${new Date(order.createdAt).toLocaleTimeString('en-IN')}</p>
        <div class="flex gap-2">
          ${order.status === 'placed' ? `
            <button onclick="VendorApp.updateOrder('${order.id}','accepted')" class="btn-sm-green flex-1">✓ Accept</button>
            <button onclick="VendorApp.updateOrder('${order.id}','rejected')" class="flex-1 py-2 rounded-xl text-xs font-bold" style="background:rgba(255,71,87,0.1);color:#ff4757;border:1px solid rgba(255,71,87,0.2)">✗ Reject</button>` : ''}
          ${order.status === 'accepted' ? `<button onclick="VendorApp.updateOrder('${order.id}','ready')" class="btn-sm-green flex-1">Mark Ready →</button>` : ''}
        </div>
      </div>`).join('');
  },

  async updateOrder(orderId, status) {
    try {
      await api('PATCH', `/api/orders/${orderId}/status`, { status }, 'vendor');
      const idx = this.orders.findIndex(o => o.id === orderId);
      if (idx >= 0) this.orders[idx].status = status;
      this.renderOrders();
      showToast(`Order ${status}`, 'success');
      if (status === 'ready') {
        showToast('Notifying delivery riders...', 'success');
      }
    } catch(e) { showToast('Update failed', 'error'); }
  },

  onNewOrder(order) {
    this.orders.unshift(order);
    this.pendingAlertOrder = order;

    // Badge
    const badge = document.getElementById('v-order-badge');
    const count = this.orders.filter(o => o.status === 'placed').length;
    badge.textContent = count; badge.classList.toggle('hidden', count === 0);

    // Alert popup
    document.getElementById('new-order-alert-content').innerHTML = `
      <p class="text-sm font-bold">${order.items.map(i=>`${i.item} ×${i.qty}`).join(', ')}</p>
      <p class="font-black mono text-lg mt-1" style="color:#00c864">₹${order.total}</p>
      <p class="text-xs mt-0.5" style="color:#888">Customer: ${order.customerName} · ${order.customerPhone}</p>`;
    document.getElementById('new-order-alert').classList.remove('hidden');
    if (navigator.vibrate) navigator.vibrate([300, 100, 300]);

    if (this.orderFilter === 'new') this.renderOrders();
  },

  dismissAlert() { document.getElementById('new-order-alert').classList.add('hidden'); },

  async acceptFromAlert() {
    if (!this.pendingAlertOrder) return;
    await this.updateOrder(this.pendingAlertOrder.id, 'accepted');
    this.dismissAlert();
  },

  async rejectFromAlert() {
    if (!this.pendingAlertOrder) return;
    await this.updateOrder(this.pendingAlertOrder.id, 'rejected');
    this.dismissAlert();
  },

  updateAnalytics() {
    if (!this.stall) return;
    document.getElementById('va-today-earn').textContent = `₹${this.stall.todayEarnings||0}`;
    document.getElementById('va-today-orders').textContent = this.stall.todayOrders||0;
    document.getElementById('va-total-earn').textContent = `₹${this.stall.earnings||0}`;
    document.getElementById('va-total-orders').textContent = this.stall.totalOrders||0;
    const recent = document.getElementById('va-recent-orders');
    const recentOrders = this.orders.slice(0,5);
    recent.innerHTML = recentOrders.length ? recentOrders.map(o =>
      `<div class="flex justify-between items-center py-1.5" style="border-bottom:1px solid #1a1a1a">
        <span>#${o.orderId} — ${o.items.map(i=>i.item).join(', ').slice(0,30)}</span>
        <span class="mono font-bold" style="color:#FF6B35">₹${o.total}</span>
      </div>`).join('') : '<p style="color:#555">No orders yet</p>';
  },

  showTab(tab) {
    ['dashboard','orders','menu','analytics'].forEach(t => {
      document.getElementById(`vtab-content-${t}`)?.classList.toggle('hidden', t !== tab);
      document.getElementById(`vtab-${t}`)?.classList.toggle('active', t === tab);
    });
    if (tab === 'orders') this.loadOrders();
    if (tab === 'analytics') { this.loadOrders().then(() => this.updateAnalytics()); }
  },

  logout() {
    SESSION.clear('vendor');
    location.reload();
  }
};

// ══════════════════════════════════════════════════════════════
// RIDER APP
// ══════════════════════════════════════════════════════════════
const RiderApp = {
  user: null, token: null, activeDelivery: null, alertOrder: null, riderMap: null,

  async init() {
    const sess = SESSION.load('rider');
    if (!sess) return;
    this.user = sess.user; this.token = sess.token;

    document.getElementById('loading-screen').classList.add('hidden');
    Screen.show('rider-app');

    const initials = this.user.name.split(' ').map(w=>w[0]).join('').toUpperCase().slice(0,2);
    document.getElementById('r-avatar').textContent = initials;
    document.getElementById('r-name-nav').textContent = this.user.name;
    document.getElementById('r-vehicle-label').textContent = this.user.vehicleType || 'Bike';
    document.getElementById('re-vehicle').textContent = this.user.vehicleType || 'Bike';
    document.getElementById('re-total-earn').textContent = `₹${this.user.totalEarnings||0}`;
    document.getElementById('re-total-del').textContent = this.user.totalDeliveries||0;
    document.getElementById('re-today-earn').textContent = `₹${this.user.todayEarnings||0}`;
    document.getElementById('re-today-del').textContent = this.user.todayDeliveries||0;
    document.getElementById('re-rating').textContent = `${this.user.rating||'4.8'} ⭐`;

    socket.on('rider-new-order-available', (data) => this.onNewOrder(data));
    await this.loadAvailable();
  },

  async loadAvailable() {
    try {
      const orders = await api('GET', '/api/orders/rider/available', null, 'rider');
      document.getElementById('r-avail-count').textContent = `${orders.length} available`;
      this.renderAvailable(orders);
    } catch(e) {}
  },

  renderAvailable(orders) {
    const container = document.getElementById('r-available-list');
    if (!orders.length) {
      container.innerHTML = `<div class="text-center py-12" style="color:#555"><p class="text-3xl mb-2">🛵</p><p class="text-sm">No pickups right now</p><p class="text-xs mt-1">New orders will appear here</p></div>`;
      return;
    }
    container.innerHTML = orders.map(order => {
      const earn = Math.floor(order.subtotal * 0.1) + 20;
      return `
      <div class="rider-delivery-card" id="r-avail-${order.id}">
        <div class="flex justify-between items-start mb-3">
          <div>
            <div class="flex items-center gap-2 mb-1">
              <span class="badge-green">READY FOR PICKUP</span>
              <span class="text-xs mono" style="color:#555">#${order.orderId}</span>
            </div>
            <p class="text-sm font-bold">${order.stallName}</p>
            <p class="text-xs mt-0.5" style="color:#888">${order.items.map(i=>i.item).join(', ')}</p>
          </div>
          <div class="text-right">
            <p class="font-black mono text-lg" style="color:#FFD60A">+₹${earn}</p>
            <p class="text-[9px] mono" style="color:#555">Your earning</p>
          </div>
        </div>
        <div class="grid grid-cols-2 gap-2 mb-3 text-xs" style="color:#888">
          <div>📦 Order: <strong style="color:#f0f0f0">₹${order.total}</strong></div>
          <div>💵 ${order.paymentMethod==='cod'?`COD: ₹${order.total}`:'Prepaid'}</div>
          ${order.vendorLocation ? `<div class="col-span-2">🏪 Pickup: ${order.vendorLocation}</div>` : ''}
          ${order.customerLocation?.address ? `<div class="col-span-2">📍 Deliver to: ${order.customerLocation.address}</div>` : ''}
        </div>
        <div class="flex gap-2">
          <button onclick="RiderApp.acceptDelivery('${order.id}')" class="flex-1 py-2.5 rounded-xl text-xs font-bold" style="background:#FFD60A;color:#000">Accept +₹${earn}</button>
          <button onclick="document.getElementById('r-avail-${order.id}').remove()" class="px-4 py-2.5 rounded-xl text-xs font-bold" style="background:rgba(255,71,87,0.1);color:#ff4757;border:1px solid rgba(255,71,87,0.2)">Skip</button>
        </div>
      </div>`;
    }).join('');
  },

  onNewOrder(data) {
    this.alertOrder = data;
    const earn = data.riderEarning || (Math.floor(data.total * 0.1) + 20);
    document.getElementById('rider-alert-content').innerHTML = `
      <p class="text-sm font-bold">${data.stallName}</p>
      <div class="grid grid-cols-2 gap-2 mt-2 text-xs" style="color:#aaa">
        <div>💰 Order: <strong style="color:#f0f0f0">₹${data.total}</strong></div>
        <div>🤑 Earn: <strong style="color:#FFD60A">₹${earn}</strong></div>
        <div>💵 ${data.paymentMethod==='cod'?`Collect ₹${data.codAmount}`:'Prepaid'}</div>
      </div>`;
    document.getElementById('rider-order-alert').classList.remove('hidden');
    if (navigator.vibrate) navigator.vibrate([200, 100, 200, 100, 200]);
    document.getElementById('r-avail-count').textContent = '1+ available';
  },

  dismissAlert() { document.getElementById('rider-order-alert').classList.add('hidden'); },

  async acceptFromAlert() {
    if (!this.alertOrder) return;
    await this.acceptDelivery(this.alertOrder.orderId);
    this.dismissAlert();
  },

  rejectAlert() {
    this.alertOrder = null;
    this.dismissAlert();
  },

  async acceptDelivery(orderId) {
    try {
      const data = await api('POST', `/api/orders/${orderId}/rider-accept`, {}, 'rider');
      this.activeDelivery = data.order;

      // Update badge
      const badge = document.getElementById('r-active-badge');
      badge.textContent = '1'; badge.classList.remove('hidden');

      this.renderActiveDelivery(data.order);
      this.showTab('active');
      showToast('🛵 Delivery accepted! Head to pickup.', 'success');

      // Start location updates
      this.startLocationTracking(orderId);
    } catch(e) { showToast(e.message, 'error'); }
  },

  renderActiveDelivery(order) {
    const earn = Math.floor(order.subtotal * 0.1) + 20;
    const container = document.getElementById('r-active-delivery');
    container.innerHTML = `
      <div class="rider-delivery-card">
        <div class="flex justify-between items-center mb-3">
          <div>
            <span class="badge-yellow mb-1">ACTIVE DELIVERY</span>
            <p class="font-bold mt-1">#${order.orderId} · ${order.stallName}</p>
          </div>
          <div class="text-right">
            <p class="font-black mono" style="color:#FFD60A">+₹${earn}</p>
          </div>
        </div>
        <!-- Steps -->
        <div class="space-y-2 mb-4 text-sm">
          <div class="flex items-center gap-2 p-2 rounded-lg" style="background:#111">
            <span>🏪</span>
            <div>
              <p class="font-bold text-xs">PICKUP FROM</p>
              <p style="color:#aaa">${order.stallName}</p>
              <p class="text-xs" style="color:#666">${order.vendorLocation||''}</p>
            </div>
          </div>
          <div class="flex items-center gap-2 p-2 rounded-lg" style="background:#111">
            <span>📍</span>
            <div>
              <p class="font-bold text-xs">DELIVER TO</p>
              <p style="color:#aaa">${order.customerName}</p>
              <p class="text-xs" style="color:#666">${order.customerLocation?.address||'Location set'}</p>
            </div>
          </div>
        </div>
        <!-- Customer Details -->
        <div class="p-3 rounded-xl mb-4" style="background:rgba(255,214,10,0.05);border:1px solid rgba(255,214,10,0.2)">
          <p class="text-xs font-bold mb-1" style="color:#FFD60A">CUSTOMER DETAILS</p>
          <p class="text-sm">${order.customerName} · <a href="tel:${order.customerPhone}" style="color:#FFD60A">${order.customerPhone}</a></p>
          ${order.paymentMethod==='cod' ? `<p class="text-xs mt-1 font-bold" style="color:#ff4757">COLLECT CASH: ₹${order.total}</p>` : '<p class="text-xs mt-1" style="color:#00c864">✓ Prepaid — no cash collection</p>'}
        </div>
        <!-- Map -->
        <div id="r-delivery-map" class="rounded-xl mb-4 overflow-hidden" style="height:140px;background:#0a1628"></div>
        <!-- Action Buttons -->
        <div id="r-delivery-actions">
          ${order.status === 'rider-assigned' ? `<button onclick="RiderApp.markPickedUp('${order.id}')" class="btn-primary w-full">📦 Confirm Pickup</button>` : ''}
          ${order.status === 'picked-up' ? `<button onclick="RiderApp.markDelivered('${order.id}')" class="btn-primary w-full">✅ Mark as Delivered</button>` : ''}
        </div>
      </div>`;

    // Init map if available
    if (mapsLoaded && order.customerLocation?.lat) {
      this.initDeliveryMap(order);
    }
  },

  initDeliveryMap(order) {
    const mapEl = document.getElementById('r-delivery-map');
    if (!mapEl || !mapsLoaded) return;
    const dest = { lat: order.customerLocation.lat, lng: order.customerLocation.lng };
    this.riderMap = new google.maps.Map(mapEl, { zoom: 13, center: dest, disableDefaultUI: true, styles: darkMapStyle });
    new google.maps.Marker({ map: this.riderMap, position: dest, title: 'Customer' });
  },

  startLocationTracking() {
  if (!navigator.geolocation) return;

  this.locationInterval = setInterval(() => {
    navigator.geolocation.getCurrentPosition(pos => {
      if (!this.activeOrderId) return;

      api(
        "POST",
        `/api/orders/${this.activeOrderId}/location`,
        {
          lat: pos.coords.latitude,
          lng: pos.coords.longitude
        },
        "rider"
      );

    });
  }, 4000);
},

  async markPickedUp(orderId) {
    try {
      await api('PATCH', `/api/orders/${orderId}/status`, { status: 'picked-up' }, 'rider');
      if (this.activeDelivery) this.activeDelivery.status = 'picked-up';
      this.renderActiveDelivery({ ...this.activeDelivery, status: 'picked-up' });
      showToast('📦 Picked up! Head to customer.', 'success');
    } catch(e) { showToast(e.message, 'error'); }
  },

  async markDelivered(orderId) {
    try {
      await api('PATCH', `/api/orders/${orderId}/status`, { status: 'delivered' }, 'rider');
      if (this.locationInterval) clearInterval(this.locationInterval);

      const earn = Math.floor((this.activeDelivery?.subtotal||100) * 0.1) + 20;
      // Update local stats
      const newTodayEarn = parseInt(document.getElementById('re-today-earn').textContent.replace('₹','')) + earn;
      const newTodayDel = parseInt(document.getElementById('re-today-del').textContent) + 1;
      document.getElementById('re-today-earn').textContent = `₹${newTodayEarn}`;
      document.getElementById('re-today-del').textContent = newTodayDel;

      document.getElementById('r-active-badge').classList.add('hidden');
      document.getElementById('r-active-delivery').innerHTML = `<div class="text-center py-12" style="color:#555"><p class="text-5xl mb-3">🎉</p><p class="font-bold">Delivery Complete!</p><p class="text-sm mt-1">You earned <strong style="color:#FFD60A">₹${earn}</strong></p></div>`;
      this.activeDelivery = null;
      showToast(`🎉 Delivered! +₹${earn} earned`, 'success');

      setTimeout(() => { this.loadAvailable(); this.showTab('deliveries'); }, 2000);
    } catch(e) { showToast(e.message, 'error'); }
  },

  showTab(tab) {
    ['deliveries','active','earnings'].forEach(t => {
      document.getElementById(`rtab-content-${t}`)?.classList.toggle('hidden', t !== tab);
      document.getElementById(`rtab-${t}`)?.classList.toggle('active', t === tab);
    });
    if (tab === 'deliveries') this.loadAvailable();
  },

  logout() { SESSION.clear('rider'); location.reload(); }
};

// ══════════════════════════════════════════════════════════════
// VOICE ASSISTANT
// ══════════════════════════════════════════════════════════════
const VoiceAssistant = {
  rec: null, listening: false, vendor: null,

  init(vendor) { this.vendor = vendor; },

  toggle() {
    if (this.listening) this.stop();
    else this.start();
  },

  start() {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) { showToast('Voice not supported on this browser', 'error'); return; }

    const lang = window.LANG || 'en';
    const langMap = { en: 'en-IN', hi: 'hi-IN', kn: 'kn-IN', ta: 'ta-IN', te: 'te-IN' };

    this.rec = new SR();
    this.rec.lang = langMap[lang] || 'en-IN';
    this.rec.continuous = false;
    this.rec.interimResults = false;

    this.rec.onstart = () => {
      this.listening = true;
      document.getElementById('voice-btn').classList.add('listening');
      showToast('🎙 Listening...');
    };

    this.rec.onend = () => {
      this.listening = false;
      document.getElementById('voice-btn').classList.remove('listening');
    };

    this.rec.onresult = (e) => {
      const text = e.results[0][0].transcript.toLowerCase();
      showToast(`Voice: "${text}"`);
      this.handleCommand(text);
    };

    this.rec.onerror = (e) => {
      this.listening = false;
      document.getElementById('voice-btn').classList.remove('listening');
      showToast('Voice error: ' + e.error, 'error');
    };

    this.rec.start();
  },

  stop() {
    this.rec?.stop();
    this.listening = false;
    document.getElementById('voice-btn')?.classList.remove('listening');
  },

  handleCommand(text) {
    const v = this.vendor;
    if (!v) return;

    // Open / Close stall
    if (/open|खोलो|ತೆರೆ|திற|తెరవు/.test(text)) {
      document.getElementById('v-stall-toggle').checked = true;
      v.toggleStall(true);
    } else if (/close|बंद|ಮುಚ್ಚಿ|மூடு|మూసివేయి/.test(text)) {
      document.getElementById('v-stall-toggle').checked = false;
      v.toggleStall(false);
    } else if (/order|ऑर्डर|ಆರ್ಡರ್|ஆர்டர்|ఆర్డర్/.test(text)) {
      v.showTab('orders');
      showToast('Showing orders');
    } else if (/menu|मेनू|ಮೆನು|மெனு|మెనూ/.test(text)) {
      v.showTab('menu');
      showToast('Showing menu');
    } else if (/earn|कमाई|ಗಳಿಕೆ|வருமானம்|ఆదాయం/.test(text)) {
      v.showTab('analytics');
      showToast('Showing earnings');
    } else if (/ready|तैयार|ಸಿದ್ಧ|தயார்|సిద్ధం/.test(text)) {
      const firstAccepted = v.orders.find(o => o.status === 'accepted');
      if (firstAccepted) { v.updateOrder(firstAccepted.id, 'ready'); showToast('Marked order as ready'); }
      else showToast('No accepted orders');
    } else {
      showToast('Command not understood. Try: "open stall", "show orders", "show menu"');
    }
  }
};

// ══════════════════════════════════════════════════════════════
// GOOGLE MAPS DARK STYLE
// ══════════════════════════════════════════════════════════════
const darkMapStyle = [
  { elementType: 'geometry', stylers: [{ color: '#1a1a2e' }] },
  { elementType: 'labels.text.fill', stylers: [{ color: '#8ec3b9' }] },
  { elementType: 'labels.text.stroke', stylers: [{ color: '#1a1a2e' }] },
  { featureType: 'road', elementType: 'geometry', stylers: [{ color: '#2d2d44' }] },
  { featureType: 'road.arterial', elementType: 'geometry', stylers: [{ color: '#373750' }] },
  { featureType: 'water', elementType: 'geometry', stylers: [{ color: '#0d1b2a' }] },
  { featureType: 'poi', elementType: 'geometry', stylers: [{ color: '#1d1d2c' }] },
];

// ══════════════════════════════════════════════════════════════
// TOAST
// ══════════════════════════════════════════════════════════════
window.showToast = function(msg, type='default') {
  const area = document.getElementById('toast-area');
  if (!area) return;
  const t = document.createElement('div');
  t.className = `toast ${type}`;
  t.textContent = msg;
  area.appendChild(t);
  setTimeout(() => { t.style.opacity = '0'; setTimeout(() => t.remove(), 300); }, 2800);
};

// ══════════════════════════════════════════════════════════════
// SOCKET: stall status updates for customer
// ══════════════════════════════════════════════════════════════
socket.on('stall-status-update', ({ stallId, status }) => {
  const stall = CustomerApp.allStalls?.find(s => s.id === stallId);
  if (stall) { stall.status = status; CustomerApp.filterAndRender(); }
});

// Listen for language changes and refresh lists
const originalSetLang = window.setLang;
window.setLang = function(lang) {
    originalSetLang(lang); // Call the original i18n logic
    
    // Force re-render of dynamic lists with new language context
    if (window.CustomerApp && window.CustomerApp.allStalls) {
        window.CustomerApp.filterAndRender();
    }
};



// ══════════════════════════════════════════════════════════════
// BOOT
// ══════════════════════════════════════════════════════════════
document.addEventListener('DOMContentLoaded', () => {
  const lang = localStorage.getItem('thelix_lang') || 'en';
  setLang(lang);

  setTimeout(() => App.init(), 800); // Show loading screen briefly
});

document.addEventListener('input', (e) => {
  if (e.target.id === 'dishSearch') window.CustomerApp.filterAndRender();
});