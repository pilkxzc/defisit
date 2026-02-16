// Admin Panel JavaScript

let currentUser = null;
let usersPage = 1;
let transactionsPage = 1;
let auditPage = 1;
let newsPage = 1;
let subscriptionsPage = 1;

// Initialize admin panel
async function initAdminPanel() {
    try {
        // Check if user is authenticated and has admin rights
        const response = await fetch('/api/auth/me');
        if (!response.ok) {
            window.location.href = '/login';
            return;
        }

        currentUser = await response.json();

        // Check if user has admin or moderator role
        if (currentUser.role !== 'admin' && currentUser.role !== 'moderator') {
            document.getElementById('loadingState').style.display = 'none';
            document.getElementById('accessDenied').style.display = 'flex';
            return;
        }

        // Show admin panel
        document.getElementById('loadingState').style.display = 'none';
        document.getElementById('adminPanel').style.display = 'flex';

        // Update header
        document.getElementById('headerBalance').textContent = formatCurrency(currentUser.balance);

        // Update avatar with image or initial
        const avatarEl = document.getElementById('userAvatar');
        if (currentUser.avatar) {
            avatarEl.innerHTML = '';
            avatarEl.style.backgroundImage = `url(${currentUser.avatar})`;
            avatarEl.style.backgroundSize = 'cover';
            avatarEl.style.backgroundPosition = 'center';
        } else {
            avatarEl.style.backgroundImage = 'none';
            avatarEl.textContent = currentUser.fullName ? currentUser.fullName[0].toUpperCase() : 'U';
        }

        // Setup event listeners
        setupEventListeners();

        // Load initial data
        await loadDashboardStats();

    } catch (error) {
        console.error('Admin init error:', error);
        document.getElementById('loadingState').style.display = 'none';
        document.getElementById('accessDenied').style.display = 'flex';
    }
}

function setupEventListeners() {
    // Tab switching
    document.querySelectorAll('.tab-btn').forEach(btn => {
        btn.addEventListener('click', () => switchTab(btn.dataset.tab));
    });

    // User search
    const userSearch = document.getElementById('userSearch');
    let searchTimeout;
    userSearch.addEventListener('input', () => {
        clearTimeout(searchTimeout);
        searchTimeout = setTimeout(() => {
            usersPage = 1;
            loadUsers();
        }, 300);
    });

    // Subscription search
    const subscriptionSearch = document.getElementById('subscriptionSearch');
    let subscriptionSearchTimeout;
    if (subscriptionSearch) {
        subscriptionSearch.addEventListener('input', () => {
            clearTimeout(subscriptionSearchTimeout);
            subscriptionSearchTimeout = setTimeout(() => {
                subscriptionsPage = 1;
                loadSubscriptions();
            }, 300);
        });
    }

    // User edit form
    document.getElementById('userEditForm').addEventListener('submit', handleUserEdit);

    // Ban form
    document.getElementById('banForm').addEventListener('submit', handleBanUser);

    // Subscription form
    const subscriptionForm = document.getElementById('subscriptionForm');
    if (subscriptionForm) {
        subscriptionForm.addEventListener('submit', handleGrantSubscription);
    }

    // Subscription plan change - show/hide days select
    const subscriptionPlan = document.getElementById('subscriptionPlan');
    if (subscriptionPlan) {
        subscriptionPlan.addEventListener('change', (e) => {
            const daysGroup = document.getElementById('subscriptionDaysGroup');
            daysGroup.style.display = e.target.value === 'free' ? 'none' : 'block';
        });
    }
}

function switchTab(tabName) {
    // Update tab buttons
    document.querySelectorAll('.tab-btn').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.tab === tabName);
    });

    // Update tab content
    document.querySelectorAll('.tab-content').forEach(content => {
        content.classList.toggle('active', content.id === `tab-${tabName}`);
    });

    // Load data for the tab
    switch (tabName) {
        case 'dashboard':
            loadDashboardStats();
            break;
        case 'users':
            loadUsers();
            break;
        case 'subscriptions':
            loadSubscriptions();
            break;
        case 'transactions':
            loadTransactions();
            break;
        case 'bots':
            loadBots();
            break;
        case 'news':
            loadNews();
            break;
        case 'audit':
            loadAuditLogs();
            break;
    }
}

// Dashboard Stats
async function loadDashboardStats() {
    try {
        const response = await fetch('/api/admin/stats');
        if (!response.ok) throw new Error('Failed to fetch stats');

        const stats = await response.json();

        document.getElementById('statTotalUsers').textContent = stats.totalUsers;
        document.getElementById('statActiveUsers').textContent = stats.activeUsers;
        document.getElementById('statBannedUsers').textContent = stats.bannedUsers;
        document.getElementById('statNewUsers').textContent = stats.recentRegistrations;
        document.getElementById('statTotalTransactions').textContent = stats.totalTransactions;
        document.getElementById('statTotalVolume').textContent = formatCurrency(stats.totalVolume);
        document.getElementById('statTotalBots').textContent = stats.totalBots;
        document.getElementById('statActiveBots').textContent = stats.activeBots;

        // Load maintenance status
        await loadMaintenanceStatus();

    } catch (error) {
        console.error('Load stats error:', error);
    }
}

// Maintenance Mode
async function loadMaintenanceStatus() {
    try {
        const response = await fetch('/api/admin/maintenance');
        if (!response.ok) throw new Error('Failed to fetch maintenance status');

        const data = await response.json();
        const toggle = document.getElementById('maintenanceToggle');
        const status = document.getElementById('maintenanceStatus');

        if (toggle) {
            toggle.checked = data.enabled;
        }

        if (status) {
            if (data.enabled) {
                status.innerHTML = `<span style="color: var(--color-down);">Site is in maintenance mode</span><br><small style="color: var(--text-tertiary);">Enabled by: ${data.enabledBy} (${data.enabledAt})</small>`;
            } else {
                status.textContent = 'Site is operating normally';
            }
        }
    } catch (error) {
        console.error('Load maintenance status error:', error);
    }
}

async function toggleMaintenance() {
    const toggle = document.getElementById('maintenanceToggle');
    const enabled = toggle.checked;

    try {
        const response = await fetch('/api/admin/maintenance', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                enabled: enabled,
                message: 'Site is temporarily unavailable. Maintenance in progress. Please try again later.'
            })
        });

        if (!response.ok) throw new Error('Failed to toggle maintenance');

        const result = await response.json();
        showNotification(
            enabled ? 'Maintenance mode enabled' : 'Maintenance mode disabled',
            enabled ? 'warning' : 'success'
        );

        await loadMaintenanceStatus();

    } catch (error) {
        console.error('Toggle maintenance error:', error);
        toggle.checked = !enabled; // Revert toggle
        showNotification('Failed to change mode', 'error');
    }
}

// Users Management
async function loadUsers() {
    const search = document.getElementById('userSearch').value;
    const tableBody = document.getElementById('usersTableBody');

    try {
        const response = await fetch(`/api/admin/users?page=${usersPage}&limit=20&search=${encodeURIComponent(search)}`);
        if (!response.ok) throw new Error('Failed to fetch users');

        const data = await response.json();

        // Clear existing rows (keep header)
        const header = tableBody.querySelector('.table-row.header');
        tableBody.innerHTML = '';
        tableBody.appendChild(header);

        if (data.users.length === 0) {
            tableBody.innerHTML += `
                <div class="empty-state">
                    <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor">
                        <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"></path>
                        <circle cx="9" cy="7" r="4"></circle>
                        <path d="M23 21v-2a4 4 0 0 0-3-3.87"></path>
                        <path d="M16 3.13a4 4 0 0 1 0 7.75"></path>
                    </svg>
                    <div class="empty-state-text">No users found</div>
                </div>
            `;
            return;
        }

        data.users.forEach(user => {
            const row = document.createElement('div');
            row.className = 'table-row';
            row.innerHTML = `
                <div>${user.id}</div>
                <div class="user-cell">
                    <span class="user-name">${escapeHtml(user.fullName || 'N/A')}</span>
                    <span class="user-email">${escapeHtml(user.email)}</span>
                </div>
                <div>
                    <div style="font-size: 13px;">Demo: ${formatCurrency(user.demoBalance)}</div>
                    <div style="font-size: 11px; color: var(--text-tertiary);">Real: ${formatCurrency(user.realBalance)}</div>
                </div>
                <div><span class="role-badge ${user.role}">${user.role}</span></div>
                <div><span class="status-badge ${user.isBanned ? 'banned' : 'active'}">${user.isBanned ? 'Banned' : 'Active'}</span></div>
                <div class="actions-cell">
                    <button class="action-btn secondary" onclick="openEditModal(${user.id})">Edit</button>
                    ${user.isBanned
                        ? `<button class="action-btn success" onclick="unbanUser(${user.id})">Unban</button>`
                        : `<button class="action-btn danger" onclick="openBanModal(${user.id})">Ban</button>`
                    }
                </div>
            `;
            tableBody.appendChild(row);
        });

        // Render pagination
        renderPagination('usersPagination', data.page, data.totalPages, (page) => {
            usersPage = page;
            loadUsers();
        });

    } catch (error) {
        console.error('Load users error:', error);
        tableBody.innerHTML += `<div class="empty-state"><div class="empty-state-text">Error loading users</div></div>`;
    }
}

async function openEditModal(userId) {
    try {
        const response = await fetch(`/api/admin/users/${userId}`);
        if (!response.ok) throw new Error('Failed to fetch user');

        const data = await response.json();
        const user = data.user;

        document.getElementById('editUserId').value = user.id;
        document.getElementById('editFullName').value = user.fullName || '';
        document.getElementById('editEmail').value = user.email;
        document.getElementById('editPhone').value = user.phone || '';
        document.getElementById('editDemoBalance').value = user.demoBalance || 0;
        document.getElementById('editRole').value = user.role || 'user';

        openModal('userModal');

    } catch (error) {
        console.error('Open edit modal error:', error);
        showNotification('Failed to load user details', 'error');
    }
}

async function handleUserEdit(e) {
    e.preventDefault();

    const userId = document.getElementById('editUserId').value;
    const data = {
        fullName: document.getElementById('editFullName').value,
        phone: document.getElementById('editPhone').value,
        demoBalance: parseFloat(document.getElementById('editDemoBalance').value) || 0
    };

    const newRole = document.getElementById('editRole').value;

    try {
        // Update user details
        const response = await fetch(`/api/admin/users/${userId}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(data)
        });

        if (!response.ok) throw new Error('Failed to update user');

        // Update role if changed
        const roleResponse = await fetch(`/api/admin/users/${userId}/role`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ role: newRole })
        });

        if (!roleResponse.ok) {
            const roleError = await roleResponse.json();
            throw new Error(roleError.error || 'Failed to update role');
        }

        closeModal('userModal');
        showNotification('User updated successfully', 'success');
        loadUsers();

    } catch (error) {
        console.error('Update user error:', error);
        showNotification(error.message || 'Failed to update user', 'error');
    }
}

function openBanModal(userId) {
    document.getElementById('banUserId').value = userId;
    document.getElementById('banReason').value = '';
    openModal('banModal');
}

async function handleBanUser(e) {
    e.preventDefault();

    const userId = document.getElementById('banUserId').value;
    const reason = document.getElementById('banReason').value;

    try {
        const response = await fetch(`/api/admin/users/${userId}/ban`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ reason })
        });

        if (!response.ok) {
            const error = await response.json();
            throw new Error(error.error || 'Failed to ban user');
        }

        closeModal('banModal');
        showNotification('User banned successfully', 'success');
        loadUsers();
        loadDashboardStats();

    } catch (error) {
        console.error('Ban user error:', error);
        showNotification(error.message || 'Failed to ban user', 'error');
    }
}

let pendingUnbanUserId = null;
let pendingDeleteBotId = null;

async function unbanUser(userId) {
    pendingUnbanUserId = userId;
    showConfirmModal('Unban User', 'Are you sure you want to unban this user?', confirmUnbanUser);
}

async function confirmUnbanUser() {
    if (!pendingUnbanUserId) return;
    const userId = pendingUnbanUserId;
    pendingUnbanUserId = null;
    closeConfirmModal();

    try {
        const response = await fetch(`/api/admin/users/${userId}/unban`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' }
        });

        if (!response.ok) throw new Error('Failed to unban user');

        showNotification('User unbanned successfully', 'success');
        loadUsers();
        loadDashboardStats();

    } catch (error) {
        console.error('Unban user error:', error);
        showNotification('Failed to unban user', 'error');
    }
}

// Transactions
async function loadTransactions() {
    const tableBody = document.getElementById('transactionsTableBody');

    try {
        const response = await fetch(`/api/admin/transactions?page=${transactionsPage}&limit=50`);
        if (!response.ok) throw new Error('Failed to fetch transactions');

        const data = await response.json();

        // Clear existing rows (keep header)
        const header = tableBody.querySelector('.table-row.header');
        tableBody.innerHTML = '';
        tableBody.appendChild(header);

        if (data.transactions.length === 0) {
            tableBody.innerHTML += `
                <div class="empty-state">
                    <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor">
                        <line x1="12" y1="1" x2="12" y2="23"></line>
                        <path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"></path>
                    </svg>
                    <div class="empty-state-text">No transactions found</div>
                </div>
            `;
            return;
        }

        data.transactions.forEach(tx => {
            const row = document.createElement('div');
            row.className = 'table-row';
            row.innerHTML = `
                <div>${tx.id}</div>
                <div class="user-cell">
                    <span class="user-name">${escapeHtml(tx.userName || 'N/A')}</span>
                    <span class="user-email">${escapeHtml(tx.userEmail)}</span>
                </div>
                <div><span class="status-badge ${tx.type === 'buy' ? 'active' : 'inactive'}">${tx.type}</span></div>
                <div>${tx.currency}</div>
                <div>${tx.amount?.toFixed(6) || '0'}</div>
                <div><span class="status-badge ${tx.status === 'completed' ? 'active' : 'inactive'}">${tx.status}</span></div>
                <div style="font-size: 12px; color: var(--text-tertiary);">${formatDate(tx.createdAt)}</div>
            `;
            tableBody.appendChild(row);
        });

        // Render pagination
        renderPagination('transactionsPagination', data.page, data.totalPages, (page) => {
            transactionsPage = page;
            loadTransactions();
        });

    } catch (error) {
        console.error('Load transactions error:', error);
        tableBody.innerHTML += `<div class="empty-state"><div class="empty-state-text">Error loading transactions</div></div>`;
    }
}

// Bots
async function loadBots() {
    const tableBody = document.getElementById('botsTableBody');

    try {
        const response = await fetch('/api/admin/bots');
        if (!response.ok) throw new Error('Failed to fetch bots');

        const data = await response.json();

        // Clear existing rows (keep header)
        const header = tableBody.querySelector('.table-row.header');
        tableBody.innerHTML = '';
        tableBody.appendChild(header);

        if (data.bots.length === 0) {
            tableBody.innerHTML += `
                <div class="empty-state">
                    <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor">
                        <path d="M20 12V8H6a2 2 0 0 1-2-2c0-1.1.9-2 2-2h12v4"></path>
                        <path d="M4 6v12c0 1.1.9 2 2 2h14v-4"></path>
                        <path d="M18 12a2 2 0 0 0-2 2c0 1.1.9 2 2 2h4v-4h-4z"></path>
                    </svg>
                    <div class="empty-state-text">No bots found</div>
                </div>
            `;
            return;
        }

        data.bots.forEach(bot => {
            const row = document.createElement('div');
            row.className = 'table-row';
            row.innerHTML = `
                <div>${escapeHtml(bot.name)}</div>
                <div class="user-cell">
                    <span class="user-name">${escapeHtml(bot.userName || 'N/A')}</span>
                    <span class="user-email">${escapeHtml(bot.userEmail)}</span>
                </div>
                <div>${bot.type}</div>
                <div>${bot.pair}</div>
                <div class="${bot.profit >= 0 ? 'up' : 'down'}">${bot.profit >= 0 ? '+' : ''}${bot.profit?.toFixed(2) || 0}%</div>
                <div><span class="status-badge ${bot.isActive ? 'active' : 'inactive'}">${bot.isActive ? 'Active' : 'Stopped'}</span></div>
                <div class="actions-cell">
                    <button class="action-btn ${bot.isActive ? 'danger' : 'success'}" onclick="toggleBot(${bot.id}, ${!bot.isActive})">
                        ${bot.isActive ? 'Stop' : 'Start'}
                    </button>
                    <button class="action-btn danger" onclick="deleteBot(${bot.id})">Delete</button>
                </div>
            `;
            tableBody.appendChild(row);
        });

    } catch (error) {
        console.error('Load bots error:', error);
        tableBody.innerHTML += `<div class="empty-state"><div class="empty-state-text">Error loading bots</div></div>`;
    }
}

async function toggleBot(botId, isActive) {
    try {
        const response = await fetch(`/api/admin/bots/${botId}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ isActive })
        });

        if (!response.ok) throw new Error('Failed to toggle bot');

        showNotification(`Bot ${isActive ? 'started' : 'stopped'} successfully`, 'success');
        loadBots();
        loadDashboardStats();

    } catch (error) {
        console.error('Toggle bot error:', error);
        showNotification('Failed to toggle bot', 'error');
    }
}

async function deleteBot(botId) {
    pendingDeleteBotId = botId;
    showConfirmModal('Delete Bot', 'Are you sure you want to delete this bot?', confirmDeleteBot);
}

async function confirmDeleteBot() {
    if (!pendingDeleteBotId) return;
    const botId = pendingDeleteBotId;
    pendingDeleteBotId = null;
    closeConfirmModal();

    try {
        const response = await fetch(`/api/admin/bots/${botId}`, {
            method: 'DELETE'
        });

        if (!response.ok) throw new Error('Failed to delete bot');

        showNotification('Bot deleted successfully', 'success');
        loadBots();
        loadDashboardStats();

    } catch (error) {
        console.error('Delete bot error:', error);
        showNotification('Failed to delete bot', 'error');
    }
}

// Generic confirm modal functions
let confirmCallback = null;

function showConfirmModal(title, message, callback) {
    confirmCallback = callback;

    // Create or get confirm modal
    let modal = document.getElementById('confirmModal');
    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'confirmModal';
        modal.className = 'modal-overlay';
        modal.innerHTML = `
            <div class="modal-card" style="max-width: 400px; text-align: center;">
                <div class="modal-header" style="justify-content: center; margin-bottom: 16px;">
                    <span class="modal-title" id="confirmModalTitle"></span>
                </div>
                <p id="confirmModalMessage" style="color: var(--text-secondary); margin-bottom: 24px;"></p>
                <div class="modal-actions" style="justify-content: center;">
                    <button type="button" class="action-btn secondary" onclick="closeConfirmModal()">Cancel</button>
                    <button type="button" class="action-btn primary" onclick="executeConfirmCallback()">Confirm</button>
                </div>
            </div>
        `;
        document.body.appendChild(modal);
    }

    document.getElementById('confirmModalTitle').textContent = title;
    document.getElementById('confirmModalMessage').textContent = message;
    modal.classList.add('active');
}

function closeConfirmModal() {
    const modal = document.getElementById('confirmModal');
    if (modal) modal.classList.remove('active');
    confirmCallback = null;
}

function executeConfirmCallback() {
    if (confirmCallback) confirmCallback();
}

// Audit Logs
async function loadAuditLogs() {
    const tableBody = document.getElementById('auditTableBody');

    try {
        const response = await fetch(`/api/admin/audit-logs?page=${auditPage}&limit=50`);
        if (!response.ok) throw new Error('Failed to fetch audit logs');

        const data = await response.json();

        // Clear existing rows (keep header)
        const header = tableBody.querySelector('.table-row.header');
        tableBody.innerHTML = '';
        tableBody.appendChild(header);

        if (data.logs.length === 0) {
            tableBody.innerHTML += `
                <div class="empty-state">
                    <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor">
                        <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path>
                        <polyline points="14 2 14 8 20 8"></polyline>
                        <line x1="16" y1="13" x2="8" y2="13"></line>
                        <line x1="16" y1="17" x2="8" y2="17"></line>
                        <polyline points="10 9 9 9 8 9"></polyline>
                    </svg>
                    <div class="empty-state-text">No audit logs found</div>
                </div>
            `;
            return;
        }

        data.logs.forEach(log => {
            const row = document.createElement('div');
            row.className = 'table-row';
            row.innerHTML = `
                <div style="font-size: 12px;">${formatDate(log.createdAt)}</div>
                <div class="user-cell">
                    <span class="user-name">${escapeHtml(log.adminName || 'N/A')}</span>
                    <span class="user-email">${escapeHtml(log.adminEmail)}</span>
                </div>
                <div><span class="status-badge ${getActionClass(log.action)}">${formatAction(log.action)}</span></div>
                <div style="font-size: 12px; color: var(--text-secondary);">${escapeHtml(log.details || '-')}</div>
                <div style="font-size: 12px; color: var(--text-tertiary);">${log.ipAddress || '-'}</div>
            `;
            tableBody.appendChild(row);
        });

        // Render pagination
        renderPagination('auditPagination', data.page, data.totalPages, (page) => {
            auditPage = page;
            loadAuditLogs();
        });

    } catch (error) {
        console.error('Load audit logs error:', error);
        tableBody.innerHTML += `<div class="empty-state"><div class="empty-state-text">Error loading audit logs</div></div>`;
    }
}

function getActionClass(action) {
    if (action.includes('ban')) return 'banned';
    if (action.includes('unban') || action.includes('grant')) return 'active';
    return 'inactive';
}

function formatAction(action) {
    return action.replace(/_/g, ' ').replace(/\b\w/g, l => l.toUpperCase());
}

// Utility Functions
function renderPagination(containerId, currentPage, totalPages, onPageChange) {
    const container = document.getElementById(containerId);
    if (!container) return;

    container.innerHTML = '';

    if (totalPages <= 1) return;

    // Previous button
    const prevBtn = document.createElement('button');
    prevBtn.className = 'page-btn';
    prevBtn.innerHTML = '&lt;';
    prevBtn.disabled = currentPage === 1;
    prevBtn.onclick = () => onPageChange(currentPage - 1);
    container.appendChild(prevBtn);

    // Page info
    const info = document.createElement('span');
    info.className = 'page-info';
    info.textContent = `Page ${currentPage} of ${totalPages}`;
    container.appendChild(info);

    // Next button
    const nextBtn = document.createElement('button');
    nextBtn.className = 'page-btn';
    nextBtn.innerHTML = '&gt;';
    nextBtn.disabled = currentPage === totalPages;
    nextBtn.onclick = () => onPageChange(currentPage + 1);
    container.appendChild(nextBtn);
}

function openModal(modalId) {
    document.getElementById(modalId).classList.add('active');
}

function closeModal(modalId) {
    document.getElementById(modalId).classList.remove('active');
}

function formatCurrency(value) {
    return new Intl.NumberFormat('en-US', {
        style: 'currency',
        currency: 'USD',
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
    }).format(value || 0);
}

function formatDate(dateString) {
    if (!dateString) return '-';
    const date = new Date(dateString);
    return date.toLocaleString('uk-UA', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
    });
}

function escapeHtml(text) {
    if (!text) return '';
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}

function showNotification(message, type = 'info') {
    // Check if showNotification exists in app.js
    if (typeof window.showNotification === 'function') {
        window.showNotification(message, type);
        return;
    }

    // Simple fallback notification
    const notification = document.createElement('div');
    notification.style.cssText = `
        position: fixed;
        bottom: 20px;
        right: 20px;
        padding: 16px 24px;
        background: ${type === 'error' ? '#EF4444' : type === 'success' ? '#10B981' : '#3B82F6'};
        color: white;
        border-radius: 12px;
        font-weight: 600;
        z-index: 9999;
        animation: slideIn 0.3s ease;
    `;
    notification.textContent = message;
    document.body.appendChild(notification);

    setTimeout(() => {
        notification.style.animation = 'slideOut 0.3s ease';
        setTimeout(() => notification.remove(), 300);
    }, 3000);
}

// ==================== NEWS MANAGEMENT ====================

async function loadNews() {
    const tableBody = document.getElementById('newsTableBody');

    try {
        const response = await fetch(`/api/admin/news?page=${newsPage}&limit=20`);
        if (!response.ok) throw new Error('Failed to fetch news');

        const data = await response.json();

        // Clear existing rows (keep header)
        const header = tableBody.querySelector('.table-row.header');
        tableBody.innerHTML = '';
        tableBody.appendChild(header);

        if (data.news.length === 0) {
            tableBody.innerHTML += `
                <div class="empty-state">
                    <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor">
                        <path d="M4 22h16a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2H8a2 2 0 0 0-2 2v16a2 2 0 0 1-2 2Zm0 0a2 2 0 0 1-2-2v-9c0-1.1.9-2 2-2h2"></path>
                    </svg>
                    <div class="empty-state-text">No news found. Click "Add News" to create one.</div>
                </div>
            `;
            return;
        }

        data.news.forEach(news => {
            const row = document.createElement('div');
            row.className = 'table-row';

            // Create inner elements
            row.innerHTML = `
                <div>${news.id}</div>
                <div style="font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">${escapeHtml(news.title)}</div>
                <div><span class="category-badge ${news.category}">${news.category}</span></div>
                <div><span class="status-badge ${news.isPublished ? 'active' : 'inactive'}">${news.isPublished ? 'Published' : 'Draft'}</span></div>
                <div style="font-size: 12px; color: var(--text-secondary);">${escapeHtml(news.authorName || 'Unknown')}</div>
                <div style="font-size: 12px; color: var(--text-tertiary);">${formatDate(news.createdAt)}</div>
                <div class="actions-cell">
                    <button class="action-btn secondary" data-edit-id="${news.id}">Edit</button>
                    <button class="action-btn danger" data-delete-id="${news.id}" data-delete-title="${escapeHtml(news.title)}">Delete</button>
                </div>
            `;

            // Add event listeners
            row.querySelector('[data-edit-id]').addEventListener('click', () => editNews(news.id));
            row.querySelector('[data-delete-id]').addEventListener('click', () => openDeleteNewsModal(news.id, news.title));

            tableBody.appendChild(row);
        });

        // Render pagination
        renderPagination('newsPagination', data.page, data.totalPages, (page) => {
            newsPage = page;
            loadNews();
        });

    } catch (error) {
        console.error('Load news error:', error);
        tableBody.innerHTML += `<div class="empty-state"><div class="empty-state-text">Error loading news</div></div>`;
    }
}

function openNewsModal(newsData = null) {
    const modal = document.getElementById('newsModal');
    const form = document.getElementById('newsForm');
    const title = document.getElementById('newsModalTitle');
    const submitBtn = document.getElementById('newsSubmitBtn');

    // Reset form
    form.reset();
    document.getElementById('editNewsId').value = '';

    if (newsData) {
        // Edit mode
        title.textContent = 'Edit News';
        submitBtn.textContent = 'Save Changes';
        document.getElementById('editNewsId').value = newsData.id;
        document.getElementById('newsTitle').value = newsData.title || '';
        document.getElementById('newsCategory').value = newsData.category || 'update';
        document.getElementById('newsExcerpt').value = newsData.excerpt || '';
        document.getElementById('newsContent').value = newsData.content || '';
        document.getElementById('newsImageUrl').value = newsData.imageUrl || '';
        document.getElementById('newsPublished').checked = newsData.isPublished !== false;
    } else {
        // Create mode
        title.textContent = 'Add News';
        submitBtn.textContent = 'Create News';
        document.getElementById('newsPublished').checked = true;
    }

    openModal('newsModal');
}

async function editNews(newsId) {
    try {
        const response = await fetch(`/api/admin/news?page=1&limit=100`);
        if (!response.ok) throw new Error('Failed to fetch news');

        const data = await response.json();
        const news = data.news.find(n => n.id === newsId);

        if (!news) {
            showNotification('News not found', 'error');
            return;
        }

        // Get full news data
        const fullResponse = await fetch(`/api/news/${newsId}`);
        let fullNews = news;
        if (fullResponse.ok) {
            fullNews = await fullResponse.json();
            fullNews.isPublished = news.isPublished;
        }

        openNewsModal(fullNews);

    } catch (error) {
        console.error('Edit news error:', error);
        showNotification('Failed to load news details', 'error');
    }
}

function openDeleteNewsModal(newsId, newsTitle) {
    document.getElementById('deleteNewsId').value = newsId;
    document.getElementById('deleteNewsTitle').textContent = newsTitle;
    openModal('deleteNewsModal');
}

async function confirmDeleteNews() {
    const newsId = document.getElementById('deleteNewsId').value;

    try {
        const response = await fetch(`/api/admin/news/${newsId}`, {
            method: 'DELETE'
        });

        if (!response.ok) throw new Error('Failed to delete news');

        closeModal('deleteNewsModal');
        showNotification('News deleted successfully', 'success');
        loadNews();

    } catch (error) {
        console.error('Delete news error:', error);
        showNotification('Failed to delete news', 'error');
    }
}

// Handle news form submission
document.addEventListener('DOMContentLoaded', () => {
    const newsForm = document.getElementById('newsForm');
    if (newsForm) {
        newsForm.addEventListener('submit', async (e) => {
            e.preventDefault();

            const newsId = document.getElementById('editNewsId').value;
            const data = {
                title: document.getElementById('newsTitle').value,
                category: document.getElementById('newsCategory').value,
                excerpt: document.getElementById('newsExcerpt').value,
                content: document.getElementById('newsContent').value,
                imageUrl: document.getElementById('newsImageUrl').value,
                isPublished: document.getElementById('newsPublished').checked
            };

            try {
                let response;
                if (newsId) {
                    // Update existing news
                    response = await fetch(`/api/admin/news/${newsId}`, {
                        method: 'PATCH',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify(data)
                    });
                } else {
                    // Create new news
                    response = await fetch('/api/admin/news', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify(data)
                    });
                }

                if (!response.ok) {
                    const error = await response.json();
                    throw new Error(error.error || 'Failed to save news');
                }

                closeModal('newsModal');
                showNotification(newsId ? 'News updated successfully' : 'News created successfully', 'success');
                loadNews();

            } catch (error) {
                console.error('Save news error:', error);
                showNotification(error.message || 'Failed to save news', 'error');
            }
        });
    }
});

// Close modal on overlay click
document.querySelectorAll('.modal-overlay').forEach(overlay => {
    overlay.addEventListener('click', (e) => {
        if (e.target === overlay) {
            overlay.classList.remove('active');
        }
    });
});

// ==================== SUBSCRIPTIONS MANAGEMENT ====================

async function loadSubscriptions() {
    const search = document.getElementById('subscriptionSearch')?.value || '';
    const tableBody = document.getElementById('subscriptionsTableBody');

    try {
        const response = await fetch(`/api/admin/subscriptions?page=${subscriptionsPage}&limit=20&search=${encodeURIComponent(search)}`);
        if (!response.ok) throw new Error('Failed to fetch subscriptions');

        const data = await response.json();

        // Clear existing rows (keep header)
        const header = tableBody.querySelector('.table-row.header');
        tableBody.innerHTML = '';
        tableBody.appendChild(header);

        if (data.users.length === 0) {
            tableBody.innerHTML += `
                <div class="empty-state">
                    <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor">
                        <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>
                    </svg>
                    <div class="empty-state-text">No users found</div>
                </div>
            `;
            return;
        }

        data.users.forEach(user => {
            const row = document.createElement('div');
            row.className = 'table-row';

            const isExpired = user.subscriptionExpiresAt && new Date(user.subscriptionExpiresAt) < new Date();
            const planClass = user.subscriptionPlan === 'free' || isExpired ? 'free' : user.subscriptionPlan;
            const displayPlan = isExpired ? 'Expired' : user.subscriptionPlan.charAt(0).toUpperCase() + user.subscriptionPlan.slice(1);

            const expiresText = user.subscriptionExpiresAt
                ? formatDate(user.subscriptionExpiresAt)
                : '-';

            const statusText = user.subscriptionPlan === 'free'
                ? 'No subscription'
                : (isExpired ? 'Expired' : 'Active');
            const statusClass = user.subscriptionPlan === 'free' || isExpired ? 'inactive' : 'active';

            row.innerHTML = `
                <div>${user.id}</div>
                <div class="user-cell">
                    <span class="user-name">${escapeHtml(user.fullName || 'N/A')}</span>
                    <span class="user-email">${escapeHtml(user.email)}</span>
                </div>
                <div><span class="plan-badge ${planClass}">${displayPlan}</span></div>
                <div style="font-size: 12px; color: var(--text-secondary);">${expiresText}</div>
                <div><span class="status-badge ${statusClass}">${statusText}</span></div>
                <div class="actions-cell">
                    <button class="action-btn primary" onclick="openSubscriptionModal(${user.id}, '${escapeHtml(user.fullName || user.email)}', '${user.subscriptionPlan}')">
                        ${user.subscriptionPlan === 'free' ? 'Grant' : 'Edit'}
                    </button>
                    ${user.subscriptionPlan !== 'free' ? `
                        <button class="action-btn danger" onclick="openRevokeSubscriptionModal(${user.id}, '${escapeHtml(user.fullName || user.email)}', '${user.subscriptionPlan}')">Revoke</button>
                    ` : ''}
                </div>
            `;
            tableBody.appendChild(row);
        });

        // Render pagination
        renderPagination('subscriptionsPagination', data.page, data.totalPages, (page) => {
            subscriptionsPage = page;
            loadSubscriptions();
        });

    } catch (error) {
        console.error('Load subscriptions error:', error);
        tableBody.innerHTML += `<div class="empty-state"><div class="empty-state-text">Error loading subscriptions</div></div>`;
    }
}

function openSubscriptionModal(userId, userName, currentPlan) {
    document.getElementById('subscriptionUserId').value = userId;
    document.getElementById('subscriptionUserName').value = userName;
    document.getElementById('subscriptionPlan').value = currentPlan || 'free';

    // Show/hide days group based on current plan
    const daysGroup = document.getElementById('subscriptionDaysGroup');
    daysGroup.style.display = currentPlan === 'free' ? 'none' : 'block';

    openModal('subscriptionModal');
}

async function handleGrantSubscription(e) {
    e.preventDefault();

    const userId = document.getElementById('subscriptionUserId').value;
    const plan = document.getElementById('subscriptionPlan').value;
    const days = document.getElementById('subscriptionDays').value;

    try {
        const response = await fetch(`/api/admin/users/${userId}/subscription`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ plan, days: parseInt(days) })
        });

        if (!response.ok) {
            const error = await response.json();
            throw new Error(error.error || 'Failed to grant subscription');
        }

        closeModal('subscriptionModal');
        showNotification(
            plan === 'free' ? 'Subscription removed successfully' : `${plan.toUpperCase()} subscription granted for ${days} days`,
            'success'
        );
        loadSubscriptions();

    } catch (error) {
        console.error('Grant subscription error:', error);
        showNotification(error.message || 'Failed to grant subscription', 'error');
    }
}

function openRevokeSubscriptionModal(userId, userName, plan) {
    document.getElementById('revokeSubscriptionUserId').value = userId;
    document.getElementById('revokeSubscriptionUserName').textContent = userName;
    document.getElementById('revokeSubscriptionPlan').textContent = `Current plan: ${plan.toUpperCase()}`;
    openModal('revokeSubscriptionModal');
}

async function confirmRevokeSubscription() {
    const userId = document.getElementById('revokeSubscriptionUserId').value;

    try {
        const response = await fetch(`/api/admin/users/${userId}/subscription`, {
            method: 'DELETE'
        });

        if (!response.ok) {
            const error = await response.json();
            throw new Error(error.error || 'Failed to revoke subscription');
        }

        closeModal('revokeSubscriptionModal');
        showNotification('Subscription revoked successfully', 'success');
        loadSubscriptions();

    } catch (error) {
        console.error('Revoke subscription error:', error);
        showNotification(error.message || 'Failed to revoke subscription', 'error');
    }
}

// Initialize on DOM load
document.addEventListener('DOMContentLoaded', initAdminPanel);
