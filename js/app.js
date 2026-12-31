/**
 * Main Application Orchestrator - AttendanceHub
 * Handles routing, theme switching, modal management, toasts, and multi-tab synchronization.
 */

class App {
  constructor() {
    this.currentTheme = localStorage.getItem('attendance_theme') || 'dark';
    this.init();
  }

  init() {
    this.applyTheme(this.currentTheme);
    this.setupEventListeners();
    this.syncAuthState();
    this.updateCloudSyncUI();
    this.initCloudSync();
    if (window.notificationManager) {
      window.notificationManager.updateBadge();
    }

    // Listen for storage changes across other tabs
    window.addEventListener('storage', (e) => {
      if (e.key && e.key.startsWith('attendance_')) {
        window.attendanceStore.broadcastChange();
        if (window.notificationManager) window.notificationManager.updateBadge();
      }
    });
  }

  initCloudSync() {
    if (!window.cloudSync) return;
    const urlCfg = typeof window.cloudSync.getUrlConfig === 'function' ? window.cloudSync.getUrlConfig() : null;
    if (urlCfg && typeof window.cloudSync.connectFromToken === 'function') {
      const hash = String(window.location.hash || '');
      const hashMatch = hash.match(/(?:^#|&)fb=([^&]+)/);
      const params = new URLSearchParams(window.location.search || '');
      const token = hashMatch ? hashMatch[1] : params.get('fb');
      if (token) {
        window.cloudSync.connectFromToken(token).catch((err) => {
          console.warn('Cloud sync URL auto-connect failed:', err);
        });
        return;
      }
    }
    if (typeof window.cloudSync.init === 'function') {
      window.cloudSync.init().catch((err) => {
        console.warn('Cloud sync auto-init failed:', err);
      });
    }
  }

  updateCloudSyncUI() {
    const btn = document.getElementById('cloud-sync-btn');
    const dot = document.getElementById('cloud-sync-dot');
    const label = document.getElementById('cloud-sync-label');
    const localBanner = document.getElementById('teacher-local-mode-banner');
    if (!window.cloudSync) return;

    const st = window.cloudSync.getStatus();
    if (btn && dot && label) {
      dot.className = 'sync-dot';
      if (st.status === 'connected' && st.authSetupRequired) {
        dot.classList.add('connecting');
        label.textContent = 'Cloud (Legacy)';
        btn.title = st.message || 'Enable Firebase Auth (Email/Password + Anonymous) for isolated sync';
      } else if (st.status === 'connected') {
        dot.classList.add('live');
        label.textContent = 'Cloud Sync Live';
        btn.title = `Connected: ${st.databaseURL || ''}`;
      } else if (st.status === 'connecting') {
        dot.classList.add('connecting');
        label.textContent = 'Connecting...';
        btn.title = 'Connecting to Firebase...';
      } else if (st.status === 'error') {
        dot.classList.add('error');
        label.textContent = 'Sync Error';
        btn.title = st.message || 'Cloud Sync error';
      } else {
        label.textContent = 'Cloud Sync';
        btn.title = st.configured ? 'Cloud Sync (disconnected)' : 'Click to configure Firebase Cloud Sync';
      }
    }

    if (localBanner) {
      const showLocal = (st.status !== 'connected');
      localBanner.style.display = showLocal ? 'block' : 'none';
      if (showLocal && st.authSetupRequired) {
        localBanner.innerHTML = `
          <div style="display: flex; align-items: center; justify-content: space-between; gap: 1rem; flex-wrap: wrap;">
            <div style="font-size: 0.88rem; color: var(--text-primary);">
              <strong>Cloud Sync (Legacy Mode):</strong> ${st.message || 'Enable Email/Password and Anonymous Auth in Firebase Console to unlock isolated v2 sync.'}
            </div>
            <button class="btn btn-primary btn-sm" onclick="window.app.openFirebaseConfigModal()">Cloud Sync Settings</button>
          </div>`;
      } else if (showLocal) {
        localBanner.innerHTML = `
          <div style="display: flex; align-items: center; justify-content: space-between; gap: 1rem; flex-wrap: wrap;">
            <div style="font-size: 0.88rem; color: var(--text-primary);">
              <strong>Local Mode:</strong> Student attendance submitted from other phones/devices will <strong>not</strong> appear in your dashboard until Firebase Cloud Sync is connected.
            </div>
            <button class="btn btn-primary btn-sm" onclick="window.app.openFirebaseConfigModal()">Connect Cloud Sync</button>
          </div>`;
      }
    }
  }

  openFirebaseConfigModal() {
    const modal = document.getElementById('firebase-config-modal');
    const textarea = document.getElementById('firebase-config-input');
    const statusEl = document.getElementById('fb-modal-status');
    const rulesPre = document.getElementById('fb-rules-snippet');
    if (rulesPre && window.FIREBASE_RULES_SNIPPET) {
      rulesPre.textContent = window.FIREBASE_RULES_SNIPPET;
    }

    if (textarea && window.cloudSync) {
      const cfg = window.cloudSync.getConfig();
      if (cfg) {
        textarea.value = JSON.stringify(cfg, null, 2);
      } else if (!textarea.value.trim()) {
        textarea.value = '{\n  "apiKey": "",\n  "authDomain": "",\n  "databaseURL": "",\n  "projectId": ""\n}';
      }
    }

    if (statusEl && window.cloudSync) {
      const st = window.cloudSync.getStatus();
      if (st.status === 'connected' && st.authSetupRequired) {
        statusEl.innerHTML = `<span class="badge badge-late">Legacy Mode</span> ${st.authWarning || st.message}`;
      } else if (st.status === 'connected') {
        statusEl.innerHTML = `<span class="badge badge-present">● Connected</span> ${st.message}`;
      } else if (st.status === 'error') {
        statusEl.innerHTML = `<span class="badge badge-absent">Error</span> ${st.message}`;
      } else {
        statusEl.innerHTML = `<span class="badge badge-late">Local Mode</span> Configure Firebase to enable cross-device live roster.`;
      }
    }

    this.openModal('firebase-config-modal');
  }

  parseFirebaseConfigText(text) {
    const raw = (text || '').trim();
    if (!raw) return null;

    // Attempt direct JSON parse
    try {
      return JSON.parse(raw);
    } catch (e) {}

    // Try extracting from pasted JS object (const firebaseConfig = { ... };)
    const start = raw.indexOf('{');
    const end = raw.lastIndexOf('}');
    if (start !== -1 && end > start) {
      const objText = raw.slice(start, end + 1);
      try {
        return JSON.parse(objText);
      } catch (e) {}
      // Regex extraction fallback for JS object literals with single quotes / unquoted keys
      const cfg = {};
      const keys = ['apiKey', 'authDomain', 'databaseURL', 'projectId', 'storageBucket', 'messagingSenderId', 'appId', 'measurementId'];
      for (const k of keys) {
        const m = objText.match(new RegExp(`${k}\\s*[:=]\\s*["']([^"']+)["']`));
        if (m) cfg[k] = m[1];
      }
      if (cfg.databaseURL) return cfg;
    }
    return null;
  }

  async handleSaveFirebaseConfig() {
    const textarea = document.getElementById('firebase-config-input');
    const btn = document.getElementById('fb-save-btn');
    if (!textarea || !window.cloudSync) return;

    const cfg = this.parseFirebaseConfigText(textarea.value);
    if (!cfg || !cfg.databaseURL) {
      this.showToast('Invalid Firebase config: databaseURL is required.', 'error');
      return;
    }

    if (btn) {
      btn.disabled = true;
      btn.textContent = 'Connecting...';
    }
    try {
      await window.cloudSync.saveConfig(cfg);
      this.updateCloudSyncUI();
      this.showToast('Firebase Cloud Sync connected! Live roster updates are active.', 'success');
      this.closeModal('firebase-config-modal');
      if (window.authManager && window.authManager.isTeacher()) {
        window.teacherController.render();
      } else if (window.authManager && window.authManager.isStudent()) {
        window.studentController.render();
      }
    } catch (err) {
      this.showToast(`Cloud Sync failed: ${err.message || 'Check config & rules'}`, 'error');
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = 'Connect & Save';
      }
    }
  }

  async handleDisconnectFirebase() {
    if (!window.cloudSync) return;
    await window.cloudSync.clearConfig();
    this.updateCloudSyncUI();
    this.showToast('Switched to Local Mode.', 'info');
    this.closeModal('firebase-config-modal');
    if (window.authManager && window.authManager.isTeacher()) {
      window.teacherController.render();
    } else if (window.authManager && window.authManager.isStudent()) {
      window.studentController.render();
    }
  }

  async handlePushLocalToCloud() {
    if (!window.cloudSync || !window.cloudSync.isConnected()) {
      this.showToast('Connect to Firebase first.', 'error');
      return;
    }
    try {
      await window.cloudSync.pushLocalDataToCloud();
      this.showToast('Local courses, sessions, and attendance pushed to Firebase.', 'success');
    } catch (err) {
      this.showToast(`Push failed: ${err.message}`, 'error');
    }
  }

  async handleCopyStudentSyncLink() {
    if (!window.cloudSync) return;
    const cfg = window.cloudSync.getConfig();
    if (!cfg) {
      this.showToast('Connect & save a Firebase config first.', 'error');
      return;
    }
    const link = window.cloudSync.buildSyncLink(cfg);
    try {
      await navigator.clipboard.writeText(link);
      this.showToast('Student Sync Link copied! Share it so students auto-connect to Firebase.', 'success');
    } catch (e) {
      this.showToast('Copy failed — share this link manually: ' + link, 'info');
    }
  }

  async copyFirebaseRules() {
    const snippet = window.FIREBASE_RULES_SNIPPET || '';
    try {
      await navigator.clipboard.writeText(snippet);
      this.showToast('Realtime Database rules copied to clipboard.', 'success');
    } catch (e) {
      this.showToast('Copy failed — select and copy the rules manually.', 'info');
    }
  }

  setupEventListeners() {
    // Theme toggle button
    const themeBtn = document.getElementById('theme-toggle-btn');
    if (themeBtn) {
      themeBtn.addEventListener('click', () => {
        this.toggleTheme();
      });
    }

    // Auth state changed listener
    window.addEventListener('auth-state-changed', () => {
      this.syncAuthState();
      if (window.cloudSync && window.cloudSync.isConnected() && typeof window.cloudSync.handleAuthChange === 'function') {
        window.cloudSync.handleAuthChange().then(() => {
          this.updateCloudSyncUI();
          if (window.cloudSync.authSetupRequired && !this._authWarned) {
            this._authWarned = true;
            this.showToast('Cloud Sync running in Legacy Mode: enable Email/Password + Anonymous Auth in Firebase Console for full isolation.', 'info');
          }
        }).catch(() => {
          this.updateCloudSyncUI();
        });
      } else if (window.cloudSync && window.cloudSync.isConnected()) {
        window.cloudSync.refreshTeacherSubscriptions();
      }
      if (window.aiChatbot && window.aiChatbot.initialized) {
        window.aiChatbot.renderSuggestions();
      }
      if (window.notificationManager) window.notificationManager.updateBadge();
    });

    // Cloud sync status listener
    window.addEventListener('cloud-sync-status-changed', () => {
      this.updateCloudSyncUI();
    });

    // Close notification panel on outside click
    document.addEventListener('click', (e) => {
      const panel = document.getElementById('notif-panel');
      const btn = document.getElementById('notif-btn');
      if (panel && panel.classList.contains('active') && !panel.contains(e.target) && btn && !btn.contains(e.target)) {
        if (window.notificationManager) window.notificationManager.closePanel();
      }
    });

    // Close modals on backdrop click
    document.querySelectorAll('.modal-backdrop').forEach(modal => {
      modal.addEventListener('click', (e) => {
        if (e.target === modal) {
          modal.classList.remove('active');
        }
      });
    });
  }

  applyTheme(theme) {
    this.currentTheme = theme;
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('attendance_theme', theme);

    const icon = document.getElementById('theme-icon');
    if (icon) {
      icon.innerHTML = theme === 'dark' 
        ? '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="5"></circle><line x1="12" y1="1" x2="12" y2="3"></line><line x1="12" y1="21" x2="12" y2="23"></line><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"></line><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"></line><line x1="1" y1="12" x2="3" y2="12"></line><line x1="21" y1="12" x2="23" y2="12"></line><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"></line><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"></line></svg>'
        : '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"></path></svg>';
    }
  }

  toggleTheme() {
    this.applyTheme(this.currentTheme === 'dark' ? 'light' : 'dark');
  }

  syncAuthState() {
    const user = window.authManager.getCurrentUser();
    const navUserBadge = document.getElementById('nav-user-badge');
    const navLoginBtn = document.getElementById('nav-login-btn');
    const navLogoutBtn = document.getElementById('nav-logout-btn');
    const rolePillGroup = document.getElementById('nav-role-pills');

    const authView = document.getElementById('auth-view');
    const teacherView = document.getElementById('teacher-view');
    const studentView = document.getElementById('student-view');

    // Hide all main views first
    if (authView) authView.classList.remove('active');
    if (teacherView) teacherView.classList.remove('active');
    if (studentView) studentView.classList.remove('active');

    if (user) {
      if (navLoginBtn) navLoginBtn.style.display = 'none';
      if (navLogoutBtn) navLogoutBtn.style.display = 'inline-flex';
      if (navUserBadge) {
        navUserBadge.style.display = 'flex';
        document.getElementById('nav-user-avatar').textContent = user.name.charAt(0).toUpperCase();
        document.getElementById('nav-user-name').textContent = user.name;
        document.getElementById('nav-user-role').textContent = user.role.toUpperCase();
      }
      if (rolePillGroup) rolePillGroup.style.display = 'inline-flex';

      // Update role pills active state
      const teacherPill = document.getElementById('pill-teacher');
      const adminPill = document.getElementById('pill-admin');
      const studentPill = document.getElementById('pill-student');
      if (teacherPill) {
        teacherPill.classList.toggle('active', user.role === 'teacher');
        teacherPill.textContent = 'Teacher Mode';
      }
      if (adminPill) adminPill.classList.toggle('active', user.role === 'admin');
      if (studentPill) studentPill.classList.toggle('active', user.role === 'student');

      const dashTitle = document.getElementById('teacher-dashboard-title');
      const dashSub = document.getElementById('teacher-dashboard-subtitle');
      if (user.role === 'teacher' || user.role === 'admin') {
        if (dashTitle) dashTitle.textContent = user.role === 'admin' ? 'Admin Dashboard' : 'Instructor Dashboard';
        if (dashSub) {
          dashSub.textContent = user.role === 'admin'
            ? 'Viewing all teachers, courses, sessions, and attendance records across the institution.'
            : 'Manage your courses, launch interactive session screens, and track live attendance.';
        }
        if (teacherView) teacherView.classList.add('active');
        window.teacherController.init();
      } else {
        if (studentView) studentView.classList.add('active');
        window.studentController.init();
      }
    } else {
      // Logged out
      if (navLoginBtn) navLoginBtn.style.display = 'inline-flex';
      if (navLogoutBtn) navLogoutBtn.style.display = 'none';
      if (navUserBadge) navUserBadge.style.display = 'none';
      if (rolePillGroup) rolePillGroup.style.display = 'none';

      if (authView) authView.classList.add('active');
    }
  }

  switchRole(targetRole) {
    const user = window.authManager.getCurrentUser();
    if (!user) return;

    if (targetRole === 'teacher') {
      window.authManager.loginAsDemoTeacher();
      this.showToast('Switched to Teacher Workspace (Dr. Sarah Jenkins)', 'info');
    } else if (targetRole === 'admin') {
      window.authManager.loginAsDemoAdmin();
      this.showToast('Switched to Admin Workspace (All Teachers)', 'info');
    } else {
      window.authManager.loginAsDemoStudent();
      this.showToast('Switched to Student Workspace', 'info');
    }
  }

  openModal(modalId) {
    const modal = document.getElementById(modalId);
    if (modal) modal.classList.add('active');
  }

  closeModal(modalId) {
    const modal = document.getElementById(modalId);
    if (modal) modal.classList.remove('active');
  }

  // --- Email Verification Flow ---
  openEmailVerifyModal(info = {}) {
    const modal = document.getElementById('email-verify-modal');
    if (!modal) return;

    this.pendingVerifyEmail = info.email || this.pendingVerifyEmail || '';
    if (window.authManager) {
      window.authManager.pendingVerificationEmail = this.pendingVerifyEmail;
    }

    const emailEl = document.getElementById('verify-email-address');
    if (emailEl) emailEl.textContent = this.pendingVerifyEmail;

    const inputEl = document.getElementById('verify-code-input');
    if (inputEl) inputEl.value = '';

    const msgEl = document.getElementById('verify-message');
    if (msgEl) {
      msgEl.textContent = '';
      msgEl.style.color = '';
    }

    this.updateVerifyDemoBanner(info.code, info.deliveryMethod);

    const cooldown = info.cooldownSeconds !== undefined
      ? info.cooldownSeconds
      : (window.authManager ? window.authManager.getVerificationCooldownRemaining(this.pendingVerifyEmail) : 0);
    this.startVerifyResendCooldown(cooldown);

    this.openModal('email-verify-modal');
    if (inputEl) setTimeout(() => inputEl.focus(), 80);
  }

  updateVerifyDemoBanner(code, deliveryMethod) {
    const banner = document.getElementById('verify-demo-banner');
    const codeText = document.getElementById('verify-demo-code');
    const descText = document.getElementById('verify-demo-desc');

    if (!banner || !codeText) return;

    if (code) {
      banner.style.display = 'block';
      codeText.textContent = code;
      if (descText) {
        descText.textContent = deliveryMethod === 'email'
          ? 'Email service connected. Code sent to your inbox (shown here for convenience in this browser).'
          : 'Email service not configured (Local Mode). For demo/testing, use this 6-digit verification code:';
      }
    } else {
      banner.style.display = 'none';
      codeText.textContent = '';
    }
  }

  startVerifyResendCooldown(seconds) {
    if (this._verifyCooldownInterval) {
      clearInterval(this._verifyCooldownInterval);
      this._verifyCooldownInterval = null;
    }
    const btn = document.getElementById('verify-resend-btn');
    if (!btn) return;

    let remaining = Math.max(0, Number(seconds) || 0);
    const render = () => {
      if (remaining > 0) {
        btn.disabled = true;
        btn.textContent = `Resend Code (${remaining}s)`;
      } else {
        btn.disabled = false;
        btn.textContent = 'Resend Code';
      }
    };

    render();
    if (remaining > 0) {
      this._verifyCooldownInterval = setInterval(() => {
        remaining--;
        if (remaining <= 0) {
          clearInterval(this._verifyCooldownInterval);
          this._verifyCooldownInterval = null;
        }
        render();
      }, 1000);
    }
  }

  closeEmailVerifyModal() {
    if (this._verifyCooldownInterval) {
      clearInterval(this._verifyCooldownInterval);
      this._verifyCooldownInterval = null;
    }
    this.closeModal('email-verify-modal');
  }

  autofillVerifyCode() {
    const codeEl = document.getElementById('verify-demo-code');
    const inputEl = document.getElementById('verify-code-input');
    if (codeEl && inputEl && codeEl.textContent) {
      inputEl.value = codeEl.textContent.trim();
      inputEl.focus();
    }
  }

  copyVerifyCode() {
    const codeEl = document.getElementById('verify-demo-code');
    if (!codeEl || !codeEl.textContent) return;
    navigator.clipboard.writeText(codeEl.textContent.trim())
      .then(() => this.showToast('Verification code copied to clipboard.', 'success'))
      .catch(() => this.showToast('Select and copy the code manually.', 'info'));
  }

  handleVerifyEmailSubmit() {
    const inputEl = document.getElementById('verify-code-input');
    const msgEl = document.getElementById('verify-message');
    const code = inputEl ? inputEl.value.trim() : '';
    const email = this.pendingVerifyEmail;

    if (!/^\d{6}$/.test(code)) {
      if (msgEl) {
        msgEl.style.color = 'var(--accent-rose)';
        msgEl.textContent = 'Please enter the 6-digit numeric verification code.';
      }
      return;
    }

    const res = window.authManager.verifyEmail(email, code);
    if (res.success) {
      this.closeEmailVerifyModal();
      this.showToast(`Email verified! Welcome ${res.user.name}!`, 'success');
      if (window.notificationManager) {
        window.notificationManager.push(
          'Email Verified',
          `Your email ${email} is now verified.`,
          'success',
          { browser: false }
        );
      }
    } else {
      if (msgEl) {
        msgEl.style.color = 'var(--accent-rose)';
        msgEl.textContent = res.message || 'Verification failed.';
      }
      this.showToast(res.message || 'Verification failed.', 'error');
    }
  }

  async handleResendVerification() {
    const email = this.pendingVerifyEmail;
    const msgEl = document.getElementById('verify-message');
    const res = await window.authManager.resendVerificationCode(email);

    if (res.success) {
      this.showToast(res.message || 'New verification code sent.', 'success');
      if (msgEl) {
        msgEl.style.color = 'var(--accent-emerald)';
        msgEl.textContent = res.message || 'New verification code sent.';
      }
      this.updateVerifyDemoBanner(res.code, res.deliveryMethod);
      this.startVerifyResendCooldown(res.cooldownSeconds);
    } else {
      if (res.cooldownSeconds) {
        this.startVerifyResendCooldown(res.cooldownSeconds);
      }
      if (msgEl) {
        msgEl.style.color = 'var(--accent-rose)';
        msgEl.textContent = res.message || 'Could not resend code.';
      }
      this.showToast(res.message || 'Could not resend code.', 'error');
    }
  }

  showSuccessModal(data) {
    const modal = document.getElementById('attendance-success-modal');
    if (!modal) return;

    document.getElementById('success-modal-student').textContent = `${data.studentName} (${data.studentId})`;
    document.getElementById('success-modal-course').textContent = `${data.courseCode ? data.courseCode + ' - ' : ''}${data.courseName}`;
    document.getElementById('success-modal-time').textContent = data.timestamp;
    
    const badge = document.getElementById('success-modal-status');
    if (badge) {
      badge.className = `badge badge-${data.status.toLowerCase()}`;
      badge.textContent = data.status;
    }

    const syncBadge = document.getElementById('success-modal-sync');
    if (syncBadge) {
      const synced = data.syncedToCloud || (window.cloudSync && window.cloudSync.isConnected());
      if (synced) {
        syncBadge.className = 'badge badge-present';
        syncBadge.textContent = 'Synced to Cloud';
      } else {
        syncBadge.className = 'badge badge-late';
        syncBadge.textContent = 'Local Mode (this browser only)';
      }
    }

    modal.classList.add('active');
  }

  showToast(message, type = 'info') {
    const container = document.getElementById('toast-container');
    if (!container) return;

    const toast = document.createElement('div');
    toast.className = `toast toast-${type}`;

    let iconSvg = '';
    if (type === 'success') {
      iconSvg = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" color="var(--accent-emerald)"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"></path><polyline points="22 4 12 14.01 9 11.01"></polyline></svg>';
    } else if (type === 'error') {
      iconSvg = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" color="var(--accent-rose)"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="8" x2="12" y2="12"></line><line x1="12" y1="16" x2="12.01" y2="16"></line></svg>';
    } else {
      iconSvg = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" color="var(--accent-primary)"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="16" x2="12" y2="12"></line><line x1="12" y1="8" x2="12.01" y2="8"></line></svg>';
    }

    toast.innerHTML = `
      <span class="toast-icon">${iconSvg}</span>
      <span style="flex: 1;">${message}</span>
    `;

    container.appendChild(toast);

    setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transform = 'translateY(10px)';
      toast.style.transition = 'all 0.3s ease';
      setTimeout(() => toast.remove(), 300);
    }, 4000);
  }

  resetAllData() {
    if (confirm('Are you sure you want to reset all attendance, session, and course records back to the fresh demo state?')) {
      window.attendanceStore.initDemoData(true);
      this.showToast('All data has been reset to default demo values.', 'info');
      this.syncAuthState();
    }
  }
}

// Global App Instance
window.app = new App();
