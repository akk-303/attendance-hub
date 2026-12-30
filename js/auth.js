/**
 * Authentication Module - AttendanceHub
 * In-browser email & password authentication with:
 * - Post-registration email verification (6-digit code, 15-min expiry, 30s resend cooldown)
 * - Optional EmailJS delivery when configured, with clear demo fallback when not configured
 * - Persistent sessions and 1-click demo logins
 */

const VERIFICATION_TTL_MS = 15 * 60 * 1000;   // 15 minutes
const VERIFICATION_COOLDOWN_MS = 30 * 1000;   // 30 seconds between resends

class AuthManager {
  constructor() {
    this.currentUser = this.loadSession();
    this.pendingVerificationEmail = null;
  }

  loadSession() {
    try {
      const stored = localStorage.getItem('attendance_current_user');
      return stored ? JSON.parse(stored) : null;
    } catch (e) {
      return null;
    }
  }

  _loadUsers() {
    try {
      return JSON.parse(localStorage.getItem('attendance_users')) || [];
    } catch (e) {
      return [];
    }
  }

  _saveUsers(users) {
    localStorage.setItem('attendance_users', JSON.stringify(users));
  }

  isUserVerified(user) {
    // Legacy/demo accounts without explicit flag are treated as verified
    return !!user && user.emailVerified !== false;
  }

  _buildSessionUser(user) {
    return {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      studentId: user.studentId || null,
      emailVerified: this.isUserVerified(user)
    };
  }

  generateVerificationCode() {
    const buf = new Uint32Array(1);
    if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
      crypto.getRandomValues(buf);
      return String(100000 + (buf[0] % 900000));
    }
    return String(Math.floor(100000 + Math.random() * 900000));
  }

  getCurrentUser() {
    return this.currentUser;
  }

  isLoggedIn() {
    return !!this.currentUser;
  }

  isTeacher() {
    return this.currentUser && this.currentUser.role === 'teacher';
  }

  isStudent() {
    return this.currentUser && this.currentUser.role === 'student';
  }

  getVerificationCooldownRemaining(email) {
    const normalizedEmail = String(email || '').trim().toLowerCase();
    const user = this._loadUsers().find(u => u.email.toLowerCase() === normalizedEmail);
    if (!user || !user.emailVerificationLastSentAt) return 0;
    const elapsed = Date.now() - new Date(user.emailVerificationLastSentAt).getTime();
    if (elapsed >= VERIFICATION_COOLDOWN_MS) return 0;
    return Math.ceil((VERIFICATION_COOLDOWN_MS - elapsed) / 1000);
  }

  async trySendVerificationEmail(user, code) {
    const notif = window.notificationManager;
    if (!notif || typeof notif.getEmailConfig !== 'function' || typeof notif.sendEmail !== 'function') {
      return { sent: false, reason: 'not-configured' };
    }
    const cfg = notif.getEmailConfig();
    if (!cfg) return { sent: false, reason: 'not-configured' };

    try {
      await notif.sendEmail({
        toEmail: user.email,
        toName: user.name,
        subject: 'AttendanceHub — Verify your email address',
        message: `Hello ${user.name},\n\nYour AttendanceHub email verification code is: ${code}\n\nThis code expires in 15 minutes.\n\nIf you did not create an account, you can safely ignore this email.`
      });
      return { sent: true };
    } catch (err) {
      console.warn('Verification email send failed:', err);
      return { sent: false, reason: 'send-error', error: err.message };
    }
  }

  async register({ name, email, password, role, studentId }) {
    const users = this._loadUsers();
    const normalizedEmail = String(email || '').trim().toLowerCase();
    const trimmedName = String(name || '').trim();

    if (!trimmedName) {
      return { success: false, message: 'Please enter your full name.' };
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      return { success: false, message: 'Please enter a valid email address.' };
    }
    if (!password || password.length < 6) {
      return { success: false, message: 'Password must be at least 6 characters.' };
    }
    if (users.some(u => u.email.toLowerCase() === normalizedEmail)) {
      return { success: false, message: 'An account with this email already exists.' };
    }

    const now = Date.now();
    const code = this.generateVerificationCode();
    const newUser = {
      id: 'u-' + now.toString(36),
      name: trimmedName,
      email: normalizedEmail,
      password: password,
      role: role || 'student',
      studentId: role === 'student'
        ? (studentId ? studentId.trim().toUpperCase() : 'STU-' + Math.floor(1000 + Math.random() * 9000))
        : null,
      emailVerified: false,
      emailVerificationCode: code,
      emailVerificationExpiresAt: new Date(now + VERIFICATION_TTL_MS).toISOString(),
      emailVerificationLastSentAt: new Date(now).toISOString(),
      createdAt: new Date(now).toISOString()
    };

    users.push(newUser);
    this._saveUsers(users);

    // Do not auto-login until email is verified
    this.pendingVerificationEmail = normalizedEmail;
    this.currentUser = null;
    localStorage.removeItem('attendance_current_user');

    const delivery = await this.trySendVerificationEmail(newUser, code);
    const deliveryMethod = delivery.sent ? 'email' : 'demo';

    return {
      success: true,
      requiresVerification: true,
      email: normalizedEmail,
      deliveryMethod,
      code: deliveryMethod === 'demo' ? code : undefined,
      cooldownSeconds: Math.ceil(VERIFICATION_COOLDOWN_MS / 1000),
      message: deliveryMethod === 'email'
        ? `We sent a 6-digit verification code to ${normalizedEmail}.`
        : `Account created. Enter the 6-digit verification code to activate your account.`
    };
  }

  async resendVerificationCode(email, options = {}) {
    const users = this._loadUsers();
    const normalizedEmail = String(email || '').trim().toLowerCase();
    const user = users.find(u => u.email.toLowerCase() === normalizedEmail);

    if (!user) {
      return { success: false, message: 'Account not found. Please sign up again.' };
    }
    if (this.isUserVerified(user)) {
      return { success: false, message: 'This email is already verified. You can sign in.' };
    }

    const now = Date.now();
    if (!options.force && user.emailVerificationLastSentAt) {
      const elapsed = now - new Date(user.emailVerificationLastSentAt).getTime();
      if (elapsed < VERIFICATION_COOLDOWN_MS) {
        const waitSec = Math.ceil((VERIFICATION_COOLDOWN_MS - elapsed) / 1000);
        return {
          success: false,
          cooldownSeconds: waitSec,
          message: `Please wait ${waitSec}s before requesting another code.`
        };
      }
    }

    const code = this.generateVerificationCode();
    user.emailVerificationCode = code;
    user.emailVerificationExpiresAt = new Date(now + VERIFICATION_TTL_MS).toISOString();
    user.emailVerificationLastSentAt = new Date(now).toISOString();
    this._saveUsers(users);

    const delivery = await this.trySendVerificationEmail(user, code);
    const deliveryMethod = delivery.sent ? 'email' : 'demo';

    return {
      success: true,
      email: normalizedEmail,
      deliveryMethod,
      code: deliveryMethod === 'demo' ? code : undefined,
      cooldownSeconds: Math.ceil(VERIFICATION_COOLDOWN_MS / 1000),
      message: deliveryMethod === 'email'
        ? `A new verification code was sent to ${normalizedEmail}.`
        : 'A new verification code has been generated.'
    };
  }

  verifyEmail(email, code) {
    const users = this._loadUsers();
    const normalizedEmail = String(email || '').trim().toLowerCase();
    const enteredCode = String(code || '').trim();
    const idx = users.findIndex(u => u.email.toLowerCase() === normalizedEmail);

    if (idx === -1) {
      return { success: false, message: 'Account not found.' };
    }

    const user = users[idx];
    if (this.isUserVerified(user)) {
      return { success: false, message: 'This email is already verified. Please sign in.' };
    }

    if (!/^\d{6}$/.test(enteredCode)) {
      return { success: false, message: 'Please enter the 6-digit numeric verification code.' };
    }

    if (!user.emailVerificationCode || !user.emailVerificationExpiresAt) {
      return { success: false, message: 'No active verification code. Please request a new code.' };
    }

    if (Date.now() > new Date(user.emailVerificationExpiresAt).getTime()) {
      user.emailVerificationCode = null;
      user.emailVerificationExpiresAt = null;
      this._saveUsers(users);
      return { success: false, expired: true, message: 'Verification code expired. Please request a new code.' };
    }

    if (enteredCode !== String(user.emailVerificationCode)) {
      return { success: false, message: 'Incorrect verification code. Please check and try again.' };
    }

    user.emailVerified = true;
    user.emailVerificationCode = null;
    user.emailVerificationExpiresAt = null;
    this._saveUsers(users);

    this.pendingVerificationEmail = null;
    this.currentUser = this._buildSessionUser(user);
    localStorage.setItem('attendance_current_user', JSON.stringify(this.currentUser));
    this.broadcastAuthChange();

    return { success: true, user: this.currentUser };
  }

  login(email, password) {
    const users = this._loadUsers();
    const normalizedEmail = String(email || '').trim().toLowerCase();
    const user = users.find(u => u.email.toLowerCase() === normalizedEmail && u.password === password);

    if (!user) {
      return { success: false, message: 'Invalid email or password.' };
    }

    if (!this.isUserVerified(user)) {
      this.pendingVerificationEmail = user.email;
      // If no valid pending code, issue a new one if cooldown allows
      const hasValidCode = user.emailVerificationCode &&
        user.emailVerificationExpiresAt &&
        Date.now() < new Date(user.emailVerificationExpiresAt).getTime();

      if (!hasValidCode && this.getVerificationCooldownRemaining(user.email) === 0) {
        // Generate fresh code async and return a promise? Keep login synchronous by returning a promise only when needed.
        return this._issueCodeOnLogin(user);
      }

      return {
        success: false,
        needsVerification: true,
        email: user.email,
        message: 'Please verify your email address before signing in.',
        cooldownSeconds: this.getVerificationCooldownRemaining(user.email)
      };
    }

    this.currentUser = this._buildSessionUser(user);
    localStorage.setItem('attendance_current_user', JSON.stringify(this.currentUser));
    this.broadcastAuthChange();
    return { success: true, user: this.currentUser };
  }

  async _issueCodeOnLogin(user) {
    const res = await this.resendVerificationCode(user.email, { force: true });
    return {
      success: false,
      needsVerification: true,
      email: user.email,
      deliveryMethod: res.deliveryMethod,
      code: res.code,
      cooldownSeconds: res.cooldownSeconds,
      message: 'Please verify your email address before signing in.'
    };
  }

  loginAsDemoTeacher() {
    return this.login('teacher@univ.edu', 'demo123');
  }

  loginAsDemoStudent() {
    return this.login('alex@student.edu', 'demo123');
  }

  logout() {
    this.currentUser = null;
    localStorage.removeItem('attendance_current_user');
    this.broadcastAuthChange();
  }

  broadcastAuthChange() {
    window.dispatchEvent(new CustomEvent('auth-state-changed', { detail: this.currentUser }));
  }
}

window.authManager = new AuthManager();
