/**
 * Notification Center & Alert Engine - AttendanceHub
 * Handles:
 * - In-app notification inbox with unread badge & slide-over panel
 * - Browser Notifications API alerts (optional permission)
 * - EmailJS REST API integration for low-attendance email alerts (optional config)
 * - Low attendance (<75%) batch alert triggers for teachers
 */

const NOTIF_STORAGE_KEY = 'attendance_notifications';
const EMAILJS_CONFIG_KEY = 'attendance_emailjs_config';
const EMAILJS_ENDPOINT = 'https://api.emailjs.com/api/v1.0/email/send';

class NotificationManager {
  constructor() {
    this.notifications = this._load();
    this.panelOpen = false;
  }

  _load() {
    try {
      return JSON.parse(localStorage.getItem(NOTIF_STORAGE_KEY)) || [];
    } catch (e) {
      return [];
    }
  }

  _save() {
    try {
      localStorage.setItem(NOTIF_STORAGE_KEY, JSON.stringify(this.notifications.slice(0, 60)));
    } catch (e) {}
  }

  _currentOwner() {
    const user = (typeof window !== 'undefined' && window.authManager && typeof window.authManager.getCurrentUser === 'function')
      ? window.authManager.getCurrentUser()
      : null;
    return user ? String(user.email || user.id || '').toLowerCase() : '';
  }

  _visibleNotifications() {
    const owner = this._currentOwner();
    if (!owner) return this.notifications;
    return this.notifications.filter(n => !n.owner || n.owner === owner);
  }

  getUnreadCount() {
    return this._visibleNotifications().filter(n => !n.read).length;
  }

  push(title, message, type = 'info', options = {}) {
    const item = {
      id: 'n-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 5),
      title,
      message,
      type, // 'info' | 'success' | 'warning' | 'error'
      ts: Date.now(),
      read: false,
      owner: options.owner !== undefined ? options.owner : this._currentOwner()
    };
    this.notifications.unshift(item);
    this._save();
    this.updateBadge();

    if (options.browser !== false && typeof window !== 'undefined' && window.Notification && window.Notification.permission === 'granted') {
      try {
        new window.Notification(title, { body: message });
      } catch (e) {}
    }

    if (options.toast && window.app && window.app.showToast) {
      window.app.showToast(`${title}: ${message}`, type === 'warning' ? 'info' : type);
    }

    if (this.panelOpen) this.renderPanel();
    return item;
  }

  markAllRead() {
    const owner = this._currentOwner();
    this.notifications.forEach(n => {
      if (!owner || !n.owner || n.owner === owner) n.read = true;
    });
    this._save();
    this.updateBadge();
  }

  clearAll() {
    const owner = this._currentOwner();
    if (!owner) {
      this.notifications = [];
    } else {
      this.notifications = this.notifications.filter(n => n.owner && n.owner !== owner);
    }
    this._save();
    this.updateBadge();
    if (this.panelOpen) this.renderPanel();
  }

  updateBadge() {
    const badge = document.getElementById('notif-badge');
    if (!badge) return;
    const count = this.getUnreadCount();
    if (count > 0) {
      badge.textContent = count > 9 ? '9+' : String(count);
      badge.style.display = 'inline-flex';
    } else {
      badge.style.display = 'none';
    }
  }

  togglePanel() {
    this.panelOpen = !this.panelOpen;
    const panel = document.getElementById('notif-panel');
    if (!panel) return;
    panel.classList.toggle('active', this.panelOpen);
    if (this.panelOpen) {
      this.renderPanel();
      this.markAllRead();
    }
  }

  closePanel() {
    this.panelOpen = false;
    const panel = document.getElementById('notif-panel');
    if (panel) panel.classList.remove('active');
  }

  async requestBrowserPermission() {
    if (!('Notification' in window)) {
      if (window.app) window.app.showToast('Browser notifications are not supported in this browser.', 'info');
      return 'unsupported';
    }
    try {
      const perm = await window.Notification.requestPermission();
      this.renderPanel();
      if (perm === 'granted') {
        setTimeout(() => this.push('AttendanceHub Notifications Enabled', 'You will now receive live check-in and low-attendance alerts.', 'success', { browser: false }), 0);
        if (window.app) window.app.showToast('Browser notifications enabled!', 'success');
      } else {
        if (window.app) window.app.showToast('Browser notification permission was denied.', 'info');
      }
      return perm;
    } catch (e) {
      return 'denied';
    }
  }

  // --- EmailJS Optional REST Integration ---
  getEmailConfig() {
    try {
      const raw = localStorage.getItem(EMAILJS_CONFIG_KEY);
      if (!raw) return null;
      const cfg = JSON.parse(raw);
      return (cfg && cfg.serviceId && cfg.templateId && cfg.publicKey) ? cfg : null;
    } catch (e) {
      return null;
    }
  }

  saveEmailConfig({ serviceId, templateId, publicKey, toEmailDefault }) {
    const cfg = {
      serviceId: (serviceId || '').trim(),
      templateId: (templateId || '').trim(),
      publicKey: (publicKey || '').trim(),
      toEmailDefault: (toEmailDefault || '').trim()
    };
    if (!cfg.serviceId || !cfg.templateId || !cfg.publicKey) {
      throw new Error('Service ID, Template ID, and Public Key are required.');
    }
    localStorage.setItem(EMAILJS_CONFIG_KEY, JSON.stringify(cfg));
    return cfg;
  }

  clearEmailConfig() {
    localStorage.removeItem(EMAILJS_CONFIG_KEY);
  }

  async sendEmail({ toEmail, toName, subject, message }) {
    const cfg = this.getEmailConfig();
    if (!cfg) throw new Error('EmailJS is not configured.');
    const target = (toEmail || cfg.toEmailDefault || '').trim();
    if (!target) throw new Error('No recipient email address provided.');

    const payload = {
      service_id: cfg.serviceId,
      template_id: cfg.templateId,
      user_id: cfg.publicKey,
      template_params: {
        to_email: target,
        to_name: toName || 'Student',
        subject: subject || 'AttendanceHub Alert',
        message: message || '',
        name: 'AttendanceHub'
      }
    };

    const res = await fetch(EMAILJS_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      throw new Error(`EmailJS error ${res.status}: ${txt.slice(0, 120)}`);
    }
    return true;
  }

  async handleSaveEmailConfig() {
    const serviceId = document.getElementById('emailjs-service-id')?.value || '';
    const templateId = document.getElementById('emailjs-template-id')?.value || '';
    const publicKey = document.getElementById('emailjs-public-key')?.value || '';
    const toEmailDefault = document.getElementById('emailjs-default-to')?.value || '';
    try {
      this.saveEmailConfig({ serviceId, templateId, publicKey, toEmailDefault });
      this.renderPanel();
      if (window.app) window.app.showToast('EmailJS alert integration saved!', 'success');
    } catch (err) {
      if (window.app) window.app.showToast(err.message, 'error');
    }
  }

  handleClearEmailConfig() {
    this.clearEmailConfig();
    this.renderPanel();
    if (window.app) window.app.showToast('EmailJS settings cleared.', 'info');
  }

  // --- Low Attendance Alerts (<75%) ---
  async sendLowAttendanceAlerts(courseId) {
    if (!window.attendanceStore) return;
    const user = window.authManager ? window.authManager.getCurrentUser() : null;
    const course = window.attendanceStore.getCourseById(courseId);
    if (user && course && window.attendanceStore.isCourseOwnedBy && !window.attendanceStore.isCourseOwnedBy(course, user)) {
      if (window.app) window.app.showToast('You do not have permission to send alerts for this course.', 'error');
      return;
    }
    const analytics = window.attendanceStore.getCourseAnalytics(courseId);
    const atRisk = (analytics.students || []).filter(s => s.isLowAttendance);

    if (atRisk.length === 0) {
      if (window.app) window.app.showToast('No students below 75% attendance in this course!', 'success');
      return;
    }

    const emailCfg = this.getEmailConfig();
    let sentCount = 0;
    let failCount = 0;

    for (const stu of atRisk) {
      const subject = `Low Attendance Alert — ${course ? course.code : 'Course'}`;
      const message = `Hello ${stu.studentName}, your attendance in ${course ? course.code + ' (' + course.title + ')' : 'your class'} is currently ${stu.attendanceRate}%, which is below the 75% requirement. Please attend upcoming classes regularly.`;
      this.push('Low Attendance Alert', `${stu.studentName} (${stu.studentId}) — ${stu.attendanceRate}% in ${course ? course.code : 'course'}`, 'warning', { browser: true });

      if (emailCfg) {
        try {
          await this.sendEmail({
            toEmail: stu.email || emailCfg.toEmailDefault || `${stu.studentId.toLowerCase()}@univ.edu`,
            toName: stu.studentName,
            subject,
            message
          });
          sentCount++;
        } catch (err) {
          failCount++;
          console.warn('Email alert failed for', stu.studentId, err);
        }
      }
    }

    if (window.app) {
      if (emailCfg) {
        window.app.showToast(`Sent ${sentCount} email alert(s)${failCount ? `, ${failCount} failed` : ''} and logged ${atRisk.length} warning(s).`, 'success');
      } else {
        window.app.showToast(`Logged ${atRisk.length} low-attendance alert(s) in Notification Center. Configure EmailJS to also send emails.`, 'info');
      }
    }
    if (this.panelOpen) this.renderPanel();
  }

  renderPanel() {
    const panel = document.getElementById('notif-panel');
    if (!panel) return;

    const perm = (typeof window !== 'undefined' && 'Notification' in window) ? window.Notification.permission : 'unsupported';
    const permLabel = perm === 'granted' ? 'Enabled' : perm === 'denied' ? 'Blocked in browser' : perm === 'unsupported' ? 'Unsupported' : 'Not enabled';
    const emailCfg = this.getEmailConfig();

    const visibleNotifications = this._visibleNotifications();
    const html = `
      <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 0.85rem;">
        <h3 style="font-size: 1.1rem; font-weight: 800;">Notifications</h3>
        <button class="modal-close" onclick="window.notificationManager.closePanel()">&times;</button>
      </div>

      <div style="padding: 0.75rem; border-radius: 12px; border: 1px solid var(--glass-border); background: rgba(0,0,0,0.04); margin-bottom: 0.85rem;">
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 0.5rem;">
          <span style="font-size: 0.82rem; font-weight: 700;">Browser Alerts</span>
          <span class="badge badge-${perm === 'granted' ? 'present' : 'late'}">${permLabel}</span>
        </div>
        ${perm !== 'granted' && perm !== 'unsupported' ? `<button class="btn btn-primary btn-sm btn-full" onclick="window.notificationManager.requestBrowserPermission()">Enable Browser Notifications</button>` : ''}
      </div>

      <div style="padding: 0.75rem; border-radius: 12px; border: 1px solid var(--glass-border); background: rgba(0,0,0,0.04); margin-bottom: 0.85rem;">
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 0.45rem;">
          <span style="font-size: 0.82rem; font-weight: 700;">Email Alerts (EmailJS)</span>
          <span class="badge badge-${emailCfg ? 'present' : 'late'}">${emailCfg ? 'Connected' : 'Optional'}</span>
        </div>
        <div style="font-size: 0.75rem; color: var(--text-muted); margin-bottom: 0.5rem;">
          Optional: connect EmailJS to send low-attendance emails to students/parents.
        </div>
        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 0.45rem; margin-bottom: 0.45rem;">
          <input id="emailjs-service-id" class="form-input" style="padding: 0.45rem 0.6rem; font-size: 0.78rem;" placeholder="Service ID" value="${emailCfg ? emailCfg.serviceId : ''}">
          <input id="emailjs-template-id" class="form-input" style="padding: 0.45rem 0.6rem; font-size: 0.78rem;" placeholder="Template ID" value="${emailCfg ? emailCfg.templateId : ''}">
          <input id="emailjs-public-key" class="form-input" style="padding: 0.45rem 0.6rem; font-size: 0.78rem;" placeholder="Public Key" value="${emailCfg ? emailCfg.publicKey : ''}">
          <input id="emailjs-default-to" class="form-input" style="padding: 0.45rem 0.6rem; font-size: 0.78rem;" placeholder="Fallback Email" value="${emailCfg ? emailCfg.toEmailDefault : ''}">
        </div>
        <div style="display: flex; gap: 0.4rem;">
          <button class="btn btn-primary btn-sm" style="flex:1;" onclick="window.notificationManager.handleSaveEmailConfig()">Save EmailJS</button>
          ${emailCfg ? `<button class="btn btn-secondary btn-sm" onclick="window.notificationManager.handleClearEmailConfig()">Clear</button>` : ''}
        </div>
      </div>

      <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 0.45rem;">
        <span style="font-size: 0.8rem; font-weight: 700; color: var(--text-secondary);">Recent Activity (${visibleNotifications.length})</span>
        ${visibleNotifications.length ? `<button class="btn btn-secondary btn-sm" style="padding:0.2rem 0.6rem; font-size:0.72rem;" onclick="window.notificationManager.clearAll()">Clear All</button>` : ''}
      </div>

      <div style="display: flex; flex-direction: column; gap: 0.45rem; max-height: 280px; overflow-y: auto;">
        ${visibleNotifications.length === 0 ? `<div style="text-align:center; padding:1.25rem; color:var(--text-muted); font-size:0.85rem;">No notifications yet.</div>` :
          visibleNotifications.map(n => `
            <div style="padding: 0.65rem 0.8rem; border-radius: 10px; border: 1px solid var(--glass-border); background: rgba(255,255,255,0.04);">
              <div style="display:flex; justify-content:space-between; gap:0.5rem; align-items:center;">
                <span style="font-size:0.82rem; font-weight:700;">${n.title}</span>
                <span style="font-size:0.7rem; color:var(--text-muted);">${new Date(n.ts).toLocaleTimeString([], {hour:'2-digit', minute:'2-digit'})}</span>
              </div>
              <div style="font-size:0.78rem; color:var(--text-secondary); margin-top:0.2rem;">${n.message}</div>
            </div>
          `).join('')}
      </div>
    `;
    panel.innerHTML = html;
  }
}

window.NotificationManager = NotificationManager;
window.notificationManager = new NotificationManager();
