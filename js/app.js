// Yamato Trading Platform - Client Application
const API_BASE = '/api';

// ==================== TOAST NOTIFICATION SYSTEM ====================

// Create toast container
function createToastContainer() {
    if (document.getElementById('toastContainer')) return;

    const container = document.createElement('div');
    container.id = 'toastContainer';
    document.body.appendChild(container);

    const style = document.createElement('style');
    style.id = 'toastStyles';
    style.textContent = `
        #toastContainer {
            position: fixed;
            top: 20px;
            right: 20px;
            z-index: 99999;
            display: flex;
            flex-direction: column;
            gap: 10px;
            max-width: 380px;
            pointer-events: none;
        }
        .toast {
            background: #1a1a1a;
            border: 1px solid rgba(255, 255, 255, 0.1);
            border-radius: 16px;
            padding: 16px 20px;
            display: flex;
            align-items: flex-start;
            gap: 12px;
            box-shadow: 0 10px 40px rgba(0, 0, 0, 0.5);
            animation: toastSlideIn 0.4s cubic-bezier(0.16, 1, 0.3, 1);
            pointer-events: all;
            backdrop-filter: blur(12px);
        }
        .toast.toast-out {
            animation: toastSlideOut 0.3s cubic-bezier(0.4, 0, 0.2, 1) forwards;
        }
        @keyframes toastSlideIn {
            from {
                opacity: 0;
                transform: translateX(100%) scale(0.9);
            }
            to {
                opacity: 1;
                transform: translateX(0) scale(1);
            }
        }
        @keyframes toastSlideOut {
            from {
                opacity: 1;
                transform: translateX(0) scale(1);
            }
            to {
                opacity: 0;
                transform: translateX(100%) scale(0.9);
            }
        }
        .toast-icon {
            width: 36px;
            height: 36px;
            border-radius: 50%;
            display: flex;
            align-items: center;
            justify-content: center;
            font-size: 18px;
            flex-shrink: 0;
        }
        .toast-success .toast-icon { background: rgba(16, 185, 129, 0.2); }
        .toast-error .toast-icon { background: rgba(239, 68, 68, 0.2); }
        .toast-warning .toast-icon { background: rgba(245, 158, 11, 0.2); }
        .toast-info .toast-icon { background: rgba(59, 130, 246, 0.2); }
        .toast-login .toast-icon { background: rgba(139, 92, 246, 0.2); }
        .toast-security .toast-icon { background: rgba(16, 185, 129, 0.2); }
        .toast-transaction .toast-icon { background: rgba(245, 158, 11, 0.2); }
        .toast-bot .toast-icon { background: rgba(59, 130, 246, 0.2); }
        .toast-system .toast-icon { background: rgba(255, 59, 48, 0.2); }
        .toast-content {
            flex: 1;
            min-width: 0;
        }
        .toast-title {
            font-weight: 700;
            font-size: 14px;
            color: #fff;
            margin-bottom: 4px;
        }
        .toast-message {
            font-size: 13px;
            color: #a1a1a1;
            line-height: 1.4;
        }
        .toast-close {
            background: none;
            border: none;
            color: #666;
            cursor: pointer;
            padding: 4px;
            margin: -4px -4px -4px 8px;
            border-radius: 8px;
            transition: 0.2s;
        }
        .toast-close:hover {
            background: rgba(255, 255, 255, 0.1);
            color: #fff;
        }
        .toast-progress {
            position: absolute;
            bottom: 0;
            left: 0;
            height: 3px;
            background: var(--accent-primary, #FF3B30);
            border-radius: 0 0 16px 16px;
            animation: toastProgress 5s linear forwards;
        }
        @keyframes toastProgress {
            from { width: 100%; }
            to { width: 0%; }
        }
    `;
    document.head.appendChild(style);
}

// SVG Icons for notifications
const notificationIcons = {
    success: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#10B981" stroke-width="2.5"><polyline points="20 6 9 17 4 12"></polyline></svg>`,
    error: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#EF4444" stroke-width="2.5"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>`,
    warning: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#F59E0B" stroke-width="2"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"></path><line x1="12" y1="9" x2="12" y2="13"></line><line x1="12" y1="17" x2="12.01" y2="17"></line></svg>`,
    info: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#3B82F6" stroke-width="2"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="16" x2="12" y2="12"></line><line x1="12" y1="8" x2="12.01" y2="8"></line></svg>`,
    login: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#8B5CF6" stroke-width="2"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"></rect><path d="M7 11V7a5 5 0 0 1 10 0v4"></path></svg>`,
    security: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#10B981" stroke-width="2"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"></path><polyline points="9 12 11 14 15 10"></polyline></svg>`,
    transaction: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#F59E0B" stroke-width="2"><line x1="12" y1="1" x2="12" y2="23"></line><path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"></path></svg>`,
    bot: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#3B82F6" stroke-width="2"><rect x="3" y="11" width="18" height="10" rx="2"></rect><circle cx="12" cy="5" r="2"></circle><path d="M12 7v4"></path><line x1="8" y1="16" x2="8" y2="16"></line><line x1="16" y1="16" x2="16" y2="16"></line></svg>`,
    system: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#FF3B30" stroke-width="2"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"></polygon></svg>`
};

// Get notification icon by type
function getNotificationIcon(type) {
    return notificationIcons[type] || notificationIcons.info;
}

// Show toast notification
function showToast(type, title, message, duration = 5000, icon = null) {
    createToastContainer();
    const container = document.getElementById('toastContainer');

    // Use SVG icons
    const iconHtml = icon ? `<span style="font-size: 18px;">${icon}</span>` : (notificationIcons[type] || notificationIcons.info);

    const toast = document.createElement('div');
    toast.className = `toast toast-${type}`;
    toast.style.position = 'relative';
    toast.innerHTML = `
        <div class="toast-icon">${iconHtml}</div>
        <div class="toast-content">
            <div class="toast-title">${title}</div>
            <div class="toast-message">${message}</div>
        </div>
        <button class="toast-close" onclick="this.closest('.toast').remove()">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <line x1="18" y1="6" x2="6" y2="18"></line>
                <line x1="6" y1="6" x2="18" y2="18"></line>
            </svg>
        </button>
        <div class="toast-progress"></div>
    `;

    container.appendChild(toast);

    // Auto remove after duration
    setTimeout(() => {
        if (toast.parentElement) {
            toast.classList.add('toast-out');
            setTimeout(() => toast.remove(), 300);
        }
    }, duration);

    return toast;
}

// ==================== SOCKET.IO CLIENT ====================

let socket = null;
let notificationCount = 0;

function initSocketIO() {
    // Only init on authenticated pages
    const path = window.location.pathname;
    if (path.includes('reglogin') || path === '/login' || path === '/register' || path === '/' || path.includes('index.html')) {
        return;
    }

    // Check if socket.io is available
    if (typeof io === 'undefined') {
        console.warn('Socket.io not loaded, skipping real-time notifications');
        return;
    }

    socket = io({
        withCredentials: true
    });

    socket.on('connect', () => {
        console.log('Connected to notification server');
    });

    socket.on('notification', (notification) => {
        // Show toast
        showToast(
            notification.type,
            notification.title,
            notification.message,
            5000,
            notification.icon
        );

        // Update notification count
        notificationCount++;
        updateNotificationBadge();

        // Refresh notification list if panel is open
        const panel = document.getElementById('notificationPanel');
        if (panel && panel.classList.contains('active')) {
            loadNotifications();
        }
    });

    socket.on('disconnect', () => {
        console.log('Disconnected from notification server');
    });
}

// ==================== NOTIFICATION PANEL ====================

function createNotificationPanel() {
    // Don't create on login/register page
    const path = window.location.pathname;
    if (path.includes('reglogin') || path === '/login' || path === '/register' || path === '/' || path.includes('index.html')) {
        return;
    }

    // Add notification icon to nav if not exists
    const navSidebar = document.querySelector('.nav-sidebar');
    if (navSidebar && !document.getElementById('notificationBtn')) {
        const notifBtn = document.createElement('div');
        notifBtn.id = 'notificationBtn';
        notifBtn.className = 'nav-item';
        notifBtn.style.position = 'relative';
        notifBtn.innerHTML = `
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"></path>
                <path d="M13.73 21a2 2 0 0 1-3.46 0"></path>
            </svg>
            <span id="notificationBadge" class="notification-badge" style="display: none;">0</span>
        `;
        notifBtn.onclick = toggleNotificationPanel;

        // Insert before user avatar (last item)
        const spacer = navSidebar.querySelector('.mt-auto');
        if (spacer) {
            spacer.before(notifBtn);
        } else {
            navSidebar.appendChild(notifBtn);
        }
    }

    // Create notification panel
    if (!document.getElementById('notificationPanel')) {
        const panel = document.createElement('div');
        panel.id = 'notificationPanel';
        panel.innerHTML = `
            <div class="notif-panel-header">
                <h3>Notifications</h3>
                <div class="notif-panel-actions">
                    <button onclick="markAllNotificationsRead()" title="Mark all as read">
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                            <polyline points="9 11 12 14 22 4"></polyline>
                            <path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"></path>
                        </svg>
                    </button>
                    <button onclick="toggleNotificationPanel()">
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                            <line x1="18" y1="6" x2="6" y2="18"></line>
                            <line x1="6" y1="6" x2="18" y2="18"></line>
                        </svg>
                    </button>
                </div>
            </div>
            <div id="notificationList" class="notif-panel-list">
                <div class="notif-loading">Loading...</div>
            </div>
        `;
        document.body.appendChild(panel);

        // Add panel styles
        const style = document.createElement('style');
        style.textContent = `
            .notification-badge {
                position: absolute;
                top: -2px;
                right: -2px;
                background: #FF3B30;
                color: white;
                font-size: 10px;
                font-weight: 700;
                min-width: 18px;
                height: 18px;
                border-radius: 9px;
                display: flex;
                align-items: center;
                justify-content: center;
                padding: 0 4px;
            }
            #notificationPanel {
                position: fixed;
                top: 20px;
                left: 100px;
                width: 360px;
                max-height: calc(100vh - 40px);
                background: #141414;
                border: 1px solid rgba(255, 255, 255, 0.1);
                border-radius: 24px;
                box-shadow: 0 20px 60px rgba(0, 0, 0, 0.5);
                z-index: 9999;
                display: none;
                flex-direction: column;
                overflow: hidden;
            }
            #notificationPanel.active {
                display: flex;
                animation: panelSlideIn 0.3s cubic-bezier(0.16, 1, 0.3, 1);
            }
            @keyframes panelSlideIn {
                from {
                    opacity: 0;
                    transform: translateY(-10px) scale(0.95);
                }
                to {
                    opacity: 1;
                    transform: translateY(0) scale(1);
                }
            }
            .notif-panel-header {
                display: flex;
                align-items: center;
                justify-content: space-between;
                padding: 20px 24px;
                border-bottom: 1px solid rgba(255, 255, 255, 0.05);
            }
            .notif-panel-header h3 {
                font-size: 16px;
                font-weight: 700;
                margin: 0;
            }
            .notif-panel-actions {
                display: flex;
                gap: 8px;
            }
            .notif-panel-actions button {
                background: none;
                border: none;
                color: #666;
                cursor: pointer;
                padding: 6px;
                border-radius: 8px;
                transition: 0.2s;
            }
            .notif-panel-actions button:hover {
                background: rgba(255, 255, 255, 0.1);
                color: #fff;
            }
            .notif-panel-list {
                flex: 1;
                overflow-y: auto;
                max-height: 400px;
            }
            .notif-item {
                display: flex;
                gap: 12px;
                padding: 16px 24px;
                border-bottom: 1px solid rgba(255, 255, 255, 0.03);
                cursor: pointer;
                transition: 0.2s;
            }
            .notif-item:hover {
                background: rgba(255, 255, 255, 0.03);
            }
            .notif-item.unread {
                background: rgba(255, 59, 48, 0.05);
            }
            .notif-item-icon {
                width: 36px;
                height: 36px;
                border-radius: 50%;
                background: rgba(255, 255, 255, 0.05);
                display: flex;
                align-items: center;
                justify-content: center;
                font-size: 16px;
                flex-shrink: 0;
            }
            .notif-item-content {
                flex: 1;
                min-width: 0;
            }
            .notif-item-title {
                font-size: 13px;
                font-weight: 600;
                color: #fff;
                margin-bottom: 2px;
            }
            .notif-item-message {
                font-size: 12px;
                color: #888;
                white-space: nowrap;
                overflow: hidden;
                text-overflow: ellipsis;
            }
            .notif-item-time {
                font-size: 11px;
                color: #555;
                margin-top: 4px;
            }
            .notif-empty {
                padding: 40px 24px;
                text-align: center;
                color: #666;
            }
            .notif-empty svg {
                margin-bottom: 12px;
                opacity: 0.5;
            }
            .notif-loading {
                padding: 40px 24px;
                text-align: center;
                color: #666;
            }
        `;
        document.head.appendChild(style);
    }
}

function toggleNotificationPanel() {
    const panel = document.getElementById('notificationPanel');
    if (!panel) return;

    if (panel.classList.contains('active')) {
        panel.classList.remove('active');
    } else {
        panel.classList.add('active');
        loadNotifications();
    }
}

async function loadNotifications() {
    const list = document.getElementById('notificationList');
    if (!list) return;

    try {
        const response = await fetch('/api/notifications', { credentials: 'include' });
        const data = await response.json();

        if (!data.notifications || data.notifications.length === 0) {
            list.innerHTML = `
                <div class="notif-empty">
                    <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
                        <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"></path>
                        <path d="M13.73 21a2 2 0 0 1-3.46 0"></path>
                    </svg>
                    <div>No notifications</div>
                </div>
            `;
            return;
        }

        list.innerHTML = data.notifications.map(notif => `
            <div class="notif-item ${notif.is_read ? '' : 'unread'}" onclick="markNotificationRead(${notif.id})">
                <div class="notif-item-icon">${getNotificationIcon(notif.type)}</div>
                <div class="notif-item-content">
                    <div class="notif-item-title">${notif.title}</div>
                    <div class="notif-item-message">${notif.message}</div>
                    <div class="notif-item-time">${getTimeAgo(notif.created_at)}</div>
                </div>
            </div>
        `).join('');

        // Update badge
        notificationCount = data.unreadCount || 0;
        updateNotificationBadge();

    } catch (error) {
        console.error('Failed to load notifications:', error);
        list.innerHTML = '<div class="notif-empty">Loading error</div>';
    }
}

async function markNotificationRead(id) {
    try {
        await fetch(`/api/notifications/${id}/read`, {
            method: 'PUT',
            credentials: 'include'
        });

        // Update UI
        const item = document.querySelector(`.notif-item[onclick="markNotificationRead(${id})"]`);
        if (item) {
            item.classList.remove('unread');
        }

        // Update count
        if (notificationCount > 0) {
            notificationCount--;
            updateNotificationBadge();
        }
    } catch (error) {
        console.error('Failed to mark notification as read:', error);
    }
}

async function markAllNotificationsRead() {
    try {
        await fetch('/api/notifications/read-all', {
            method: 'PUT',
            credentials: 'include'
        });

        // Update UI
        document.querySelectorAll('.notif-item.unread').forEach(item => {
            item.classList.remove('unread');
        });

        notificationCount = 0;
        updateNotificationBadge();
    } catch (error) {
        console.error('Failed to mark all notifications as read:', error);
    }
}

function updateNotificationBadge() {
    const badge = document.getElementById('notificationBadge');
    if (badge) {
        if (notificationCount > 0) {
            badge.style.display = 'flex';
            badge.textContent = notificationCount > 99 ? '99+' : notificationCount;
        } else {
            badge.style.display = 'none';
        }
    }
}

// Close notification panel when clicking outside
document.addEventListener('click', (e) => {
    const panel = document.getElementById('notificationPanel');
    const btn = document.getElementById('notificationBtn');
    if (panel && panel.classList.contains('active')) {
        if (!panel.contains(e.target) && !btn.contains(e.target)) {
            panel.classList.remove('active');
        }
    }
});

// ==================== LOADING SCREEN ====================

function createLoadingScreen() {
    // Don't show on login/register page
    const path = window.location.pathname;
    if (path.includes('reglogin') || path === '/login' || path === '/register' || path === '/' || path.includes('index.html')) {
        return;
    }

    const loader = document.createElement('div');
    loader.id = 'yamatoLoader';
    loader.innerHTML = `
        <div class="loader-bg-texture"></div>
        <div class="loader-floater" style="top: 10%; left: 10%;">Z</div>
        <div class="loader-floater" style="top: 20%; right: 15%; animation-delay: 1s;">Y</div>
        <div class="loader-floater" style="bottom: 15%; left: 20%; animation-delay: 2s;">X</div>
        <div class="loader-floater" style="bottom: 30%; right: 5%; animation-delay: 3s;">01</div>

        <div class="loader-scene">
            <div class="loader-cube" id="loaderCube"></div>
        </div>

        <div class="loader-meta">
            <div class="loader-meta-line">SYSTEM_INTEGRITY: CHECKING...</div>
            <div class="loader-meta-line">VOXEL_DENSITY: <span id="loaderDensity">0</span>%</div>
            <div class="loader-progress" id="loaderProgress"></div>
            <div class="loader-meta-line" style="margin-top: 10px; font-size: 10px;">
                MEMORY_ADDRESS: 0x4F 0x4B 0x21
            </div>
        </div>
    `;
    document.body.appendChild(loader);

    // Add loader styles
    const style = document.createElement('style');
    style.id = 'loaderStyles';
    style.textContent = `
        #yamatoLoader {
            position: fixed;
            top: 0;
            left: 0;
            width: 100%;
            height: 100%;
            background-color: #080808;
            display: flex;
            flex-direction: column;
            justify-content: center;
            align-items: center;
            z-index: 99999;
            font-family: 'Courier New', Courier, monospace;
            overflow: hidden;
            opacity: 0;
            animation: loaderFadeIn 0.8s cubic-bezier(0.4, 0, 0.2, 1) forwards;
            transition: opacity 1s cubic-bezier(0.4, 0, 0.2, 1), transform 1s cubic-bezier(0.4, 0, 0.2, 1);
        }
        @keyframes loaderFadeIn {
            0% { opacity: 0; transform: scale(1.02); }
            100% { opacity: 1; transform: scale(1); }
        }
        #yamatoLoader.fade-out {
            opacity: 0;
            transform: scale(0.98);
            pointer-events: none;
        }
        body.loading-active > *:not(#yamatoLoader):not(script):not(style):not(link) {
            opacity: 0;
        }
        body:not(.loading-active) > *:not(#yamatoLoader):not(script):not(style):not(link) {
            animation: contentFadeIn 0.6s cubic-bezier(0.4, 0, 0.2, 1) forwards;
        }
        @keyframes contentFadeIn {
            0% { opacity: 0; transform: translateY(10px); }
            100% { opacity: 1; transform: translateY(0); }
        }
        .loader-bg-texture {
            position: absolute;
            top: 0; left: 0;
            width: 100%; height: 100%;
            pointer-events: none;
            opacity: 0.15;
            background-image: radial-gradient(#333 1px, transparent 1px);
            background-size: 4px 4px;
        }
        .loader-floater {
            position: absolute;
            font-size: 24px;
            font-weight: 900;
            color: #FF3B30;
            opacity: 0.4;
            animation: loaderFloat 10s infinite ease-in-out;
        }
        @keyframes loaderFloat {
            0%, 100% { transform: translateY(0); }
            50% { transform: translateY(-20px); }
        }
        .loader-scene {
            width: 200px;
            height: 200px;
            perspective: 800px;
            position: relative;
            z-index: 10;
        }
        .loader-cube {
            width: 100%;
            height: 100%;
            position: relative;
            transform-style: preserve-3d;
            animation: loaderRotate 4s infinite linear;
        }
        @keyframes loaderRotate {
            0% { transform: rotateX(-15deg) rotateY(0deg) rotateZ(5deg); }
            100% { transform: rotateX(-15deg) rotateY(360deg) rotateZ(5deg); }
        }
        .loader-face {
            position: absolute;
            width: 200px;
            height: 200px;
            display: grid;
            grid-template-columns: repeat(14, 1fr);
            grid-template-rows: repeat(14, 1fr);
            font-size: 12px;
            line-height: 1;
            font-weight: bold;
            border: 2px solid #333;
            backface-visibility: hidden;
            background: #0a0a0a;
        }
        .loader-face-front { transform: rotateY(0deg) translateZ(100px); }
        .loader-face-back { transform: rotateY(180deg) translateZ(100px); }
        .loader-face-right { transform: rotateY(90deg) translateZ(100px); }
        .loader-face-left { transform: rotateY(-90deg) translateZ(100px); }
        .loader-face-top { transform: rotateX(90deg) translateZ(100px); }
        .loader-face-bottom { transform: rotateX(-90deg) translateZ(100px); }
        .loader-char {
            display: flex;
            justify-content: center;
            align-items: center;
            user-select: none;
        }
        .loader-t-yellow { color: #FF3B30; background: #1a1a1a; }
        .loader-t-green { color: #10B981; background: #1a1a1a; }
        .loader-t-dark { color: #444; background: transparent; }
        .loader-meta {
            position: absolute;
            bottom: 40px;
            left: 40px;
            display: flex;
            flex-direction: column;
            gap: 10px;
            z-index: 5;
        }
        .loader-meta-line {
            font-size: 14px;
            letter-spacing: -0.5px;
            text-transform: uppercase;
            font-weight: 800;
            color: #666;
        }
        .loader-progress {
            display: flex;
            gap: 2px;
            margin-top: 5px;
        }
        .loader-p-unit {
            width: 10px;
            height: 20px;
            background: #FF3B30;
            transition: background 0.1s;
        }
        .loader-p-unit.inactive {
            background: transparent;
            border: 1px solid #333;
        }
        @keyframes loaderTwitch {
            0% { opacity: 1; }
            50% { opacity: 0.5; }
            51% { opacity: 0; }
            52% { opacity: 1; }
            100% { opacity: 1; }
        }
        .loader-glitch {
            animation: loaderTwitch 2s infinite steps(1);
        }
    `;
    document.head.appendChild(style);

    // Create cube faces
    const cube = document.getElementById('loaderCube');
    const faces = ['front', 'back', 'right', 'left', 'top', 'bottom'];
    const chars = ['X', 'Y', 'Z', '0', '1', '/', '\\', '#', '%'];

    faces.forEach(face => {
        const faceEl = document.createElement('div');
        faceEl.className = `loader-face loader-face-${face}`;

        for (let i = 0; i < 196; i++) {
            const span = document.createElement('span');
            span.className = 'loader-char';
            span.innerText = chars[Math.floor(Math.random() * chars.length)];

            const rand = Math.random();
            if (rand > 0.8) span.classList.add('loader-t-yellow');
            else if (rand > 0.6) span.classList.add('loader-t-green');
            else span.classList.add('loader-t-dark');

            if (Math.random() > 0.95) {
                span.classList.add('loader-glitch');
                span.style.animationDelay = Math.random() + 's';
            }

            faceEl.appendChild(span);
        }
        cube.appendChild(faceEl);
    });

    // Create progress units
    const progressContainer = document.getElementById('loaderProgress');
    for (let i = 0; i < 20; i++) {
        const div = document.createElement('div');
        div.className = 'loader-p-unit inactive';
        progressContainer.appendChild(div);
    }

    // Animate progress
    let progress = 0;
    const densityDisplay = document.getElementById('loaderDensity');
    const progressUnits = document.querySelectorAll('.loader-p-unit');

    const progressInterval = setInterval(() => {
        progress += 2;
        if (progress > 100) progress = 100;

        densityDisplay.innerText = progress;

        const unitsToFill = Math.floor((progress / 100) * 20);
        progressUnits.forEach((u, idx) => {
            if (idx < unitsToFill) u.classList.remove('inactive');
            else u.classList.add('inactive');
        });
    }, 50);

    // Store interval for cleanup
    window.loaderProgressInterval = progressInterval;

    // Random character animation
    const charInterval = setInterval(() => {
        const allChars = document.querySelectorAll('.loader-char');
        for (let i = 0; i < 20; i++) {
            const idx = Math.floor(Math.random() * allChars.length);
            if (allChars[idx]) {
                allChars[idx].innerText = chars[Math.floor(Math.random() * chars.length)];
            }
        }
    }, 50);

    window.loaderCharInterval = charInterval;

    // Hide page content until loader is ready
    document.body.classList.add('loading-active');
}

function hideLoadingScreen() {
    const loader = document.getElementById('yamatoLoader');
    if (loader) {
        // Clear intervals
        if (window.loaderProgressInterval) clearInterval(window.loaderProgressInterval);
        if (window.loaderCharInterval) clearInterval(window.loaderCharInterval);

        // Show page content
        document.body.classList.remove('loading-active');

        // Fade out
        loader.classList.add('fade-out');

        // Remove after animation
        setTimeout(() => {
            loader.remove();
            const styles = document.getElementById('loaderStyles');
            if (styles) styles.remove();
        }, 1000);
    } else {
        // If loader doesn't exist, just make sure content is visible
        document.body.classList.remove('loading-active');
    }
}

// Show loader immediately
createLoadingScreen();

// ==================== MODAL FOR DEVELOPMENT ====================

function showDevModal() {
    let modal = document.getElementById('devModal');
    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'devModal';
        modal.innerHTML = `
            <div class="dev-modal-overlay">
                <div class="dev-modal-card">
                    <div class="dev-modal-icon">
                        <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="#FF3B30" stroke-width="2">
                            <circle cx="12" cy="12" r="10"></circle>
                            <line x1="12" y1="8" x2="12" y2="12"></line>
                            <line x1="12" y1="16" x2="12.01" y2="16"></line>
                        </svg>
                    </div>
                    <div class="dev-modal-title">In Development</div>
                    <div class="dev-modal-text">
                        This feature is currently under development. It will be available soon!
                    </div>
                    <button class="dev-modal-btn" onclick="closeDevModal()">Got it</button>
                </div>
            </div>
        `;
        document.body.appendChild(modal);

        // Add styles
        const style = document.createElement('style');
        style.textContent = `
            .dev-modal-overlay {
                position: fixed;
                top: 0;
                left: 0;
                width: 100%;
                height: 100%;
                background: rgba(0, 0, 0, 0.8);
                backdrop-filter: blur(8px);
                display: flex;
                align-items: center;
                justify-content: center;
                z-index: 10000;
                animation: fadeIn 0.3s ease;
            }
            @keyframes fadeIn {
                from { opacity: 0; }
                to { opacity: 1; }
            }
            .dev-modal-card {
                background: #141414;
                border: 1px solid rgba(255, 255, 255, 0.1);
                border-radius: 32px;
                padding: 48px;
                max-width: 420px;
                width: 90%;
                text-align: center;
                animation: scaleIn 0.3s ease;
            }
            @keyframes scaleIn {
                from { transform: scale(0.9); opacity: 0; }
                to { transform: scale(1); opacity: 1; }
            }
            .dev-modal-icon {
                width: 80px;
                height: 80px;
                border-radius: 50%;
                background: rgba(255, 59, 48, 0.1);
                display: flex;
                align-items: center;
                justify-content: center;
                margin: 0 auto 24px;
            }
            .dev-modal-title {
                font-size: 28px;
                font-weight: 700;
                margin-bottom: 16px;
                color: white;
            }
            .dev-modal-text {
                font-size: 16px;
                color: #A1A1A1;
                line-height: 1.6;
                margin-bottom: 32px;
            }
            .dev-modal-btn {
                background: #FF3B30;
                color: white;
                padding: 14px 32px;
                border-radius: 9999px;
                border: none;
                font-weight: 700;
                font-size: 15px;
                cursor: pointer;
                transition: 0.2s;
            }
            .dev-modal-btn:hover {
                opacity: 0.9;
                transform: translateY(-1px);
            }
        `;
        document.head.appendChild(style);
    }
    modal.style.display = 'block';
}

function closeDevModal() {
    const modal = document.getElementById('devModal');
    if (modal) {
        modal.style.display = 'none';
    }
}

// Close modal on overlay click
document.addEventListener('click', (e) => {
    if (e.target.classList.contains('dev-modal-overlay')) {
        closeDevModal();
    }
});

// ==================== UTILITIES ====================

function formatPrice(price, decimals = 2) {
    const num = parseFloat(price) || 0;
    if (num >= 1000) {
        return '$' + num.toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
    } else if (num >= 1 || num === 0) {
        return '$' + num.toFixed(decimals);
    } else if (num > 0.01) {
        return '$' + num.toFixed(decimals);
    } else {
        return '$' + num.toFixed(4);
    }
}

function formatChange(change) {
    const sign = change >= 0 ? '+' : '';
    return sign + change.toFixed(2) + '%';
}

function formatVolume(volume) {
    if (volume >= 1e9) return (volume / 1e9).toFixed(2) + 'B';
    if (volume >= 1e6) return (volume / 1e6).toFixed(2) + 'M';
    if (volume >= 1e3) return (volume / 1e3).toFixed(2) + 'K';
    return volume.toFixed(2);
}

// Get crypto coin icon - using CoinGecko/cryptocurrency-icons CDN
function getCoinIcon(symbol, size = 32) {
    const cleanSymbol = symbol.replace('USDT', '').replace('USD', '').replace('BUSD', '').toLowerCase();
    // Using cryptocurrency-icons from jsdelivr CDN (most reliable)
    return `https://cdn.jsdelivr.net/gh/spothq/cryptocurrency-icons@master/128/color/${cleanSymbol}.png`;
}

// Fallback coin icon URL
function getCoinIconFallback(symbol) {
    const cleanSymbol = symbol.replace('USDT', '').replace('USD', '').replace('BUSD', '').toLowerCase();
    // Alternative: CoinCap API
    return `https://assets.coincap.io/assets/icons/${cleanSymbol}@2x.png`;
}

// Get coin icon HTML element with fallback
function getCoinIconHtml(symbol, size = 32) {
    const cleanSymbol = symbol.replace('USDT', '').replace('USD', '').replace('BUSD', '');
    const primaryUrl = getCoinIcon(symbol, size);
    const fallbackUrl = getCoinIconFallback(symbol);

    return `<img src="${primaryUrl}" alt="${cleanSymbol}"
        style="width: ${size}px; height: ${size}px; border-radius: 50%; background: #1a1a1a;"
        onerror="this.onerror=null; this.src='${fallbackUrl}'; this.onerror=function(){this.style.display='none';this.parentElement.innerHTML='<span style=\\'display:flex;align-items:center;justify-content:center;width:${size}px;height:${size}px;background:#1a1a1a;border-radius:50%;font-weight:700;font-size:${Math.floor(size/2)}px;\\'>${cleanSymbol[0]}</span>';}">`;
}

function getTimeAgo(dateString) {
    if (!dateString) return 'Unknown';

    // Parse the date - handle both ISO and other formats
    let date;
    if (dateString.includes('T') || dateString.includes('Z')) {
        // ISO format
        date = new Date(dateString);
    } else {
        // Try to parse as-is
        date = new Date(dateString.replace(' ', 'T'));
    }

    if (isNaN(date.getTime())) return 'Unknown';

    const now = new Date();
    const diff = now - date;

    // Handle future dates (shouldn't happen but just in case)
    if (diff < 0) return 'Just now';

    const seconds = Math.floor(diff / 1000);
    const minutes = Math.floor(diff / 60000);
    const hours = Math.floor(diff / 3600000);
    const days = Math.floor(diff / 86400000);
    const weeks = Math.floor(days / 7);
    const months = Math.floor(days / 30);

    if (seconds < 60) return 'Just now';
    if (minutes < 60) return `${minutes} min ago`;
    if (hours < 24) return `${hours} hours ago`;
    if (days === 1) return 'Yesterday';
    if (days < 7) return `${days} days ago`;
    if (weeks < 4) return `${weeks} weeks ago`;
    if (months < 12) return `${months} months ago`;

    // Format full date for older entries
    return date.toLocaleDateString('en-US', {
        day: 'numeric',
        month: 'short',
        year: date.getFullYear() !== now.getFullYear() ? 'numeric' : undefined
    });
}

// Format date for display
function formatDateTime(dateString) {
    if (!dateString) return 'Unknown';

    const date = new Date(dateString);
    if (isNaN(date.getTime())) return 'Unknown';

    return date.toLocaleString('en-US', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
    });
}

// ==================== API CALLS ====================

async function apiCall(endpoint, options = {}) {
    try {
        const response = await fetch(API_BASE + endpoint, {
            ...options,
            headers: {
                'Content-Type': 'application/json',
                ...options.headers
            },
            credentials: 'include'
        });

        const data = await response.json();

        if (!response.ok) {
            throw new Error(data.error || 'API error');
        }

        return data;
    } catch (error) {
        console.error('API Error:', error);
        throw error;
    }
}

// ==================== AUTH ====================

async function register(email, password, fullName, phone) {
    return apiCall('/auth/register', {
        method: 'POST',
        body: JSON.stringify({ email, password, fullName, phone })
    });
}

async function login(email, password) {
    return apiCall('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password })
    });
}

async function logout() {
    return apiCall('/auth/logout', { method: 'POST' });
}

async function getCurrentUser() {
    return apiCall('/auth/me');
}

// ==================== MARKET DATA ====================

async function getMarketPrices() {
    return apiCall('/market/prices');
}

async function getOrderBook(symbol) {
    return apiCall(`/market/orderbook/${symbol}`);
}

async function getTicker() {
    return apiCall('/market/ticker');
}

// ==================== PORTFOLIO ====================

async function getPortfolio() {
    return apiCall('/portfolio');
}

async function getWallets() {
    return apiCall('/wallets');
}

async function getTransactions() {
    return apiCall('/transactions');
}

// ==================== BOTS ====================

async function getBots() {
    return apiCall('/bots');
}

async function getBotsStats() {
    return apiCall('/bots/stats');
}

async function toggleBot(botId) {
    return apiCall(`/bots/${botId}/toggle`, { method: 'PATCH' });
}

// ==================== PROFILE ====================

async function getProfile() {
    return apiCall('/profile');
}

// ==================== 2FA ====================

async function get2FAStatus() {
    return apiCall('/2fa/status');
}

async function setup2FA() {
    return apiCall('/2fa/setup', { method: 'POST' });
}

async function verify2FA(token) {
    return apiCall('/2fa/verify', {
        method: 'POST',
        body: JSON.stringify({ token })
    });
}

async function disable2FA(token) {
    return apiCall('/2fa/disable', {
        method: 'POST',
        body: JSON.stringify({ token })
    });
}

// ==================== WALLETS ====================

async function getWalletsWithBalances() {
    return apiCall('/wallets');
}

async function addWalletAPI(name, currency, address) {
    return apiCall('/wallets', {
        method: 'POST',
        body: JSON.stringify({ name, currency, address })
    });
}

async function deleteWalletAPI(walletId) {
    return apiCall(`/wallets/${walletId}`, { method: 'DELETE' });
}

async function refreshWalletBalance(walletId) {
    return apiCall(`/wallets/${walletId}/refresh`, { method: 'POST' });
}

// ==================== PORTFOLIO CHARTS ====================

async function getPortfolioAllocation() {
    return apiCall('/portfolio/allocation');
}

async function getPortfolioPerformance() {
    return apiCall('/portfolio/performance');
}

// ==================== UI UPDATES ====================

// Update user balance in header
function updateUserBalance(balance) {
    const balanceElements = document.querySelectorAll('[data-user-balance]');
    balanceElements.forEach(el => {
        el.textContent = formatPrice(balance || 0);
    });

    // Also update the user pill if it exists
    const userPill = document.querySelector('.user-pill span');
    if (userPill) {
        userPill.textContent = formatPrice(balance || 0);
    }

    // Update the header balance element
    const headerBalance = document.getElementById('headerBalance');
    if (headerBalance) {
        headerBalance.textContent = formatPrice(balance || 0);
    }

    // Update total balance if it exists
    const totalBalance = document.querySelector('[data-total-balance]');
    if (totalBalance) {
        totalBalance.textContent = formatPrice(balance || 0);
    }
}

// Update user avatar with image or initial letter
function updateUserAvatar(fullName, avatarUrl = null) {
    const avatars = document.querySelectorAll('.user-avatar, #userAvatar');
    if (!avatars.length) return;

    // Get first letter of name (or 'U' for User if no name)
    let initial = 'U';
    if (fullName && fullName.trim()) {
        initial = fullName.trim().charAt(0).toUpperCase();
    }

    avatars.forEach(avatar => {
        if (avatarUrl) {
            // Show image avatar
            avatar.innerHTML = '';
            avatar.style.backgroundImage = `url(${avatarUrl})`;
            avatar.style.backgroundSize = 'cover';
            avatar.style.backgroundPosition = 'center';
        } else {
            // Show initial letter
            avatar.style.backgroundImage = 'none';
            avatar.textContent = initial;
        }
    });
}

// Update market list
function updateMarketList(prices) {
    const marketList = document.querySelector('.market-list');
    if (!marketList) return;

    const cryptoNames = {
        'BTC': 'Bitcoin',
        'ETH': 'Ethereum',
        'SOL': 'Solana',
        'DOGE': 'Dogecoin',
        'ADA': 'Cardano',
        'DOT': 'Polkadot',
        'BNB': 'Binance Coin',
        'XRP': 'Ripple',
        'AVAX': 'Avalanche',
        'MATIC': 'Polygon',
        'LINK': 'Chainlink',
        'UNI': 'Uniswap',
        'ATOM': 'Cosmos',
        'LTC': 'Litecoin'
    };

    marketList.innerHTML = Object.entries(prices).map(([symbol, data], index) => `
        <div class="market-item ${index === 0 ? 'active' : ''}" data-symbol="${symbol}">
            <div class="coin-info">
                <div class="coin-icon">
                    ${getCoinIconHtml(symbol, 32)}
                </div>
                <div class="coin-name">
                    <span class="coin-ticker">${symbol}</span>
                    <span class="coin-sub">${cryptoNames[symbol] || symbol}</span>
                </div>
            </div>
            <div class="coin-price">
                <span class="price-val">${formatPrice(data.price)}</span>
                <span class="price-change ${data.change24h < 0 ? 'neg' : ''}">${formatChange(data.change24h)}</span>
            </div>
        </div>
    `).join('');

    // Add click handlers
    marketList.querySelectorAll('.market-item').forEach(item => {
        item.addEventListener('click', () => {
            marketList.querySelectorAll('.market-item').forEach(i => i.classList.remove('active'));
            item.classList.add('active');
            const symbol = item.dataset.symbol;
            updateChartForSymbol(symbol, prices[symbol]);
        });
    });
}

// Update chart display
function updateChartForSymbol(symbol, data) {
    const pairPill = document.querySelector('.pair-pill span');
    if (pairPill) {
        pairPill.textContent = `${symbol} / USD`;
    }

    const highStat = document.querySelector('.chart-stat .stat-val');
    if (highStat) {
        highStat.textContent = formatPrice(data.high24h).replace('$', '');
    }

    const volStat = document.querySelectorAll('.chart-stat .stat-val')[1];
    if (volStat) {
        volStat.textContent = formatVolume(data.volume24h);
    }

    // Update order input
    const priceInput = document.querySelector('.input-pill input[type="text"]');
    if (priceInput) {
        priceInput.value = data.price.toLocaleString('en-US');
    }

    // Load order book for this symbol
    loadOrderBook(symbol);
}

// Update order book
async function loadOrderBook(symbol) {
    try {
        const orderBook = await getOrderBook(symbol);
        updateOrderBookDisplay(orderBook);
    } catch (error) {
        console.error('Failed to load order book:', error);
    }
}

function updateOrderBookDisplay(orderBook) {
    const orderBookList = document.querySelector('.order-book-list');
    if (!orderBookList) return;

    const asks = orderBook.asks.slice(0, 3).reverse();
    const bids = orderBook.bids.slice(0, 3);

    orderBookList.innerHTML = `
        ${asks.map(ask => `
            <div class="ob-row sell">
                <span class="ob-price">${formatPrice(ask.price).replace('$', '')}</span>
                <span class="ob-amount">${ask.amount.toFixed(4)}</span>
            </div>
        `).join('')}
        <div style="height: 1px; background: rgba(255,255,255,0.05); margin: 4px 0;"></div>
        ${bids.map(bid => `
            <div class="ob-row buy">
                <span class="ob-price">${formatPrice(bid.price).replace('$', '')}</span>
                <span class="ob-amount">${bid.amount.toFixed(4)}</span>
            </div>
        `).join('')}
    `;
}

// Update ticker tape
function updateTickerTape(ticker) {
    const tickerTrack = document.querySelector('.ticker-track');
    if (!tickerTrack) return;

    const tickerHTML = ticker.map(item => `
        <div class="ticker-item">
            <span class="ticker-name">${item.symbol}</span>
            <span class="ticker-price">${formatPrice(item.price)}</span>
            <span class="${item.change >= 0 ? 'ticker-up' : 'ticker-down'}">${formatChange(item.change)}</span>
        </div>
    `).join('');

    tickerTrack.innerHTML = tickerHTML + tickerHTML; // Duplicate for seamless scroll
}

// Update bots page
async function updateBotsPage() {
    try {
        const [bots, stats] = await Promise.all([getBots(), getBotsStats()]);

        // Only show "Add New Bot" for admins
        const isAdmin = window.currentUser && (window.currentUser.role === 'admin' || window.currentUser.role === 'moderator');

        // Show/hide header Create button for admins
        const createBotBtn = document.getElementById('createBotBtn');
        if (createBotBtn) {
            createBotBtn.style.display = isAdmin ? 'flex' : 'none';
        }

        // Update bots grid
        const botsGrid = document.querySelector('.bots-grid');
        if (botsGrid) {
            if (bots.length > 0) {
                const botCards = bots.map(bot => createBotCard(bot)).join('');
                const addCard = isAdmin ? `
                    <div class="bot-card" style="border-style: dashed; background: transparent; justify-content: center; align-items: center; min-height: 240px; cursor: pointer;" onclick="openCreateModal()">
                        <div style="width: 56px; height: 56px; border-radius: 50%; background: var(--surface); display: flex; align-items: center; justify-content: center; margin-bottom: 12px;">
                            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="var(--text-tertiary)"><path d="M12 5v14M5 12h14"></path></svg>
                        </div>
                        <div style="font-weight: 700; color: var(--text-secondary);">Add Binance Bot</div>
                        <div style="font-size: 12px; color: var(--text-tertiary); margin-top: 4px;">Connect Binance futures account</div>
                    </div>
                ` : '';
                botsGrid.innerHTML = botCards + addCard;
            } else {
                // No bots - show empty state
                const addCard = isAdmin ? `
                    <div class="bot-card" style="border-style: dashed; background: transparent; justify-content: center; align-items: center; min-height: 240px; cursor: pointer; grid-column: 1 / -1;" onclick="openCreateModal()">
                        <div style="width: 56px; height: 56px; border-radius: 50%; background: var(--surface); display: flex; align-items: center; justify-content: center; margin-bottom: 12px;">
                            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="var(--text-tertiary)"><path d="M12 5v14M5 12h14"></path></svg>
                        </div>
                        <div style="font-weight: 700; color: var(--text-secondary);">Add Your First Bot</div>
                        <div style="font-size: 12px; color: var(--text-tertiary); margin-top: 4px;">Connect Binance futures account</div>
                    </div>
                ` : `
                    <div style="grid-column: 1 / -1; text-align: center; padding: 60px 20px; color: var(--text-tertiary);">
                        <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" style="margin-bottom: 16px; opacity: 0.5;">
                            <path d="M20 12V8H6a2 2 0 0 1-2-2c0-1.1.9-2 2-2h12v4"></path>
                            <path d="M4 6v12c0 1.1.9 2 2 2h14v-4"></path>
                            <path d="M18 12a2 2 0 0 0-2 2c0 1.1.9 2 2 2h4v-4h-4z"></path>
                        </svg>
                        <div style="font-size: 16px; font-weight: 600; margin-bottom: 8px;">No Active Bots</div>
                        <div style="font-size: 14px;">Trading bots will appear here when available.</div>
                    </div>
                `;
                botsGrid.innerHTML = addCard;
            }
        }

        // Update collective stats
        const totalPL = document.querySelector('[data-total-pl]');
        if (totalPL) {
            totalPL.textContent = formatPrice(stats.totalProfit || 0);
        }

        const activeAllocation = document.querySelector('[data-active-allocation]');
        if (activeAllocation) {
            activeAllocation.textContent = formatPrice(stats.activeAllocation || 0);
        }
    } catch (error) {
        console.error('Failed to update bots page:', error);
    }
}

function createBotCard(bot) {
    const pair = bot.pair ? bot.pair.split('/')[0] : (bot.selected_symbol ? bot.selected_symbol.replace('USDT', '') : 'BTC');
    const isBinanceBot = bot.type === 'binance';
    const botSymbol = isBinanceBot ? (bot.selected_symbol || 'BTCUSDT').replace('USDT', '') : pair;

    const footerButton = isBinanceBot
        ? `<a href="/bot/${bot.id}" class="config-link" style="color: var(--accent-primary); text-decoration: none;">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor">
                    <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path>
                    <circle cx="12" cy="12" r="3"></circle>
                </svg>
                Open Chart
            </a>`
        : `<a href="/bot/${bot.id}" class="config-link" style="text-decoration: none;">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor">
                    <circle cx="12" cy="12" r="3"></circle>
                    <path d="M12 1v6m0 6v6m6-9h-6m-6 0H0"></path>
                </svg>
                View Details
            </a>`;

    const modeLabel = isBinanceBot
        ? `<span style="margin-left: 8px; font-size: 10px; padding: 2px 6px; background: ${bot.mode === 'bot' ? 'rgba(16, 185, 129, 0.2)' : 'rgba(255, 159, 64, 0.2)'}; color: ${bot.mode === 'bot' ? '#10B981' : '#FF9F40'}; border-radius: 4px;">${bot.mode === 'bot' ? 'LIVE' : 'TEST'}</span>`
        : '';

    // For Binance bots, show different stats layout
    const statsHtml = isBinanceBot ? `
            <div class="bot-stats">
                <div class="stat-item">
                    <div class="stat-label">Type</div>
                    <div class="stat-value">Futures</div>
                </div>
                <div class="stat-item">
                    <div class="stat-label">Running</div>
                    <div class="stat-value">${bot.runningTime}</div>
                </div>
                <div class="stat-item">
                    <div class="stat-label">Symbol</div>
                    <div class="stat-value">${bot.selected_symbol || 'BTCUSDT'}</div>
                </div>
                <div class="stat-item">
                    <div class="stat-label">Status</div>
                    <div class="stat-value ${bot.is_active ? 'up' : ''}">${bot.is_active ? 'Active' : 'Paused'}</div>
                </div>
            </div>
    ` : `
            <div class="bot-stats">
                <div class="stat-item">
                    <div class="stat-label">Total Profit</div>
                    <div class="stat-value ${bot.profit >= 0 ? 'up' : 'down'}">${formatPrice(bot.profit)}</div>
                </div>
                <div class="stat-item">
                    <div class="stat-label">Running Time</div>
                    <div class="stat-value">${bot.runningTime}</div>
                </div>
                <div class="stat-item">
                    <div class="stat-label">Daily P/L</div>
                    <div class="stat-value ${bot.dailyPL >= 0 ? 'up' : 'down'}">${formatChange(bot.dailyPL)}</div>
                </div>
                <div class="stat-item">
                    <div class="stat-label">Investment</div>
                    <div class="stat-value">${formatPrice(bot.investment)}</div>
                </div>
            </div>
    `;

    return `
        <div class="bot-card" data-bot-id="${bot.id}">
            <div class="bot-top-row">
                <div class="bot-info">
                    <div class="bot-icon">
                        ${getCoinIconHtml(botSymbol, 40)}
                    </div>
                    <div>
                        <div class="bot-name">${bot.name}${modeLabel}</div>
                        <div class="bot-type">${isBinanceBot ? 'Binance Futures' : bot.type + ' • ' + bot.pair}</div>
                    </div>
                </div>
                <label class="switch">
                    <input type="checkbox" ${bot.is_active ? 'checked' : ''} onchange="handleBotToggle(${bot.id})">
                    <span class="slider"></span>
                </label>
            </div>
            ${statsHtml}
            <div class="bot-footer">
                <div class="status-badge ${bot.is_active ? 'status-active' : 'status-inactive'}">
                    ${bot.is_active ? 'Running' : 'Paused'}
                </div>
                ${footerButton}
            </div>
        </div>
    `;
}

async function handleBotToggle(botId) {
    try {
        await toggleBot(botId);
        updateBotsPage();
    } catch (error) {
        console.error('Failed to toggle bot:', error);
        showDevModal();
    }
}

// Update portfolio page
async function updatePortfolioPage() {
    try {
        const portfolio = await getPortfolio();

        // Update total balance
        const totalBalance = document.querySelector('[data-total-balance]');
        if (totalBalance) {
            totalBalance.textContent = formatPrice(portfolio.totalValue);
        }

        // Update holdings
        updateUserBalance(portfolio.totalValue);

        // Update transactions
        const txList = document.querySelector('.scroll-y .history-item')?.parentElement;
        if (txList && portfolio.transactions.length > 0) {
            txList.innerHTML = portfolio.transactions.map(tx => createTransactionItem(tx)).join('');
        }

        // Update allocation chart
        updateAllocationChart(portfolio.allocation);
    } catch (error) {
        console.error('Failed to update portfolio:', error);
    }
}

function createTransactionItem(tx) {
    const isIncoming = tx.type === 'deposit' || tx.type === 'buy';
    return `
        <div class="history-item">
            <div class="tx-icon ${isIncoming ? 'incoming' : 'outgoing'}">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor">
                    ${isIncoming
                        ? '<path d="M7 13l5 5 5-5M12 18V6"></path>'
                        : '<path d="M7 11l5-5 5 5M12 6v12"></path>'}
                </svg>
            </div>
            <div class="tx-details">
                <span class="tx-title">${tx.type.charAt(0).toUpperCase() + tx.type.slice(1)} ${tx.currency}</span>
                <span class="tx-date">${new Date(tx.created_at).toLocaleDateString()}</span>
            </div>
            <div class="tx-asset">
                <div style="font-weight: 700; font-size: 14px;">${isIncoming ? '+' : '-'}${tx.amount} ${tx.currency}</div>
                <div style="font-size: 11px; color: var(--text-tertiary);">${formatPrice(tx.usd_value || 0)}</div>
            </div>
            <div class="tx-status" style="color: ${tx.status === 'completed' ? '#10B981' : '#F59E0B'};">
                ${tx.status.charAt(0).toUpperCase() + tx.status.slice(1)}
            </div>
        </div>
    `;
}

function updateAllocationChart(allocation) {
    const legend = document.querySelector('.legend');
    if (!legend || !allocation.length) return;

    legend.innerHTML = allocation.map((item, i) => {
        const colors = ['#FF3B30', '#627EEA', '#10B981', '#F59E0B', '#8B5CF6'];
        return `
            <div class="legend-item">
                <div class="legend-label">
                    <span class="dot" style="background: ${colors[i % colors.length]};"></span> ${item.currency}
                </div>
                <span style="font-weight: 600;">${item.percentage}%</span>
            </div>
        `;
    }).join('');
}

// Update profile page
async function updateProfilePage() {
    try {
        const profile = await getProfile();

        // Update user info fields
        const fullNameField = document.querySelector('[data-field="fullName"]');
        if (fullNameField) fullNameField.textContent = profile.user.fullName || '---';

        const emailField = document.querySelector('[data-field="email"]');
        if (emailField) emailField.textContent = profile.user.email || '---';

        const phoneField = document.querySelector('[data-field="phone"]');
        if (phoneField) phoneField.textContent = profile.user.phone || '---';

        // Update activity log
        const activityLog = document.querySelector('.activity-log');
        if (activityLog && profile.activityLog.length > 0) {
            activityLog.innerHTML = profile.activityLog.map(log => `
                <div class="log-item">
                    <div class="log-info">
                        <span class="log-title">${log.action}</span>
                        <span class="log-meta">${log.details || ''} ${log.ip_address ? '• IP: ' + log.ip_address : ''}</span>
                    </div>
                    <span class="log-meta">${getTimeAgo(log.created_at)}</span>
                </div>
            `).join('');
        }

        // Update payment methods
        const paymentSection = document.querySelector('.payment-method')?.parentElement;
        if (paymentSection && profile.paymentMethods.length > 0) {
            const paymentHTML = profile.paymentMethods.map(pm => `
                <div class="payment-method">
                    <div style="display: flex; align-items: center; gap: 16px;">
                        <div style="width: 48px; height: 32px; background: #222; border-radius: 6px; display: flex; align-items: center; justify-content: center; font-size: 10px; font-weight: 700;">
                            ${pm.type.toUpperCase()}
                        </div>
                        <div>
                            <div style="font-size: 14px; font-weight: 600;">•••• ${pm.card_last_four}</div>
                            <div style="font-size: 11px; color: var(--text-secondary);">Expires ${pm.expiry_date}</div>
                        </div>
                    </div>
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="var(--text-tertiary)" onclick="showDevModal()" style="cursor: pointer;">
                        <path d="M3 6h18"></path>
                        <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
                    </svg>
                </div>
            `).join('');

            paymentSection.innerHTML = paymentHTML + `
                <button class="btn-primary" style="height: 48px; background: var(--surface-secondary); color: white; border: 1px dashed rgba(255,255,255,0.2);" onclick="showDevModal()">
                    + Add New Payment Method
                </button>
            `;
        }

        updateUserBalance(profile.user.balance);
        updateUserAvatar(profile.user.fullName || profile.user.full_name || profile.user.email, profile.user.avatar);
    } catch (error) {
        console.error('Failed to update profile:', error);
    }
}

// ==================== NAVIGATION ====================

function setupNavigation() {
    // Header brand click - go to landing
    document.querySelectorAll('.brand-pill').forEach(brand => {
        brand.style.cursor = 'pointer';
        brand.addEventListener('click', () => {
            window.location.href = '/';
        });
    });

    // User pill click - go to profile
    document.querySelectorAll('.user-pill').forEach(pill => {
        pill.style.cursor = 'pointer';
        pill.addEventListener('click', () => {
            window.location.href = '/profile';
        });
    });
}

// ==================== AUTH FORMS ====================

function setupAuthForms() {
    const tabBtns = document.querySelectorAll('.tab-btn');
    const formContainer = document.querySelector('.form-container');

    if (!tabBtns.length || !formContainer) return;

    let isLogin = true;

    tabBtns.forEach((btn, index) => {
        btn.addEventListener('click', () => {
            tabBtns.forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            isLogin = index === 0;
            renderAuthForm(isLogin);
        });
    });

    function renderAuthForm(isLoginForm) {
        if (isLoginForm) {
            formContainer.innerHTML = `
                <div class="form-group">
                    <label class="form-label">Email Address</label>
                    <input type="email" class="form-input" placeholder="name@email.com" id="email">
                </div>
                <div class="form-group">
                    <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px;">
                        <label class="form-label" style="margin-bottom: 0;">Password</label>
                        <a href="#" style="color: var(--accent-primary); font-size: 12px; font-weight: 600; text-decoration: none;" onclick="showDevModal(); return false;">Forgot?</a>
                    </div>
                    <input type="password" class="form-input" placeholder="••••••••••••" id="password">
                </div>
                <button class="btn-submit" id="authSubmit">Access Dashboard</button>
                <div class="divider">or continue with</div>
                <div class="oauth-grid">
                    <div class="oauth-btn" onclick="showDevModal()">
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M12.48 10.92v3.28h7.84c-.24 1.84-.908 3.152-1.928 4.176-1.224 1.224-3.136 2.52-6.52 2.52-5.416 0-9.696-4.384-9.696-9.8s4.28-9.8 9.696-9.8c2.936 0 5.144 1.152 6.704 2.624l2.32-2.32c-1.968-1.88-4.512-3.328-9.024-3.328-7.96 0-14.48 6.52-14.48 14.48s6.52 14.48 14.48 14.48c4.224 0 7.408-1.392 9.824-3.92 2.496-2.496 3.272-5.992 3.272-8.736 0-.824-.064-1.608-.192-2.32h-12.912z"></path></svg>
                        Google
                    </div>
                    <div class="oauth-btn" onclick="showDevModal()">
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2C6.477 2 2 6.477 2 12c0 4.418 2.865 8.166 6.839 9.489.5.092.682-.217.682-.482 0-.237-.008-.866-.013-1.7-2.782.603-3.369-1.341-3.369-1.341-.454-1.152-1.11-1.459-1.11-1.459-.908-.62.069-.608.069-.608 1.003.07 1.531 1.03 1.531 1.03.892 1.529 2.341 1.087 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.11-4.555-4.943 0-1.091.39-1.984 1.029-2.683-.103-.253-.446-1.27.098-2.647 0 0 .84-.269 2.75 1.025A9.564 9.564 0 0112 6.844c.85.004 1.705.115 2.504.337 1.909-1.294 2.747-1.025 2.747-1.025.546 1.377.203 2.394.1 2.647.64.699 1.028 1.592 1.028 2.683 0 3.842-2.339 4.687-4.566 4.935.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.019 10.019 0 0022 12c0-5.523-4.477-10-10-10z"></path></svg>
                        GitHub
                    </div>
                </div>
                <div style="margin-top: 32px; text-align: center; font-size: 13px; color: var(--text-tertiary);">
                    By continuing, you agree to our <a href="#" style="color: var(--text-secondary); text-decoration: none;" onclick="showDevModal(); return false;">Terms of Service</a> and <a href="#" style="color: var(--text-secondary); text-decoration: none;" onclick="showDevModal(); return false;">Privacy Policy</a>.
                </div>
            `;
        } else {
            formContainer.innerHTML = `
                <div class="form-group">
                    <label class="form-label">Full Name</label>
                    <input type="text" class="form-input" placeholder="John Doe" id="fullName">
                </div>
                <div class="form-group">
                    <label class="form-label">Email Address</label>
                    <input type="email" class="form-input" placeholder="name@email.com" id="email">
                </div>
                <div class="form-group">
                    <label class="form-label">Phone (Optional)</label>
                    <input type="tel" class="form-input" placeholder="+1 (555) 000-0000" id="phone">
                </div>
                <div class="form-group">
                    <label class="form-label">Password</label>
                    <input type="password" class="form-input" placeholder="••••••••••••" id="password">
                </div>
                <button class="btn-submit" id="authSubmit">Create Account</button>
                <div style="margin-top: 24px; text-align: center; font-size: 13px; color: var(--text-tertiary);">
                    By registering, you agree to our <a href="#" style="color: var(--text-secondary); text-decoration: none;" onclick="showDevModal(); return false;">Terms of Service</a> and <a href="#" style="color: var(--text-secondary); text-decoration: none;" onclick="showDevModal(); return false;">Privacy Policy</a>.
                </div>
            `;
        }

        setupAuthSubmit(isLoginForm);
    }

    function setupAuthSubmit(isLoginForm) {
        const submitBtn = document.getElementById('authSubmit');
        if (!submitBtn) return;

        submitBtn.addEventListener('click', async (e) => {
            e.preventDefault();

            const email = document.getElementById('email')?.value;
            const password = document.getElementById('password')?.value;

            if (!email || !password) {
                alert('Please fill in all required fields');
                return;
            }

            try {
                submitBtn.disabled = true;
                submitBtn.textContent = 'Please wait...';

                if (isLoginForm) {
                    await login(email, password);
                } else {
                    const fullName = document.getElementById('fullName')?.value;
                    const phone = document.getElementById('phone')?.value;

                    if (!fullName) {
                        alert('Please enter your name');
                        submitBtn.disabled = false;
                        submitBtn.textContent = 'Create Account';
                        return;
                    }

                    await register(email, password, fullName, phone);
                }

                window.location.href = '/dashboard';
            } catch (error) {
                alert(error.message || 'Authentication error');
                submitBtn.disabled = false;
                submitBtn.textContent = isLoginForm ? 'Access Dashboard' : 'Create Account';
            }
        });
    }
}

// ==================== SETUP BUTTONS ====================

function setupButtons() {
    // Buy/Sell buttons
    document.querySelectorAll('.btn-primary').forEach(btn => {
        if (btn.textContent.includes('Buy') || btn.textContent.includes('Sell')) {
            btn.addEventListener('click', (e) => {
                e.preventDefault();
                showDevModal();
            });
        }
    });

    // Deposit/Withdraw buttons
    document.querySelectorAll('.btn-deposit, .btn-withdraw').forEach(btn => {
        btn.addEventListener('click', (e) => {
            e.preventDefault();
            showDevModal();
        });
    });

    // Create bot button
    document.querySelectorAll('.btn-create').forEach(btn => {
        btn.addEventListener('click', (e) => {
            e.preventDefault();
            showDevModal();
        });
    });

    // Icon buttons (add buttons)
    document.querySelectorAll('.icon-btn-sm').forEach(btn => {
        btn.addEventListener('click', (e) => {
            e.preventDefault();
            showDevModal();
        });
    });

    // Config links
    document.querySelectorAll('.config-link').forEach(link => {
        link.addEventListener('click', (e) => {
            e.preventDefault();
            showDevModal();
        });
    });

    // Settings nav items (exclude items with onclick attribute like Sign Out)
    document.querySelectorAll('.profile-nav-item').forEach(item => {
        if (!item.classList.contains('active') && !item.hasAttribute('onclick')) {
            item.addEventListener('click', (e) => {
                e.preventDefault();
                showDevModal();
            });
        }
    });

    // Download report button
    document.querySelectorAll('button').forEach(btn => {
        if (btn.textContent.includes('Download') || btn.textContent.includes('Add New')) {
            btn.addEventListener('click', (e) => {
                e.preventDefault();
                showDevModal();
            });
        }
    });

    // Toggle switches
    document.querySelectorAll('.toggle-option').forEach(option => {
        if (!option.classList.contains('active')) {
            option.addEventListener('click', (e) => {
                e.preventDefault();
                showDevModal();
            });
        }
    });

    // Time filter pills
    document.querySelectorAll('.pair-pill').forEach(pill => {
        if (pill.style.cursor !== 'default') {
            pill.style.cursor = 'pointer';
            pill.addEventListener('click', () => {
                showDevModal();
            });
        }
    });
}

// ==================== INITIALIZATION ====================

async function initializePage() {
    const path = window.location.pathname;

    // Setup navigation on all pages
    setupNavigation();
    setupButtons();

    // Load user data FIRST for authenticated pages (before page-specific initialization)
    const isAuthenticatedPage = path.includes('datedos') || path === '/dashboard' ||
                                 path.includes('portfolio') || path === '/portfolio' ||
                                 path.includes('bots') || path === '/bots' ||
                                 path.includes('porfile') || path === '/profile' ||
                                 path.includes('subscriptions') || path === '/subscriptions' ||
                                 path.includes('news') || path === '/news' ||
                                 path.includes('bot-detail') || path.startsWith('/bot/');

    if (isAuthenticatedPage) {
        try {
            const user = await getCurrentUser();
            const displayBalance = user.balance || user.demoBalance || 0;
            updateUserBalance(displayBalance);
            updateUserAvatar(user.fullName || user.full_name || user.email, user.avatar);
            window.currentUser = user;

            // Show admin nav link for admin/moderator
            const adminNavLink = document.getElementById('adminNavLink');
            if (adminNavLink && (user.role === 'admin' || user.role === 'moderator')) {
                adminNavLink.style.display = 'flex';
            }
        } catch (error) {
            console.log('User not logged in');
        }
    }

    // Page-specific initialization
    if (path === '/' || path.includes('index.html')) {
        // Landing page - update ticker
        try {
            const ticker = await getTicker();
            updateTickerTape(ticker);
        } catch (error) {
            console.error('Failed to load ticker:', error);
        }
    } else if (path.includes('reglogin') || path === '/login' || path === '/register') {
        // Auth page
        setupAuthForms();
    } else if (path.includes('datedos') || path === '/dashboard') {
        // Trading dashboard
        await initDashboard();
    } else if (path.includes('portfolio') || path === '/portfolio') {
        // Portfolio page
        await initDashboard();
        try {
            await updatePortfolioPage();
        } catch (error) {
            console.log('User not logged in');
        }
    } else if (path.includes('bots') || path === '/bots') {
        // Bots page
        await initDashboard();
        try {
            await updateBotsPage();
        } catch (error) {
            console.log('User not logged in');
        }
    } else if (path.includes('porfile') || path === '/profile') {
        // Profile page
        try {
            await updateProfilePage();
        } catch (error) {
            console.log('User not logged in');
        }
    }

    // Hide loading screen after everything is loaded
    hideLoadingScreen();
}

async function initDashboard() {
    try {
        const prices = await getMarketPrices();
        updateMarketList(prices);

        // Update chart with first symbol
        const firstSymbol = Object.keys(prices)[0];
        if (firstSymbol) {
            updateChartForSymbol(firstSymbol, prices[firstSymbol]);
        }

        // Set up auto-refresh every 10 seconds
        setInterval(async () => {
            try {
                const newPrices = await getMarketPrices();
                updateMarketList(newPrices);

                const activeItem = document.querySelector('.market-item.active');
                if (activeItem) {
                    const symbol = activeItem.dataset.symbol;
                    if (newPrices[symbol]) {
                        updateChartForSymbol(symbol, newPrices[symbol]);
                    }
                }
            } catch (error) {
                console.error('Auto-refresh failed:', error);
            }
        }, 10000);
    } catch (error) {
        console.error('Failed to initialize dashboard:', error);
    }
}

// Run on page load
document.addEventListener('DOMContentLoaded', () => {
    initializePage();
    createNotificationPanel();
    initSocketIO();

    // Load initial notification count
    const path = window.location.pathname;
    if (!path.includes('reglogin') && path !== '/login' && path !== '/register' && path !== '/' && !path.includes('index.html')) {
        loadNotifications();
    }
});

// Export for global access
window.YamatoApp = {
    login,
    logout,
    register,
    getMarketPrices,
    getPortfolio,
    getBots,
    toggleBot: handleBotToggle,
    showDevModal,
    updateUserAvatar,
    // 2FA
    get2FAStatus,
    setup2FA,
    verify2FA,
    disable2FA,
    // Wallets
    getWalletsWithBalances,
    addWalletAPI,
    deleteWalletAPI,
    refreshWalletBalance,
    // Portfolio Charts
    getPortfolioAllocation,
    getPortfolioPerformance
};

// Global function for inline onclick handlers
window.showDevModal = showDevModal;
window.closeDevModal = closeDevModal;
window.handleBotToggle = handleBotToggle;
window.showToast = showToast;
window.toggleNotificationPanel = toggleNotificationPanel;
window.markNotificationRead = markNotificationRead;
window.markAllNotificationsRead = markAllNotificationsRead;

// Placeholder functions for bots page (actual implementations in bots.html)
window.openCreateModal = window.openCreateModal || function() {
    console.log('openCreateModal not loaded');
    showDevModal();
};
window.openBotDetails = window.openBotDetails || function(botId) {
    console.log('openBotDetails not loaded', botId);
    showDevModal();
};
