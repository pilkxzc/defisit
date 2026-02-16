const express = require('express');
const session = require('express-session');
const cors = require('cors');
const path = require('path');
const bcrypt = require('bcryptjs');
const axios = require('axios');
const fs = require('fs');
const initSqlJs = require('sql.js');
const speakeasy = require('speakeasy');
const QRCode = require('qrcode');
const crypto = require('crypto');
const http = require('http');
const { Server } = require('socket.io');

// Global error handlers to prevent crashes
process.on('uncaughtException', (err) => {
    console.error('Uncaught Exception:', err.message);
    console.error(err.stack);
});

process.on('unhandledRejection', (reason, promise) => {
    console.error('Unhandled Rejection at:', promise, 'reason:', reason);
});

const app = express();
const PORT = process.env.PORT || 3000;

// Admin configuration
const ADMIN_EMAIL = 'gerbera.uh@gmail.com';

let db;
const DB_PATH = path.join(__dirname, 'database.sqlite');
const SESSIONS_PATH = path.join(__dirname, 'sessions.json');
const SETTINGS_PATH = path.join(__dirname, 'settings.json');

// Site settings (including maintenance mode)
let siteSettings = {
    maintenanceMode: false,
    maintenanceMessage: 'Site is temporarily unavailable. Maintenance in progress.',
    maintenanceEnabledBy: null,
    maintenanceEnabledAt: null
};

// Load settings from file
function loadSettings() {
    try {
        if (fs.existsSync(SETTINGS_PATH)) {
            const data = fs.readFileSync(SETTINGS_PATH, 'utf8');
            siteSettings = { ...siteSettings, ...JSON.parse(data) };
        }
    } catch (err) {
        console.log('Creating new settings file');
    }
}

// Save settings to file
function saveSettings() {
    try {
        fs.writeFileSync(SETTINGS_PATH, JSON.stringify(siteSettings, null, 2));
    } catch (err) {
        console.error('Error saving settings:', err);
    }
}

// Load settings on startup
loadSettings();

// Custom File-based Session Store
class FileSessionStore extends session.Store {
    constructor() {
        super();
        this.sessions = {};
        this.load();
    }

    load() {
        try {
            if (fs.existsSync(SESSIONS_PATH)) {
                const data = fs.readFileSync(SESSIONS_PATH, 'utf8');
                this.sessions = JSON.parse(data);
                // Clean expired sessions on load
                this.cleanExpired();
            }
        } catch (err) {
            console.log('Creating new sessions file');
            this.sessions = {};
        }
    }

    save() {
        try {
            fs.writeFileSync(SESSIONS_PATH, JSON.stringify(this.sessions, null, 2));
        } catch (err) {
            console.error('Error saving sessions:', err);
        }
    }

    cleanExpired() {
        const now = Date.now();
        let changed = false;
        for (const sid in this.sessions) {
            const sess = this.sessions[sid];
            if (sess.cookie && sess.cookie.expires) {
                const expires = new Date(sess.cookie.expires).getTime();
                if (expires <= now) {
                    delete this.sessions[sid];
                    changed = true;
                }
            }
        }
        if (changed) this.save();
    }

    get(sid, callback) {
        const sess = this.sessions[sid];
        if (sess) {
            // Check if expired
            if (sess.cookie && sess.cookie.expires) {
                const expires = new Date(sess.cookie.expires).getTime();
                if (expires <= Date.now()) {
                    this.destroy(sid, () => {});
                    return callback(null, null);
                }
            }
            callback(null, sess);
        } else {
            callback(null, null);
        }
    }

    set(sid, sess, callback) {
        this.sessions[sid] = sess;
        this.save();
        callback && callback(null);
    }

    destroy(sid, callback) {
        delete this.sessions[sid];
        this.save();
        callback && callback(null);
    }

    all(callback) {
        const sessions = Object.values(this.sessions);
        callback(null, sessions);
    }

    length(callback) {
        callback(null, Object.keys(this.sessions).length);
    }

    clear(callback) {
        this.sessions = {};
        this.save();
        callback && callback(null);
    }

    touch(sid, sess, callback) {
        if (this.sessions[sid]) {
            this.sessions[sid].cookie = sess.cookie;
            this.save();
        }
        callback && callback(null);
    }
}

// Initialize database
async function initDatabase() {
    const SQL = await initSqlJs();

    // Load existing database or create new one
    if (fs.existsSync(DB_PATH)) {
        const fileBuffer = fs.readFileSync(DB_PATH);
        db = new SQL.Database(fileBuffer);
    } else {
        db = new SQL.Database();
    }

    // Create tables
    db.run(`
        CREATE TABLE IF NOT EXISTS users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            email TEXT UNIQUE NOT NULL,
            password TEXT NOT NULL,
            full_name TEXT NOT NULL,
            phone TEXT,
            balance REAL DEFAULT 0,
            demo_balance REAL DEFAULT 0,
            real_balance REAL DEFAULT 0,
            active_account TEXT DEFAULT 'demo',
            created_at TEXT DEFAULT CURRENT_TIMESTAMP,
            last_login TEXT,
            is_verified INTEGER DEFAULT 0,
            verification_level INTEGER DEFAULT 0
        )
    `);

    // Add new columns if they don't exist (for existing databases)
    try { db.run('ALTER TABLE users ADD COLUMN demo_balance REAL DEFAULT 0'); } catch(e) {}
    try { db.run('ALTER TABLE users ADD COLUMN real_balance REAL DEFAULT 0'); } catch(e) {}
    try { db.run('ALTER TABLE users ADD COLUMN active_account TEXT DEFAULT "demo"'); } catch(e) {}
    try { db.run('ALTER TABLE transactions ADD COLUMN account_type TEXT DEFAULT "demo"'); } catch(e) {}

    // Admin-related columns
    try { db.run('ALTER TABLE users ADD COLUMN role TEXT DEFAULT "user"'); } catch(e) {}
    try { db.run('ALTER TABLE users ADD COLUMN is_banned INTEGER DEFAULT 0'); } catch(e) {}
    try { db.run('ALTER TABLE users ADD COLUMN ban_reason TEXT'); } catch(e) {}

    // 2FA columns
    try { db.run('ALTER TABLE users ADD COLUMN totp_secret TEXT'); } catch(e) {}
    try { db.run('ALTER TABLE users ADD COLUMN totp_enabled INTEGER DEFAULT 0'); } catch(e) {}
    try { db.run('ALTER TABLE users ADD COLUMN backup_codes TEXT'); } catch(e) {}

    // Avatar column
    try { db.run('ALTER TABLE users ADD COLUMN avatar TEXT'); } catch(e) {}
    try { db.run('ALTER TABLE users ADD COLUMN subscription_plan TEXT DEFAULT "free"'); } catch(e) {}
    try { db.run('ALTER TABLE users ADD COLUMN subscription_expires_at TEXT'); } catch(e) {}

    // Binance integration columns for bots
    try { db.run('ALTER TABLE bots ADD COLUMN binance_api_key TEXT'); } catch(e) {}
    try { db.run('ALTER TABLE bots ADD COLUMN binance_api_secret TEXT'); } catch(e) {}
    try { db.run('ALTER TABLE bots ADD COLUMN mode TEXT DEFAULT "test"'); } catch(e) {}
    try { db.run('ALTER TABLE bots ADD COLUMN display_settings TEXT DEFAULT "{}"'); } catch(e) {}
    try { db.run('ALTER TABLE bots ADD COLUMN account_type TEXT DEFAULT "futures"'); } catch(e) {}
    try { db.run('ALTER TABLE bots ADD COLUMN selected_symbol TEXT DEFAULT "BTCUSDT"'); } catch(e) {}
    try { db.run('ALTER TABLE bots ADD COLUMN trading_settings TEXT DEFAULT "{}"'); } catch(e) {}

    // Create order history table for tracking canceled orders
    db.run(`
        CREATE TABLE IF NOT EXISTS bot_order_history (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            bot_id INTEGER NOT NULL,
            order_id TEXT,
            symbol TEXT NOT NULL,
            side TEXT NOT NULL,
            type TEXT NOT NULL,
            price REAL,
            stop_price REAL,
            quantity REAL,
            status TEXT NOT NULL,
            created_at TEXT DEFAULT CURRENT_TIMESTAMP,
            canceled_at TEXT,
            FOREIGN KEY (bot_id) REFERENCES bots(id)
        )
    `)

    // Migrate old balance to demo_balance for existing users
    try {
        db.run('UPDATE users SET demo_balance = balance WHERE demo_balance = 0 AND balance > 0');
        saveDatabase();
    } catch(e) {}

    db.run(`
        CREATE TABLE IF NOT EXISTS wallets (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL,
            name TEXT NOT NULL,
            address TEXT NOT NULL,
            currency TEXT NOT NULL,
            balance REAL DEFAULT 0,
            usd_value REAL DEFAULT 0,
            last_updated TEXT,
            FOREIGN KEY (user_id) REFERENCES users(id)
        )
    `);

    // Add wallet columns if they don't exist
    try { db.run('ALTER TABLE wallets ADD COLUMN usd_value REAL DEFAULT 0'); } catch(e) {}
    try { db.run('ALTER TABLE wallets ADD COLUMN last_updated TEXT'); } catch(e) {}

    // Portfolio snapshots for monthly performance
    db.run(`
        CREATE TABLE IF NOT EXISTS portfolio_snapshots (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL,
            month TEXT NOT NULL,
            total_value REAL DEFAULT 0,
            profit_loss REAL DEFAULT 0,
            created_at TEXT DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (user_id) REFERENCES users(id)
        )
    `);

    db.run(`
        CREATE TABLE IF NOT EXISTS transactions (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL,
            type TEXT NOT NULL,
            currency TEXT NOT NULL,
            amount REAL NOT NULL,
            usd_value REAL,
            status TEXT DEFAULT 'completed',
            account_type TEXT DEFAULT 'demo',
            created_at TEXT DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (user_id) REFERENCES users(id)
        )
    `);

    db.run(`
        CREATE TABLE IF NOT EXISTS bots (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL,
            name TEXT NOT NULL,
            type TEXT NOT NULL,
            pair TEXT NOT NULL,
            investment REAL DEFAULT 0,
            profit REAL DEFAULT 0,
            is_active INTEGER DEFAULT 0,
            created_at TEXT DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (user_id) REFERENCES users(id)
        )
    `);

    db.run(`
        CREATE TABLE IF NOT EXISTS activity_log (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL,
            action TEXT NOT NULL,
            details TEXT,
            ip_address TEXT,
            created_at TEXT DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (user_id) REFERENCES users(id)
        )
    `);

    db.run(`
        CREATE TABLE IF NOT EXISTS payment_methods (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL,
            type TEXT NOT NULL,
            card_last_four TEXT,
            expiry_date TEXT,
            created_at TEXT DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (user_id) REFERENCES users(id)
        )
    `);

    // Admin permissions table
    db.run(`
        CREATE TABLE IF NOT EXISTS permissions (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT UNIQUE NOT NULL,
            description TEXT
        )
    `);

    // User permissions table
    db.run(`
        CREATE TABLE IF NOT EXISTS user_permissions (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL,
            permission_id INTEGER NOT NULL,
            granted_by INTEGER,
            granted_at TEXT DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (user_id) REFERENCES users(id),
            FOREIGN KEY (permission_id) REFERENCES permissions(id),
            FOREIGN KEY (granted_by) REFERENCES users(id)
        )
    `);

    // Admin audit log table
    db.run(`
        CREATE TABLE IF NOT EXISTS admin_audit_log (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            admin_id INTEGER NOT NULL,
            action TEXT NOT NULL,
            target_type TEXT,
            target_id INTEGER,
            details TEXT,
            ip_address TEXT,
            created_at TEXT DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (admin_id) REFERENCES users(id)
        )
    `);

    // News table
    db.run(`
        CREATE TABLE IF NOT EXISTS news (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            title TEXT NOT NULL,
            excerpt TEXT,
            content TEXT,
            category TEXT NOT NULL DEFAULT 'update',
            image_url TEXT,
            is_published INTEGER DEFAULT 1,
            created_by INTEGER,
            created_at TEXT DEFAULT CURRENT_TIMESTAMP,
            updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (created_by) REFERENCES users(id)
        )
    `);

    // Notifications table
    db.run(`
        CREATE TABLE IF NOT EXISTS notifications (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL,
            type TEXT NOT NULL,
            title TEXT NOT NULL,
            message TEXT NOT NULL,
            icon TEXT,
            is_read INTEGER DEFAULT 0,
            created_at TEXT DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (user_id) REFERENCES users(id)
        )
    `);

    // Create passkeys table for WebAuthn
    db.run(`
        CREATE TABLE IF NOT EXISTS passkeys (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL,
            name TEXT NOT NULL,
            credential_id TEXT UNIQUE NOT NULL,
            public_key TEXT NOT NULL,
            counter INTEGER DEFAULT 0,
            device_type TEXT,
            last_used_at TEXT,
            created_at TEXT DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (user_id) REFERENCES users(id)
        )
    `);

    // Insert default permissions
    const defaultPermissions = [
        ['users.view', 'View users list'],
        ['users.edit', 'Edit user details'],
        ['users.ban', 'Ban/unban users'],
        ['users.roles', 'Change user roles'],
        ['transactions.view', 'View all transactions'],
        ['bots.manage', 'Manage trading bots'],
        ['news.manage', 'Manage news and announcements'],
        ['activity.view', 'View activity logs'],
        ['settings.manage', 'Manage system settings'],
        ['admin.access', 'Access admin panel']
    ];

    defaultPermissions.forEach(([name, description]) => {
        try {
            db.run('INSERT OR IGNORE INTO permissions (name, description) VALUES (?, ?)', [name, description]);
        } catch(e) {}
    });

    // Set admin role for ADMIN_EMAIL if exists
    try {
        db.run("UPDATE users SET role = 'admin' WHERE email = ?", [ADMIN_EMAIL]);
    } catch(e) {}

    saveDatabase();
    console.log('Database initialized');
}

// Save database to file
function saveDatabase() {
    try {
        const data = db.export();
        const buffer = Buffer.from(data);
        fs.writeFileSync(DB_PATH, buffer);
        console.log(`Database saved (${buffer.length} bytes)`);
    } catch (error) {
        console.error('Error saving database:', error);
    }
}

// Get current time in ISO 8601 format (UTC for consistent storage)
function getLocalTime() {
    return new Date().toISOString();
}

// Get time X hours ago in ISO format
function getLocalTimeAgo(hours) {
    return new Date(Date.now() - hours * 60 * 60 * 1000).toISOString();
}

// Get time X days ago in ISO format
function getLocalTimeDaysAgo(days) {
    return new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
}

// Format time for display in Kyiv timezone
function formatTimeForDisplay(isoString) {
    return new Date(isoString).toLocaleString('uk-UA', {
        timeZone: 'Europe/Kyiv',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit'
    });
}

// Helper functions for database queries
function dbGet(sql, params = []) {
    try {
        const stmt = db.prepare(sql);
        stmt.bind(params);
        if (stmt.step()) {
            const row = stmt.getAsObject();
            stmt.free();
            return row;
        }
        stmt.free();
        return null;
    } catch (error) {
        console.error('dbGet error:', error.message, 'SQL:', sql);
        return null;
    }
}

function dbAll(sql, params = []) {
    try {
        const stmt = db.prepare(sql);
        stmt.bind(params);
        const results = [];
        while (stmt.step()) {
            results.push(stmt.getAsObject());
        }
        stmt.free();
        return results;
    } catch (error) {
        console.error('dbAll error:', error.message, 'SQL:', sql);
        return [];
    }
}

function dbRun(sql, params = []) {
    try {
        db.run(sql, params);
        saveDatabase();
        return { lastInsertRowid: db.exec("SELECT last_insert_rowid()")[0]?.values[0]?.[0] };
    } catch (error) {
        console.error('dbRun error:', error.message, 'SQL:', sql);
        return { lastInsertRowid: null };
    }
}

// Trust proxy for correct IP detection
app.set('trust proxy', true);

// Get real client IP address
function getClientIP(req) {
    // Check various headers that proxies use
    const headers = [
        'x-forwarded-for',
        'x-real-ip',
        'cf-connecting-ip',        // Cloudflare
        'x-client-ip',
        'x-cluster-client-ip',
        'forwarded-for',
        'forwarded'
    ];

    for (const header of headers) {
        const value = req.headers[header];
        if (value) {
            // x-forwarded-for can contain multiple IPs, take the first one
            const ip = value.split(',')[0].trim();
            // Clean up IPv6 prefix if present
            const cleanIp = ip.replace(/^::ffff:/, '');
            if (cleanIp && cleanIp !== '127.0.0.1' && cleanIp !== '::1') {
                return cleanIp;
            }
        }
    }

    // Fallback to req.ip or socket
    let ip = req.ip || req.connection?.remoteAddress || req.socket?.remoteAddress || 'unknown';

    // Clean up IPv6 localhost prefix
    ip = ip.replace(/^::ffff:/, '');

    // If still localhost, return it as is
    if (ip === '127.0.0.1' || ip === '::1') {
        return 'localhost';
    }

    return ip;
}

// Middleware
app.use(cors());
app.use(express.json({ limit: '5mb' }));  // Increased limit for avatar uploads
app.use(express.urlencoded({ extended: true, limit: '5mb' }));

// Maintenance mode middleware
app.use((req, res, next) => {
    // Skip maintenance check for API auth check and admin routes
    if (req.path === '/api/auth/me' ||
        req.path === '/api/admin/maintenance' ||
        req.path.startsWith('/api/admin/')) {
        return next();
    }

    // Skip for static files
    if (req.path.match(/\.(js|css|png|jpg|jpeg|gif|svg|ico|woff|woff2|ttf)$/)) {
        return next();
    }

    if (siteSettings.maintenanceMode) {
        // Check if user is admin/moderator
        if (req.session?.userId) {
            const user = dbGet('SELECT role FROM users WHERE id = ?', [req.session.userId]);
            if (user && (user.role === 'admin' || user.role === 'moderator')) {
                return next(); // Allow admin/moderator access
            }
        }

        // If API request, return JSON error
        if (req.path.startsWith('/api/')) {
            return res.status(503).json({
                error: 'maintenance',
                message: siteSettings.maintenanceMessage
            });
        }

        // For page requests, show maintenance page
        return res.status(503).send(`
            <!DOCTYPE html>
            <html lang="en">
            <head>
                <meta charset="UTF-8">
                <meta name="viewport" content="width=device-width, initial-scale=1.0">
                <title>Yamato - Maintenance</title>
                <style>
                    * { box-sizing: border-box; margin: 0; padding: 0; }
                    body {
                        font-family: 'Plus Jakarta Sans', -apple-system, sans-serif;
                        background: #080808;
                        color: #fff;
                        min-height: 100vh;
                        display: flex;
                        align-items: center;
                        justify-content: center;
                        text-align: center;
                        padding: 20px;
                    }
                    .container {
                        max-width: 500px;
                    }
                    .icon {
                        width: 80px;
                        height: 80px;
                        background: rgba(255, 59, 48, 0.1);
                        border-radius: 50%;
                        display: flex;
                        align-items: center;
                        justify-content: center;
                        margin: 0 auto 24px;
                    }
                    .icon svg {
                        width: 40px;
                        height: 40px;
                        stroke: #FF3B30;
                    }
                    h1 {
                        font-size: 28px;
                        margin-bottom: 16px;
                    }
                    p {
                        color: #A1A1A1;
                        font-size: 16px;
                        line-height: 1.6;
                    }
                    .refresh {
                        margin-top: 32px;
                        padding: 12px 32px;
                        background: #FF3B30;
                        color: white;
                        border: none;
                        border-radius: 50px;
                        font-size: 14px;
                        font-weight: 600;
                        cursor: pointer;
                        text-decoration: none;
                        display: inline-block;
                    }
                    .refresh:hover { opacity: 0.9; }
                </style>
            </head>
            <body>
                <div class="container">
                    <div class="icon">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                            <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/>
                        </svg>
                    </div>
                    <h1>Maintenance</h1>
                    <p>${siteSettings.maintenanceMessage}</p>
                    <a href="/" class="refresh" onclick="location.reload(); return false;">Refresh Page</a>
                </div>
            </body>
            </html>
        `);
    }

    next();
});
app.use(express.static(path.join(__dirname, '..')));

// Session configuration
const sessionMiddleware = session({
    store: new FileSessionStore(),
    secret: 'yamato-secret-key-2024',
    resave: false,
    saveUninitialized: false,
    cookie: {
        secure: false,
        maxAge: 7 * 24 * 60 * 60 * 1000 // 7 days
    }
});

app.use(sessionMiddleware);

// Socket.io setup
const server = http.createServer(app);
const io = new Server(server, {
    cors: {
        origin: "*",
        methods: ["GET", "POST"],
        credentials: true
    }
});

// Share session with Socket.io
io.use((socket, next) => {
    sessionMiddleware(socket.request, {}, next);
});

// Track connected users by their user ID
const connectedUsers = new Map(); // userId -> Set of socket IDs

io.on('connection', (socket) => {
    const session = socket.request.session;
    const userId = session?.userId;

    if (userId) {
        // Add socket to user's connections
        if (!connectedUsers.has(userId)) {
            connectedUsers.set(userId, new Set());
        }
        connectedUsers.get(userId).add(socket.id);

        // Join user's personal room
        socket.join(`user_${userId}`);

        console.log(`User ${userId} connected via Socket.io (${socket.id})`);

        socket.on('disconnect', () => {
            const userSockets = connectedUsers.get(userId);
            if (userSockets) {
                userSockets.delete(socket.id);
                if (userSockets.size === 0) {
                    connectedUsers.delete(userId);
                }
            }
            console.log(`User ${userId} disconnected (${socket.id})`);
        });
    }
});

// Function to create and send notification
function createNotification(userId, type, title, message, icon = null) {
    const result = dbRun(
        'INSERT INTO notifications (user_id, type, title, message, icon, created_at) VALUES (?, ?, ?, ?, ?, ?)',
        [userId, type, title, message, icon, getLocalTime()]
    );

    const notificationId = result.lastInsertRowid;

    const notification = {
        id: notificationId,
        type,
        title,
        message,
        icon,
        is_read: 0,
        created_at: getLocalTime()
    };

    // Send real-time notification via Socket.io
    io.to(`user_${userId}`).emit('notification', notification);

    return notification;
}

// Auth middleware
const requireAuth = (req, res, next) => {
    if (!req.session.userId) {
        return res.status(401).json({ error: 'Unauthorized' });
    }

    // Check if user is banned
    const user = dbGet('SELECT is_banned, ban_reason FROM users WHERE id = ?', [req.session.userId]);
    if (user && user.is_banned) {
        req.session.destroy();
        return res.status(403).json({
            error: 'Account banned',
            reason: user.ban_reason || 'Your account has been banned',
            banned: true
        });
    }

    next();
};

// Role-based middleware
const requireRole = (...roles) => {
    return (req, res, next) => {
        const user = dbGet('SELECT role FROM users WHERE id = ?', [req.session.userId]);
        if (!user || !roles.includes(user.role)) {
            return res.status(403).json({ error: 'Access denied. Insufficient permissions.' });
        }
        next();
    };
};

// Permission-based middleware
const requirePermission = (permissionName) => {
    return (req, res, next) => {
        const user = dbGet('SELECT role FROM users WHERE id = ?', [req.session.userId]);

        // Admin has all permissions
        if (user && user.role === 'admin') {
            return next();
        }

        // Check specific permission
        const hasPermission = dbGet(`
            SELECT up.id FROM user_permissions up
            JOIN permissions p ON up.permission_id = p.id
            WHERE up.user_id = ? AND p.name = ?
        `, [req.session.userId, permissionName]);

        if (!hasPermission) {
            return res.status(403).json({ error: 'Access denied. Missing permission: ' + permissionName });
        }
        next();
    };
};

// Log admin action helper
function logAdminAction(adminId, action, targetType, targetId, details, ipAddress) {
    dbRun(
        'INSERT INTO admin_audit_log (admin_id, action, target_type, target_id, details, ip_address) VALUES (?, ?, ?, ?, ?, ?)',
        [adminId, action, targetType, targetId, details, ipAddress]
    );
}

// Binance API endpoints
const BINANCE_API = 'https://api.binance.com/api/v3';

// Cache for market data
let marketCache = {
    data: null,
    timestamp: 0
};

// Cache for wallet balances (5 minute TTL)
const walletBalanceCache = new Map();
const WALLET_CACHE_TTL = 5 * 60 * 1000; // 5 minutes

// Blockchain API functions
async function getEthBalance(address) {
    const cacheKey = `eth_${address}`;
    const cached = walletBalanceCache.get(cacheKey);

    if (cached && (Date.now() - cached.timestamp) < WALLET_CACHE_TTL) {
        return cached.balance;
    }

    try {
        // Using public Ethereum RPC (no API key needed)
        const response = await axios.post('https://cloudflare-eth.com', {
            jsonrpc: '2.0',
            method: 'eth_getBalance',
            params: [address, 'latest'],
            id: 1
        }, { timeout: 10000 });

        if (response.data && response.data.result) {
            // Convert from Wei to ETH
            const balanceWei = parseInt(response.data.result, 16);
            const balanceEth = balanceWei / 1e18;

            walletBalanceCache.set(cacheKey, {
                balance: balanceEth,
                timestamp: Date.now()
            });

            return balanceEth;
        }
        return 0;
    } catch (error) {
        console.error('ETH balance error:', error.message);
        return cached ? cached.balance : 0;
    }
}

async function getBtcBalance(address) {
    const cacheKey = `btc_${address}`;
    const cached = walletBalanceCache.get(cacheKey);

    if (cached && (Date.now() - cached.timestamp) < WALLET_CACHE_TTL) {
        return cached.balance;
    }

    try {
        // Using Blockchain.info API
        const response = await axios.get(`https://blockchain.info/q/addressbalance/${address}`, {
            timeout: 10000
        });

        // Convert from Satoshi to BTC
        const balanceSatoshi = parseInt(response.data);
        const balanceBtc = balanceSatoshi / 1e8;

        walletBalanceCache.set(cacheKey, {
            balance: balanceBtc,
            timestamp: Date.now()
        });

        return balanceBtc;
    } catch (error) {
        console.error('BTC balance error:', error.message);
        return cached ? cached.balance : 0;
    }
}

async function getSolBalance(address) {
    const cacheKey = `sol_${address}`;
    const cached = walletBalanceCache.get(cacheKey);

    if (cached && (Date.now() - cached.timestamp) < WALLET_CACHE_TTL) {
        return cached.balance;
    }

    try {
        // Using public Solana RPC
        const response = await axios.post('https://api.mainnet-beta.solana.com', {
            jsonrpc: '2.0',
            id: 1,
            method: 'getBalance',
            params: [address]
        }, { timeout: 10000 });

        if (response.data && response.data.result) {
            // Convert from Lamports to SOL
            const balanceLamports = response.data.result.value;
            const balanceSol = balanceLamports / 1e9;

            walletBalanceCache.set(cacheKey, {
                balance: balanceSol,
                timestamp: Date.now()
            });

            return balanceSol;
        }
        return 0;
    } catch (error) {
        console.error('SOL balance error:', error.message);
        return cached ? cached.balance : 0;
    }
}

// Get blockchain balance based on currency
async function getBlockchainBalance(address, currency) {
    const curr = currency.toUpperCase();
    switch (curr) {
        case 'ETH':
            return await getEthBalance(address);
        case 'BTC':
            return await getBtcBalance(address);
        case 'SOL':
            return await getSolBalance(address);
        default:
            return 0;
    }
}

// Validate wallet address format
function validateWalletAddress(address, currency) {
    const curr = currency.toUpperCase();
    switch (curr) {
        case 'ETH':
            // Ethereum address: 0x followed by 40 hex characters
            return /^0x[a-fA-F0-9]{40}$/.test(address);
        case 'BTC':
            // Bitcoin address: starts with 1, 3, or bc1
            return /^(1|3)[a-km-zA-HJ-NP-Z1-9]{25,34}$/.test(address) ||
                   /^bc1[a-zA-HJ-NP-Z0-9]{39,59}$/.test(address);
        case 'SOL':
            // Solana address: base58, 32-44 characters
            return /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(address);
        default:
            return true; // Allow other currencies without validation
    }
}

// Get market prices from Binance
async function getMarketPrices() {
    const now = Date.now();
    if (marketCache.data && (now - marketCache.timestamp) < 10000) {
        return marketCache.data;
    }

    try {
        const symbols = ['BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'ADAUSDT', 'DOGEUSDT', 'DOTUSDT'];
        const [tickerResponse, change24hResponse] = await Promise.all([
            axios.get(`${BINANCE_API}/ticker/price`, {
                params: { symbols: JSON.stringify(symbols) }
            }),
            axios.get(`${BINANCE_API}/ticker/24hr`, {
                params: { symbols: JSON.stringify(symbols) }
            })
        ]);

        const prices = {};
        tickerResponse.data.forEach(item => {
            const symbol = item.symbol.replace('USDT', '');
            prices[symbol] = {
                price: parseFloat(item.price),
                symbol: symbol
            };
        });

        change24hResponse.data.forEach(item => {
            const symbol = item.symbol.replace('USDT', '');
            if (prices[symbol]) {
                prices[symbol].change24h = parseFloat(item.priceChangePercent);
                prices[symbol].high24h = parseFloat(item.highPrice);
                prices[symbol].low24h = parseFloat(item.lowPrice);
                prices[symbol].volume24h = parseFloat(item.volume);
            }
        });

        marketCache = { data: prices, timestamp: now };
        return prices;
    } catch (error) {
        console.error('Binance API error:', error.message);
        return marketCache.data || {};
    }
}

// Get order book from Binance
async function getOrderBook(symbol = 'BTCUSDT', limit = 10) {
    try {
        const response = await axios.get(`${BINANCE_API}/depth`, {
            params: { symbol, limit }
        });
        return response.data;
    } catch (error) {
        console.error('Order book error:', error.message);
        return { bids: [], asks: [] };
    }
}

// ==================== AUTH ROUTES ====================

// Register
app.post('/api/auth/register', async (req, res) => {
    try {
        const { email, password, fullName, phone } = req.body;

        if (!email || !password || !fullName) {
            return res.status(400).json({ error: 'Email, password and full name are required' });
        }

        const existingUser = dbGet('SELECT id FROM users WHERE email = ?', [email]);
        if (existingUser) {
            return res.status(400).json({ error: 'Email already registered' });
        }

        const hashedPassword = await bcrypt.hash(password, 10);

        // Check if this is the admin email
        const role = email === ADMIN_EMAIL ? 'admin' : 'user';

        const result = dbRun(
            'INSERT INTO users (email, password, full_name, phone, balance, role) VALUES (?, ?, ?, ?, ?, ?)',
            [email, hashedPassword, fullName, phone || null, 0, role]
        );

        const userId = result.lastInsertRowid;

        // Log activity
        dbRun(
            'INSERT INTO activity_log (user_id, action, details, ip_address) VALUES (?, ?, ?, ?)',
            [userId, 'Account Created', 'New account registration', getClientIP(req)]
        );

        // Create welcome notification
        createNotification(
            userId,
            'system',
            'Welcome to Yamato!',
            'Thank you for registering. Wishing you successful trading!'
        );

        req.session.userId = userId;

        // Save session explicitly before responding
        req.session.save((err) => {
            if (err) {
                console.error('Session save error:', err);
                return res.status(500).json({ error: 'Session error' });
            }
            res.json({
                success: true,
                message: 'Registration successful',
                user: {
                    id: userId,
                    email,
                    fullName,
                    balance: 0
                }
            });
        });
    } catch (error) {
        console.error('Registration error:', error);
        res.status(500).json({ error: 'Registration failed' });
    }
});

// Login
app.post('/api/auth/login', async (req, res) => {
    try {
        const { email, password, totpToken } = req.body;

        if (!email || !password) {
            return res.status(400).json({ error: 'Email and password are required' });
        }

        const user = dbGet('SELECT * FROM users WHERE email = ?', [email]);
        if (!user) {
            return res.status(401).json({ error: 'Invalid credentials' });
        }

        // Check if user is banned
        if (user.is_banned) {
            return res.status(403).json({
                error: 'Account banned',
                reason: user.ban_reason || 'Your account has been banned',
                banned: true
            });
        }

        const isValid = await bcrypt.compare(password, user.password);
        if (!isValid) {
            return res.status(401).json({ error: 'Invalid credentials' });
        }

        // Check if 2FA is enabled
        if (user.totp_enabled) {
            if (!totpToken) {
                // 2FA required but not provided
                return res.json({
                    requires2FA: true,
                    message: 'Please enter your 2FA code'
                });
            }

            // Verify TOTP token
            let verified = speakeasy.totp.verify({
                secret: user.totp_secret,
                encoding: 'base32',
                token: totpToken,
                window: 2
            });

            // Check backup codes if TOTP didn't match
            if (!verified) {
                const backupCodes = JSON.parse(user.backup_codes || '[]');
                const codeIndex = backupCodes.indexOf(totpToken.toUpperCase());
                if (codeIndex !== -1) {
                    verified = true;
                    // Remove used backup code
                    backupCodes.splice(codeIndex, 1);
                    dbRun('UPDATE users SET backup_codes = ? WHERE id = ?',
                        [JSON.stringify(backupCodes), user.id]);
                }
            }

            if (!verified) {
                return res.status(401).json({ error: 'Invalid 2FA code' });
            }
        }

        // Update last login
        dbRun('UPDATE users SET last_login = ? WHERE id = ?', [getLocalTime(), user.id]);

        // Log activity
        const clientIP = getClientIP(req);
        dbRun(
            'INSERT INTO activity_log (user_id, action, details, ip_address) VALUES (?, ?, ?, ?)',
            [user.id, 'Successful Login', 'User logged in' + (user.totp_enabled ? ' (2FA verified)' : ''), clientIP]
        );

        // Create login notification
        createNotification(
            user.id,
            'login',
            'New account login',
            `Login from IP: ${clientIP}`
        );

        req.session.userId = user.id;

        // Save session explicitly before responding
        req.session.save((err) => {
            if (err) {
                console.error('Session save error:', err);
                return res.status(500).json({ error: 'Session error' });
            }
            res.json({
                success: true,
                user: {
                    id: user.id,
                    email: user.email,
                    fullName: user.full_name,
                    balance: user.active_account === 'demo' ? (user.demo_balance || 0) : (user.real_balance || 0),
                    demoBalance: user.demo_balance || 0,
                    realBalance: user.real_balance || 0,
                    activeAccount: user.active_account || 'demo',
                    isVerified: user.is_verified,
                    verificationLevel: user.verification_level
                }
            });
        });
    } catch (error) {
        console.error('Login error:', error);
        res.status(500).json({ error: 'Login failed' });
    }
});

// Logout
app.post('/api/auth/logout', (req, res) => {
    req.session.destroy();
    res.json({ success: true });
});

// ==================== 2FA ROUTES ====================

// Generate backup codes helper
function generateBackupCodes(count = 5) {
    const codes = [];
    for (let i = 0; i < count; i++) {
        codes.push(crypto.randomBytes(4).toString('hex').toUpperCase());
    }
    return codes;
}

// Get 2FA status
app.get('/api/2fa/status', requireAuth, (req, res) => {
    const user = dbGet('SELECT totp_enabled FROM users WHERE id = ?', [req.session.userId]);
    res.json({
        enabled: !!user?.totp_enabled
    });
});

// Setup 2FA - Generate secret and QR code
app.post('/api/2fa/setup', requireAuth, async (req, res) => {
    try {
        const user = dbGet('SELECT email, totp_enabled FROM users WHERE id = ?', [req.session.userId]);

        if (user.totp_enabled) {
            return res.status(400).json({ error: '2FA is already enabled' });
        }

        // Generate secret
        const secret = speakeasy.generateSecret({
            name: `Yamato:${user.email}`,
            issuer: 'Yamato Trading'
        });

        // Generate backup codes
        const backupCodes = generateBackupCodes(5);

        // Store secret temporarily (not enabled yet)
        dbRun('UPDATE users SET totp_secret = ?, backup_codes = ? WHERE id = ?',
            [secret.base32, JSON.stringify(backupCodes), req.session.userId]);

        // Generate QR code
        const qrCodeUrl = await QRCode.toDataURL(secret.otpauth_url);

        res.json({
            success: true,
            secret: secret.base32,
            qrCode: qrCodeUrl,
            backupCodes: backupCodes
        });
    } catch (error) {
        console.error('2FA setup error:', error);
        res.status(500).json({ error: 'Failed to setup 2FA' });
    }
});

// Verify and enable 2FA
app.post('/api/2fa/verify', requireAuth, (req, res) => {
    try {
        const { token } = req.body;

        if (!token) {
            return res.status(400).json({ error: 'Token is required' });
        }

        const user = dbGet('SELECT totp_secret, totp_enabled, backup_codes FROM users WHERE id = ?', [req.session.userId]);

        if (!user.totp_secret) {
            return res.status(400).json({ error: 'Please setup 2FA first' });
        }

        if (user.totp_enabled) {
            return res.status(400).json({ error: '2FA is already enabled' });
        }

        // Verify the token
        const verified = speakeasy.totp.verify({
            secret: user.totp_secret,
            encoding: 'base32',
            token: token,
            window: 2
        });

        if (!verified) {
            return res.status(400).json({ error: 'Invalid verification code' });
        }

        // Enable 2FA
        dbRun('UPDATE users SET totp_enabled = 1 WHERE id = ?', [req.session.userId]);

        // Log activity
        dbRun(
            'INSERT INTO activity_log (user_id, action, details, ip_address) VALUES (?, ?, ?, ?)',
            [req.session.userId, '2FA Enabled', 'Two-factor authentication enabled', getClientIP(req)]
        );

        // Create notification
        createNotification(
            req.session.userId,
            'security',
            'Two-Factor Authentication Enabled',
            'Your account is now protected with 2FA'
        );

        res.json({
            success: true,
            message: '2FA has been enabled successfully',
            backupCodes: JSON.parse(user.backup_codes || '[]')
        });
    } catch (error) {
        console.error('2FA verify error:', error);
        res.status(500).json({ error: 'Failed to verify 2FA' });
    }
});

// Disable 2FA
app.post('/api/2fa/disable', requireAuth, (req, res) => {
    try {
        const { token } = req.body;

        if (!token) {
            return res.status(400).json({ error: 'Token is required' });
        }

        const user = dbGet('SELECT totp_secret, totp_enabled, backup_codes FROM users WHERE id = ?', [req.session.userId]);

        if (!user.totp_enabled) {
            return res.status(400).json({ error: '2FA is not enabled' });
        }

        // Verify the token (allow backup codes too)
        let verified = speakeasy.totp.verify({
            secret: user.totp_secret,
            encoding: 'base32',
            token: token,
            window: 2
        });

        // Check backup codes if TOTP didn't match
        if (!verified) {
            const backupCodes = JSON.parse(user.backup_codes || '[]');
            const codeIndex = backupCodes.indexOf(token.toUpperCase());
            if (codeIndex !== -1) {
                verified = true;
            }
        }

        if (!verified) {
            return res.status(400).json({ error: 'Invalid verification code' });
        }

        // Disable 2FA
        dbRun('UPDATE users SET totp_enabled = 0, totp_secret = NULL, backup_codes = NULL WHERE id = ?', [req.session.userId]);

        // Log activity
        dbRun(
            'INSERT INTO activity_log (user_id, action, details, ip_address) VALUES (?, ?, ?, ?)',
            [req.session.userId, '2FA Disabled', 'Two-factor authentication disabled', getClientIP(req)]
        );

        // Create notification (use warning type for disable)
        createNotification(
            req.session.userId,
            'warning',
            'Two-Factor Authentication Disabled',
            'Warning! 2FA has been disabled for your account'
        );

        res.json({
            success: true,
            message: '2FA has been disabled successfully'
        });
    } catch (error) {
        console.error('2FA disable error:', error);
        res.status(500).json({ error: 'Failed to disable 2FA' });
    }
});

// ==================== PASSKEYS API ====================

// Get all passkeys for current user
app.get('/api/passkeys', requireAuth, (req, res) => {
    try {
        const passkeys = dbAll(
            'SELECT id, name, device_type, last_used_at, created_at FROM passkeys WHERE user_id = ? ORDER BY created_at DESC',
            [req.session.userId]
        );

        res.json(passkeys.map(p => ({
            id: p.id,
            name: p.name,
            deviceType: p.device_type,
            lastUsedAt: p.last_used_at,
            createdAt: p.created_at
        })));
    } catch (error) {
        console.error('Get passkeys error:', error);
        res.status(500).json({ error: 'Failed to get passkeys' });
    }
});

// Get passkey registration options
app.post('/api/passkeys/register-options', requireAuth, (req, res) => {
    try {
        const { name } = req.body;
        const user = dbGet('SELECT id, email, full_name FROM users WHERE id = ?', [req.session.userId]);

        if (!user) {
            return res.status(404).json({ error: 'User not found' });
        }

        // Generate challenge
        const challenge = crypto.randomBytes(32).toString('base64url');

        // Store challenge in session for verification
        req.session.passkeyChallenge = challenge;
        req.session.passkeyName = name || 'My Passkey';

        // Create registration options
        const options = {
            challenge: challenge,
            rp: {
                name: 'Yamato Trading',
                id: req.hostname === 'localhost' ? 'localhost' : req.hostname
            },
            user: {
                id: Buffer.from(user.id.toString()).toString('base64url'),
                name: user.email,
                displayName: user.full_name || user.email
            },
            pubKeyCredParams: [
                { alg: -7, type: 'public-key' },   // ES256
                { alg: -257, type: 'public-key' }  // RS256
            ],
            timeout: 60000,
            attestation: 'none',
            authenticatorSelection: {
                authenticatorAttachment: 'platform',
                userVerification: 'preferred',
                residentKey: 'preferred'
            }
        };

        res.json(options);
    } catch (error) {
        console.error('Passkey register options error:', error);
        res.status(500).json({ error: 'Failed to generate registration options' });
    }
});

// Verify and save passkey registration
app.post('/api/passkeys/register-verify', requireAuth, (req, res) => {
    try {
        const { name, id, rawId, response, type } = req.body;

        // Get stored challenge
        const expectedChallenge = req.session.passkeyChallenge;
        const passkeyName = req.session.passkeyName || name || 'My Passkey';

        if (!expectedChallenge) {
            return res.status(400).json({ error: 'No registration in progress' });
        }

        // Clear challenge from session
        delete req.session.passkeyChallenge;
        delete req.session.passkeyName;

        // In production, you would verify the attestation properly
        // For now, we'll do basic validation and store the credential

        // Check if credential already exists
        const existing = dbGet('SELECT id FROM passkeys WHERE credential_id = ?', [id]);
        if (existing) {
            return res.status(400).json({ error: 'This passkey is already registered' });
        }

        // Detect device type from user agent
        const ua = req.headers['user-agent'] || '';
        let deviceType = 'unknown';
        if (ua.includes('Chrome')) deviceType = 'chrome';
        else if (ua.includes('Firefox')) deviceType = 'firefox';
        else if (ua.includes('Safari')) deviceType = 'apple';
        if (ua.includes('Windows')) deviceType = 'windows';
        else if (ua.includes('Mac')) deviceType = 'apple';
        else if (ua.includes('iPhone') || ua.includes('iPad')) deviceType = 'apple';
        else if (ua.includes('Android')) deviceType = 'android';

        // Store the passkey
        dbRun(
            `INSERT INTO passkeys (user_id, name, credential_id, public_key, device_type, created_at)
             VALUES (?, ?, ?, ?, ?, datetime('now'))`,
            [req.session.userId, passkeyName, id, rawId, deviceType]
        );

        // Log activity
        dbRun(
            'INSERT INTO activity_log (user_id, action, details, ip_address) VALUES (?, ?, ?, ?)',
            [req.session.userId, 'Passkey Added', `Added passkey: ${passkeyName}`, getClientIP(req)]
        );

        // Create notification
        createNotification(
            req.session.userId,
            'security',
            'Passkey Added',
            `New passkey "${passkeyName}" has been added to your account`
        );

        res.json({ success: true, message: 'Passkey registered successfully' });
    } catch (error) {
        console.error('Passkey register verify error:', error);
        res.status(500).json({ error: 'Failed to verify passkey registration' });
    }
});

// Delete a passkey
app.delete('/api/passkeys/:id', requireAuth, (req, res) => {
    try {
        const passkeyId = req.params.id;

        // Get passkey info first
        const passkey = dbGet('SELECT * FROM passkeys WHERE id = ? AND user_id = ?', [passkeyId, req.session.userId]);

        if (!passkey) {
            return res.status(404).json({ error: 'Passkey not found' });
        }

        // Delete the passkey
        dbRun('DELETE FROM passkeys WHERE id = ? AND user_id = ?', [passkeyId, req.session.userId]);

        // Log activity
        dbRun(
            'INSERT INTO activity_log (user_id, action, details, ip_address) VALUES (?, ?, ?, ?)',
            [req.session.userId, 'Passkey Removed', `Removed passkey: ${passkey.name}`, getClientIP(req)]
        );

        // Create notification
        createNotification(
            req.session.userId,
            'warning',
            'Passkey Removed',
            `Passkey "${passkey.name}" has been removed from your account`
        );

        res.json({ success: true, message: 'Passkey deleted successfully' });
    } catch (error) {
        console.error('Delete passkey error:', error);
        res.status(500).json({ error: 'Failed to delete passkey' });
    }
});

// Get passkey authentication options (for login)
app.post('/api/passkeys/auth-options', (req, res) => {
    try {
        const { email } = req.body;

        // If email provided, get passkeys for that user
        let allowCredentials = [];
        let userId = null;

        if (email) {
            const user = dbGet('SELECT id FROM users WHERE email = ?', [email]);
            if (user) {
                userId = user.id;
                const passkeys = dbAll('SELECT credential_id FROM passkeys WHERE user_id = ?', [user.id]);
                allowCredentials = passkeys.map(p => ({
                    id: p.credential_id,
                    type: 'public-key',
                    transports: ['internal', 'hybrid', 'usb', 'ble', 'nfc']
                }));
            }
        }

        // Generate challenge
        const challenge = crypto.randomBytes(32).toString('base64url');

        // Store challenge in session
        req.session.passkeyAuthChallenge = challenge;
        req.session.passkeyAuthUserId = userId;

        const options = {
            challenge: challenge,
            timeout: 60000,
            rpId: req.hostname === 'localhost' ? 'localhost' : req.hostname,
            userVerification: 'preferred'
        };

        // Only include allowCredentials if we have specific credentials
        if (allowCredentials.length > 0) {
            options.allowCredentials = allowCredentials;
        }

        res.json(options);
    } catch (error) {
        console.error('Passkey auth options error:', error);
        res.status(500).json({ error: 'Failed to generate authentication options' });
    }
});

// Verify passkey authentication (login with passkey)
app.post('/api/passkeys/auth-verify', (req, res) => {
    try {
        const { id, rawId, response, type } = req.body;

        // Get stored challenge
        const expectedChallenge = req.session.passkeyAuthChallenge;

        if (!expectedChallenge) {
            return res.status(400).json({ error: 'No authentication in progress' });
        }

        // Clear challenge from session
        delete req.session.passkeyAuthChallenge;
        delete req.session.passkeyAuthUserId;

        // Find the passkey by credential ID
        const passkey = dbGet('SELECT * FROM passkeys WHERE credential_id = ?', [id]);

        if (!passkey) {
            return res.status(401).json({ error: 'Passkey not found. Please use email and password.' });
        }

        // Get the user
        const user = dbGet('SELECT * FROM users WHERE id = ?', [passkey.user_id]);

        if (!user) {
            return res.status(401).json({ error: 'User not found' });
        }

        // Check if user is banned
        if (user.is_banned) {
            return res.status(403).json({ error: 'Your account has been suspended' });
        }

        // Update passkey last used
        dbRun("UPDATE passkeys SET last_used_at = datetime('now'), counter = counter + 1 WHERE id = ?", [passkey.id]);

        // Set session
        req.session.userId = user.id;
        req.session.userEmail = user.email;
        req.session.userRole = user.role || 'user';

        // Log activity
        dbRun(
            'INSERT INTO activity_log (user_id, action, details, ip_address) VALUES (?, ?, ?, ?)',
            [user.id, 'Passkey Login', `Logged in using passkey: ${passkey.name}`, getClientIP(req)]
        );

        // Update last login
        dbRun("UPDATE users SET last_login = datetime('now'), last_ip = ? WHERE id = ?", [getClientIP(req), user.id]);

        // Create notification
        createNotification(
            user.id,
            'login',
            'New Login',
            `Logged in with passkey "${passkey.name}" from ${getClientIP(req)}`
        );

        res.json({
            success: true,
            user: {
                id: user.id,
                email: user.email,
                fullName: user.full_name,
                role: user.role || 'user'
            }
        });
    } catch (error) {
        console.error('Passkey auth verify error:', error);
        res.status(500).json({ error: 'Failed to verify passkey authentication' });
    }
});

// Check if user has passkeys (for showing passkey login option)
app.post('/api/passkeys/check', (req, res) => {
    try {
        const { email } = req.body;

        if (!email) {
            return res.json({ hasPasskeys: false });
        }

        const user = dbGet('SELECT id FROM users WHERE email = ?', [email]);
        if (!user) {
            return res.json({ hasPasskeys: false });
        }

        const passkey = dbGet('SELECT id FROM passkeys WHERE user_id = ?', [user.id]);
        res.json({ hasPasskeys: !!passkey });
    } catch (error) {
        res.json({ hasPasskeys: false });
    }
});

// Get current user
app.get('/api/auth/me', requireAuth, (req, res) => {
    const user = dbGet(
        'SELECT id, email, full_name, phone, demo_balance, real_balance, active_account, created_at, is_verified, verification_level, role, avatar FROM users WHERE id = ?',
        [req.session.userId]
    );

    if (!user) {
        return res.status(404).json({ error: 'User not found' });
    }

    const activeBalance = user.active_account === 'demo' ? user.demo_balance : user.real_balance;

    res.json({
        id: user.id,
        email: user.email,
        fullName: user.full_name,
        phone: user.phone,
        balance: activeBalance,
        demoBalance: user.demo_balance,
        realBalance: user.real_balance,
        activeAccount: user.active_account || 'demo',
        createdAt: user.created_at,
        isVerified: user.is_verified,
        verificationLevel: user.verification_level,
        role: user.role || 'user',
        avatar: user.avatar || null,
        currentIP: getClientIP(req)
    });
});

// Get current client IP address
app.get('/api/auth/ip', (req, res) => {
    res.json({
        ip: getClientIP(req),
        timestamp: new Date().toISOString()
    });
});

// Get session info
app.get('/api/auth/session', requireAuth, (req, res) => {
    const user = dbGet('SELECT last_login FROM users WHERE id = ?', [req.session.userId]);

    // Get recent activity
    const recentActivity = dbAll(
        'SELECT action, details, ip_address, created_at FROM activity_log WHERE user_id = ? ORDER BY created_at DESC LIMIT 10',
        [req.session.userId]
    );

    res.json({
        currentIP: getClientIP(req),
        lastLogin: user?.last_login,
        recentActivity: recentActivity
    });
});

// Switch account type (demo/real)
app.post('/api/account/switch', requireAuth, (req, res) => {
    const { accountType } = req.body;

    if (accountType !== 'demo' && accountType !== 'real') {
        return res.status(400).json({ error: 'Invalid account type' });
    }

    // Real account is disabled
    if (accountType === 'real') {
        return res.status(403).json({
            error: 'Real account is not available yet. Coming soon!',
            disabled: true
        });
    }

    dbRun('UPDATE users SET active_account = ? WHERE id = ?', [accountType, req.session.userId]);

    const user = dbGet('SELECT demo_balance, real_balance, active_account FROM users WHERE id = ?', [req.session.userId]);

    res.json({
        success: true,
        activeAccount: accountType,
        balance: accountType === 'demo' ? user.demo_balance : user.real_balance
    });
});

// Get account info
app.get('/api/account/info', requireAuth, (req, res) => {
    const user = dbGet('SELECT demo_balance, real_balance, active_account, avatar, full_name FROM users WHERE id = ?', [req.session.userId]);

    res.json({
        activeAccount: user.active_account || 'demo',
        demoBalance: user.demo_balance || 0,
        realBalance: user.real_balance || 0,
        realAccountEnabled: false,
        avatar: user.avatar || null,
        fullName: user.full_name || ''
    });
});

// ==================== MARKET ROUTES ====================

// Get all market prices
app.get('/api/market/prices', async (req, res) => {
    try {
        const prices = await getMarketPrices();
        res.json(prices);
    } catch (error) {
        res.status(500).json({ error: 'Failed to fetch market prices' });
    }
});

// Get specific symbol price
app.get('/api/market/price/:symbol', async (req, res) => {
    try {
        const { symbol } = req.params;
        const response = await axios.get(`${BINANCE_API}/ticker/24hr`, {
            params: { symbol: symbol.toUpperCase() + 'USDT' }
        });

        res.json({
            symbol: symbol.toUpperCase(),
            price: parseFloat(response.data.lastPrice),
            change24h: parseFloat(response.data.priceChangePercent),
            high24h: parseFloat(response.data.highPrice),
            low24h: parseFloat(response.data.lowPrice),
            volume24h: parseFloat(response.data.volume)
        });
    } catch (error) {
        res.status(500).json({ error: 'Failed to fetch price' });
    }
});

// Get order book
app.get('/api/market/orderbook/:symbol', async (req, res) => {
    try {
        const { symbol } = req.params;
        const limit = parseInt(req.query.limit) || 10;
        const orderBook = await getOrderBook(symbol.toUpperCase() + 'USDT', limit);

        res.json({
            bids: orderBook.bids.map(([price, amount]) => ({
                price: parseFloat(price),
                amount: parseFloat(amount)
            })),
            asks: orderBook.asks.map(([price, amount]) => ({
                price: parseFloat(price),
                amount: parseFloat(amount)
            }))
        });
    } catch (error) {
        res.status(500).json({ error: 'Failed to fetch order book' });
    }
});

// Get ticker data for scrolling banner
app.get('/api/market/ticker', async (req, res) => {
    try {
        const prices = await getMarketPrices();
        const ticker = Object.entries(prices).map(([symbol, data]) => ({
            symbol: `${symbol}/USD`,
            price: data.price,
            change: data.change24h
        }));
        res.json(ticker);
    } catch (error) {
        res.status(500).json({ error: 'Failed to fetch ticker' });
    }
});

// ==================== PORTFOLIO ROUTES ====================

// Get user portfolio
app.get('/api/portfolio', requireAuth, async (req, res) => {
    try {
        const user = dbGet('SELECT demo_balance, real_balance, active_account FROM users WHERE id = ?', [req.session.userId]);
        const wallets = dbAll('SELECT * FROM wallets WHERE user_id = ?', [req.session.userId]);
        const transactions = dbAll(
            'SELECT * FROM transactions WHERE user_id = ? ORDER BY created_at DESC LIMIT 20',
            [req.session.userId]
        );

        // Get current prices for portfolio calculation
        const prices = await getMarketPrices();

        // Use correct balance based on active account
        const activeBalance = user.active_account === 'demo' ? (user.demo_balance || 0) : (user.real_balance || 0);

        let totalValue = activeBalance;
        const holdings = wallets.map(wallet => {
            const currentPrice = prices[wallet.currency]?.price || 0;
            const value = wallet.balance * currentPrice;
            totalValue += value;
            return {
                ...wallet,
                currentPrice,
                value
            };
        });

        res.json({
            balance: activeBalance,
            demoBalance: user.demo_balance || 0,
            realBalance: user.real_balance || 0,
            activeAccount: user.active_account || 'demo',
            totalValue,
            holdings,
            transactions,
            allocation: holdings.map(h => ({
                currency: h.currency,
                percentage: totalValue > 0 ? (h.value / totalValue * 100).toFixed(2) : 0
            }))
        });
    } catch (error) {
        console.error('Portfolio error:', error);
        res.status(500).json({ error: 'Failed to fetch portfolio' });
    }
});

// Get portfolio performance data for charts
app.get('/api/portfolio/performance', requireAuth, async (req, res) => {
    try {
        const userId = req.session.userId;

        // Get the last 6 months of snapshots
        const snapshots = dbAll(`
            SELECT month, total_value, profit_loss
            FROM portfolio_snapshots
            WHERE user_id = ?
            ORDER BY month DESC
            LIMIT 6
        `, [userId]);

        // If no snapshots, generate from transactions
        if (snapshots.length === 0) {
            // Get current portfolio value
            const wallets = dbAll('SELECT * FROM wallets WHERE user_id = ?', [userId]);
            const user = dbGet('SELECT demo_balance, real_balance, active_account FROM users WHERE id = ?', [userId]);
            const prices = await getMarketPrices();

            let totalValue = user.active_account === 'demo' ? user.demo_balance : user.real_balance;

            wallets.forEach(wallet => {
                const price = prices[wallet.currency]?.price || 0;
                totalValue += wallet.balance * price;
            });

            // Generate last 6 months with estimated values
            const months = [];
            const now = new Date();
            for (let i = 5; i >= 0; i--) {
                const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
                const monthStr = d.toISOString().slice(0, 7); // YYYY-MM format
                const monthName = d.toLocaleString('en-US', { month: 'short' }).toUpperCase();

                // Estimate past values (for demo, just vary randomly)
                const variation = i === 0 ? 1 : (0.7 + Math.random() * 0.5);
                const value = totalValue * variation;

                months.push({
                    month: monthStr,
                    monthName: monthName,
                    totalValue: value,
                    profitLoss: i === 0 ? 0 : (value - totalValue * 0.8)
                });
            }

            return res.json({
                performance: months,
                currentValue: totalValue
            });
        }

        // Format snapshots
        const performance = snapshots.reverse().map(s => {
            const d = new Date(s.month + '-01');
            return {
                month: s.month,
                monthName: d.toLocaleString('en-US', { month: 'short' }).toUpperCase(),
                totalValue: s.total_value,
                profitLoss: s.profit_loss
            };
        });

        res.json({
            performance: performance,
            currentValue: performance[performance.length - 1]?.totalValue || 0
        });
    } catch (error) {
        console.error('Portfolio performance error:', error);
        res.status(500).json({ error: 'Failed to fetch performance data' });
    }
});

// Get asset allocation data
app.get('/api/portfolio/allocation', requireAuth, async (req, res) => {
    try {
        const userId = req.session.userId;
        const wallets = dbAll('SELECT * FROM wallets WHERE user_id = ?', [userId]);
        const user = dbGet('SELECT demo_balance, real_balance, active_account FROM users WHERE id = ?', [userId]);
        const prices = await getMarketPrices();

        const accountBalance = user.active_account === 'demo' ? user.demo_balance : user.real_balance;

        // Calculate allocations
        const allocations = [];
        let totalValue = accountBalance;

        // Group by currency
        const currencyTotals = {};
        wallets.forEach(wallet => {
            const price = prices[wallet.currency]?.price || 0;
            const value = wallet.balance * price;
            totalValue += value;

            if (!currencyTotals[wallet.currency]) {
                currencyTotals[wallet.currency] = 0;
            }
            currencyTotals[wallet.currency] += value;
        });

        // Add USD balance if any
        if (accountBalance > 0) {
            currencyTotals['USDT'] = (currencyTotals['USDT'] || 0) + accountBalance;
        }

        // Convert to percentages
        const colors = {
            'BTC': '#FF3B30',
            'ETH': '#627EEA',
            'SOL': '#10B981',
            'USDT': '#26A17B',
            'ADA': '#0033AD',
            'DOT': '#E6007A'
        };

        Object.entries(currencyTotals).forEach(([currency, value]) => {
            if (value > 0) {
                allocations.push({
                    currency: currency,
                    value: value,
                    percentage: totalValue > 0 ? ((value / totalValue) * 100).toFixed(1) : 0,
                    color: colors[currency] || '#8CA8FF'
                });
            }
        });

        // Sort by value descending
        allocations.sort((a, b) => b.value - a.value);

        res.json({
            allocations: allocations,
            totalValue: totalValue,
            assetCount: allocations.length
        });
    } catch (error) {
        console.error('Portfolio allocation error:', error);
        res.status(500).json({ error: 'Failed to fetch allocation data' });
    }
});

// Get user wallets with real blockchain balances
app.get('/api/wallets', requireAuth, async (req, res) => {
    try {
        const wallets = dbAll('SELECT * FROM wallets WHERE user_id = ?', [req.session.userId]);
        const prices = await getMarketPrices();

        // Fetch real balances for each wallet
        const walletsWithBalances = await Promise.all(wallets.map(async (wallet) => {
            const now = Date.now();
            const lastUpdated = wallet.last_updated ? new Date(wallet.last_updated).getTime() : 0;
            const needsUpdate = (now - lastUpdated) > WALLET_CACHE_TTL;

            let balance = wallet.balance;

            if (needsUpdate) {
                try {
                    balance = await getBlockchainBalance(wallet.address, wallet.currency);

                    // Update cache in database
                    const price = prices[wallet.currency]?.price || 0;
                    const usdValue = balance * price;
                    dbRun('UPDATE wallets SET balance = ?, usd_value = ?, last_updated = ? WHERE id = ?',
                        [balance, usdValue, getLocalTime(), wallet.id]);
                } catch (e) {
                    console.error('Balance fetch error for wallet', wallet.id, e.message);
                }
            }

            const price = prices[wallet.currency]?.price || 0;
            const usdValue = balance * price;
            const change24h = prices[wallet.currency]?.change24h || 0;

            return {
                ...wallet,
                balance: balance,
                usdValue: usdValue,
                price: price,
                change24h: change24h
            };
        }));

        res.json(walletsWithBalances);
    } catch (error) {
        console.error('Get wallets error:', error);
        res.status(500).json({ error: 'Failed to fetch wallets' });
    }
});

// Add wallet with validation and initial balance fetch
app.post('/api/wallets', requireAuth, async (req, res) => {
    try {
        const { name, address, currency } = req.body;

        if (!name || !address || !currency) {
            return res.status(400).json({ error: 'Name, address, and currency are required' });
        }

        const curr = currency.toUpperCase();

        // Validate address format
        if (!validateWalletAddress(address, curr)) {
            return res.status(400).json({ error: `Invalid ${curr} wallet address format` });
        }

        // Check for duplicate address
        const existing = dbGet('SELECT id FROM wallets WHERE user_id = ? AND address = ?',
            [req.session.userId, address]);
        if (existing) {
            return res.status(400).json({ error: 'This wallet address is already added' });
        }

        // Fetch initial balance
        let balance = 0;
        let usdValue = 0;
        try {
            balance = await getBlockchainBalance(address, curr);
            const prices = await getMarketPrices();
            const price = prices[curr]?.price || 0;
            usdValue = balance * price;
        } catch (e) {
            console.error('Initial balance fetch error:', e.message);
        }

        const result = dbRun(
            'INSERT INTO wallets (user_id, name, address, currency, balance, usd_value, last_updated) VALUES (?, ?, ?, ?, ?, ?, ?)',
            [req.session.userId, name, address, curr, balance, usdValue, getLocalTime()]
        );

        // Log activity
        dbRun(
            'INSERT INTO activity_log (user_id, action, details, ip_address) VALUES (?, ?, ?, ?)',
            [req.session.userId, 'Wallet Added', `Added ${curr} wallet: ${name}`, getClientIP(req)]
        );

        res.json({
            success: true,
            walletId: result.lastInsertRowid,
            balance: balance,
            usdValue: usdValue
        });
    } catch (error) {
        console.error('Add wallet error:', error);
        res.status(500).json({ error: 'Failed to add wallet' });
    }
});

// Delete wallet
app.delete('/api/wallets/:id', requireAuth, (req, res) => {
    try {
        const wallet = dbGet('SELECT * FROM wallets WHERE id = ? AND user_id = ?',
            [req.params.id, req.session.userId]);

        if (!wallet) {
            return res.status(404).json({ error: 'Wallet not found' });
        }

        dbRun('DELETE FROM wallets WHERE id = ?', [req.params.id]);

        // Log activity
        dbRun(
            'INSERT INTO activity_log (user_id, action, details, ip_address) VALUES (?, ?, ?, ?)',
            [req.session.userId, 'Wallet Removed', `Removed ${wallet.currency} wallet: ${wallet.name}`, getClientIP(req)]
        );

        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ error: 'Failed to delete wallet' });
    }
});

// Refresh wallet balance
app.post('/api/wallets/:id/refresh', requireAuth, async (req, res) => {
    try {
        const wallet = dbGet('SELECT * FROM wallets WHERE id = ? AND user_id = ?',
            [req.params.id, req.session.userId]);

        if (!wallet) {
            return res.status(404).json({ error: 'Wallet not found' });
        }

        const balance = await getBlockchainBalance(wallet.address, wallet.currency);
        const prices = await getMarketPrices();
        const price = prices[wallet.currency]?.price || 0;
        const usdValue = balance * price;

        dbRun('UPDATE wallets SET balance = ?, usd_value = ?, last_updated = ? WHERE id = ?',
            [balance, usdValue, getLocalTime(), req.params.id]);

        res.json({
            success: true,
            balance: balance,
            usdValue: usdValue,
            price: price
        });
    } catch (error) {
        console.error('Refresh wallet error:', error);
        res.status(500).json({ error: 'Failed to refresh wallet' });
    }
});

// ==================== TRANSACTIONS ROUTES ====================

// Get transactions
app.get('/api/transactions', requireAuth, (req, res) => {
    const limit = parseInt(req.query.limit) || 20;
    const offset = parseInt(req.query.offset) || 0;

    const transactions = dbAll(
        'SELECT * FROM transactions WHERE user_id = ? ORDER BY created_at DESC LIMIT ? OFFSET ?',
        [req.session.userId, limit, offset]
    );

    res.json(transactions);
});

// ==================== BOTS ROUTES ====================

// Get all bots (all users can view admin-created bots)
app.get('/api/bots', requireAuth, (req, res) => {
    const bots = dbAll('SELECT * FROM bots ORDER BY created_at DESC', []);

    // Calculate running time for each bot
    const botsWithTime = bots.map(bot => {
        const created = new Date(bot.created_at);
        const now = new Date();
        const diff = now - created;
        const days = Math.floor(diff / (1000 * 60 * 60 * 24));
        const hours = Math.floor((diff % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));

        return {
            ...bot,
            runningTime: `${days}d ${hours}h`,
            dailyPL: bot.investment > 0 ? ((bot.profit / bot.investment) * 100 / Math.max(days, 1)).toFixed(2) : 0
        };
    });

    res.json(botsWithTime);
});

// Create bot (Admin only)
app.post('/api/bots', requireAuth, requireRole('admin', 'moderator'), (req, res) => {
    try {
        const { name, type, pair, investment } = req.body;

        const result = dbRun(
            'INSERT INTO bots (user_id, name, type, pair, investment, is_active) VALUES (?, ?, ?, ?, ?, 1)',
            [req.session.userId, name, type, pair, investment]
        );

        res.json({
            success: true,
            botId: result.lastInsertRowid
        });
    } catch (error) {
        res.status(500).json({ error: 'Failed to create bot' });
    }
});

// Toggle bot status (Admin only)
app.patch('/api/bots/:id/toggle', requireAuth, requireRole('admin', 'moderator'), (req, res) => {
    try {
        const bot = dbGet('SELECT * FROM bots WHERE id = ?', [req.params.id]);

        if (!bot) {
            return res.status(404).json({ error: 'Bot not found' });
        }

        dbRun('UPDATE bots SET is_active = ? WHERE id = ?', [bot.is_active ? 0 : 1, req.params.id]);

        res.json({ success: true, isActive: !bot.is_active });
    } catch (error) {
        res.status(500).json({ error: 'Failed to toggle bot' });
    }
});

// Get bots collective stats
app.get('/api/bots/stats', requireAuth, (req, res) => {
    const activeBots = dbAll('SELECT * FROM bots WHERE is_active = 1', []);
    const allBots = dbAll('SELECT * FROM bots', []);

    const totalProfit = activeBots.reduce((sum, bot) => sum + (bot.profit || 0), 0);
    const activeAllocation = activeBots.reduce((sum, bot) => sum + (bot.investment || 0), 0);

    res.json({
        totalProfit,
        activeAllocation,
        activeBots: activeBots.length,
        totalBots: allBots.length
    });
});

// Create bot with Binance API (Admin only)
app.post('/api/bots/binance', requireAuth, requireRole('admin', 'moderator'), async (req, res) => {
    try {
        const { name, apiKey, apiSecret, mode, accountType, displaySettings } = req.body;

        if (!name || !apiKey || !apiSecret) {
            return res.status(400).json({ error: 'Name, API Key and API Secret are required' });
        }

        // Test the API credentials
        const testResult = await testBinanceCredentials(apiKey, apiSecret, accountType);
        if (!testResult.success) {
            return res.status(400).json({ error: 'Invalid API credentials: ' + testResult.error });
        }

        const result = dbRun(
            `INSERT INTO bots (user_id, name, type, pair, binance_api_key, binance_api_secret, mode, account_type, display_settings, is_active)
             VALUES (?, ?, 'binance', 'FUTURES', ?, ?, ?, ?, ?, 1)`,
            [req.session.userId, name, apiKey, apiSecret, mode || 'test', accountType || 'futures', JSON.stringify(displaySettings || {})]
        );

        res.json({
            success: true,
            botId: result.lastInsertRowid
        });
    } catch (error) {
        console.error('Create Binance bot error:', error);
        res.status(500).json({ error: 'Failed to create bot' });
    }
});

// Get bot details with Binance data (all users can view)
app.get('/api/bots/:id/data', requireAuth, async (req, res) => {
    try {
        const bot = dbGet('SELECT * FROM bots WHERE id = ?', [req.params.id]);

        if (!bot) {
            return res.status(404).json({ error: 'Bot not found' });
        }

        if (!bot.binance_api_key || !bot.binance_api_secret) {
            return res.status(400).json({ error: 'Bot is not configured with Binance API' });
        }

        // Fetch Binance futures data
        const binanceData = await fetchBinanceFuturesData(bot.binance_api_key, bot.binance_api_secret);

        res.json({
            bot: {
                id: bot.id,
                name: bot.name,
                mode: bot.mode,
                accountType: bot.account_type,
                displaySettings: JSON.parse(bot.display_settings || '{}'),
                isActive: !!bot.is_active,
                createdAt: bot.created_at
            },
            ...binanceData
        });
    } catch (error) {
        console.error('Get bot data error:', error);
        res.status(500).json({ error: 'Failed to fetch bot data' });
    }
});

// Update bot settings (Admin only)
app.patch('/api/bots/:id/settings', requireAuth, requireRole('admin', 'moderator'), (req, res) => {
    try {
        const { name, mode, displaySettings } = req.body;
        const bot = dbGet('SELECT * FROM bots WHERE id = ?', [req.params.id]);

        if (!bot) {
            return res.status(404).json({ error: 'Bot not found' });
        }

        const updates = [];
        const params = [];

        if (name !== undefined) {
            updates.push('name = ?');
            params.push(name);
        }
        if (mode !== undefined) {
            updates.push('mode = ?');
            params.push(mode);
        }
        if (displaySettings !== undefined) {
            updates.push('display_settings = ?');
            params.push(JSON.stringify(displaySettings));
        }

        if (updates.length > 0) {
            params.push(req.params.id);
            dbRun(`UPDATE bots SET ${updates.join(', ')} WHERE id = ?`, params);
        }

        res.json({ success: true });
    } catch (error) {
        console.error('Update bot settings error:', error);
        res.status(500).json({ error: 'Failed to update settings' });
    }
});

// Get trading settings for a bot
app.get('/api/bots/:id/trading-settings', requireAuth, (req, res) => {
    try {
        const bot = dbGet('SELECT trading_settings FROM bots WHERE id = ?', [req.params.id]);

        if (!bot) {
            return res.status(404).json({ error: 'Bot not found' });
        }

        let settings = {};
        if (bot.trading_settings) {
            try {
                settings = JSON.parse(bot.trading_settings);
            } catch (e) {
                settings = {};
            }
        }

        res.json({ settings });
    } catch (error) {
        console.error('Get trading settings error:', error);
        res.status(500).json({ error: 'Failed to get trading settings' });
    }
});

// Update trading settings for a bot
app.put('/api/bots/:id/trading-settings', requireAuth, (req, res) => {
    try {
        const { settings } = req.body;
        const user = dbGet('SELECT role FROM users WHERE id = ?', [req.session.userId]);
        const isAdmin = user && (user.role === 'admin' || user.role === 'moderator');

        // Check if user owns the bot or is admin
        const bot = dbGet('SELECT * FROM bots WHERE id = ?', [req.params.id]);

        if (!bot) {
            return res.status(404).json({ error: 'Bot not found' });
        }

        // Allow if user owns the bot or is admin
        if (bot.user_id !== req.session.userId && !isAdmin) {
            return res.status(403).json({ error: 'Access denied' });
        }

        dbRun('UPDATE bots SET trading_settings = ? WHERE id = ?', [
            JSON.stringify(settings),
            req.params.id
        ]);

        res.json({ success: true, settings });
    } catch (error) {
        console.error('Update trading settings error:', error);
        res.status(500).json({ error: 'Failed to update trading settings' });
    }
});

// Delete bot (Admin only)
app.delete('/api/bots/:id', requireAuth, requireRole('admin', 'moderator'), (req, res) => {
    try {
        const bot = dbGet('SELECT * FROM bots WHERE id = ?', [req.params.id]);

        if (!bot) {
            return res.status(404).json({ error: 'Bot not found' });
        }

        dbRun('DELETE FROM bots WHERE id = ?', [req.params.id]);

        res.json({ success: true });
    } catch (error) {
        console.error('Delete bot error:', error);
        res.status(500).json({ error: 'Failed to delete bot' });
    }
});

// Helper function to get Binance server time
async function getBinanceServerTime(accountType = 'futures') {
    try {
        const baseUrl = accountType === 'futures'
            ? 'https://fapi.binance.com'
            : 'https://api.binance.com';
        const endpoint = accountType === 'futures' ? '/fapi/v1/time' : '/api/v3/time';
        const response = await axios.get(`${baseUrl}${endpoint}`, { timeout: 5000 });
        return response.data.serverTime;
    } catch (error) {
        console.error('Failed to get Binance server time, using local time:', error.message);
        return Date.now();
    }
}

// Helper function to test Binance credentials
async function testBinanceCredentials(apiKey, apiSecret, accountType = 'futures') {
    try {
        const crypto = require('crypto');
        const baseUrl = accountType === 'futures'
            ? 'https://fapi.binance.com'
            : 'https://api.binance.com';

        // Get Binance server time to avoid timestamp issues
        const timestamp = await getBinanceServerTime(accountType);

        const queryString = `timestamp=${timestamp}`;
        const signature = crypto
            .createHmac('sha256', apiSecret)
            .update(queryString)
            .digest('hex');

        const endpoint = accountType === 'futures'
            ? '/fapi/v2/account'
            : '/api/v3/account';

        const response = await axios.get(`${baseUrl}${endpoint}?${queryString}&signature=${signature}`, {
            headers: { 'X-MBX-APIKEY': apiKey }
        });

        return { success: true, data: response.data };
    } catch (error) {
        console.error('Binance test error:', error.response?.data || error.message);
        return { success: false, error: error.response?.data?.msg || error.message };
    }
}

// Helper function to fetch Binance futures data
async function fetchBinanceFuturesData(apiKey, apiSecret) {
    try {
        const crypto = require('crypto');
        const baseUrl = 'https://fapi.binance.com';
        // Get Binance server time to avoid timestamp issues
        const timestamp = await getBinanceServerTime('futures');

        const createSignature = (queryString) => {
            return crypto
                .createHmac('sha256', apiSecret)
                .update(queryString)
                .digest('hex');
        };

        const makeRequest = async (endpoint, params = {}) => {
            const queryString = new URLSearchParams({ ...params, timestamp }).toString();
            const signature = createSignature(queryString);
            const response = await axios.get(`${baseUrl}${endpoint}?${queryString}&signature=${signature}`, {
                headers: { 'X-MBX-APIKEY': apiKey },
                timeout: 10000
            });
            return response.data;
        };

        // Fetch account info
        const account = await makeRequest('/fapi/v2/account');

        // Fetch open positions (only non-zero)
        const positions = account.positions?.filter(p => parseFloat(p.positionAmt) !== 0) || [];

        // Fetch open orders
        const openOrders = await makeRequest('/fapi/v1/openOrders');

        // Fetch recent trades
        let recentTrades = [];
        try {
            recentTrades = await makeRequest('/fapi/v1/userTrades', { limit: 50 });
        } catch (e) {
            console.log('Could not fetch trades:', e.message);
        }

        // Fetch income history (realized PNL, funding fees, etc.)
        let incomeHistory = [];
        try {
            incomeHistory = await makeRequest('/fapi/v1/income', { limit: 100 });
        } catch (e) {
            console.log('Could not fetch income:', e.message);
        }

        // Parse orders into categories
        const limitOrders = openOrders.filter(o => o.type === 'LIMIT');
        const stopOrders = openOrders.filter(o => o.type.includes('STOP'));
        const takeProfitOrders = openOrders.filter(o => o.type.includes('TAKE_PROFIT'));

        return {
            account: {
                totalWalletBalance: parseFloat(account.totalWalletBalance) || 0,
                totalUnrealizedProfit: parseFloat(account.totalUnrealizedProfit) || 0,
                totalMarginBalance: parseFloat(account.totalMarginBalance) || 0,
                availableBalance: parseFloat(account.availableBalance) || 0
            },
            positions: positions.map(p => ({
                symbol: p.symbol,
                side: parseFloat(p.positionAmt) > 0 ? 'LONG' : 'SHORT',
                positionAmt: Math.abs(parseFloat(p.positionAmt)),
                entryPrice: parseFloat(p.entryPrice),
                markPrice: parseFloat(p.markPrice),
                unrealizedProfit: parseFloat(p.unrealizedProfit),
                leverage: p.leverage,
                marginType: p.marginType
            })),
            limitOrders: limitOrders.map(o => ({
                symbol: o.symbol,
                side: o.side,
                price: parseFloat(o.price),
                quantity: parseFloat(o.origQty),
                status: o.status,
                time: o.time
            })),
            stopOrders: stopOrders.map(o => ({
                symbol: o.symbol,
                side: o.side,
                stopPrice: parseFloat(o.stopPrice),
                quantity: parseFloat(o.origQty),
                type: o.type,
                status: o.status,
                time: o.time
            })),
            takeProfitOrders: takeProfitOrders.map(o => ({
                symbol: o.symbol,
                side: o.side,
                stopPrice: parseFloat(o.stopPrice),
                quantity: parseFloat(o.origQty),
                type: o.type,
                status: o.status,
                time: o.time
            })),
            recentTrades: recentTrades.slice(0, 20).map(t => ({
                symbol: t.symbol,
                side: t.side,
                price: parseFloat(t.price),
                quantity: parseFloat(t.qty),
                realizedPnl: parseFloat(t.realizedPnl),
                time: t.time
            })),
            incomeHistory: incomeHistory.slice(0, 50).map(i => ({
                symbol: i.symbol,
                incomeType: i.incomeType,
                income: parseFloat(i.income),
                time: i.time,
                info: i.info
            }))
        };
    } catch (error) {
        console.error('Binance data fetch error:', error.response?.data || error.message);
        throw new Error(error.response?.data?.msg || 'Failed to fetch Binance data');
    }
}

// Get kline (candlestick) data for chart (all users can view)
app.get('/api/bots/:id/klines', requireAuth, async (req, res) => {
    try {
        const bot = dbGet('SELECT * FROM bots WHERE id = ?', [req.params.id]);
        if (!bot) {
            return res.status(404).json({ error: 'Bot not found' });
        }

        const symbol = req.query.symbol || bot.selected_symbol || 'BTCUSDT';
        const interval = req.query.interval || '15m';
        const limit = parseInt(req.query.limit) || 500;
        const endTime = req.query.endTime ? parseInt(req.query.endTime) : undefined;
        const startTime = req.query.startTime ? parseInt(req.query.startTime) : undefined;

        // Build params for Binance API
        const params = { symbol, interval, limit };
        if (endTime) params.endTime = endTime;
        if (startTime) params.startTime = startTime;

        // Fetch klines from Binance Futures
        const response = await axios.get(`https://fapi.binance.com/fapi/v1/klines`, { params });

        const klines = response.data.map(k => ({
            time: Math.floor(k[0] / 1000),
            open: parseFloat(k[1]),
            high: parseFloat(k[2]),
            low: parseFloat(k[3]),
            close: parseFloat(k[4]),
            volume: parseFloat(k[5])
        }));

        res.json({ klines, symbol, interval, hasMore: klines.length >= limit });
    } catch (error) {
        console.error('Klines error:', error.response?.data || error.message);
        res.status(500).json({ error: 'Failed to fetch klines' });
    }
});

// Get full chart data with positions and orders for a symbol (all users can view)
app.get('/api/bots/:id/chart-data', requireAuth, async (req, res) => {
    try {
        const bot = dbGet('SELECT * FROM bots WHERE id = ?', [req.params.id]);
        if (!bot) {
            return res.status(404).json({ error: 'Bot not found' });
        }

        if (!bot.binance_api_key || !bot.binance_api_secret) {
            return res.status(400).json({ error: 'Bot is not configured with Binance API' });
        }

        const symbol = req.query.symbol || bot.selected_symbol || 'BTCUSDT';
        const crypto = require('crypto');
        const baseUrl = 'https://fapi.binance.com';
        // Get Binance server time to avoid timestamp issues
        const timestamp = await getBinanceServerTime('futures');

        const createSignature = (queryString) => {
            return crypto.createHmac('sha256', bot.binance_api_secret).update(queryString).digest('hex');
        };

        const makeRequest = async (endpoint, params = {}) => {
            const queryString = new URLSearchParams({ ...params, timestamp }).toString();
            const signature = createSignature(queryString);
            const response = await axios.get(`${baseUrl}${endpoint}?${queryString}&signature=${signature}`, {
                headers: { 'X-MBX-APIKEY': bot.binance_api_key },
                timeout: 10000
            });
            return response.data;
        };

        // Fetch all data in parallel with error handling
        let account, openOrders, allOrders;
        try {
            [account, openOrders, allOrders] = await Promise.all([
                makeRequest('/fapi/v2/account'),
                makeRequest('/fapi/v1/openOrders', { symbol }),
                makeRequest('/fapi/v1/allOrders', { symbol, limit: 100 })
            ]);
        } catch (apiError) {
            console.error('Binance API error:', apiError.response?.data || apiError.message);
            return res.status(500).json({ error: apiError.response?.data?.msg || 'Failed to fetch data from Binance' });
        }

        // Get position for this symbol
        const position = account.positions?.find(p => p.symbol === symbol && parseFloat(p.positionAmt) !== 0);

        // Parse orders
        const limitOrders = openOrders.filter(o => o.type === 'LIMIT');
        const stopOrders = openOrders.filter(o => o.type.includes('STOP'));
        const takeProfitOrders = openOrders.filter(o => o.type.includes('TAKE_PROFIT'));
        const canceledOrders = allOrders.filter(o => o.status === 'CANCELED');

        // Save canceled orders to history (with error handling)
        let orderHistory = [];
        try {
            canceledOrders.forEach(o => {
                try {
                    const exists = dbGet('SELECT id FROM bot_order_history WHERE bot_id = ? AND order_id = ?', [bot.id, o.orderId]);
                    if (!exists) {
                        dbRun(`INSERT INTO bot_order_history (bot_id, order_id, symbol, side, type, price, stop_price, quantity, status, canceled_at)
                               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                            [bot.id, o.orderId, o.symbol, o.side, o.type, o.price, o.stopPrice, o.origQty, o.status, new Date(o.updateTime).toISOString()]
                        );
                    }
                } catch (dbErr) {
                    console.error('Error saving order history:', dbErr.message);
                }
            });

            // Get order history from database
            orderHistory = dbAll('SELECT * FROM bot_order_history WHERE bot_id = ? AND symbol = ? ORDER BY canceled_at DESC LIMIT 50', [bot.id, symbol]);
        } catch (historyError) {
            console.error('Order history error:', historyError.message);
        }

        res.json({
            symbol,
            account: {
                totalWalletBalance: parseFloat(account.totalWalletBalance) || 0,
                totalUnrealizedProfit: parseFloat(account.totalUnrealizedProfit) || 0,
                availableBalance: parseFloat(account.availableBalance) || 0
            },
            position: position ? {
                symbol: position.symbol,
                side: parseFloat(position.positionAmt) > 0 ? 'LONG' : 'SHORT',
                positionAmt: Math.abs(parseFloat(position.positionAmt)),
                entryPrice: parseFloat(position.entryPrice),
                markPrice: parseFloat(position.markPrice),
                unrealizedProfit: parseFloat(position.unrealizedProfit),
                leverage: position.leverage
            } : null,
            limitOrders: limitOrders.map(o => ({
                orderId: o.orderId,
                side: o.side,
                price: parseFloat(o.price),
                quantity: parseFloat(o.origQty),
                time: o.time
            })),
            stopOrders: stopOrders.map(o => ({
                orderId: o.orderId,
                side: o.side,
                stopPrice: parseFloat(o.stopPrice),
                price: parseFloat(o.price),
                quantity: parseFloat(o.origQty),
                type: o.type,
                time: o.time
            })),
            takeProfitOrders: takeProfitOrders.map(o => ({
                orderId: o.orderId,
                side: o.side,
                stopPrice: parseFloat(o.stopPrice),
                price: parseFloat(o.price),
                quantity: parseFloat(o.origQty),
                type: o.type,
                time: o.time
            })),
            canceledOrders: orderHistory.map(o => ({
                orderId: o.order_id,
                side: o.side,
                price: parseFloat(o.price),
                stopPrice: o.stop_price ? parseFloat(o.stop_price) : null,
                quantity: parseFloat(o.quantity),
                type: o.type,
                canceledAt: o.canceled_at
            })),
            displaySettings: JSON.parse(bot.display_settings || '{}')
        });
    } catch (error) {
        console.error('Chart data error:', error.response?.data || error.message);
        res.status(500).json({ error: error.response?.data?.msg || 'Failed to fetch chart data' });
    }
});

// Update bot selected symbol (Admin only)
app.patch('/api/bots/:id/symbol', requireAuth, requireRole('admin', 'moderator'), (req, res) => {
    try {
        const { symbol } = req.body;
        const bot = dbGet('SELECT * FROM bots WHERE id = ?', [req.params.id]);

        if (!bot) {
            return res.status(404).json({ error: 'Bot not found' });
        }

        dbRun('UPDATE bots SET selected_symbol = ? WHERE id = ?', [symbol, req.params.id]);
        res.json({ success: true, symbol });
    } catch (error) {
        console.error('Update symbol error:', error);
        res.status(500).json({ error: 'Failed to update symbol' });
    }
});

// Get available symbols for a bot (all users can view)
app.get('/api/bots/:id/symbols', requireAuth, async (req, res) => {
    try {
        const bot = dbGet('SELECT * FROM bots WHERE id = ?', [req.params.id]);
        if (!bot) {
            return res.status(404).json({ error: 'Bot not found' });
        }

        // Fetch exchange info to get all symbols
        const response = await axios.get('https://fapi.binance.com/fapi/v1/exchangeInfo');
        const symbols = response.data.symbols
            .filter(s => s.status === 'TRADING' && s.contractType === 'PERPETUAL')
            .map(s => ({
                symbol: s.symbol,
                baseAsset: s.baseAsset,
                quoteAsset: s.quoteAsset
            }))
            .sort((a, b) => a.symbol.localeCompare(b.symbol));

        res.json({ symbols, selected: bot.selected_symbol || 'BTCUSDT' });
    } catch (error) {
        console.error('Symbols error:', error);
        res.status(500).json({ error: 'Failed to fetch symbols' });
    }
});

// ==================== PROFILE ROUTES ====================

// Get user profile
app.get('/api/profile', requireAuth, (req, res) => {
    const user = dbGet(
        'SELECT id, email, full_name, phone, demo_balance, real_balance, active_account, created_at, is_verified, verification_level, role, avatar FROM users WHERE id = ?',
        [req.session.userId]
    );

    const paymentMethods = dbAll('SELECT * FROM payment_methods WHERE user_id = ?', [req.session.userId]);

    const activityLog = dbAll(
        'SELECT * FROM activity_log WHERE user_id = ? ORDER BY created_at DESC LIMIT 10',
        [req.session.userId]
    );

    const activeBalance = user.active_account === 'demo' ? (user.demo_balance || 0) : (user.real_balance || 0);

    res.json({
        user: {
            id: user.id,
            email: user.email,
            fullName: user.full_name,
            phone: user.phone,
            balance: activeBalance,
            demoBalance: user.demo_balance || 0,
            realBalance: user.real_balance || 0,
            activeAccount: user.active_account || 'demo',
            createdAt: user.created_at,
            isVerified: user.is_verified,
            verificationLevel: user.verification_level,
            role: user.role || 'user',
            avatar: user.avatar || null
        },
        paymentMethods,
        activityLog
    });
});

// Update profile
app.patch('/api/profile', requireAuth, (req, res) => {
    try {
        const { fullName, phone } = req.body;

        dbRun('UPDATE users SET full_name = ?, phone = ? WHERE id = ?', [fullName, phone, req.session.userId]);

        // Log activity
        dbRun(
            'INSERT INTO activity_log (user_id, action, details, ip_address) VALUES (?, ?, ?, ?)',
            [req.session.userId, 'Profile Updated', 'User updated profile information', getClientIP(req)]
        );

        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ error: 'Failed to update profile' });
    }
});

// Add payment method
app.post('/api/profile/payment-methods', requireAuth, (req, res) => {
    try {
        const { type, cardLastFour, expiryDate } = req.body;

        const result = dbRun(
            'INSERT INTO payment_methods (user_id, type, card_last_four, expiry_date) VALUES (?, ?, ?, ?)',
            [req.session.userId, type, cardLastFour, expiryDate]
        );

        res.json({
            success: true,
            paymentMethodId: result.lastInsertRowid
        });
    } catch (error) {
        res.status(500).json({ error: 'Failed to add payment method' });
    }
});

// Delete payment method
app.delete('/api/profile/payment-methods/:id', requireAuth, (req, res) => {
    try {
        dbRun('DELETE FROM payment_methods WHERE id = ? AND user_id = ?', [req.params.id, req.session.userId]);
        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ error: 'Failed to delete payment method' });
    }
});

// Get payment methods
app.get('/api/profile/payment-methods', requireAuth, (req, res) => {
    try {
        const methods = dbAll('SELECT * FROM payment_methods WHERE user_id = ?', [req.session.userId]);
        res.json(methods.map(m => ({
            id: m.id,
            type: m.type,
            cardLastFour: m.card_last_four,
            expiryDate: m.expiry_date,
            createdAt: m.created_at
        })));
    } catch (error) {
        res.status(500).json({ error: 'Failed to fetch payment methods' });
    }
});

// ==================== AVATAR ====================

// Upload avatar (stored as base64 in database)
app.post('/api/profile/avatar', requireAuth, (req, res) => {
    try {
        const { avatar } = req.body;

        if (!avatar) {
            return res.status(400).json({ error: 'No avatar provided' });
        }

        // Validate base64 image (should start with data:image/)
        if (!avatar.startsWith('data:image/')) {
            return res.status(400).json({ error: 'Invalid image format' });
        }

        // Check size (max 2MB base64)
        if (avatar.length > 2800000) {
            return res.status(400).json({ error: 'Image too large. Max 2MB' });
        }

        const userId = req.session.userId;
        console.log(`Saving avatar for user ${userId}, size: ${avatar.length} bytes`);

        // Save avatar as base64 in database
        db.run('UPDATE users SET avatar = ? WHERE id = ?', [avatar, userId]);
        saveDatabase();

        // Verify it was saved
        const verify = dbGet('SELECT avatar FROM users WHERE id = ?', [userId]);
        if (!verify?.avatar) {
            console.error('Avatar was not saved properly!');
            return res.status(500).json({ error: 'Failed to save avatar' });
        }

        console.log(`Avatar saved successfully for user ${userId}`);

        // Log activity
        dbRun(
            'INSERT INTO activity_log (user_id, action, details, ip_address) VALUES (?, ?, ?, ?)',
            [userId, 'Avatar updated', 'Profile picture changed', getClientIP(req)]
        );

        res.json({ success: true, avatar });
    } catch (error) {
        console.error('Avatar upload error:', error);
        res.status(500).json({ error: 'Failed to upload avatar' });
    }
});

// Get avatar
app.get('/api/profile/avatar', requireAuth, (req, res) => {
    try {
        const user = dbGet('SELECT avatar FROM users WHERE id = ?', [req.session.userId]);
        res.json({ avatar: user?.avatar || null });
    } catch (error) {
        res.status(500).json({ error: 'Failed to fetch avatar' });
    }
});

// Delete avatar
app.delete('/api/profile/avatar', requireAuth, (req, res) => {
    try {
        dbRun('UPDATE users SET avatar = NULL WHERE id = ?', [req.session.userId]);
        saveDatabase();
        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ error: 'Failed to delete avatar' });
    }
});

// ==================== FAUCET (TEST FUNDS) ====================

// Get faucet status
app.get('/api/faucet/status', requireAuth, (req, res) => {
    try {
        // Check how much was claimed in last 24 hours
        const claimed = dbGet(`
            SELECT COALESCE(SUM(amount), 0) as total
            FROM transactions
            WHERE user_id = ?
            AND type = 'faucet'
            AND created_at > ?
        `, [req.session.userId, getLocalTimeAgo(24)]);

        const totalClaimed = claimed ? claimed.total : 0;
        const remaining = Math.max(0, 100 - totalClaimed);

        res.json({
            claimedLast24h: totalClaimed,
            remaining: remaining,
            maxPerDay: 100,
            canClaim: remaining > 0
        });
    } catch (error) {
        res.status(500).json({ error: 'Failed to get faucet status' });
    }
});

// Claim test funds (demo account only)
app.post('/api/faucet/claim', requireAuth, (req, res) => {
    try {
        const { amount, currency } = req.body;
        const claimAmount = parseFloat(amount);

        if (!claimAmount || claimAmount <= 0 || claimAmount > 100) {
            return res.status(400).json({ error: 'Invalid amount (1-100)' });
        }

        // Check 24h limit
        const claimed = dbGet(`
            SELECT COALESCE(SUM(amount), 0) as total
            FROM transactions
            WHERE user_id = ?
            AND type = 'faucet'
            AND account_type = 'demo'
            AND created_at > ?
        `, [req.session.userId, getLocalTimeAgo(24)]);

        const totalClaimed = claimed ? claimed.total : 0;
        const remaining = 100 - totalClaimed;

        if (claimAmount > remaining) {
            return res.status(400).json({
                error: `Limit exceeded. You can claim max $${remaining.toFixed(2)} more today.`
            });
        }

        // Add transaction (always demo for faucet)
        dbRun(
            'INSERT INTO transactions (user_id, type, currency, amount, usd_value, status, account_type) VALUES (?, ?, ?, ?, ?, ?, ?)',
            [req.session.userId, 'faucet', currency || 'USDT', claimAmount, claimAmount, 'completed', 'demo']
        );

        // Update demo balance
        dbRun('UPDATE users SET demo_balance = demo_balance + ? WHERE id = ?', [claimAmount, req.session.userId]);

        // Log activity
        dbRun(
            'INSERT INTO activity_log (user_id, action, details, ip_address) VALUES (?, ?, ?, ?)',
            [req.session.userId, 'Faucet Claim', `Claimed $${claimAmount} ${currency || 'USDT'} (Demo)`, getClientIP(req)]
        );

        const user = dbGet('SELECT demo_balance FROM users WHERE id = ?', [req.session.userId]);

        res.json({
            success: true,
            claimed: claimAmount,
            currency: currency || 'USDT',
            newBalance: user.demo_balance,
            remainingToday: remaining - claimAmount
        });
    } catch (error) {
        console.error('Faucet error:', error);
        res.status(500).json({ error: 'Failed to claim funds' });
    }
});

// Get transactions
app.get('/api/transactions', requireAuth, (req, res) => {
    try {
        const user = dbGet('SELECT active_account FROM users WHERE id = ?', [req.session.userId]);
        const accountType = user.active_account || 'demo';
        const limit = parseInt(req.query.limit) || 50;

        const transactions = dbAll(`
            SELECT * FROM transactions
            WHERE user_id = ? AND account_type = ?
            ORDER BY created_at DESC
            LIMIT ?
        `, [req.session.userId, accountType, limit]);

        res.json(transactions.map(tx => ({
            id: tx.id,
            type: tx.type,
            currency: tx.currency,
            amount: tx.amount,
            usdValue: tx.usd_value,
            status: tx.status,
            accountType: tx.account_type,
            createdAt: tx.created_at
        })));
    } catch (error) {
        res.status(500).json({ error: 'Failed to fetch transactions' });
    }
});

// Get activity log
app.get('/api/activity', requireAuth, (req, res) => {
    try {
        const limit = parseInt(req.query.limit) || 20;
        const activities = dbAll(`
            SELECT * FROM activity_log
            WHERE user_id = ?
            ORDER BY created_at DESC
            LIMIT ?
        `, [req.session.userId, limit]);

        res.json(activities.map(a => ({
            id: a.id,
            action: a.action,
            details: a.details,
            ipAddress: a.ip_address,
            createdAt: a.created_at
        })));
    } catch (error) {
        res.status(500).json({ error: 'Failed to fetch activity' });
    }
});

// ==================== ADMIN ROUTES ====================

// Get admin stats
app.get('/api/admin/stats', requireAuth, requireRole('admin', 'moderator'), (req, res) => {
    try {
        const totalUsers = dbGet('SELECT COUNT(*) as count FROM users');
        const activeUsers = dbGet('SELECT COUNT(*) as count FROM users WHERE last_login > ?', [getLocalTimeDaysAgo(7)]);
        const bannedUsers = dbGet('SELECT COUNT(*) as count FROM users WHERE is_banned = 1');
        const totalTransactions = dbGet('SELECT COUNT(*) as count FROM transactions');
        const totalBots = dbGet('SELECT COUNT(*) as count FROM bots');
        const activeBots = dbGet('SELECT COUNT(*) as count FROM bots WHERE is_active = 1');

        // Recent registrations (last 30 days)
        const recentRegistrations = dbGet('SELECT COUNT(*) as count FROM users WHERE created_at > ?', [getLocalTimeDaysAgo(30)]);

        // Total volume
        const totalVolume = dbGet('SELECT COALESCE(SUM(usd_value), 0) as total FROM transactions');

        res.json({
            totalUsers: totalUsers?.count || 0,
            activeUsers: activeUsers?.count || 0,
            bannedUsers: bannedUsers?.count || 0,
            totalTransactions: totalTransactions?.count || 0,
            totalBots: totalBots?.count || 0,
            activeBots: activeBots?.count || 0,
            recentRegistrations: recentRegistrations?.count || 0,
            totalVolume: totalVolume?.total || 0
        });
    } catch (error) {
        console.error('Admin stats error:', error);
        res.status(500).json({ error: 'Failed to fetch admin stats' });
    }
});

// Get maintenance mode status
app.get('/api/admin/maintenance', requireAuth, requireRole('admin', 'moderator'), (req, res) => {
    res.json({
        enabled: siteSettings.maintenanceMode,
        message: siteSettings.maintenanceMessage,
        enabledBy: siteSettings.maintenanceEnabledBy,
        enabledAt: siteSettings.maintenanceEnabledAt
    });
});

// Toggle maintenance mode
app.post('/api/admin/maintenance', requireAuth, requireRole('admin', 'moderator'), (req, res) => {
    try {
        const { enabled, message } = req.body;
        const user = dbGet('SELECT full_name, email FROM users WHERE id = ?', [req.session.userId]);

        siteSettings.maintenanceMode = !!enabled;

        if (message) {
            siteSettings.maintenanceMessage = message;
        }

        if (enabled) {
            siteSettings.maintenanceEnabledBy = user?.full_name || user?.email || 'Unknown';
            siteSettings.maintenanceEnabledAt = getLocalTime();
        } else {
            siteSettings.maintenanceEnabledBy = null;
            siteSettings.maintenanceEnabledAt = null;
        }

        saveSettings();

        // Log admin action
        logAdminAction(
            req.session.userId,
            enabled ? 'maintenance_enabled' : 'maintenance_disabled',
            'system',
            null,
            message || null,
            getClientIP(req)
        );

        console.log(`Maintenance mode ${enabled ? 'ENABLED' : 'DISABLED'} by ${user?.email}`);

        res.json({
            success: true,
            enabled: siteSettings.maintenanceMode,
            message: siteSettings.maintenanceMessage
        });
    } catch (error) {
        console.error('Maintenance toggle error:', error);
        res.status(500).json({ error: 'Failed to toggle maintenance mode' });
    }
});

// Get all users (admin)
app.get('/api/admin/users', requireAuth, requireRole('admin', 'moderator'), (req, res) => {
    try {
        const page = parseInt(req.query.page) || 1;
        const limit = parseInt(req.query.limit) || 20;
        const offset = (page - 1) * limit;
        const search = req.query.search || '';

        let query = `
            SELECT id, email, full_name, phone, demo_balance, real_balance, role, is_banned, ban_reason, created_at, last_login, is_verified
            FROM users
        `;
        let countQuery = 'SELECT COUNT(*) as count FROM users';
        let params = [];

        if (search) {
            query += ' WHERE email LIKE ? OR full_name LIKE ?';
            countQuery += ' WHERE email LIKE ? OR full_name LIKE ?';
            params = [`%${search}%`, `%${search}%`];
        }

        query += ' ORDER BY created_at DESC LIMIT ? OFFSET ?';

        const totalResult = dbGet(countQuery, params);
        const users = dbAll(query, [...params, limit, offset]);

        res.json({
            users: users.map(u => ({
                id: u.id,
                email: u.email,
                fullName: u.full_name,
                phone: u.phone,
                demoBalance: u.demo_balance,
                realBalance: u.real_balance,
                role: u.role || 'user',
                isBanned: !!u.is_banned,
                banReason: u.ban_reason,
                createdAt: u.created_at,
                lastLogin: u.last_login,
                isVerified: !!u.is_verified
            })),
            total: totalResult?.count || 0,
            page,
            totalPages: Math.ceil((totalResult?.count || 0) / limit)
        });
    } catch (error) {
        console.error('Admin users error:', error);
        res.status(500).json({ error: 'Failed to fetch users' });
    }
});

// Get single user details (admin)
app.get('/api/admin/users/:id', requireAuth, requireRole('admin', 'moderator'), (req, res) => {
    try {
        const user = dbGet(`
            SELECT id, email, full_name, phone, demo_balance, real_balance, role, is_banned, ban_reason, created_at, last_login, is_verified, verification_level
            FROM users WHERE id = ?
        `, [req.params.id]);

        if (!user) {
            return res.status(404).json({ error: 'User not found' });
        }

        // Get user's recent activity
        const activity = dbAll('SELECT * FROM activity_log WHERE user_id = ? ORDER BY created_at DESC LIMIT 20', [req.params.id]);

        // Get user's transactions
        const transactions = dbAll('SELECT * FROM transactions WHERE user_id = ? ORDER BY created_at DESC LIMIT 20', [req.params.id]);

        // Get user's bots
        const bots = dbAll('SELECT * FROM bots WHERE user_id = ?', [req.params.id]);

        res.json({
            user: {
                id: user.id,
                email: user.email,
                fullName: user.full_name,
                phone: user.phone,
                demoBalance: user.demo_balance,
                realBalance: user.real_balance,
                role: user.role || 'user',
                isBanned: !!user.is_banned,
                banReason: user.ban_reason,
                createdAt: user.created_at,
                lastLogin: user.last_login,
                isVerified: !!user.is_verified,
                verificationLevel: user.verification_level
            },
            activity,
            transactions,
            bots
        });
    } catch (error) {
        console.error('Admin user details error:', error);
        res.status(500).json({ error: 'Failed to fetch user details' });
    }
});

// Update user (admin)
app.patch('/api/admin/users/:id', requireAuth, requireRole('admin'), (req, res) => {
    try {
        const { fullName, phone, demoBalance, realBalance } = req.body;
        const userId = req.params.id;

        const user = dbGet('SELECT * FROM users WHERE id = ?', [userId]);
        if (!user) {
            return res.status(404).json({ error: 'User not found' });
        }

        const updates = [];
        const params = [];

        if (fullName !== undefined) {
            updates.push('full_name = ?');
            params.push(fullName);
        }
        if (phone !== undefined) {
            updates.push('phone = ?');
            params.push(phone);
        }
        if (demoBalance !== undefined) {
            updates.push('demo_balance = ?');
            params.push(demoBalance);
        }
        if (realBalance !== undefined) {
            updates.push('real_balance = ?');
            params.push(realBalance);
        }

        if (updates.length > 0) {
            params.push(userId);
            dbRun(`UPDATE users SET ${updates.join(', ')} WHERE id = ?`, params);

            logAdminAction(req.session.userId, 'user_updated', 'user', userId, JSON.stringify(req.body), getClientIP(req));
        }

        res.json({ success: true });
    } catch (error) {
        console.error('Admin update user error:', error);
        res.status(500).json({ error: 'Failed to update user' });
    }
});

// Change user role (admin only)
app.patch('/api/admin/users/:id/role', requireAuth, requireRole('admin'), (req, res) => {
    try {
        const { role } = req.body;
        const userId = parseInt(req.params.id);

        if (!['user', 'moderator', 'admin'].includes(role)) {
            return res.status(400).json({ error: 'Invalid role' });
        }

        const targetUser = dbGet('SELECT * FROM users WHERE id = ?', [userId]);
        if (!targetUser) {
            return res.status(404).json({ error: 'User not found' });
        }

        // Prevent admin from demoting themselves
        if (userId === req.session.userId && role !== 'admin') {
            return res.status(400).json({ error: 'You cannot demote yourself' });
        }

        dbRun('UPDATE users SET role = ? WHERE id = ?', [role, userId]);

        logAdminAction(req.session.userId, 'role_changed', 'user', userId, `Role changed to: ${role}`, getClientIP(req));

        res.json({ success: true, newRole: role });
    } catch (error) {
        console.error('Admin change role error:', error);
        res.status(500).json({ error: 'Failed to change role' });
    }
});

// Ban user
app.post('/api/admin/users/:id/ban', requireAuth, requireRole('admin', 'moderator'), (req, res) => {
    try {
        const { reason } = req.body;
        const userId = parseInt(req.params.id);

        const targetUser = dbGet('SELECT * FROM users WHERE id = ?', [userId]);
        if (!targetUser) {
            return res.status(404).json({ error: 'User not found' });
        }

        // Prevent banning admins
        if (targetUser.role === 'admin') {
            return res.status(400).json({ error: 'Cannot ban administrators' });
        }

        // Prevent banning yourself
        if (userId === req.session.userId) {
            return res.status(400).json({ error: 'You cannot ban yourself' });
        }

        dbRun('UPDATE users SET is_banned = 1, ban_reason = ? WHERE id = ?', [reason || 'No reason provided', userId]);

        logAdminAction(req.session.userId, 'user_banned', 'user', userId, `Reason: ${reason || 'No reason provided'}`, getClientIP(req));

        res.json({ success: true });
    } catch (error) {
        console.error('Admin ban user error:', error);
        res.status(500).json({ error: 'Failed to ban user' });
    }
});

// Unban user
app.post('/api/admin/users/:id/unban', requireAuth, requireRole('admin', 'moderator'), (req, res) => {
    try {
        const userId = parseInt(req.params.id);

        const targetUser = dbGet('SELECT * FROM users WHERE id = ?', [userId]);
        if (!targetUser) {
            return res.status(404).json({ error: 'User not found' });
        }

        dbRun('UPDATE users SET is_banned = 0, ban_reason = NULL WHERE id = ?', [userId]);

        logAdminAction(req.session.userId, 'user_unbanned', 'user', userId, null, getClientIP(req));

        res.json({ success: true });
    } catch (error) {
        console.error('Admin unban user error:', error);
        res.status(500).json({ error: 'Failed to unban user' });
    }
});

// Get user permissions
app.get('/api/admin/users/:id/permissions', requireAuth, requireRole('admin'), (req, res) => {
    try {
        const permissions = dbAll(`
            SELECT p.id, p.name, p.description, up.granted_at, u.email as granted_by_email
            FROM user_permissions up
            JOIN permissions p ON up.permission_id = p.id
            LEFT JOIN users u ON up.granted_by = u.id
            WHERE up.user_id = ?
        `, [req.params.id]);

        const allPermissions = dbAll('SELECT * FROM permissions');

        res.json({
            userPermissions: permissions,
            allPermissions
        });
    } catch (error) {
        console.error('Admin get permissions error:', error);
        res.status(500).json({ error: 'Failed to fetch permissions' });
    }
});

// Grant permission to user
app.post('/api/admin/users/:id/permissions', requireAuth, requireRole('admin'), (req, res) => {
    try {
        const { permissionId } = req.body;
        const userId = parseInt(req.params.id);

        // Check if already granted
        const existing = dbGet('SELECT * FROM user_permissions WHERE user_id = ? AND permission_id = ?', [userId, permissionId]);
        if (existing) {
            return res.status(400).json({ error: 'Permission already granted' });
        }

        dbRun('INSERT INTO user_permissions (user_id, permission_id, granted_by) VALUES (?, ?, ?)',
            [userId, permissionId, req.session.userId]);

        logAdminAction(req.session.userId, 'permission_granted', 'user', userId, `Permission ID: ${permissionId}`, getClientIP(req));

        res.json({ success: true });
    } catch (error) {
        console.error('Admin grant permission error:', error);
        res.status(500).json({ error: 'Failed to grant permission' });
    }
});

// Revoke permission from user
app.delete('/api/admin/users/:id/permissions/:permissionId', requireAuth, requireRole('admin'), (req, res) => {
    try {
        const userId = parseInt(req.params.id);
        const permissionId = parseInt(req.params.permissionId);

        dbRun('DELETE FROM user_permissions WHERE user_id = ? AND permission_id = ?', [userId, permissionId]);

        logAdminAction(req.session.userId, 'permission_revoked', 'user', userId, `Permission ID: ${permissionId}`, getClientIP(req));

        res.json({ success: true });
    } catch (error) {
        console.error('Admin revoke permission error:', error);
        res.status(500).json({ error: 'Failed to revoke permission' });
    }
});

// Get all transactions (admin)
app.get('/api/admin/transactions', requireAuth, requireRole('admin', 'moderator'), (req, res) => {
    try {
        const page = parseInt(req.query.page) || 1;
        const limit = parseInt(req.query.limit) || 50;
        const offset = (page - 1) * limit;
        const userId = req.query.userId;

        let query = `
            SELECT t.*, u.email, u.full_name
            FROM transactions t
            JOIN users u ON t.user_id = u.id
        `;
        let countQuery = 'SELECT COUNT(*) as count FROM transactions';
        let params = [];

        if (userId) {
            query += ' WHERE t.user_id = ?';
            countQuery += ' WHERE user_id = ?';
            params.push(userId);
        }

        query += ' ORDER BY t.created_at DESC LIMIT ? OFFSET ?';

        const totalResult = dbGet(countQuery, params);
        const transactions = dbAll(query, [...params, limit, offset]);

        res.json({
            transactions: transactions.map(t => ({
                id: t.id,
                userId: t.user_id,
                userEmail: t.email,
                userName: t.full_name,
                type: t.type,
                currency: t.currency,
                amount: t.amount,
                usdValue: t.usd_value,
                status: t.status,
                accountType: t.account_type,
                createdAt: t.created_at
            })),
            total: totalResult?.count || 0,
            page,
            totalPages: Math.ceil((totalResult?.count || 0) / limit)
        });
    } catch (error) {
        console.error('Admin transactions error:', error);
        res.status(500).json({ error: 'Failed to fetch transactions' });
    }
});

// Get all bots (admin)
app.get('/api/admin/bots', requireAuth, requireRole('admin', 'moderator'), (req, res) => {
    try {
        const bots = dbAll(`
            SELECT b.*, u.email, u.full_name
            FROM bots b
            JOIN users u ON b.user_id = u.id
            ORDER BY b.created_at DESC
        `);

        res.json({
            bots: bots.map(b => ({
                id: b.id,
                userId: b.user_id,
                userEmail: b.email,
                userName: b.full_name,
                name: b.name,
                type: b.type,
                pair: b.pair,
                investment: b.investment,
                profit: b.profit,
                isActive: !!b.is_active,
                createdAt: b.created_at
            }))
        });
    } catch (error) {
        console.error('Admin bots error:', error);
        res.status(500).json({ error: 'Failed to fetch bots' });
    }
});

// Toggle bot status (admin)
app.patch('/api/admin/bots/:id', requireAuth, requireRole('admin'), (req, res) => {
    try {
        const { isActive } = req.body;
        const botId = req.params.id;

        dbRun('UPDATE bots SET is_active = ? WHERE id = ?', [isActive ? 1 : 0, botId]);

        logAdminAction(req.session.userId, 'bot_toggled', 'bot', botId, `Set to: ${isActive ? 'active' : 'inactive'}`, getClientIP(req));

        res.json({ success: true });
    } catch (error) {
        console.error('Admin toggle bot error:', error);
        res.status(500).json({ error: 'Failed to toggle bot' });
    }
});

// Delete bot (admin)
app.delete('/api/admin/bots/:id', requireAuth, requireRole('admin'), (req, res) => {
    try {
        const botId = req.params.id;

        dbRun('DELETE FROM bots WHERE id = ?', [botId]);

        logAdminAction(req.session.userId, 'bot_deleted', 'bot', botId, null, getClientIP(req));

        res.json({ success: true });
    } catch (error) {
        console.error('Admin delete bot error:', error);
        res.status(500).json({ error: 'Failed to delete bot' });
    }
});

// Get audit logs
app.get('/api/admin/audit-logs', requireAuth, requireRole('admin', 'moderator'), (req, res) => {
    try {
        const page = parseInt(req.query.page) || 1;
        const limit = parseInt(req.query.limit) || 50;
        const offset = (page - 1) * limit;

        const totalResult = dbGet('SELECT COUNT(*) as count FROM admin_audit_log');
        const logs = dbAll(`
            SELECT l.*, u.email as admin_email, u.full_name as admin_name
            FROM admin_audit_log l
            JOIN users u ON l.admin_id = u.id
            ORDER BY l.created_at DESC
            LIMIT ? OFFSET ?
        `, [limit, offset]);

        res.json({
            logs: logs.map(l => ({
                id: l.id,
                adminId: l.admin_id,
                adminEmail: l.admin_email,
                adminName: l.admin_name,
                action: l.action,
                targetType: l.target_type,
                targetId: l.target_id,
                details: l.details,
                ipAddress: l.ip_address,
                createdAt: l.created_at
            })),
            total: totalResult?.count || 0,
            page,
            totalPages: Math.ceil((totalResult?.count || 0) / limit)
        });
    } catch (error) {
        console.error('Admin audit logs error:', error);
        res.status(500).json({ error: 'Failed to fetch audit logs' });
    }
});

// ==================== NEWS ROUTES ====================

// Get all news (public - for news page)
app.get('/api/news', (req, res) => {
    try {
        const { category, limit = 50 } = req.query;

        let sql = `
            SELECT n.*, u.full_name as author_name
            FROM news n
            LEFT JOIN users u ON n.created_by = u.id
            WHERE n.is_published = 1
        `;
        const params = [];

        if (category && category !== 'all') {
            sql += ' AND n.category = ?';
            params.push(category);
        }

        sql += ' ORDER BY n.created_at DESC LIMIT ?';
        params.push(parseInt(limit));

        const news = dbAll(sql, params);

        res.json({
            news: news.map(n => ({
                id: n.id,
                title: n.title,
                excerpt: n.excerpt,
                content: n.content,
                category: n.category,
                imageUrl: n.image_url,
                authorName: n.author_name,
                createdAt: n.created_at,
                time: formatTimeAgo(n.created_at)
            }))
        });
    } catch (error) {
        console.error('Get news error:', error);
        res.status(500).json({ error: 'Failed to fetch news' });
    }
});

// Get single news item (public)
app.get('/api/news/:id', (req, res) => {
    try {
        const { id } = req.params;
        const news = dbGet(`
            SELECT n.*, u.full_name as author_name
            FROM news n
            LEFT JOIN users u ON n.created_by = u.id
            WHERE n.id = ? AND n.is_published = 1
        `, [id]);

        if (!news) {
            return res.status(404).json({ error: 'News not found' });
        }

        res.json({
            id: news.id,
            title: news.title,
            excerpt: news.excerpt,
            content: news.content,
            category: news.category,
            imageUrl: news.image_url,
            authorName: news.author_name,
            createdAt: news.created_at
        });
    } catch (error) {
        console.error('Get news item error:', error);
        res.status(500).json({ error: 'Failed to fetch news item' });
    }
});

// Admin: Get all news (including unpublished)
app.get('/api/admin/news', requireAuth, requireRole('admin', 'moderator'), (req, res) => {
    try {
        const page = parseInt(req.query.page) || 1;
        const limit = parseInt(req.query.limit) || 20;
        const offset = (page - 1) * limit;

        const totalResult = dbGet('SELECT COUNT(*) as count FROM news');
        const news = dbAll(`
            SELECT n.*, u.full_name as author_name, u.email as author_email
            FROM news n
            LEFT JOIN users u ON n.created_by = u.id
            ORDER BY n.created_at DESC
            LIMIT ? OFFSET ?
        `, [limit, offset]);

        res.json({
            news: news.map(n => ({
                id: n.id,
                title: n.title,
                excerpt: n.excerpt,
                category: n.category,
                isPublished: !!n.is_published,
                authorName: n.author_name,
                authorEmail: n.author_email,
                createdAt: n.created_at
            })),
            total: totalResult?.count || 0,
            page,
            totalPages: Math.ceil((totalResult?.count || 0) / limit)
        });
    } catch (error) {
        console.error('Admin get news error:', error);
        res.status(500).json({ error: 'Failed to fetch news' });
    }
});

// Admin: Create news
app.post('/api/admin/news', requireAuth, requireRole('admin', 'moderator'), (req, res) => {
    try {
        const { title, excerpt, content, category, imageUrl, isPublished } = req.body;

        if (!title || !title.trim()) {
            return res.status(400).json({ error: 'Title is required' });
        }

        if (!category) {
            return res.status(400).json({ error: 'Category is required' });
        }

        const validCategories = ['update', 'market', 'alert', 'feature'];
        if (!validCategories.includes(category)) {
            return res.status(400).json({ error: 'Invalid category' });
        }

        const result = dbRun(`
            INSERT INTO news (title, excerpt, content, category, image_url, is_published, created_by)
            VALUES (?, ?, ?, ?, ?, ?, ?)
        `, [
            title.trim(),
            excerpt?.trim() || null,
            content?.trim() || null,
            category,
            imageUrl?.trim() || null,
            isPublished !== false ? 1 : 0,
            req.session.userId
        ]);

        // Log admin action
        logAdminAction(req.session.userId, 'create_news', 'news', result.lastInsertRowid, `Created news: ${title}`, getClientIP(req));

        res.json({
            success: true,
            newsId: result.lastInsertRowid,
            message: 'News created successfully'
        });
    } catch (error) {
        console.error('Create news error:', error);
        res.status(500).json({ error: 'Failed to create news' });
    }
});

// Admin: Update news
app.patch('/api/admin/news/:id', requireAuth, requireRole('admin', 'moderator'), (req, res) => {
    try {
        const { id } = req.params;
        const { title, excerpt, content, category, imageUrl, isPublished } = req.body;

        const existing = dbGet('SELECT id FROM news WHERE id = ?', [id]);
        if (!existing) {
            return res.status(404).json({ error: 'News not found' });
        }

        const updates = [];
        const params = [];

        if (title !== undefined) {
            updates.push('title = ?');
            params.push(title.trim());
        }
        if (excerpt !== undefined) {
            updates.push('excerpt = ?');
            params.push(excerpt?.trim() || null);
        }
        if (content !== undefined) {
            updates.push('content = ?');
            params.push(content?.trim() || null);
        }
        if (category !== undefined) {
            const validCategories = ['update', 'market', 'alert', 'feature'];
            if (!validCategories.includes(category)) {
                return res.status(400).json({ error: 'Invalid category' });
            }
            updates.push('category = ?');
            params.push(category);
        }
        if (imageUrl !== undefined) {
            updates.push('image_url = ?');
            params.push(imageUrl?.trim() || null);
        }
        if (isPublished !== undefined) {
            updates.push('is_published = ?');
            params.push(isPublished ? 1 : 0);
        }

        if (updates.length === 0) {
            return res.status(400).json({ error: 'No fields to update' });
        }

        updates.push('updated_at = ?');
        params.push(getLocalTime());
        params.push(id);

        dbRun(`UPDATE news SET ${updates.join(', ')} WHERE id = ?`, params);

        // Log admin action
        logAdminAction(req.session.userId, 'update_news', 'news', id, `Updated news ID ${id}`, getClientIP(req));

        res.json({ success: true, message: 'News updated successfully' });
    } catch (error) {
        console.error('Update news error:', error);
        res.status(500).json({ error: 'Failed to update news' });
    }
});

// Admin: Delete news
app.delete('/api/admin/news/:id', requireAuth, requireRole('admin', 'moderator'), (req, res) => {
    try {
        const { id } = req.params;

        const existing = dbGet('SELECT id, title FROM news WHERE id = ?', [id]);
        if (!existing) {
            return res.status(404).json({ error: 'News not found' });
        }

        dbRun('DELETE FROM news WHERE id = ?', [id]);

        // Log admin action
        logAdminAction(req.session.userId, 'delete_news', 'news', id, `Deleted news: ${existing.title}`, getClientIP(req));

        res.json({ success: true, message: 'News deleted successfully' });
    } catch (error) {
        console.error('Delete news error:', error);
        res.status(500).json({ error: 'Failed to delete news' });
    }
});

// ==================== ADMIN SUBSCRIPTION MANAGEMENT ====================

// Get all users with subscription info
app.get('/api/admin/subscriptions', requireAuth, requireRole('admin', 'moderator'), (req, res) => {
    try {
        const page = parseInt(req.query.page) || 1;
        const limit = parseInt(req.query.limit) || 20;
        const offset = (page - 1) * limit;
        const search = req.query.search || '';

        let query = `
            SELECT id, email, full_name, subscription_plan, subscription_expires_at, created_at, is_banned
            FROM users
            WHERE 1=1
        `;
        let countQuery = 'SELECT COUNT(*) as count FROM users WHERE 1=1';
        const params = [];

        if (search) {
            query += ` AND (email LIKE ? OR full_name LIKE ?)`;
            countQuery += ` AND (email LIKE ? OR full_name LIKE ?)`;
            params.push(`%${search}%`, `%${search}%`);
        }

        const totalResult = dbGet(countQuery, params);
        const total = totalResult?.count || 0;
        const totalPages = Math.ceil(total / limit);

        query += ` ORDER BY subscription_expires_at DESC NULLS LAST, id DESC LIMIT ? OFFSET ?`;
        params.push(limit, offset);

        const users = dbAll(query, params);

        res.json({
            users: users.map(u => ({
                id: u.id,
                email: u.email,
                fullName: u.full_name,
                subscriptionPlan: u.subscription_plan || 'free',
                subscriptionExpiresAt: u.subscription_expires_at,
                createdAt: u.created_at,
                isBanned: u.is_banned === 1
            })),
            page,
            totalPages,
            total
        });
    } catch (error) {
        console.error('Get subscriptions error:', error);
        res.status(500).json({ error: 'Failed to get subscriptions' });
    }
});

// Grant subscription to user (admin only)
app.post('/api/admin/users/:id/subscription', requireAuth, requireRole('admin'), (req, res) => {
    try {
        const { id } = req.params;
        const { plan, days } = req.body;

        if (!plan || !['free', 'pro', 'enterprise'].includes(plan)) {
            return res.status(400).json({ error: 'Invalid plan. Must be: free, pro, or enterprise' });
        }

        const user = dbGet('SELECT id, email, full_name, subscription_plan FROM users WHERE id = ?', [id]);
        if (!user) {
            return res.status(404).json({ error: 'User not found' });
        }

        let expiresAt = null;
        if (plan !== 'free') {
            const daysToAdd = parseInt(days) || 30;
            const now = new Date();

            // If user already has an active subscription, extend it
            const currentExpires = dbGet('SELECT subscription_expires_at FROM users WHERE id = ?', [id]);
            let startDate = now;
            if (currentExpires?.subscription_expires_at) {
                const expDate = new Date(currentExpires.subscription_expires_at);
                if (expDate > now) {
                    startDate = expDate;
                }
            }

            expiresAt = new Date(startDate.getTime() + daysToAdd * 24 * 60 * 60 * 1000).toISOString();
        }

        dbRun('UPDATE users SET subscription_plan = ?, subscription_expires_at = ? WHERE id = ?', [
            plan,
            expiresAt,
            id
        ]);
        saveDatabase();

        // Create notification for user
        createNotification(
            id,
            'system',
            'Subscription Updated',
            plan === 'free'
                ? 'Your subscription has been cancelled by administrator.'
                : `You have been granted a ${plan.toUpperCase()} subscription for ${days || 30} days.`
        );

        // Log admin action
        logAdminAction(
            req.session.userId,
            'grant_subscription',
            'user',
            parseInt(id),
            `Granted ${plan} subscription (${days || 30} days) to ${user.email}`,
            getClientIP(req)
        );

        res.json({
            success: true,
            message: `Subscription ${plan} granted successfully`,
            subscription: {
                plan,
                expiresAt
            }
        });
    } catch (error) {
        console.error('Grant subscription error:', error);
        res.status(500).json({ error: 'Failed to grant subscription' });
    }
});

// Revoke/cancel subscription (admin only)
app.delete('/api/admin/users/:id/subscription', requireAuth, requireRole('admin'), (req, res) => {
    try {
        const { id } = req.params;

        const user = dbGet('SELECT id, email, subscription_plan FROM users WHERE id = ?', [id]);
        if (!user) {
            return res.status(404).json({ error: 'User not found' });
        }

        if (user.subscription_plan === 'free') {
            return res.status(400).json({ error: 'User already has free plan' });
        }

        dbRun('UPDATE users SET subscription_plan = ?, subscription_expires_at = NULL WHERE id = ?', [
            'free',
            id
        ]);
        saveDatabase();

        // Create notification for user
        createNotification(
            id,
            'system',
            'Subscription Cancelled',
            'Your subscription has been cancelled by administrator.'
        );

        // Log admin action
        logAdminAction(
            req.session.userId,
            'revoke_subscription',
            'user',
            parseInt(id),
            `Revoked ${user.subscription_plan} subscription from ${user.email}`,
            getClientIP(req)
        );

        res.json({
            success: true,
            message: 'Subscription revoked successfully'
        });
    } catch (error) {
        console.error('Revoke subscription error:', error);
        res.status(500).json({ error: 'Failed to revoke subscription' });
    }
});

// Helper function to format time ago
function formatTimeAgo(dateString) {
    if (!dateString) return '';
    const now = new Date();
    const date = new Date(dateString);
    const diff = now - date;

    const minutes = Math.floor(diff / 60000);
    const hours = Math.floor(diff / 3600000);
    const days = Math.floor(diff / 86400000);

    if (minutes < 60) {
        return minutes <= 1 ? 'Just now' : `${minutes} minutes ago`;
    } else if (hours < 24) {
        return hours === 1 ? '1 hour ago' : `${hours} hours ago`;
    } else if (days < 7) {
        return days === 1 ? '1 day ago' : `${days} days ago`;
    } else {
        return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
    }
}

// ==================== PAGE ROUTES ====================

// Serve HTML pages
app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, '..', 'page', 'index.html'));
});

app.get('/login', (req, res) => {
    res.sendFile(path.join(__dirname, '..', 'page', 'reglogin.html'));
});

app.get('/register', (req, res) => {
    res.sendFile(path.join(__dirname, '..', 'page', 'reglogin.html'));
});

app.get('/dashboard', (req, res) => {
    res.sendFile(path.join(__dirname, '..', 'page', 'datedos.html'));
});

app.get('/portfolio', (req, res) => {
    res.sendFile(path.join(__dirname, '..', 'page', 'portfolio.html'));
});

app.get('/bots', (req, res) => {
    res.sendFile(path.join(__dirname, '..', 'page', 'bots.html'));
});

app.get('/profile', (req, res) => {
    res.sendFile(path.join(__dirname, '..', 'page', 'porfile.html'));
});

app.get('/admin', (req, res) => {
    res.sendFile(path.join(__dirname, '..', 'page', 'admin.html'));
});

app.get('/bot/:id', (req, res) => {
    res.sendFile(path.join(__dirname, '..', 'page', 'bot-detail.html'));
});

app.get('/news', (req, res) => {
    res.sendFile(path.join(__dirname, '..', 'page', 'news.html'));
});

app.get('/subscriptions', (req, res) => {
    res.sendFile(path.join(__dirname, '..', 'page', 'subscriptions.html'));
});

// ==================== NOTIFICATIONS ROUTES ====================

// Get all notifications for current user
app.get('/api/notifications', requireAuth, (req, res) => {
    try {
        const notifications = dbAll(
            'SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 50',
            [req.session.userId]
        );

        const unreadCount = dbGet(
            'SELECT COUNT(*) as count FROM notifications WHERE user_id = ? AND is_read = 0',
            [req.session.userId]
        );

        res.json({
            notifications,
            unreadCount: unreadCount?.count || 0
        });
    } catch (error) {
        console.error('Get notifications error:', error);
        res.status(500).json({ error: 'Failed to get notifications' });
    }
});

// Mark notification as read
app.put('/api/notifications/:id/read', requireAuth, (req, res) => {
    try {
        const { id } = req.params;

        // Verify notification belongs to user
        const notification = dbGet(
            'SELECT id FROM notifications WHERE id = ? AND user_id = ?',
            [id, req.session.userId]
        );

        if (!notification) {
            return res.status(404).json({ error: 'Notification not found' });
        }

        dbRun('UPDATE notifications SET is_read = 1 WHERE id = ?', [id]);

        res.json({ success: true });
    } catch (error) {
        console.error('Mark notification read error:', error);
        res.status(500).json({ error: 'Failed to mark notification as read' });
    }
});

// Mark all notifications as read
app.put('/api/notifications/read-all', requireAuth, (req, res) => {
    try {
        dbRun(
            'UPDATE notifications SET is_read = 1 WHERE user_id = ?',
            [req.session.userId]
        );

        res.json({ success: true });
    } catch (error) {
        console.error('Mark all notifications read error:', error);
        res.status(500).json({ error: 'Failed to mark all notifications as read' });
    }
});

// Delete notification
app.delete('/api/notifications/:id', requireAuth, (req, res) => {
    try {
        const { id } = req.params;

        // Verify notification belongs to user
        const notification = dbGet(
            'SELECT id FROM notifications WHERE id = ? AND user_id = ?',
            [id, req.session.userId]
        );

        if (!notification) {
            return res.status(404).json({ error: 'Notification not found' });
        }

        dbRun('DELETE FROM notifications WHERE id = ?', [id]);

        res.json({ success: true });
    } catch (error) {
        console.error('Delete notification error:', error);
        res.status(500).json({ error: 'Failed to delete notification' });
    }
});

// Clear all notifications
app.delete('/api/notifications', requireAuth, (req, res) => {
    try {
        dbRun('DELETE FROM notifications WHERE user_id = ?', [req.session.userId]);
        res.json({ success: true });
    } catch (error) {
        console.error('Clear notifications error:', error);
        res.status(500).json({ error: 'Failed to clear notifications' });
    }
});

// ============================================
// SUBSCRIPTION API
// ============================================

// Get current subscription
app.get('/api/subscription', requireAuth, (req, res) => {
    try {
        const user = dbGet('SELECT subscription_plan, subscription_expires_at FROM users WHERE id = ?', [req.session.userId]);

        if (!user) {
            return res.status(404).json({ error: 'User not found' });
        }

        // Count user's bots
        const botsCount = dbGet('SELECT COUNT(*) as count FROM bots WHERE user_id = ?', [req.session.userId]);

        const now = new Date();
        let plan = user.subscription_plan || 'free';

        // Check if subscription has expired
        if (user.subscription_expires_at) {
            const expiresAt = new Date(user.subscription_expires_at);
            if (expiresAt < now) {
                plan = 'free';
            }
        }

        res.json({
            subscription: {
                plan: plan,
                expiresAt: user.subscription_expires_at,
                botsCount: botsCount ? botsCount.count : 0
            }
        });
    } catch (error) {
        console.error('Get subscription error:', error);
        res.status(500).json({ error: 'Failed to get subscription' });
    }
});

// Create subscription checkout (mock implementation)
app.post('/api/subscription/checkout', requireAuth, (req, res) => {
    try {
        const { plan, period, paymentMethod } = req.body;

        if (!plan || !['pro', 'enterprise'].includes(plan)) {
            return res.status(400).json({ error: 'Invalid plan' });
        }

        // Calculate expiration date
        const now = new Date();
        let expiresAt;
        if (period === 'yearly') {
            expiresAt = new Date(now.setFullYear(now.getFullYear() + 1));
        } else {
            expiresAt = new Date(now.setMonth(now.getMonth() + 1));
        }

        // Update user subscription
        dbRun('UPDATE users SET subscription_plan = ?, subscription_expires_at = ? WHERE id = ?', [
            plan,
            expiresAt.toISOString(),
            req.session.userId
        ]);

        // Create notification
        const user = dbGet('SELECT full_name FROM users WHERE id = ?', [req.session.userId]);
        createNotification(req.session.userId, 'system', 'Subscription Activated',
            `You have successfully subscribed to ${plan.charAt(0).toUpperCase() + plan.slice(1)}!`, 'star');

        res.json({
            success: true,
            subscription: {
                plan: plan,
                expiresAt: expiresAt.toISOString()
            }
        });
    } catch (error) {
        console.error('Checkout error:', error);
        res.status(500).json({ error: 'Failed to process checkout' });
    }
});

// Cancel subscription
app.post('/api/subscription/cancel', requireAuth, (req, res) => {
    try {
        const user = dbGet('SELECT subscription_plan FROM users WHERE id = ?', [req.session.userId]);

        if (!user || user.subscription_plan === 'free') {
            return res.status(400).json({ error: 'No active subscription to cancel' });
        }

        // Keep the subscription until it expires, just mark as cancelled
        // In a real implementation, you would store a cancelled_at timestamp

        createNotification(req.session.userId, 'system', 'Subscription Cancelled',
            'Your subscription will remain active until the end of the billing period', 'info');

        res.json({ success: true, message: 'Subscription will be cancelled at the end of the billing period' });
    } catch (error) {
        console.error('Cancel subscription error:', error);
        res.status(500).json({ error: 'Failed to cancel subscription' });
    }
});

// Serve static files from page folder
app.use('/page', express.static(path.join(__dirname, '..', 'page')));
app.use('/css', express.static(path.join(__dirname, '..', 'css')));
app.use('/js', express.static(path.join(__dirname, '..', 'js')));

// Express error handling middleware
app.use((err, req, res, next) => {
    console.error('Express Error:', err.message);
    console.error(err.stack);
    res.status(500).json({ error: 'Internal server error' });
});

// Start server
async function startServer() {
    await initDatabase();

    server.listen(PORT, () => {
        console.log(`\n🚀 Yamato Server running on http://localhost:${PORT}\n`);
        console.log('🔌 Socket.io enabled for real-time notifications');
        console.log('');
        console.log('Available routes:');
        console.log('  GET  /           -> Landing page');
        console.log('  GET  /login      -> Login/Register page');
        console.log('  GET  /dashboard  -> Trading dashboard');
        console.log('  GET  /portfolio  -> Portfolio page');
        console.log('  GET  /bots       -> Trading bots page');
        console.log('  GET  /profile    -> Profile settings');
        console.log('');
        console.log('API endpoints:');
        console.log('  POST /api/auth/register');
        console.log('  POST /api/auth/login');
        console.log('  GET  /api/market/prices');
        console.log('  GET  /api/market/orderbook/:symbol');
        console.log('  GET  /api/portfolio');
        console.log('  GET  /api/bots');
        console.log('  GET  /api/notifications');
        console.log('');
    });
}

startServer().catch(console.error);
