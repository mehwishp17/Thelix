// ═══════════════════════════════════════════════════════════
// THELIX STREET OS v3 — server.js
// Full-stack: Auth · Orders · Payments · Real-time · AI
// ═══════════════════════════════════════════════════════════

'use strict';
const fs      = require('fs');
const path    = require('path');
const http    = require('http');
const crypto  = require('crypto');

const express = require('express');
const { Server } = require('socket.io');
const bcrypt  = require('bcryptjs');
const jwt     = require('jsonwebtoken');
const { v4: uuidv4 } = require('uuid');
// Works whether server.js is in project root OR inside a server/ subfolder
const ROOT = path.basename(__dirname) === 'server'
  ? path.join(__dirname, '..')
  : __dirname;
require('dotenv').config({ path: path.join(ROOT, '.env') });

// ── Razorpay (graceful if not configured) ───────────────────
let Razorpay;
try {
    Razorpay = require('razorpay');
} catch(e) {}

const app    = express();
const server = http.createServer(app);
const io     = new Server(server, { cors: { origin: '*' } });

// ── DB HELPERS ───────────────────────────────────────────────
const DB = {
    path: (name) => path.join(ROOT, `data/${name}.json`),
    read: (name) => {
        const p = DB.path(name);
        if (!fs.existsSync(p)) { fs.writeFileSync(p, '[]'); return []; }
        try { return JSON.parse(fs.readFileSync(p, 'utf8')); }
        catch(e) { return []; }
    },
    write: (name, data) => fs.writeFileSync(DB.path(name), JSON.stringify(data, null, 2)),
    findOne: (name, pred) => DB.read(name).find(pred),
    findAll: (name, pred) => pred ? DB.read(name).filter(pred) : DB.read(name),
    upsert: (name, item, keyFn) => {
        const all = DB.read(name);
        const idx = all.findIndex(x => keyFn(x) === keyFn(item));
        if (idx >= 0) all[idx] = item; else all.push(item);
        DB.write(name, all);
        return item;
    },
    remove: (name, pred) => {
        const filtered = DB.read(name).filter(x => !pred(x));
        DB.write(name, filtered);
    }
};

// Ensure data directory and files exist
const dataDir = path.join(ROOT, 'data');
if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });
['customers','vendors','riders','orders','stalls','coupons'].forEach(n => {
    if (!fs.existsSync(DB.path(n))) DB.write(n, []);
});

// Seed demo coupons
if (!DB.read('coupons').length) {
    DB.write('coupons', [
        { code: 'THELIX50', type: 'flat', value: 50, minOrder: 199, description: '₹50 off on orders above ₹199' },
        { code: 'FIRST20', type: 'percent', value: 20, minOrder: 0, description: '20% off on your first order' },
        { code: 'STREETFREE', type: 'delivery', value: 0, minOrder: 0, description: 'Free delivery on this order' }
    ]);
}

// ── MIDDLEWARE ───────────────────────────────────────────────
app.use(express.json({ limit: '15mb' }));
app.use(express.static(path.join(ROOT, 'public')));

// JWT Auth middleware
const authMiddleware = (role) => (req, res, next) => {
    const token = req.headers.authorization?.split(' ')[1];
    if (!token) return res.status(401).json({ error: 'No token' });
    try {
        const decoded = jwt.verify(token, process.env.JWT_SECRET || 'thelix_secret');
        if (role && decoded.role !== role) return res.status(403).json({ error: 'Wrong role' });
        req.user = decoded;
        next();
    } catch(e) { res.status(401).json({ error: 'Invalid token' }); }
};

// ── AUTH ROUTES ──────────────────────────────────────────────

// Customer signup
app.post('/api/auth/customer/signup', async (req, res) => {
    try {
        const { name, phone, password } = req.body;
        if (!name || !phone || !password) return res.status(400).json({ error: 'All fields required' });
        const existing = DB.findOne('customers', c => c.phone === phone);
        if (existing) return res.status(409).json({ error: 'Phone already registered' });
        const hash = await bcrypt.hash(password, 10);
        const customer = { id: uuidv4(), name, phone, password: hash, location: null, createdAt: new Date().toISOString() };
        DB.upsert('customers', customer, c => c.id);
        const token = jwt.sign({ id: customer.id, role: 'customer', name, phone }, process.env.JWT_SECRET || 'thelix_secret', { expiresIn: '30d' });
        res.json({ success: true, token, user: { id: customer.id, name, phone } });
    } catch(e) { res.status(500).json({ error: e.message }); }
});

// Customer login
app.post('/api/auth/customer/login', async (req, res) => {
    try {
        const { phone, password } = req.body;
        const customer = DB.findOne('customers', c => c.phone === phone);
        if (!customer) return res.status(404).json({ error: 'Phone not registered' });
        const ok = await bcrypt.compare(password, customer.password);
        if (!ok) return res.status(401).json({ error: 'Wrong password' });
        const token = jwt.sign({ id: customer.id, role: 'customer', name: customer.name, phone }, process.env.JWT_SECRET || 'thelix_secret', { expiresIn: '30d' });
        res.json({ success: true, token, user: { id: customer.id, name: customer.name, phone } });
    } catch(e) { res.status(500).json({ error: e.message }); }
});

// Vendor signup
app.post('/api/auth/vendor/signup', async (req, res) => {
    try {
        const { name, phone, password, stallName, category, location } = req.body;
        if (!name || !phone || !password || !stallName) return res.status(400).json({ error: 'All fields required' });
        const existing = DB.findOne('vendors', v => v.phone === phone);
        if (existing) return res.status(409).json({ error: 'Phone already registered' });
        const hash = await bcrypt.hash(password, 10);
        const vendorId = uuidv4();
        const stall = {
            id: vendorId,
            vendorName: name,
            name: stallName,
            category: category || 'Street Food',
            location: location || 'Bengaluru, KA',
            menu: [],
            earnings: 0,
            totalOrders: 0,
            todayEarnings: 0,
            todayOrders: 0,
            rating: '4.5',
            status: 'Offline',
            createdAt: new Date().toISOString()
        };
        const vendor = { id: vendorId, name, phone, password: hash, stallId: vendorId, createdAt: new Date().toISOString() };
        DB.upsert('vendors', vendor, v => v.id);
        DB.upsert('stalls', stall, s => s.id);
        const token = jwt.sign({ id: vendorId, role: 'vendor', name, phone }, process.env.JWT_SECRET || 'thelix_secret', { expiresIn: '30d' });
        res.json({ success: true, token, user: { id: vendorId, name, phone }, stall });
    } catch(e) { res.status(500).json({ error: e.message }); }
});

// Vendor login
app.post('/api/auth/vendor/login', async (req, res) => {
    try {
        const { phone, password } = req.body;
        const vendor = DB.findOne('vendors', v => v.phone === phone);
        if (!vendor) return res.status(404).json({ error: 'Phone not registered' });
        const ok = await bcrypt.compare(password, vendor.password);
        if (!ok) return res.status(401).json({ error: 'Wrong password' });
        const stall = DB.findOne('stalls', s => s.id === vendor.stallId);
        const token = jwt.sign({ id: vendor.id, role: 'vendor', name: vendor.name, phone }, process.env.JWT_SECRET || 'thelix_secret', { expiresIn: '30d' });
        res.json({ success: true, token, user: { id: vendor.id, name: vendor.name, phone }, stall });
    } catch(e) { res.status(500).json({ error: e.message }); }
});

// Rider signup
app.post('/api/auth/rider/signup', async (req, res) => {
    try {
        const { name, phone, password, licenseNumber, vehicleType } = req.body;
        if (!name || !phone || !password || !licenseNumber || !vehicleType)
            return res.status(400).json({ error: 'All fields required' });
        const existing = DB.findOne('riders', r => r.phone === phone);
        if (existing) return res.status(409).json({ error: 'Phone already registered' });
        const hash = await bcrypt.hash(password, 10);
        const rider = {
            id: uuidv4(), name, phone, password: hash,
            licenseNumber, vehicleType,
            totalDeliveries: 0, totalEarnings: 0,
            todayDeliveries: 0, todayEarnings: 0,
            rating: '4.8', status: 'offline',
            createdAt: new Date().toISOString()
        };
        DB.upsert('riders', rider, r => r.id);
        const token = jwt.sign({ id: rider.id, role: 'rider', name, phone }, process.env.JWT_SECRET || 'thelix_secret', { expiresIn: '30d' });
        res.json({ success: true, token, user: { id: rider.id, name, phone, vehicleType } });
    } catch(e) { res.status(500).json({ error: e.message }); }
});

// Rider login
app.post('/api/auth/rider/login', async (req, res) => {
    try {
        const { phone, password } = req.body;
        const rider = DB.findOne('riders', r => r.phone === phone);
        if (!rider) return res.status(404).json({ error: 'Phone not registered' });
        const ok = await bcrypt.compare(password, rider.password);
        if (!ok) return res.status(401).json({ error: 'Wrong password' });
        const token = jwt.sign({ id: rider.id, role: 'rider', name: rider.name, phone }, process.env.JWT_SECRET || 'thelix_secret', { expiresIn: '30d' });
        res.json({ success: true, token, user: { id: rider.id, name: rider.name, phone, vehicleType: rider.vehicleType, totalDeliveries: rider.totalDeliveries, totalEarnings: rider.totalEarnings, todayEarnings: rider.todayEarnings, todayDeliveries: rider.todayDeliveries, rating: rider.rating } });
    } catch(e) { res.status(500).json({ error: e.message }); }
});

// Update customer location
app.patch('/api/auth/customer/location', authMiddleware('customer'), (req, res) => {
    const { lat, lng, address } = req.body;
    const customers = DB.read('customers');
    const idx = customers.findIndex(c => c.id === req.user.id);
    if (idx < 0) return res.status(404).json({ error: 'Not found' });
    customers[idx].location = { lat, lng, address };
    DB.write('customers', customers);
    res.json({ success: true });
});

// ── STALL ROUTES ─────────────────────────────────────────────
app.get('/api/stalls', (req, res) => {
    const stalls = DB.read('stalls');
    res.json(stalls.map(s => ({ ...s, menu: (s.menu || []).filter(m => m.available !== false) })));
});

app.get('/api/stalls/mine', authMiddleware('vendor'), (req, res) => {
    const stall = DB.findOne('stalls', s => s.id === req.user.id);
    if (!stall) return res.status(404).json({ error: 'Stall not found' });
    res.json(stall);
});

app.patch('/api/stalls/status', authMiddleware('vendor'), (req, res) => {
    const stalls = DB.read('stalls');
    const idx = stalls.findIndex(s => s.id === req.user.id);
    if (idx < 0) return res.status(404).json({ error: 'Stall not found' });
    stalls[idx].status = req.body.status;
    DB.write('stalls', stalls);
    io.emit('stall-status-update', { stallId: req.user.id, status: req.body.status });
    res.json({ success: true, status: req.body.status });
});

app.post('/api/stalls/menu-item', authMiddleware('vendor'), (req, res) => {
    const { name, price, qty, isVeg, available } = req.body;
    if (!name || price === undefined) return res.status(400).json({ error: 'Name and price required' });
    const stalls = DB.read('stalls');
    const idx = stalls.findIndex(s => s.id === req.user.id);
    if (idx < 0) return res.status(404).json({ error: 'Stall not found' });
    const item = { id: uuidv4(), item: name, price: parseFloat(price), qty: parseInt(qty) || null, isVeg: !!isVeg, available: available !== false };
    stalls[idx].menu.push(item);
    DB.write('stalls', stalls);
    res.json({ success: true, item });
});

app.patch('/api/stalls/menu-item/:itemId', authMiddleware('vendor'), (req, res) => {
    const stalls = DB.read('stalls');
    const idx = stalls.findIndex(s => s.id === req.user.id);
    if (idx < 0) return res.status(404).json({ error: 'Stall not found' });
    const mIdx = stalls[idx].menu.findIndex(m => m.id === req.params.itemId);
    if (mIdx < 0) return res.status(404).json({ error: 'Item not found' });
    stalls[idx].menu[mIdx] = { ...stalls[idx].menu[mIdx], ...req.body };
    DB.write('stalls', stalls);
    res.json({ success: true });
});

app.delete('/api/stalls/menu-item/:itemId', authMiddleware('vendor'), (req, res) => {
    const stalls = DB.read('stalls');
    const idx = stalls.findIndex(s => s.id === req.user.id);
    if (idx < 0) return res.status(404).json({ error: 'Stall not found' });
    stalls[idx].menu = stalls[idx].menu.filter(m => m.id !== req.params.itemId);
    DB.write('stalls', stalls);
    res.json({ success: true });
});

// ── AI MENU EXTRACTION ────────────────────────────────────────
app.post('/api/extract-menu', authMiddleware('vendor'), async (req, res) => {
    const { image } = req.body;
    if (!image) return res.status(400).json({ error: 'No image' });
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
        return res.json([
            { item: 'Masala Chai', price: 15, isVeg: true },
            { item: 'Samosa', price: 25, isVeg: true },
            { item: 'Chicken Sandwich', price: 80, isVeg: false }
        ]);
    }
    try {
        const { GoogleGenerativeAI } = require('@google/generative-ai');
        const genAI = new GoogleGenerativeAI(apiKey);
        const model = genAI.getGenerativeModel({ model: 'gemini-1.5-flash' });
        const base64 = image.includes(',') ? image.split(',')[1] : image;
        const prompt = `You are a menu digitizer. Extract ALL food items from this menu image.
Return ONLY a valid JSON array. No markdown, no explanation.
Format: [{"item":"Name","price":50,"isVeg":true/false}]
If veg/nonveg not determinable from image, make your best guess based on dish name.
Price must be a number. If price unclear, estimate.`;
        const result = await model.generateContent([prompt, { inlineData: { data: base64, mimeType: 'image/jpeg' } }]);
        const text = result.response.text().replace(/```json|```/g, '').trim();
        res.json(JSON.parse(text));
    } catch(e) {
        console.error('AI Error:', e.message);
        res.status(500).json({ error: 'AI failed' });
    }
});

// ── COUPON ROUTES ─────────────────────────────────────────────
app.post('/api/coupons/validate', authMiddleware('customer'), (req, res) => {
    const { code, orderTotal } = req.body;
    const coupon = DB.findOne('coupons', c => c.code === code.toUpperCase());
    if (!coupon) return res.status(404).json({ error: 'Invalid coupon code' });
    if (orderTotal < coupon.minOrder) return res.status(400).json({ error: `Min order ₹${coupon.minOrder} required` });
    res.json({ success: true, coupon });
});

// ── PAYMENT ROUTES (Razorpay) ─────────────────────────────────
app.post('/api/payment/create-order', authMiddleware('customer'), async (req, res) => {
    try {
        const { amount, orderId } = req.body; // amount in paise (₹1 = 100 paise)
        if (!process.env.RAZORPAY_KEY_ID || process.env.RAZORPAY_KEY_ID === 'rzp_test_your_key_id') {
            // Demo mode: return mock order
            return res.json({
                demo: true,
                id: 'order_demo_' + Date.now(),
                amount: amount,
                currency: 'INR',
                receipt: orderId,
                key: 'demo_mode'
            });
        }
        const razorpay = new Razorpay({ key_id: process.env.RAZORPAY_KEY_ID, key_secret: process.env.RAZORPAY_KEY_SECRET });
        const order = await razorpay.orders.create({ amount, currency: 'INR', receipt: orderId.toString() });
        res.json({ ...order, key: process.env.RAZORPAY_KEY_ID });
    } catch(e) {
        console.error('Razorpay error:', e.message);
        res.status(500).json({ error: 'Payment init failed' });
    }
});

app.post('/api/payment/verify', authMiddleware('customer'), (req, res) => {
    const { razorpay_order_id, razorpay_payment_id, razorpay_signature, orderId } = req.body;
    const secret = process.env.RAZORPAY_KEY_SECRET || 'demo';
    if (razorpay_order_id === 'order_demo_' + orderId || razorpay_order_id?.startsWith('order_demo')) {
        // Demo mode – auto-verify
        return res.json({ success: true, verified: true });
    }
    const body = razorpay_order_id + '|' + razorpay_payment_id;
    const expected = crypto.createHmac('sha256', secret).update(body).digest('hex');
    if (expected === razorpay_signature) {
        res.json({ success: true, verified: true });
    } else {
        res.status(400).json({ success: false, error: 'Payment verification failed' });
    }
});

// ── ORDER ROUTES ──────────────────────────────────────────────
app.post('/api/orders', authMiddleware('customer'), (req, res) => {
    try {
        const { items, stallId, paymentMethod, paymentId, total, deliveryFee, platformFee, customerLocation, couponCode, discount } = req.body;
        const stall = DB.findOne('stalls', s => s.id === stallId);
        if (!stall) return res.status(404).json({ error: 'Stall not found' });
        const customer = DB.findOne('customers', c => c.id === req.user.id);
        const order = {
            id: uuidv4(),
            orderId: Math.floor(10000 + Math.random() * 90000),
            customerId: req.user.id,
            customerName: req.user.name,
            customerPhone: req.user.phone,
            customerLocation: customerLocation || customer?.location || null,
            stallId,
            stallName: stall.name,
            vendorLocation: stall.location,
            items,
            subtotal: items.reduce((a, i) => a + i.price * i.qty, 0),
            deliveryFee: deliveryFee || 0,
            platformFee: platformFee || 5,
            discount: discount || 0,
            total,
            paymentMethod,
            paymentId: paymentId || null,
            couponCode: couponCode || null,
            status: 'placed',
            timeline: [{ status: 'placed', time: new Date().toISOString() }],
            createdAt: new Date().toISOString()
        };
        const orders = DB.read('orders');
        orders.push(order);
        DB.write('orders', orders);
        // Notify vendor and riders
        io.emit(`vendor-${stallId}-new-order`, order);
        io.emit('rider-new-order-available', {
            orderId: order.id, orderNum: order.orderId,
            stallName: stall.name, vendorLocation: stall.location,
            customerLocation: order.customerLocation,
            total: order.total,
            riderEarning: Math.floor(order.subtotal * 0.1) + 20,
            paymentMethod: order.paymentMethod,
            codAmount: order.paymentMethod === 'cod' ? order.total : 0
        });
        res.json({ success: true, order });
    } catch(e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/orders/vendor', authMiddleware('vendor'), (req, res) => {
    const orders = DB.findAll('orders', o => o.stallId === req.user.id);
    res.json(orders.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)));
});

app.get('/api/orders/customer', authMiddleware('customer'), (req, res) => {
    const orders = DB.findAll('orders', o => o.customerId === req.user.id);
    res.json(orders.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)));
});

app.get('/api/orders/rider/available', authMiddleware('rider'), (req, res) => {
    const orders = DB.findAll('orders', o => o.status === 'ready');
    res.json(orders);
});

app.patch('/api/orders/:id/status', (req, res) => {
    const token = req.headers.authorization?.split(' ')[1];
    let user;
    try { user = jwt.verify(token, process.env.JWT_SECRET || 'thelix_secret'); } catch(e) { return res.status(401).json({ error: 'Unauthorized' }); }

    const orders = DB.read('orders');
    const idx = orders.findIndex(o => o.id === req.params.id);
    if (idx < 0) return res.status(404).json({ error: 'Order not found' });

    const { status, riderId, riderName, riderPhone, riderVehicle } = req.body;
    orders[idx].status = status;
    orders[idx].timeline.push({ status, time: new Date().toISOString() });
    if (riderId) {
        orders[idx].riderId = riderId;
        orders[idx].riderName = riderName;
        orders[idx].riderPhone = riderPhone;
        orders[idx].riderVehicle = riderVehicle;
    }
    DB.write('orders', orders);

    const order = orders[idx];
    // Emit specific events based on new status
    if (status === 'accepted') io.emit(`customer-${order.customerId}-update`, { orderId: order.id, status, message: 'Vendor accepted your order' });
    if (status === 'rejected') io.emit(`customer-${order.customerId}-update`, { orderId: order.id, status, message: 'Vendor rejected your order' });
    if (status === 'ready') {
        io.emit(`customer-${order.customerId}-update`, { orderId: order.id, status, message: 'Order is ready for pickup!' });
        io.emit('rider-new-order-available', {
            orderId: order.id, orderNum: order.orderId,
            stallName: order.stallName, vendorLocation: order.vendorLocation,
            customerLocation: order.customerLocation,
            total: order.total, riderEarning: Math.floor(order.subtotal * 0.1) + 20,
            paymentMethod: order.paymentMethod, codAmount: order.paymentMethod === 'cod' ? order.total : 0
        });
    }
    if (status === 'picked-up') io.emit(`customer-${order.customerId}-update`, { orderId: order.id, status, message: 'Rider picked up your order!' });
    if (status === 'delivered') {
        io.emit(`customer-${order.customerId}-update`, { orderId: order.id, status, message: '🎉 Order delivered!' });
        
        // FIX: Clean the currency string (removes ₹) before adding to stats to avoid NaN
        const numericTotal = typeof order.total === 'string' 
            ? parseFloat(order.total.replace(/[^\d.]/g, '')) 
            : order.total;

        // Update rider stats
        if (order.riderId) {
            const riders = DB.read('riders');
            const rIdx = riders.findIndex(r => r.id === order.riderId);
            if (rIdx >= 0) {
                const earning = Math.floor(order.subtotal * 0.1) + 20;
                riders[rIdx].totalDeliveries = (riders[rIdx].totalDeliveries || 0) + 1;
                riders[rIdx].totalEarnings = (riders[rIdx].totalEarnings || 0) + earning;
                riders[rIdx].todayDeliveries = (riders[rIdx].todayDeliveries || 0) + 1;
                riders[rIdx].todayEarnings = (riders[rIdx].todayEarnings || 0) + earning;
                DB.write('riders', riders);
            }
        }
        // Update vendor stats
        const stalls = DB.read('stalls');
        const sIdx = stalls.findIndex(s => s.id === order.stallId);
        if (sIdx >= 0) {
            stalls[sIdx].totalOrders = (stalls[sIdx].totalOrders || 0) + 1;
            stalls[sIdx].earnings = (stalls[sIdx].earnings || 0) + (numericTotal || 0);
            stalls[sIdx].todayOrders = (stalls[sIdx].todayOrders || 0) + 1;
            stalls[sIdx].todayEarnings = (stalls[sIdx].todayEarnings || 0) + (numericTotal || 0);
            DB.write('stalls', stalls);
        }
    }
    res.json({ success: true, order: orders[idx] });
});

// Rider accepts delivery
app.post('/api/orders/:id/rider-accept', authMiddleware('rider'), (req, res) => {
    const orders = DB.read('orders');
    const idx = orders.findIndex(o => o.id === req.params.id);
    if (idx < 0) return res.status(404).json({ error: 'Order not found' });
    if (orders[idx].riderId) return res.status(409).json({ error: 'Already taken' });
    const rider = DB.findOne('riders', r => r.id === req.user.id);
    orders[idx].riderId = req.user.id;
    orders[idx].riderName = req.user.name;
    orders[idx].riderPhone = req.user.phone;
    orders[idx].riderVehicle = rider?.vehicleType;
    orders[idx].status = 'rider-assigned';
    orders[idx].timeline.push({ status: 'rider-assigned', time: new Date().toISOString() });
    DB.write('orders', orders);
    io.emit(`customer-${orders[idx].customerId}-update`, { orderId: orders[idx].id, status: 'rider-assigned', message: `Rider ${req.user.name} is heading to the vendor!`, riderName: req.user.name, riderPhone: req.user.phone });
    res.json({ success: true, order: orders[idx] });
});

// Location updates (rider broadcasting position)
app.post('/api/orders/:id/location', authMiddleware('rider'), (req, res) => {
    const { lat, lng } = req.body;
    const order = DB.findOne('orders', o => o.id === req.params.id);
    if (!order) return res.status(404).json({ error: 'Not found' });
    io.emit(`customer-${order.customerId}-location`, { orderId: order.id, lat, lng });
    res.json({ success: true });
});

// ── MAPS CONFIG ENDPOINT ──────────────────────────────────────
app.get('/api/config', (req, res) => {
    const rzpKey = process.env.RAZORPAY_KEY_ID || '';
    
    // This fix ensures that IF you have a key, demoMode is turned OFF
    const isConfigured = rzpKey && rzpKey.length > 5; 

    res.json({
        googleMapsKey: process.env.GOOGLE_MAPS_KEY || '',
        razorpayKeyId: rzpKey,
        razorpayKeySecret: process.env.RAZORPAY_KEY_SECRET || '',
        demoMode: !isConfigured
    });
});

// ── SOCKET.IO ─────────────────────────────────────────────────
io.on('connection', (socket) => {
    socket.on('join-room', (room) => socket.join(room));
    socket.on('rider-location-update', ({ orderId, lat, lng, customerId }) => {
        socket.to(`customer-${customerId}`).emit('rider-location', { orderId, lat, lng });
    });
    socket.on('disconnect', () => {});
});

// ── START ─────────────────────────────────────────────────────
const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
    console.log(`\n🚀 THELIX OS v3 → http://localhost:${PORT}`);
    console.log(`   Maps:     ${process.env.GOOGLE_MAPS_KEY ? '✅' : '⚠ Not configured (demo markers)'}`);
    console.log(`   Razorpay: ${process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_ID !== 'rzp_test_your_key_id' ? '✅' : '⚠ Demo mode'}`);
    console.log(`   Gemini:   ${process.env.GEMINI_API_KEY ? '✅' : '⚠ Mock mode'}\n`);
});