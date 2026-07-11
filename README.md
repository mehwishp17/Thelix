# THELIX Street OS v3
### Complete Hyperlocal Street Commerce MVP

---

## ⚡ Quick Start (5 minutes)

```bash
# 1. Extract & install
unzip thelix-mvp-v3.zip && cd thelix-v3
npm install

# 2. Configure (copy and fill in your keys)
cp .env.example .env

# 3. Run
npm start
# → http://localhost:3000
```

---

## 🔑 API Keys Setup

### Minimum to run (demo mode works without keys):
The app runs fully in **demo mode** if you don't add any keys — payments simulate, maps show a grid.

### To enable real features:

**Google Gemini AI** (menu photo scanning)
1. Go to https://aistudio.google.com/app/apikey
2. Create free API key
3. Add to `.env`: `GEMINI_API_KEY=your_key`

**Razorpay** (real UPI/card payments)
1. Go to https://dashboard.razorpay.com → Settings → API Keys
2. Generate Test Key (for demo) or Live Key
3. Add to `.env`:
   ```
   RAZORPAY_KEY_ID=rzp_test_xxxx
   RAZORPAY_KEY_SECRET=your_secret
   ```
4. Add `https://checkout.razorpay.com/v1/checkout.js` loads automatically

**Google Maps** (live tracking + location detection)
1. Go to https://console.cloud.google.com
2. Create project → Enable APIs:
   - Maps JavaScript API
   - Geocoding API
   - Directions API
3. Create credentials → API Key
4. Add to `.env`: `GOOGLE_MAPS_KEY=your_key`

---

## 🏗️ Project Structure

```
thelix-v3/
├── server/
│   └── server.js         # Express + Socket.IO + all APIs
├── public/
│   ├── index.html        # Full SPA (single page app)
│   ├── css/
│   │   └── style.css     # Design system
│   └── js/
│       ├── i18n.js       # EN/HI/KN/TA/TE translations
│       └── app.js        # All frontend logic
├── data/                 # JSON flat-file databases (auto-created)
│   ├── customers.json
│   ├── vendors.json
│   ├── riders.json
│   ├── stalls.json
│   ├── orders.json
│   └── coupons.json
├── .env.example
├── package.json
└── README.md
```

---

## 🎭 Demo Flow (for hackathon presentation)

### Tab 1 — Customer
1. Select **Customer** → Sign up with name, mobile, password
2. Allow location or type area
3. Browse vendors (4 pre-seeded)
4. Add items to cart from different stalls
5. Apply coupon code: `THELIX50` or `FIRST20`
6. Choose UPI/COD → Place order
7. Watch live tracking banner update in real-time

### Tab 2 — Vendor (open in a separate browser tab/incognito)
1. Select **Vendor** → Sign up with stall details
2. Toggle stall **OPEN**
3. Add menu items (manual or scan a photo)
4. When customer places order → Alert popup appears
5. Accept → Mark Ready (triggers rider notification)
6. Check analytics tab for earnings

### Tab 3 — Rider (open in another tab/device)
1. Select **Rider** → Sign up with license + vehicle type
2. See available deliveries
3. Accept → Navigate to pickup → Confirm pickup → Deliver
4. Watch earnings update in real-time

---

## 📋 Complete Feature Checklist

### Authentication
- [x] Customer: name + phone + password signup/login
- [x] Vendor: name + phone + password + stall details
- [x] Rider: name + phone + license + vehicle type
- [x] JWT tokens (30-day sessions)
- [x] Auto-login on revisit
- [x] Logout

### Customer App
- [x] Location detection (GPS + manual)
- [x] Nearby vendor discovery
- [x] Search by dish or stall name
- [x] Category filters (All/Street/South/Drinks/Snacks)
- [x] Veg/Non-veg toggle mode
- [x] Trending items scroll
- [x] Add to cart with qty control
- [x] Multi-stall warning
- [x] Coupon codes (THELIX50, FIRST20, STREETFREE)
- [x] Bill breakdown: subtotal + platform fee + delivery
- [x] Free delivery above ₹199
- [x] COD / UPI payment choice
- [x] Razorpay integration (real UPI/cards)
- [x] Order confirmation modal
- [x] Live order tracking (5-step progress)
- [x] Real-time status updates via Socket.IO
- [x] Google Maps live rider location

### Vendor App
- [x] Stall on/off toggle (broadcasts to customers)
- [x] Add menu items manually (name/price/qty/veg toggle)
- [x] AI menu photo scanning (Gemini Vision)
- [x] Toggle item availability per item
- [x] Delete menu items
- [x] New order alert popup (vibration + visual)
- [x] Accept / Reject orders
- [x] Mark order Ready (notifies riders)
- [x] Customer name + phone + location on order
- [x] Today's earnings + order count
- [x] All-time earnings + orders
- [x] Recent orders list
- [x] Voice assistant (open/close stall, show orders, mark ready)
- [x] Multilingual UI

### Rider App
- [x] Available pickups list
- [x] New order alert with earning preview
- [x] Accept delivery (locks order to this rider)
- [x] Vendor pickup address + customer delivery address
- [x] Customer phone number for communication
- [x] COD amount shown clearly
- [x] Prepaid confirmation shown
- [x] Mark Picked Up → Mark Delivered flow
- [x] GPS location broadcasting to customer
- [x] Today's earnings + deliveries
- [x] All-time earnings + deliveries
- [x] Rating display

### Real-time (Socket.IO events)
- [x] Customer → Server: new-order → Vendor notified
- [x] Vendor → Server: accept/reject/ready → Customer notified
- [x] Server: ready → Rider gets pickup request
- [x] Rider → Server: rider-accept → Customer notified
- [x] Rider → Server: picked-up/delivered → Customer notified
- [x] Stall toggle → All customers updated

### Multilingual
- [x] English, Hindi, Kannada, Tamil, Telugu
- [x] Persistent language preference
- [x] Voice assistant in regional languages

---

## 🔌 API Reference

### Auth
```
POST /api/auth/customer/signup    { name, phone, password }
POST /api/auth/customer/login     { phone, password }
POST /api/auth/vendor/signup      { name, phone, password, stallName, category, location }
POST /api/auth/vendor/login       { phone, password }
POST /api/auth/rider/signup       { name, phone, password, licenseNumber, vehicleType }
POST /api/auth/rider/login        { phone, password }
PATCH /api/auth/customer/location { lat, lng, address }  [requires JWT]
```

### Stalls
```
GET  /api/stalls                  List all stalls (public)
GET  /api/stalls/mine             [vendor JWT] Own stall
PATCH /api/stalls/status          [vendor JWT] { status: 'Online'|'Offline' }
POST /api/stalls/menu-item        [vendor JWT] { name, price, qty, isVeg }
PATCH /api/stalls/menu-item/:id   [vendor JWT] { available, price, ... }
DELETE /api/stalls/menu-item/:id  [vendor JWT]
```

### Orders
```
POST /api/orders                  [customer JWT] Place order
GET  /api/orders/vendor           [vendor JWT] All vendor orders
GET  /api/orders/customer         [customer JWT] Customer history
GET  /api/orders/rider/available  [rider JWT] Ready orders
PATCH /api/orders/:id/status      Update status
POST /api/orders/:id/rider-accept [rider JWT] Accept delivery
POST /api/orders/:id/location     [rider JWT] { lat, lng }
```

### Other
```
POST /api/extract-menu    [vendor JWT] { image: base64 } → menu items
POST /api/coupons/validate [customer JWT] { code, orderTotal }
POST /api/payment/create-order [customer JWT] { amount, orderId }
POST /api/payment/verify   [customer JWT] Razorpay signature
GET  /api/config           Public app config (keys for frontend)
```

---

## 🚀 Deployment

### Render (free tier)
1. Push to GitHub
2. Connect repo on render.com
3. Add environment variables in Render dashboard
4. Deploy

### Railway
```bash
npm install -g @railway/cli
railway login && railway init && railway up
```

### Environment for production
Change `JWT_SECRET` to a random 64-char string in production!
