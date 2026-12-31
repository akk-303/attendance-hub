/**
 * Firebase Cloud Sync Engine - AttendanceHub
 * Real-time cross-device sync using Firebase Realtime Database (v2 per-owner isolated tree)
 * + Firebase Authentication (Email/Password for teachers & students, Anonymous for guests)
 * with offline-first localStorage fallback and BroadcastChannel same-browser sync.
 */

const CLOUD_ROOT = 'attendanceHub/v2';
const CLOUD_LEGACY_ROOT = 'attendanceHub/v1';
const CLOUD_CONFIG_STORAGE_KEY = 'attendance_firebase_config';
const CLOUD_DISABLED_KEY = 'attendance_cloud_disabled';
const FIREBASE_SDK_BASE = 'https://www.gstatic.com/firebasejs/10.14.1';

const FIREBASE_RULES_SNIPPET = `{
  "rules": {
    "attendanceHub": {
      "v2": {
        "users": {
          "$uid": {
            ".read": "auth != null && (auth.uid === $uid || auth.token.email === 'admin@univ.edu' || root.child('attendanceHub/v2/users').child(auth.uid).child('role').val() === 'admin')",
            ".write": "auth != null && (auth.token.email === 'admin@univ.edu' || (auth.uid === $uid && (!data.exists() && (newData.child('role').val() === 'teacher' || newData.child('role').val() === 'student' || (newData.child('role').val() === 'admin' && auth.token.email === 'admin@univ.edu')) || (data.exists() && newData.child('role').val() === data.child('role').val()))))"
          }
        },
        "ownerIndex": {
          ".read": "auth != null && (auth.token.email === 'admin@univ.edu' || root.child('attendanceHub/v2/users').child(auth.uid).child('role').val() === 'admin')",
          "$ownerKey": {
            ".write": "auth != null && (auth.uid === $ownerKey || auth.token.email === 'admin@univ.edu' || root.child('attendanceHub/v2/users').child(auth.uid).child('role').val() === 'admin')"
          }
        },
        "owners": {
          "$ownerKey": {
            ".read": "auth != null && (auth.uid === $ownerKey || auth.token.email === 'admin@univ.edu' || root.child('attendanceHub/v2/users').child(auth.uid).child('role').val() === 'admin')",
            ".write": "auth != null && (auth.uid === $ownerKey || auth.token.email === 'admin@univ.edu' || root.child('attendanceHub/v2/users').child(auth.uid).child('role').val() === 'admin')",
            "courses": {
              "$courseId": {
                ".read": "auth != null && root.child('attendanceHub/v2/enrollments').child(auth.uid).child($courseId).exists()"
              }
            },
            "sessions": {
              "$sessionId": {
                "records": {
                  "$studentKey": {
                    ".read": "auth != null && (!data.exists() || data.child('authUid').val() === auth.uid || data.child('studentId').val() === root.child('attendanceHub/v2/users').child(auth.uid).child('studentId').val())",
                    ".write": "auth != null && !data.exists() && newData.child('authUid').val() === auth.uid && newData.child('sessionId').val() === $sessionId && root.child('attendanceHub/v2/owners').child($ownerKey).child('sessions').child($sessionId).child('isActive').val() === true && now < root.child('attendanceHub/v2/owners').child($ownerKey).child('sessions').child($sessionId).child('expiresAtMs').val() && newData.child('courseId').val() === root.child('attendanceHub/v2/owners').child($ownerKey).child('sessions').child($sessionId).child('courseId').val()"
                  }
                }
              }
            }
          }
        },
        "activeCodes": {
          "$code": {
            ".read": "auth != null",
            ".write": "auth != null && ((newData.exists() && newData.child('ownerKey').val() === auth.uid) || (data.exists() && data.child('ownerKey').val() === auth.uid) || auth.token.email === 'admin@univ.edu' || root.child('attendanceHub/v2/users').child(auth.uid).child('role').val() === 'admin')"
          }
        },
        "enrollments": {
          "$uid": {
            ".read": "auth != null && (auth.uid === $uid || auth.token.email === 'admin@univ.edu' || root.child('attendanceHub/v2/users').child(auth.uid).child('role').val() === 'admin')",
            ".write": "auth != null && (auth.uid === $uid || auth.token.email === 'admin@univ.edu' || root.child('attendanceHub/v2/users').child(auth.uid).child('role').val() === 'admin')"
          }
        },
        "studentHistory": {
          "$uid": {
            ".read": "auth != null && (auth.uid === $uid || auth.token.email === 'admin@univ.edu' || root.child('attendanceHub/v2/users').child(auth.uid).child('role').val() === 'admin')",
            ".write": "auth != null && (auth.uid === $uid || auth.token.email === 'admin@univ.edu' || root.child('attendanceHub/v2/users').child(auth.uid).child('role').val() === 'admin')"
          }
        },
        "meta": {
          ".read": "auth != null",
          ".write": "auth != null"
        }
      },
      "v1": {
        ".read": "auth != null && (auth.token.email === 'admin@univ.edu' || root.child('attendanceHub/v2/users').child(auth.uid).child('role').val() === 'teacher' || root.child('attendanceHub/v2/users').child(auth.uid).child('role').val() === 'admin')",
        ".write": false
      }
    }
  }
}`;

class CloudSyncManager {
  constructor() {
    this.sdk = null;
    this.sdkApp = null;
    this.db = null;
    this.auth = null;
    this.fbUser = null;
    this.config = null;
    this.status = 'local'; // 'local' | 'connecting' | 'connected' | 'error'
    this.statusMessage = 'Local Mode (browser only)';
    this.lastError = null;
    this.lastAuthError = null;
    this.authDisabled = false;
    this.authSetupRequired = false;
    this.legacyMode = false;
    this.unsubs = [];
    this.ownerSubs = new Map();
    this.activeSubKey = null;
    this._connectPromise = null;
    this._authPromise = null;
    this._migratedOwners = new Set();

    // Same-browser cross-tab instant sync via BroadcastChannel
    this.channel = (typeof BroadcastChannel !== 'undefined')
      ? new BroadcastChannel('attendancehub_live')
      : null;

    if (this.channel) {
      this.channel.onmessage = (event) => {
        if (event.data && event.data.type === 'store-updated') {
          window.dispatchEvent(new CustomEvent('attendance-store-updated'));
        }
      };
    }

    window.addEventListener('online', () => {
      if (this.getConfig() && !this.isConnected() && !this._connectPromise) {
        this.connect(this.getConfig()).catch(() => {});
      }
    });

    window.addEventListener('auth-state-changed', () => {
      if (this.isConnected() && this.auth) {
        this.handleAuthChange().catch((err) => console.warn('Firebase auth sync failed:', err));
      }
    });
  }

  sanitizeKey(str) {
    return String(str || '').trim().replace(/[.#$\[\]\/@]/g, '_');
  }

  sanitizeStudentKey(studentId) {
    return this.sanitizeKey(String(studentId || '').trim().toUpperCase());
  }

  getCurrentLocalUser() {
    return (window.authManager && typeof window.authManager.getCurrentUser === 'function')
      ? window.authManager.getCurrentUser()
      : null;
  }

  getOwnerKeyForUser(user) {
    if (!user) return 'unassigned';
    if (user.email && (user.role === 'teacher' || user.role === 'admin')) {
      return this.sanitizeKey(String(user.email).trim().toLowerCase());
    }
    return this.sanitizeKey(user.ownerKey || user.id || 'unassigned');
  }

  resolveCloudOwnerKey({ course = null, session = null, record = null } = {}) {
    const currentUser = this.getCurrentLocalUser();
    const uid = this.getFirebaseUid();
    const store = window.attendanceStore;
    const c = course || (store && session ? store.getCourseById(session.courseId) : null) || (store && record ? store.getCourseById(record.courseId) : null);
    const localOwner = currentUser ? this.getOwnerKeyForUser(currentUser) : null;
    const ownedByCurrent = !!(c && currentUser && (
      c.teacherId === currentUser.id ||
      (c.teacherEmail && currentUser.email && c.teacherEmail.toLowerCase() === currentUser.email.toLowerCase()) ||
      c.ownerKey === localOwner || c.ownerKey === currentUser.id || c.ownerKey === uid
    ));
    if (uid && ownedByCurrent) return uid;
    if (session && session.cloudOwnerKey) return session.cloudOwnerKey;
    if (record && record.cloudOwnerKey) return record.cloudOwnerKey;
    if (c && c.cloudOwnerKey) return c.cloudOwnerKey;
    if (uid && currentUser && currentUser.role === 'admin' && !c) return uid;
    if (session && session.ownerKey) return session.ownerKey;
    if (record && record.ownerKey) return record.ownerKey;
    if (c && c.ownerKey) return c.ownerKey;
    return uid || localOwner || 'unassigned';
  }

  async ensureOwnerNode(ownerKey, localUser) {
    if (!this.isConnected() || !this.sdk || !this.db) return;
    const user = localUser || this.getCurrentLocalUser();
    if (!user || !user.email) return;
    const key = this.sanitizeKey(ownerKey);
    try {
      await this.sdk.update(this.sdk.ref(this.db, `${CLOUD_ROOT}/owners/${key}`), {
        ownerKey: ownerKey,
        email: String(user.email).trim().toLowerCase(),
        name: user.name || '',
        role: user.role || 'teacher',
        updatedAt: Date.now()
      });
    } catch (err) {
      console.warn('ensureOwnerNode failed:', err);
    }
  }

  getFirebaseUid() {
    if (this.fbUser && this.fbUser.uid) return this.fbUser.uid;
    if (this.auth && this.auth.currentUser && this.auth.currentUser.uid) return this.auth.currentUser.uid;
    return null;
  }

  normalizeConfig(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const cfg = {
      apiKey: raw.apiKey || raw.k || '',
      authDomain: raw.authDomain || raw.a || '',
      databaseURL: String(raw.databaseURL || raw.u || '').trim().replace(/\/+$/, ''),
      projectId: raw.projectId || raw.p || '',
      storageBucket: raw.storageBucket || raw.s || '',
      messagingSenderId: raw.messagingSenderId || raw.m || '',
      appId: raw.appId || raw.i || '',
      measurementId: raw.measurementId || raw.g || ''
    };
    if (!cfg.databaseURL || !/^https?:\/\//i.test(cfg.databaseURL)) return null;
    return cfg;
  }

  encodeConfigForUrl(cfg) {
    const normalized = this.normalizeConfig(cfg);
    if (!normalized) return '';
    const json = JSON.stringify(normalized);
    if (typeof btoa === 'function' && typeof TextEncoder !== 'undefined') {
      try {
        const bytes = new TextEncoder().encode(json);
        let bin = '';
        for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
        return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
      } catch (e) {}
    }
    return encodeURIComponent(json);
  }

  encodeCompactConfigForUrl(cfg) {
    const normalized = this.normalizeConfig(cfg);
    if (!normalized) return '';
    const compact = { u: normalized.databaseURL };
    if (normalized.projectId && normalized.projectId.length <= 24) compact.p = normalized.projectId;
    const json = JSON.stringify(compact);
    if (typeof btoa === 'function' && typeof TextEncoder !== 'undefined') {
      try {
        const bytes = new TextEncoder().encode(json);
        let bin = '';
        for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
        return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
      } catch (e) {}
    }
    return encodeURIComponent(json);
  }

  decodeConfigFromUrl(token) {
    if (!token) return null;
    try {
      let decoded = token;
      if (token.startsWith('%7B') || token.startsWith('%7b')) {
        decoded = decodeURIComponent(token);
      } else if (!token.startsWith('{')) {
        if (typeof atob === 'function') {
          const padded = token.replace(/-/g, '+').replace(/_/g, '/') + '=='.slice(0, (4 - (token.length % 4)) % 4);
          const bin = atob(padded);
          if (typeof TextDecoder !== 'undefined') {
            const bytes = new Uint8Array(bin.length);
            for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
            decoded = new TextDecoder().decode(bytes);
          } else {
            decoded = bin;
          }
        } else {
          decoded = decodeURIComponent(token);
        }
      }
      return this.normalizeConfig(JSON.parse(decoded));
    } catch (e) {
      return null;
    }
  }

  buildSyncLink(cfg) {
    const target = this.normalizeConfig(cfg) || this.getConfig();
    if (!target) return '';
    const encoded = this.encodeConfigForUrl(target);
    const base = (typeof window !== 'undefined' && window.location)
      ? `${window.location.origin}${window.location.pathname}`
      : '';
    return `${base}#fb=${encoded}`;
  }

  getUrlConfig() {
    if (typeof window === 'undefined' || !window.location) return null;
    try {
      const hash = String(window.location.hash || '');
      const hashMatch = hash.match(/(?:^#|&)fb=([^&]+)/);
      if (hashMatch) {
        const cfg = this.decodeConfigFromUrl(hashMatch[1]);
        if (cfg) return cfg;
      }
      const search = String(window.location.search || '');
      const params = new URLSearchParams(search);
      const fbParam = params.get('fb');
      if (fbParam) {
        const cfg = this.decodeConfigFromUrl(fbParam);
        if (cfg) return cfg;
      }
    } catch (e) {}
    return null;
  }

  getConfig() {
    const fromUrl = this.getUrlConfig();
    if (fromUrl) {
      try {
        localStorage.setItem(CLOUD_CONFIG_STORAGE_KEY, JSON.stringify(fromUrl));
        localStorage.removeItem(CLOUD_DISABLED_KEY);
      } catch (e) {}
      return fromUrl;
    }
    try {
      if (localStorage.getItem(CLOUD_DISABLED_KEY) === 'true') return null;
    } catch (e) {}
    try {
      const stored = localStorage.getItem(CLOUD_CONFIG_STORAGE_KEY);
      if (stored) {
        const parsed = this.normalizeConfig(JSON.parse(stored));
        if (parsed) return parsed;
      }
    } catch (e) {}
    const embedded = this.normalizeConfig(window.FIREBASE_CONFIG);
    if (embedded) return embedded;
    if (this.config) return this.config;
    return null;
  }

  async connectFromToken(token) {
    const cfg = this.decodeConfigFromUrl(token);
    if (!cfg) return false;
    try {
      localStorage.setItem(CLOUD_CONFIG_STORAGE_KEY, JSON.stringify(cfg));
      localStorage.removeItem(CLOUD_DISABLED_KEY);
    } catch (e) {}
    return this.connect(cfg);
  }

  isConfigured() {
    return !!this.getConfig();
  }

  isConnected() {
    return this.status === 'connected' && !!this.sdk && !!this.db;
  }

  getStatus() {
    return {
      status: this.status,
      message: this.statusMessage,
      configured: this.isConfigured(),
      connected: this.isConnected(),
      legacyMode: !!this.legacyMode,
      authSetupRequired: !!this.authSetupRequired,
      error: this.lastError || null,
      authWarning: this.lastAuthError || null,
      projectId: this.config ? this.config.projectId : null,
      databaseURL: this.config ? this.config.databaseURL : null,
      firebaseUid: this.getFirebaseUid()
    };
  }

  setStatus(status, message) {
    this.status = status;
    this.statusMessage = message || '';
    window.dispatchEvent(new CustomEvent('cloud-sync-status-changed', {
      detail: this.getStatus()
    }));
  }

  broadcastLocalChange() {
    if (this.channel) {
      try {
        this.channel.postMessage({ type: 'store-updated', ts: Date.now() });
      } catch (e) {}
    }
  }

  async init() {
    const cfg = this.getConfig();
    if (cfg) {
      const ok = await this.connect(cfg).catch(() => false);
      return ok;
    }
    this.setStatus('local', 'Local Mode (browser only)');
    return false;
  }

  cleanupSubscriptions() {
    if (this.sdk) {
      for (const unsub of this.unsubs) {
        try { unsub(); } catch (e) {}
      }
      for (const entry of this.ownerSubs.values()) {
        for (const unsub of entry.unsubs) {
          try { unsub(); } catch (e) {}
        }
      }
    }
    this.unsubs = [];
    this.ownerSubs.clear();
    this.activeSubKey = null;
  }

  async connect(rawConfig) {
    const cfg = this.normalizeConfig(rawConfig);
    if (!cfg) {
      const err = new Error('Invalid Firebase config: databaseURL is required.');
      this.lastError = err.message;
      this.setStatus('error', err.message);
      throw err;
    }

    if (this.isConnected() && this.config && this.config.databaseURL === cfg.databaseURL) {
      return true;
    }

    if (this._connectPromise) return this._connectPromise;

    this._connectPromise = (async () => {
      this.cleanupSubscriptions();
      this.lastError = null;
      this.lastAuthError = null;
      this.setStatus('connecting', 'Connecting to Firebase Cloud Sync...');

      try {
        const appMod = await import(`${FIREBASE_SDK_BASE}/firebase-app.js`);
        const dbMod = await import(`${FIREBASE_SDK_BASE}/firebase-database.js`);
        let authMod = null;
        try {
          authMod = await import(`${FIREBASE_SDK_BASE}/firebase-auth.js`);
        } catch (e) {
          console.warn('Firebase Auth SDK unavailable:', e);
        }

        if (this.sdkApp && appMod.deleteApp) {
          try { await appMod.deleteApp(this.sdkApp); } catch (e) {}
          this.sdkApp = null;
        }

        const appName = 'attendancehub-sync-' + Date.now().toString(36);
        const appCfg = { databaseURL: cfg.databaseURL };
        if (cfg.apiKey) appCfg.apiKey = cfg.apiKey;
        if (cfg.authDomain) appCfg.authDomain = cfg.authDomain;
        if (cfg.projectId) appCfg.projectId = cfg.projectId;
        if (cfg.storageBucket) appCfg.storageBucket = cfg.storageBucket;
        if (cfg.messagingSenderId) appCfg.messagingSenderId = cfg.messagingSenderId;
        if (cfg.appId) appCfg.appId = cfg.appId;
        if (cfg.measurementId) appCfg.measurementId = cfg.measurementId;
        const app = appMod.initializeApp(appCfg, appName);
        const database = dbMod.getDatabase(app);
        let auth = null;
        if (authMod && authMod.getAuth) {
          auth = authMod.getAuth(app);
          try {
            if (authMod.setPersistence && authMod.browserLocalPersistence) {
              await authMod.setPersistence(auth, authMod.browserLocalPersistence).catch(() => {});
            }
          } catch (e) {}
        }

        this.sdkApp = app;
        this.db = database;
        this.auth = auth;
        this.fbUser = auth && auth.currentUser ? auth.currentUser : null;
        this.config = cfg;
        this.sdk = {
          appMod,
          dbMod,
          authMod,
          ref: dbMod.ref,
          onValue: dbMod.onValue,
          get: dbMod.get,
          set: dbMod.set,
          update: dbMod.update,
          remove: dbMod.remove
        };

        if (authMod && authMod.onAuthStateChanged && auth) {
          const unsubAuth = authMod.onAuthStateChanged(auth, (fbUser) => {
            this.fbUser = fbUser || null;
            if (fbUser) {
              this.onFirebaseAuthReady(fbUser).catch((err) => {
                console.warn('Firebase auth-ready subscription failed:', err);
              });
            }
          });
          this.unsubs.push(unsubAuth);
        }

        this.setStatus('connected', `Live Cloud Sync (${cfg.projectId || 'Firebase'})`);

        const localUser = this.getCurrentLocalUser();
        if (auth && localUser && !this.fbUser) {
          const ok = await this.ensureFirebaseAuth().catch((err) => {
            this.lastAuthError = err && err.message ? err.message : 'Firebase Auth failed';
            return false;
          });
          if (!ok) {
            this.authSetupRequired = true;
            await this.enableLegacyFallback(localUser);
          }
        } else if (localUser && this.fbUser) {
          await this.onFirebaseAuthReady(this.fbUser).catch(() => {});
        } else if (!auth || !authMod) {
          // Legacy/test mode without Auth SDK
          this.subscribeAllOwnersForAdminOrLegacy();
        }

        return true;
      } catch (err) {
        this.lastError = (err && err.message) ? err.message : 'Firebase connection failed';
        this.sdk = null;
        this.db = null;
        this.auth = null;
        this.config = cfg;
        this.setStatus('error', `Cloud Sync error: ${this.lastError}`);
        throw err;
      } finally {
        this._connectPromise = null;
      }
    })();

    return this._connectPromise;
  }

  async saveConfig(rawConfig) {
    const cfg = this.normalizeConfig(rawConfig);
    if (!cfg) {
      throw new Error('Invalid Firebase config JSON. Make sure databaseURL is present.');
    }
    try {
      localStorage.setItem(CLOUD_CONFIG_STORAGE_KEY, JSON.stringify(cfg));
      localStorage.removeItem(CLOUD_DISABLED_KEY);
    } catch (e) {}
    return this.connect(cfg);
  }

  async clearConfig() {
    this.cleanupSubscriptions();
    try {
      localStorage.removeItem(CLOUD_CONFIG_STORAGE_KEY);
      localStorage.setItem(CLOUD_DISABLED_KEY, 'true');
    } catch (e) {}

    if (this.sdkApp && this.sdk && this.sdk.appMod && this.sdk.appMod.deleteApp) {
      try { await this.sdk.appMod.deleteApp(this.sdkApp); } catch (e) {}
    }
    this.sdkApp = null;
    this.db = null;
    this.auth = null;
    this.fbUser = null;
    this.sdk = null;
    this.config = null;
    this.lastError = null;
    this.setStatus('local', 'Local Mode (browser only)');
    return false;
  }

  _isAuthConfigError(err) {
    const code = String(err && (err.code || err.message) || '').toLowerCase();
    return code.includes('configuration_not_found') ||
      code.includes('configuration-not-found') ||
      code.includes('operation-not-allowed') ||
      code.includes('admin-restricted-operation') ||
      code.includes('auth/operation-not-allowed');
  }

  async enableLegacyFallback(localUser) {
    this.legacyMode = true;
    this.authSetupRequired = true;
    this.lastAuthError = 'Enable Email/Password and Anonymous sign-in in Firebase Console → Authentication to unlock isolated v2 sync. Using legacy Cloud Sync until then.';
    try {
      this.setStatus('connected', 'Cloud Sync (Legacy Mode — Auth setup needed)');
    } catch (e) {}
    if (window.app && window.app.showToast && !this._warnedAuthSetup) {
      this._warnedAuthSetup = true;
      window.app.showToast('Cloud Sync running in Legacy Mode: enable Email/Password + Anonymous Auth in Firebase Console.', 'info');
    }
    if (this.sdk && this.db) {
      this.subscribeLegacyFallback();
      if (localUser && (localUser.role === 'teacher' || localUser.role === 'admin')) {
        this.pushLocalDataToCloud().catch(() => {});
      }
    }
  }

  subscribeLegacyFallback() {
    if (!this.sdk || !this.db) return;
    if (this.activeSubKey === '__legacy__') return;
    this.cleanupSubscriptions();
    this.activeSubKey = '__legacy__';

    const coursesRef = this.sdk.ref(this.db, `${CLOUD_LEGACY_ROOT}/courses`);
    this.unsubs.push(this.sdk.onValue(coursesRef, (snap) => {
      const list = Object.values((snap && snap.val && snap.val()) || {});
      if (list.length === 0) return;
      if (window.attendanceStore) {
        window.attendanceStore.mergeCloudCourses(list, { prune: true });
      }
    }, (err) => console.warn('Legacy courses listener:', err)));

    const sessionsRef = this.sdk.ref(this.db, `${CLOUD_LEGACY_ROOT}/sessions`);
    this.unsubs.push(this.sdk.onValue(sessionsRef, (snap) => {
      const list = Object.values((snap && snap.val && snap.val()) || {});
      if (list.length && window.attendanceStore) {
        window.attendanceStore.mergeCloudSessions(list);
      }
    }, (err) => console.warn('Legacy sessions listener:', err)));
  }

  // --- Firebase Authentication ---
  async ensureFirebaseAuth() {
    if (!this.auth || !this.sdk || !this.sdk.authMod) return true;
    const authMod = this.sdk.authMod;
    if (this.fbUser || (this.auth.currentUser && this.auth.currentUser.uid)) {
      this.fbUser = this.fbUser || this.auth.currentUser;
      return true;
    }
    const user = this.getCurrentLocalUser();
    if (!user || !user.email) return false;
    if (this._authPromise) return this._authPromise;

    this._authPromise = (async () => {
      const password = (window.authManager && typeof window.authManager.getPasswordForUser === 'function' && window.authManager.getPasswordForUser(user.email)) || null;
      if (!password) return false;
      let cred = null;
      try {
        cred = await authMod.signInWithEmailAndPassword(this.auth, user.email, password);
      } catch (err) {
        if (this._isAuthConfigError(err)) {
          this.authSetupRequired = true;
          this.lastAuthError = 'Firebase Email/Password sign-in is disabled. Enable it in Firebase Console → Authentication → Sign-in method.';
          throw err;
        }
        const code = String(err && err.code || '');
        const msg = String(err && err.message || '');
        const canCreate = code.includes('user-not-found') || code.includes('invalid-credential') || code.includes('wrong-password') || msg.includes('INVALID_LOGIN_CREDENTIALS');
        if (canCreate) {
          try {
            cred = await authMod.createUserWithEmailAndPassword(this.auth, user.email, password);
          } catch (err2) {
            if (this._isAuthConfigError(err2)) {
              this.authSetupRequired = true;
              this.lastAuthError = 'Firebase Email/Password sign-in is disabled. Enable it in Firebase Console → Authentication → Sign-in method.';
            } else {
              this.lastAuthError = err2 && err2.message ? err2.message : 'Firebase Auth registration failed';
            }
            throw err2;
          }
        } else {
          this.lastAuthError = msg || 'Firebase Auth failed';
          throw err;
        }
      }
      if (cred && cred.user) {
        this.fbUser = cred.user;
        this.authSetupRequired = false;
        this.legacyMode = false;
        if (window.authManager && typeof window.authManager.refreshOwnerKey === 'function') {
          window.authManager.refreshOwnerKey();
        }
        await this.onFirebaseAuthReady(cred.user);
      }
      return !!this.fbUser;
    })().finally(() => { this._authPromise = null; });

    return this._authPromise;
  }

  async ensureFirebaseGuestAuth() {
    if (!this.auth || !this.sdk || !this.sdk.authMod) return true;
    if (this.fbUser || (this.auth.currentUser && this.auth.currentUser.uid)) return true;
    const authMod = this.sdk.authMod;
    if (!authMod.signInAnonymously) return false;
    try {
      const cred = await authMod.signInAnonymously(this.auth);
      if (cred && cred.user) {
        this.fbUser = cred.user;
        return true;
      }
    } catch (err) {
      if (this._isAuthConfigError(err)) {
        this.authSetupRequired = true;
        this.legacyMode = true;
        this.lastAuthError = 'Anonymous Auth is disabled. Enable Anonymous sign-in in Firebase Console → Authentication.';
      } else {
        this.lastAuthError = err && err.message ? err.message : 'Anonymous Auth failed';
      }
      console.warn('Guest anonymous auth failed:', this.lastAuthError);
    }
    return false;
  }

  async signOutFirebaseAuth() {
    this.cleanupSubscriptions();
    this.fbUser = null;
    if (this.auth && this.sdk && this.sdk.authMod && this.sdk.authMod.signOut) {
      try { await this.sdk.authMod.signOut(this.auth); } catch (e) {}
    }
  }

  async handleAuthChange() {
    if (!this.isConnected()) return;
    const localUser = this.getCurrentLocalUser();
    if (!localUser) {
      await this.signOutFirebaseAuth();
      return;
    }
    if (this.auth && this.sdk && this.sdk.authMod) {
      // If Firebase Auth already has a different user, sign out and sign in as new local user
      if (this.auth.currentUser && this.fbUser && this.fbUser.email && localUser.email &&
          this.fbUser.email.toLowerCase() !== localUser.email.toLowerCase()) {
        try { await this.sdk.authMod.signOut(this.auth); } catch (e) {}
        this.fbUser = null;
      }
      await this.ensureFirebaseAuth().catch((err) => {
        this.lastAuthError = err && err.message ? err.message : 'Firebase Auth failed';
        this.authSetupRequired = true;
        this.enableLegacyFallback(localUser).catch(() => {});
      });
    } else {
      await this.onFirebaseAuthReady(this.fbUser || { uid: localUser.ownerKey || localUser.id, email: localUser.email });
    }
  }

  async writeUserProfile(uid, localUser) {
    if (!uid || !this.isConnected()) return;
    const role = localUser.role === 'admin' ? 'admin' : (localUser.role === 'teacher' ? 'teacher' : 'student');
    const profile = {
      uid,
      name: localUser.name || '',
      email: localUser.email || '',
      role,
      studentId: localUser.studentId || null,
      ownerKey: uid,
      updatedAt: Date.now()
    };
    try {
      await this.sdk.set(this.sdk.ref(this.db, `${CLOUD_ROOT}/users/${this.sanitizeKey(uid)}`), profile);
    } catch (err) {
      console.warn('Could not write user profile:', err);
    }
  }

  async writeOwnerIndex(ownerKey, localUser) {
    if (!ownerKey || !this.isConnected() || !localUser || (localUser.role !== 'teacher' && localUser.role !== 'admin')) return;
    try {
      await this.sdk.set(this.sdk.ref(this.db, `${CLOUD_ROOT}/ownerIndex/${this.sanitizeKey(ownerKey)}`), {
        ownerKey: ownerKey,
        name: localUser.name || '',
        email: String(localUser.email || '').trim().toLowerCase(),
        role: localUser.role || 'teacher',
        updatedAt: Date.now()
      });
    } catch (err) {
      console.warn('Could not write owner index:', err);
    }
  }

  syncLocalOwnershipToUid(uid, localUser) {
    if (!localUser || !window.attendanceStore) return;
    const oldKey = localUser.ownerKey || localUser.id;
    const newKey = this.getOwnerKeyForUser(localUser);
    if (!newKey || oldKey === newKey) return;
    const courses = window.attendanceStore.getCourses();
    let changed = false;
    courses.forEach(c => {
      const owned = c.ownerKey === oldKey || c.teacherId === localUser.id || (c.teacherEmail && localUser.email && c.teacherEmail.toLowerCase() === localUser.email.toLowerCase());
      if (owned && c.ownerKey !== newKey) {
        c.ownerKey = newKey;
        if (!c.teacherId) c.teacherId = localUser.id;
        if (!c.teacherEmail) c.teacherEmail = localUser.email;
        changed = true;
      }
    });
    if (changed) {
      localStorage.setItem('attendance_courses', JSON.stringify(courses));
    }
    const sessions = window.attendanceStore.getSessions();
    let sChanged = false;
    sessions.forEach(s => {
      if (s.ownerKey === oldKey) { s.ownerKey = newKey; sChanged = true; }
    });
    if (sChanged) localStorage.setItem('attendance_sessions', JSON.stringify(sessions));
    const records = window.attendanceStore.getAttendance();
    let rChanged = false;
    records.forEach(r => {
      if (r.ownerKey === oldKey) { r.ownerKey = newKey; rChanged = true; }
    });
    if (rChanged) localStorage.setItem('attendance_records', JSON.stringify(records));
    if (changed || sChanged || rChanged) window.attendanceStore.broadcastChange();
  }

  async onFirebaseAuthReady(fbUser) {
    if (!fbUser || !fbUser.uid) return;
    if (this._readyUid === fbUser.uid && this._readyPromise) {
      return this._readyPromise;
    }
    this._readyUid = fbUser.uid;
    this._readyPromise = this._doOnFirebaseAuthReady(fbUser).finally(() => {
      this._readyUid = null;
      this._readyPromise = null;
    });
    return this._readyPromise;
  }

  async _doOnFirebaseAuthReady(fbUser) {
    if (!fbUser || !fbUser.uid) return;
    this.fbUser = fbUser;
    const localUser = this.getCurrentLocalUser();
    if (localUser) {
      if (window.authManager && typeof window.authManager.refreshOwnerKey === 'function') {
        window.authManager.refreshOwnerKey();
      }
      this.syncLocalOwnershipToUid(fbUser.uid, localUser);
      await this.writeUserProfile(fbUser.uid, localUser);
      if (localUser.role === 'teacher' || localUser.role === 'admin') {
        await this.ensureOwnerNode(fbUser.uid, localUser);
        await this.writeOwnerIndex(fbUser.uid, localUser);
      }
      if (localUser.role === 'student' && localUser.studentId) {
        await this.seedStudentEnrollmentsToCloud(fbUser.uid, localUser);
      }
    }
    await this.subscribeForCurrentUser();
  }

  async seedStudentEnrollmentsToCloud(uid, localUser) {
    if (!this.isConnected() || !this.sdk || !window.attendanceStore || !localUser || !localUser.studentId) return;
    try {
      const localEnrolledIds = window.attendanceStore.getEnrolledCourseIds(localUser.studentId);
      for (const cid of localEnrolledIds) {
        const course = window.attendanceStore.getCourseById(cid);
        if (!course || !course.cloudOwnerKey) continue;
        const ownerKey = course.cloudOwnerKey;
        try {
          await this.sdk.update(
            this.sdk.ref(this.db, `${CLOUD_ROOT}/enrollments/${this.sanitizeKey(uid)}/${this.sanitizeKey(cid)}`),
            {
              courseId: cid,
              ownerKey: ownerKey,
              courseCode: course.code || '',
              courseTitle: course.title || '',
              courseName: course.title || '',
              studentId: localUser.studentId,
              studentName: localUser.name || '',
              updatedAt: Date.now()
            }
          );
        } catch (e) {}
      }
    } catch (e) {}
  }

  subscribeAllOwnersForAdminOrLegacy() {
    // Fallback when Auth SDK is unavailable (legacy/test). Attempts v2 root read if rules permit.
    if (!this.sdk || !this.db) return;
    const localUser = this.getCurrentLocalUser();
    if (!localUser) return;
    const key = localUser.role === 'admin' ? '__admin__' : (localUser.ownerKey || localUser.id);
    this.subscribeOwnerData(key, { isAdmin: localUser.role === 'admin', localUser });
  }

  async subscribeForCurrentUser() {
    if (!this.sdk || !this.db) return;
    const localUser = this.getCurrentLocalUser();
    const uid = this.getFirebaseUid();
    if (!localUser) {
      this.cleanupSubscriptions();
      return;
    }

    if (localUser.role === 'admin') {
      await this.subscribeAdminData(uid);
    } else if (localUser.role === 'teacher') {
      const ownerKey = uid || this.getOwnerKeyForUser(localUser);
      await this.ensureOwnerNode(ownerKey, localUser);
      await this.writeOwnerIndex(ownerKey, localUser);
      await this.migrateLegacyDataIfNeeded(ownerKey, localUser);
      this.subscribeOwnerData(ownerKey, { isAdmin: false, localUser });
      // Push any local owned courses that may not yet exist in cloud
      await this.pushOwnDataIfCloudEmpty(ownerKey, localUser);
    } else if (localUser.role === 'student') {
      await this.subscribeStudentData(uid || localUser.ownerKey || localUser.id, localUser);
    }
  }

  subscribeOwnerData(ownerKey, { isAdmin = false, localUser = null } = {}) {
    const key = this.sanitizeKey(ownerKey);
    if (this.activeSubKey === key) return; // already subscribed
    this.cleanupSubscriptions();
    this.activeSubKey = key;

    if (!this.sdk || !this.db) return;

    const coursesRef = this.sdk.ref(this.db, `${CLOUD_ROOT}/owners/${key}/courses`);
    const unsubCourses = this.sdk.onValue(coursesRef, (snapshot) => {
      const val = snapshot.val() || {};
      const list = Object.values(val);
      if (list.length === 0) {
        if (!isAdmin && localUser && window.attendanceStore) {
          const localOwned = window.attendanceStore.getCoursesForUser(localUser);
          if (localOwned.length > 0) {
            localOwned.forEach(c => this.publishCourse(c).catch(() => {}));
          }
        }
        return;
      }
      if (window.attendanceStore) {
        window.attendanceStore.mergeCloudCourses(list, { prune: true, scopeOwnerKey: ownerKey });
      }
    }, (err) => {
      console.warn('Firebase courses listener error:', err);
    });
    this.unsubs.push(unsubCourses);

    const sessionsRef = this.sdk.ref(this.db, `${CLOUD_ROOT}/owners/${key}/sessions`);
    const unsubSessions = this.sdk.onValue(sessionsRef, (snapshot) => {
      const val = snapshot.val() || {};
      const list = Object.values(val);
      if (window.attendanceStore) {
        window.attendanceStore.mergeCloudSessions(list);
      }
    }, (err) => {
      console.warn('Firebase sessions listener error:', err);
    });
    this.unsubs.push(unsubSessions);
  }

  async subscribeAdminData(adminUid) {
    if (!this.sdk || !this.db) return;
    this.cleanupSubscriptions();
    this.activeSubKey = '__admin__';

    const indexRef = this.sdk.ref(this.db, `${CLOUD_ROOT}/ownerIndex`);
    const unsubIndex = this.sdk.onValue(indexRef, (snapshot) => {
      const val = snapshot.val() || {};
      const owners = Object.keys(val);
      // Also include admin's own uid
      if (adminUid && !owners.includes(adminUid)) owners.push(adminUid);
      owners.forEach((ownerKey) => {
        if (!ownerKey || this.ownerSubs.has(ownerKey)) return;
        const entry = { unsubs: [] };
        this.ownerSubs.set(ownerKey, entry);
        const key = this.sanitizeKey(ownerKey);
        const coursesRef = this.sdk.ref(this.db, `${CLOUD_ROOT}/owners/${key}/courses`);
        entry.unsubs.push(this.sdk.onValue(coursesRef, (snap) => {
          const list = Object.values(snap.val() || {});
          if (list.length && window.attendanceStore) {
            window.attendanceStore.mergeCloudCourses(list, { prune: false });
          }
        }, (err) => console.warn('Admin courses listener error:', err)));

        const sessionsRef = this.sdk.ref(this.db, `${CLOUD_ROOT}/owners/${key}/sessions`);
        entry.unsubs.push(this.sdk.onValue(sessionsRef, (snap) => {
          const list = Object.values(snap.val() || {});
          if (list.length && window.attendanceStore) {
            window.attendanceStore.mergeCloudSessions(list);
          }
        }, (err) => console.warn('Admin sessions listener error:', err)));
      });
    }, (err) => {
      console.warn('Admin ownerIndex listener error:', err);
    });
    this.unsubs.push(unsubIndex);
  }

  async subscribeStudentData(uid, localUser) {
    if (!this.sdk || !this.db) return;
    this.cleanupSubscriptions();
    this.activeSubKey = 'student:' + uid;

    // Student personal attendance history mirror
    const histRef = this.sdk.ref(this.db, `${CLOUD_ROOT}/studentHistory/${this.sanitizeKey(uid)}`);
    this.unsubs.push(this.sdk.onValue(histRef, (snapshot) => {
      const val = snapshot.val() || {};
      const list = Object.values(val);
      if (list.length && window.attendanceStore) {
        list.forEach(r => window.attendanceStore.upsertAttendanceRecord(r));
      }
    }, (err) => console.warn('Student history listener error:', err)));

    // Student enrollments -> enrolled courses only
    const enrollRef = this.sdk.ref(this.db, `${CLOUD_ROOT}/enrollments/${this.sanitizeKey(uid)}`);
    const courseSubs = new Map();
    const unsubEnroll = this.sdk.onValue(enrollRef, (snapshot) => {
      const val = snapshot.val() || {};
      const courseIds = Object.keys(val);
      if (window.attendanceStore && localUser && localUser.studentId) {
        courseIds.forEach(cid => window.attendanceStore.enrollStudent(localUser.studentId, cid, localUser.name));
      }
      // Subscribe each enrolled course node
      Object.entries(val).forEach(([courseId, meta]) => {
        if (!meta || !meta.ownerKey) return;
        const subKey = this.sanitizeKey(meta.ownerKey) + '/' + this.sanitizeKey(courseId);
        if (courseSubs.has(subKey)) return;
        const courseRef = this.sdk.ref(this.db, `${CLOUD_ROOT}/owners/${this.sanitizeKey(meta.ownerKey)}/courses/${this.sanitizeKey(courseId)}`);
        const unsubCourse = this.sdk.onValue(courseRef, (snap) => {
          const course = snap.val();
          if (course && window.attendanceStore) {
            window.attendanceStore.mergeCloudCourses([course], { prune: false });
          }
        }, () => {});
        courseSubs.set(subKey, unsubCourse);
        this.unsubs.push(unsubCourse);
      });
    }, (err) => console.warn('Student enrollments listener error:', err));
    this.unsubs.push(unsubEnroll);
  }

  async pushOwnDataIfCloudEmpty(ownerKey, localUser) {
    if (!this.isConnected() || !this.sdk || !window.attendanceStore) return;
    try {
      const key = this.sanitizeKey(ownerKey);
      const snap = await this.sdk.get(this.sdk.ref(this.db, `${CLOUD_ROOT}/owners/${key}/courses`));
      const existing = snap && snap.val ? snap.val() : null;
      if (existing && Object.keys(existing).length > 0) return;
      const ownCourses = window.attendanceStore.getCoursesForUser(localUser);
      if (!ownCourses.length) return;
      for (const c of ownCourses) {
        await this.publishCourse(c);
      }
      const ownCourseIds = new Set(ownCourses.map(c => c.id));
      const ownSessions = window.attendanceStore.getSessions().filter(s => ownCourseIds.has(s.courseId));
      for (const s of ownSessions) {
        await this.publishSession(s);
      }
      const ownRecords = window.attendanceStore.getAttendance().filter(r => ownCourseIds.has(r.courseId));
      for (const r of ownRecords) {
        await this.syncRecordUpsert(r);
      }
    } catch (err) {
      console.warn('Initial cloud publish skipped:', err);
    }
  }

  async migrateLegacyDataIfNeeded(ownerKey, localUser) {
    if (!this.isConnected() || !this.sdk || this._migratedOwners.has(ownerKey) || !localUser) return;
    this._migratedOwners.add(ownerKey);
    try {
      const coursesSnap = await this.sdk.get(this.sdk.ref(this.db, `${CLOUD_LEGACY_ROOT}/courses`));
      const legacyCourses = Object.values((coursesSnap && coursesSnap.val && coursesSnap.val()) || {});
      if (!legacyCourses.length) return;
      const matches = legacyCourses.filter(c => {
        const isTeacherMatch = c.teacherEmail && localUser.email && c.teacherEmail.toLowerCase() === localUser.email.toLowerCase();
        const isNameMatch = c.instructor && localUser.name && c.instructor.toLowerCase() === localUser.name.toLowerCase();
        const isUnowned = !c.teacherEmail && !c.teacherId && !c.ownerKey;
        return isTeacherMatch || isNameMatch || (isUnowned && localUser.role === 'teacher');
      });
      if (!matches.length) return;
      const sessionsSnap = await this.sdk.get(this.sdk.ref(this.db, `${CLOUD_LEGACY_ROOT}/sessions`));
      const legacySessions = Object.values((sessionsSnap && sessionsSnap.val && sessionsSnap.val()) || {});
      const matchedIds = new Set(matches.map(c => c.id));
      for (const c of matches) {
        const migrated = {
          ...c,
          teacherId: localUser.id,
          teacherEmail: localUser.email,
          ownerKey: ownerKey,
          updatedAt: Date.now()
        };
        await this.publishCourse(migrated);
      }
      for (const s of legacySessions) {
        if (!matchedIds.has(s.courseId)) continue;
        const migratedSession = {
          ...s,
          ownerKey: ownerKey,
          teacherId: localUser.id,
          teacherEmail: localUser.email
        };
        await this.publishSession(migratedSession);
        if (s.records && typeof s.records === 'object') {
          for (const r of Object.values(s.records)) {
            if (r) await this.syncRecordUpsert({ ...r, ownerKey: ownerKey });
          }
        }
      }
    } catch (e) {
      // Legacy path may be restricted; ignore
    }
  }

  async ensureConnected() {
    if (this.isConnected()) {
      if (this.auth && this.sdk && this.sdk.authMod && !this.fbUser && !this.legacyMode) {
        const localUser = this.getCurrentLocalUser();
        let ok = false;
        try {
          if (localUser) ok = await this.ensureFirebaseAuth();
          else ok = await this.ensureFirebaseGuestAuth();
        } catch (err) {
          ok = false;
        }
        if (!ok) {
          await this.enableLegacyFallback(localUser);
        }
      }
      return true;
    }
    const cfg = this.getConfig();
    if (!cfg) return false;
    if (this._connectPromise) {
      return this._connectPromise.catch(() => false);
    }
    return this.connect(cfg).catch(() => false);
  }

  refreshTeacherSubscriptions() {
    if (this.auth && this.sdk && this.sdk.authMod && !this.fbUser && !this.legacyMode) {
      this.ensureFirebaseAuth().catch(() => {
        this.enableLegacyFallback(this.getCurrentLocalUser()).catch(() => {});
      });
      return;
    }
    if (this.legacyMode) {
      this.subscribeLegacyFallback();
      return;
    }
    if (this.isConnected()) {
      this.subscribeForCurrentUser().catch(() => {});
      const active = window.attendanceStore && window.attendanceStore.getActiveSession
        ? window.attendanceStore.getActiveSession()
        : null;
      if (active && window.teacherController) {
        window.teacherController.updateProjectorLiveStats(active.id);
      }
    }
  }

  // --- Publishing from Teacher ---
  async publishCourse(course) {
    if (!course) return false;
    if (!this.isConnected()) return false;
    if (this._authPromise) await this._authPromise.catch(() => {});
    if (this.auth && this.sdk && this.sdk.authMod && !this.fbUser && !this.legacyMode) {
      const ok = await this.ensureFirebaseAuth().catch(() => false);
      if (!ok) {
        await this.enableLegacyFallback(this.getCurrentLocalUser());
      }
    }
    const currentUser = this.getCurrentLocalUser();
    if (this.legacyMode) {
      const key = this.sanitizeKey(course.id);
      await this.sdk.set(this.sdk.ref(this.db, `${CLOUD_LEGACY_ROOT}/courses/${key}`), {
        ...course,
        teacherId: course.teacherId || (currentUser ? currentUser.id : null),
        teacherEmail: course.teacherEmail || (currentUser ? currentUser.email : ''),
        updatedAt: Date.now()
      });
      return true;
    }
    const uid = this.getFirebaseUid();
    const ownerKey = this.resolveCloudOwnerKey({ course });
    if (currentUser && (currentUser.role === 'teacher' || currentUser.role === 'admin') && ownerKey === uid) {
      await this.ensureOwnerNode(ownerKey, currentUser);
    }
    const key = this.sanitizeKey(ownerKey);
    const payload = {
      ...course,
      ownerKey: ownerKey,
      cloudOwnerKey: ownerKey,
      teacherId: course.teacherId || (currentUser ? currentUser.id : null),
      teacherEmail: course.teacherEmail || (currentUser ? currentUser.email : ''),
      updatedAt: Date.now()
    };
    await this.sdk.set(this.sdk.ref(this.db, `${CLOUD_ROOT}/owners/${key}/courses/${this.sanitizeKey(course.id)}`), payload);
    return true;
  }

  async deleteCourse(courseId, sessionIds = []) {
    if (!this.isConnected() || !courseId) return false;
    if (this.auth && this.sdk && this.sdk.authMod && !this.fbUser && !this.legacyMode) await this.ensureFirebaseAuth().catch(() => {});
    const course = window.attendanceStore ? window.attendanceStore.getCourseById(courseId) : null;
    if (this.legacyMode) {
      await this.sdk.remove(this.sdk.ref(this.db, `${CLOUD_LEGACY_ROOT}/courses/${this.sanitizeKey(courseId)}`));
      for (const sid of sessionIds) {
        if (!sid) continue;
        await this.sdk.remove(this.sdk.ref(this.db, `${CLOUD_LEGACY_ROOT}/sessions/${this.sanitizeKey(sid)}`));
      }
      return true;
    }
    const ownerKey = this.resolveCloudOwnerKey({ course });
    const key = this.sanitizeKey(ownerKey);
    const courseKey = this.sanitizeKey(courseId);
    await this.sdk.remove(this.sdk.ref(this.db, `${CLOUD_ROOT}/owners/${key}/courses/${courseKey}`));
    for (const sid of sessionIds) {
      if (!sid) continue;
      const sess = window.attendanceStore ? window.attendanceStore.getSessionById(sid) : null;
      const sessOwnerKey = sess ? this.resolveCloudOwnerKey({ course, session: sess }) : ownerKey;
      await this.sdk.remove(this.sdk.ref(this.db, `${CLOUD_ROOT}/owners/${this.sanitizeKey(sessOwnerKey)}/sessions/${this.sanitizeKey(sid)}`));
      if (sess && sess.code) {
        try { await this.sdk.remove(this.sdk.ref(this.db, `${CLOUD_ROOT}/activeCodes/${this.sanitizeKey(sess.code)}`)); } catch (e) {}
      }
    }
    return true;
  }

  async publishSession(session) {
    if (!this.isConnected() || !session) return false;
    if (this.auth && this.sdk && this.sdk.authMod && !this.fbUser && !this.legacyMode) {
      const ok = await this.ensureFirebaseAuth().catch(() => false);
      if (!ok) await this.enableLegacyFallback(this.getCurrentLocalUser());
    }
    const course = window.attendanceStore ? window.attendanceStore.getCourseById(session.courseId) : null;
    const currentUser = this.getCurrentLocalUser();
    if (this.legacyMode) {
      const key = this.sanitizeKey(session.id);
      const meta = {
        id: session.id,
        courseId: session.courseId,
        courseCode: course ? course.code : '',
        code: session.code,
        date: session.date,
        startTime: session.startTime,
        durationMinutes: session.durationMinutes,
        expiresAt: session.expiresAt,
        isActive: session.isActive,
        ownerKey: (course && course.ownerKey) || null,
        teacherEmail: (course && course.teacherEmail) || null,
        updatedAt: Date.now()
      };
      await this.sdk.update(this.sdk.ref(this.db, `${CLOUD_LEGACY_ROOT}/sessions/${key}`), meta);
      return true;
    }
    const uid = this.getFirebaseUid();
    const ownerKey = this.resolveCloudOwnerKey({ course, session });
    if (currentUser && (currentUser.role === 'teacher' || currentUser.role === 'admin') && ownerKey === uid) {
      await this.ensureOwnerNode(ownerKey, currentUser);
    }
    const key = this.sanitizeKey(ownerKey);
    const sessionKey = this.sanitizeKey(session.id);
    const meta = {
      id: session.id,
      courseId: session.courseId,
      courseCode: course ? course.code : '',
      courseTitle: course ? course.title : '',
      room: course ? course.room : '',
      code: session.code,
      date: session.date,
      startTime: session.startTime,
      durationMinutes: session.durationMinutes,
      expiresAt: session.expiresAt,
      expiresAtMs: new Date(session.expiresAt).getTime(),
      isActive: session.isActive,
      teacherId: session.teacherId || (currentUser ? currentUser.id : null),
      teacherEmail: session.teacherEmail || (currentUser ? currentUser.email : ''),
      ownerKey: ownerKey,
      updatedAt: Date.now()
    };
    await this.sdk.update(this.sdk.ref(this.db, `${CLOUD_ROOT}/owners/${key}/sessions/${sessionKey}`), meta);
    // Public active-code lookup for students (metadata only)
    const codeKey = this.sanitizeKey(session.code);
    const activeMeta = {
      ownerKey: ownerKey,
      sessionId: session.id,
      courseId: session.courseId,
      courseCode: meta.courseCode,
      courseTitle: meta.courseTitle,
      room: meta.room,
      expiresAt: session.expiresAt,
      expiresAtMs: new Date(session.expiresAt).getTime(),
      isActive: !!session.isActive,
      updatedAt: Date.now()
    };
    try {
      await this.sdk.set(this.sdk.ref(this.db, `${CLOUD_ROOT}/activeCodes/${codeKey}`), activeMeta);
    } catch (err) {
      console.warn('activeCodes publish failed:', err);
    }
    return true;
  }

  async closeSession(sessionId) {
    if (!this.isConnected() || !sessionId) return false;
    if (this.auth && this.sdk && this.sdk.authMod && !this.fbUser && !this.legacyMode) await this.ensureFirebaseAuth().catch(() => {});
    const session = window.attendanceStore ? window.attendanceStore.getSessionById(sessionId) : null;
    if (this.legacyMode) {
      await this.sdk.update(this.sdk.ref(this.db, `${CLOUD_LEGACY_ROOT}/sessions/${this.sanitizeKey(sessionId)}`), { isActive: false, updatedAt: Date.now() });
      return true;
    }
    const course = session && window.attendanceStore ? window.attendanceStore.getCourseById(session.courseId) : null;
    const ownerKey = this.resolveCloudOwnerKey({ course, session });
    const key = this.sanitizeKey(ownerKey);
    await this.sdk.update(this.sdk.ref(this.db, `${CLOUD_ROOT}/owners/${key}/sessions/${this.sanitizeKey(sessionId)}`), { isActive: false, updatedAt: Date.now() });
    if (session && session.code) {
      try {
        await this.sdk.update(this.sdk.ref(this.db, `${CLOUD_ROOT}/activeCodes/${this.sanitizeKey(session.code)}`), { isActive: false, updatedAt: Date.now() });
      } catch (e) {}
    }
    return true;
  }

  async syncRecordUpsert(record) {
    if (!this.isConnected() || !record) return false;
    if (this.auth && this.sdk && this.sdk.authMod && !this.fbUser && !this.legacyMode) await this.ensureFirebaseAuth().catch(() => {});
    if (this.legacyMode) {
      const sessionKey = this.sanitizeKey(record.sessionId);
      const studentKey = this.sanitizeStudentKey(record.studentId);
      await this.sdk.set(this.sdk.ref(this.db, `${CLOUD_LEGACY_ROOT}/sessions/${sessionKey}/records/${studentKey}`), { ...record, updatedAt: Date.now() });
      return true;
    }
    const course = window.attendanceStore ? window.attendanceStore.getCourseById(record.courseId) : null;
    const ownerKey = this.resolveCloudOwnerKey({ course, record });
    const sessionKey = this.sanitizeKey(record.sessionId);
    const studentKey = this.sanitizeStudentKey(record.studentId);
    const key = this.sanitizeKey(ownerKey);
    const payload = { ...record, ownerKey: ownerKey, cloudOwnerKey: ownerKey, updatedAt: Date.now() };
    await this.sdk.set(this.sdk.ref(this.db, `${CLOUD_ROOT}/owners/${key}/sessions/${sessionKey}/records/${studentKey}`), payload);
    if (record.authUid) {
      try {
        await this.sdk.set(this.sdk.ref(this.db, `${CLOUD_ROOT}/studentHistory/${this.sanitizeKey(record.authUid)}/${this.sanitizeKey(record.id)}`), payload);
      } catch (e) {}
    }
    return true;
  }

  async pushLocalDataToCloud() {
    if (!this.isConnected() || !window.attendanceStore) return false;
    const localUser = this.getCurrentLocalUser();
    const courses = window.attendanceStore.getCoursesForUser(localUser);
    const courseIds = new Set(courses.map(c => c.id));
    const sessions = window.attendanceStore.getSessionsForUser(localUser);
    const records = window.attendanceStore.getAttendanceForUser(localUser);

    for (const c of courses) await this.publishCourse(c);
    for (const s of sessions) await this.publishSession(s);
    for (const r of records) await this.syncRecordUpsert(r);
    return true;
  }

  // --- Student Check-in with Authoritative Cloud Validation ---
  async submitAttendanceRemote({ studentId, studentName, passcode, courseId, latitude, longitude }) {
    if (!this.isConnected()) return null;
    const localUser = this.getCurrentLocalUser();
    if (this.auth && this.sdk && this.sdk.authMod && !this.fbUser && !this.legacyMode) {
      let ok = false;
      try {
        if (localUser) ok = await this.ensureFirebaseAuth();
        else ok = await this.ensureFirebaseGuestAuth();
      } catch (err) {
        ok = false;
      }
      if (!ok) {
        await this.enableLegacyFallback(localUser);
      }
    }
    if (this.legacyMode) {
      return this._submitAttendanceLegacyRemote({ studentId, studentName, passcode, courseId, latitude, longitude });
    }

    const trimmedId = String(studentId || '').trim().toUpperCase();
    const trimmedName = String(studentName || '').trim();
    const trimmedCode = String(passcode || '').replace(/\D/g, '').trim();
    const now = Date.now();
    const uid = this.getFirebaseUid();

    const codeKey = this.sanitizeKey(trimmedCode);
    let meta = null;
    try {
      const snap = await this.sdk.get(this.sdk.ref(this.db, `${CLOUD_ROOT}/activeCodes/${codeKey}`));
      meta = snap && snap.val ? snap.val() : null;
    } catch (err) {
      console.warn('activeCodes lookup failed:', err);
    }

    if (!meta) {
      return {
        success: false,
        message: 'No active session found for this code. Ask your teacher for the current QR code or PIN.'
      };
    }
    if (!meta.isActive || new Date(meta.expiresAt).getTime() <= now) {
      return { success: false, message: 'This attendance session has already ended or expired.' };
    }
    if (courseId && meta.courseId && meta.courseId !== courseId) {
      // allow code-only match across courses like local mode
    }

    const ownerKey = meta.ownerKey;
    const sessionId = meta.sessionId;
    const sessionKey = this.sanitizeKey(sessionId);
    const ownerKeySan = this.sanitizeKey(ownerKey);
    const studentKey = this.sanitizeStudentKey(trimmedId);
    const authUid = uid || (localUser ? (localUser.ownerKey || localUser.id) : null) || ('guest-' + studentKey);

    const recRef = this.sdk.ref(this.db, `${CLOUD_ROOT}/owners/${ownerKeySan}/sessions/${sessionKey}/records/${studentKey}`);
    try {
      const existing = await this.sdk.get(recRef);
      const already = existing && (typeof existing.exists === 'function' ? existing.exists() : existing.val() !== null);
      if (already) {
        return {
          success: false,
          message: `Attendance has already been recorded for ${trimmedId} in this session.`
        };
      }
    } catch (e) {
      // Guests may not read others'/pre-existing records; write rule enforces !data.exists()
    }

    const timeRemainingSec = Math.floor((new Date(meta.expiresAt).getTime() - now) / 1000);
    const status = timeRemainingSec < 120 ? 'Late' : 'Present';
    const localCourse = window.attendanceStore ? window.attendanceStore.getCourseById(meta.courseId) : null;

    const record = {
      id: 'att-' + now.toString(36) + '-' + Math.random().toString(36).slice(2, 6),
      sessionId: sessionId,
      courseId: meta.courseId,
      courseCode: meta.courseCode || (localCourse ? localCourse.code : ''),
      courseTitle: meta.courseTitle || (localCourse ? localCourse.title : ''),
      courseName: meta.courseTitle || (localCourse ? localCourse.title : 'Course'),
      studentId: trimmedId,
      studentName: trimmedName,
      authUid: authUid,
      ownerKey: ownerKey,
      teacherEmail: null,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      date: meta.date || new Date(now).toISOString().split('T')[0],
      status: status,
      updatedAt: now
    };
    if (typeof latitude === 'number' && typeof longitude === 'number') {
      record.latitude = latitude;
      record.longitude = longitude;
    }

    try {
      await this.sdk.set(recRef, record);
    } catch (err) {
      const msg = String(err && err.message || '');
      if (msg.toLowerCase().includes('permission')) {
        return {
          success: false,
          message: `Attendance may already be recorded for ${trimmedId} or the session just closed.`
        };
      }
      throw err;
    }

    // Student history mirror
    if (authUid) {
      try {
        await this.sdk.set(this.sdk.ref(this.db, `${CLOUD_ROOT}/studentHistory/${this.sanitizeKey(authUid)}/${this.sanitizeKey(record.id)}`), record);
      } catch (e) {}
    }
    // Auto-enroll student using Firebase uid so future logins see the course
    if (uid) {
      try {
        await this.sdk.set(this.sdk.ref(this.db, `${CLOUD_ROOT}/enrollments/${this.sanitizeKey(uid)}/${this.sanitizeKey(meta.courseId)}`), {
          courseId: meta.courseId,
          ownerKey: ownerKey,
          courseCode: record.courseCode,
          courseTitle: record.courseTitle,
          courseName: record.courseName,
          studentId: trimmedId,
          studentName: trimmedName,
          enrolledAt: now
        });
      } catch (e) {}
    }

    if (window.attendanceStore) {
      // Ensure placeholder course exists locally for student breakdown
      if (!window.attendanceStore.getCourseById(meta.courseId)) {
        const courses = window.attendanceStore.getCourses();
        courses.push({
          id: meta.courseId,
          code: record.courseCode || 'CLASS',
          title: record.courseTitle || 'Course',
          instructor: '',
          room: meta.room || '',
          ownerKey: ownerKey
        });
        localStorage.setItem('attendance_courses', JSON.stringify(courses));
      }
      window.attendanceStore.upsertAttendanceRecord(record);
      window.attendanceStore.enrollStudent(trimmedId, meta.courseId, trimmedName);
    }

    return {
      success: true,
      record,
      courseName: record.courseName,
      courseCode: record.courseCode,
      status
    };
  }

  async _submitAttendanceLegacyRemote({ studentId, studentName, passcode, courseId, latitude, longitude }) {
    if (!this.isConnected() || !this.sdk) return null;
    const trimmedId = String(studentId || '').trim().toUpperCase();
    const trimmedName = String(studentName || '').trim();
    const trimmedCode = String(passcode || '').replace(/\D/g, '').trim();
    const now = Date.now();

    let sessionList = [];
    try {
      const snap = await this.sdk.get(this.sdk.ref(this.db, `${CLOUD_LEGACY_ROOT}/sessions`));
      const raw = (snap && snap.val && snap.val()) || {};
      sessionList = Object.values(raw);
    } catch (e) {
      sessionList = [];
    }
    if (window.attendanceStore && sessionList.length) {
      window.attendanceStore.mergeCloudSessions(sessionList);
    }
    const isLive = (s) => s && s.isActive === true && new Date(s.expiresAt).getTime() > now;
    const codeMatches = (s) => String(s.code || '').trim() === trimmedCode;
    let session = sessionList.find(s => isLive(s) && codeMatches(s) && (!courseId || s.courseId === courseId))
      || sessionList.find(s => isLive(s) && codeMatches(s));
    if (!session) {
      const expired = sessionList.find(s => codeMatches(s));
      if (expired) return { success: false, message: 'This attendance session has already ended or expired.' };
      return { success: false, message: 'No active session found for this code. Check the projector screen.' };
    }

    const sessionKey = this.sanitizeKey(session.id);
    const studentKey = this.sanitizeStudentKey(trimmedId);
    const recRef = this.sdk.ref(this.db, `${CLOUD_LEGACY_ROOT}/sessions/${sessionKey}/records/${studentKey}`);
    try {
      const existing = await this.sdk.get(recRef);
      const already = existing && (typeof existing.exists === 'function' ? existing.exists() : existing.val() !== null);
      if (already) {
        return { success: false, message: `Attendance has already been recorded for ${trimmedId} in this session.` };
      }
    } catch (e) {}

    const timeRemainingSec = Math.floor((new Date(session.expiresAt).getTime() - now) / 1000);
    const status = timeRemainingSec < 120 ? 'Late' : 'Present';
    const localCourse = window.attendanceStore ? window.attendanceStore.getCourseById(session.courseId) : null;

    const record = {
      id: 'att-' + now.toString(36) + '-' + Math.random().toString(36).slice(2, 6),
      sessionId: session.id,
      courseId: session.courseId,
      courseCode: (localCourse && localCourse.code) || session.courseCode || '',
      courseTitle: (localCourse && localCourse.title) || session.courseTitle || '',
      courseName: (localCourse && localCourse.title) || session.courseTitle || 'Course',
      studentId: trimmedId,
      studentName: trimmedName,
      ownerKey: (localCourse && localCourse.ownerKey) || session.ownerKey || null,
      teacherEmail: (localCourse && localCourse.teacherEmail) || session.teacherEmail || null,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      date: session.date || new Date(now).toISOString().split('T')[0],
      status,
      updatedAt: now
    };
    if (typeof latitude === 'number' && typeof longitude === 'number') {
      record.latitude = latitude;
      record.longitude = longitude;
    }
    await this.sdk.set(recRef, record);
    if (window.attendanceStore) {
      window.attendanceStore.upsertAttendanceRecord(record);
      window.attendanceStore.enrollStudent(trimmedId, session.courseId, trimmedName);
    }
    return {
      success: true,
      record,
      courseName: record.courseName,
      courseCode: record.courseCode,
      status
    };
  }

  async findActiveSessionByCode(code, courseId) {
    const trimmed = String(code || '').replace(/\D/g, '').trim();
    if (!trimmed) return null;

    if (window.attendanceStore) {
      const local = window.attendanceStore.getSessions().find((s) => {
        const matchCode = String(s.code || '').trim() === trimmed;
        const matchCourse = courseId ? s.courseId === courseId : true;
        return matchCode && matchCourse && s.isActive && new Date(s.expiresAt).getTime() > Date.now();
      });
      if (local) return local;
    }

    if (!this.isConnected() || !this.sdk) return null;
    try {
      if (this.legacyMode) {
        const snap = await this.sdk.get(this.sdk.ref(this.db, `${CLOUD_LEGACY_ROOT}/sessions`));
        const list = Object.values((snap && snap.val && snap.val()) || {});
        if (window.attendanceStore) window.attendanceStore.mergeCloudSessions(list);
        return list.find((s) =>
          String(s.code || '').trim() === trimmed &&
          (!courseId || s.courseId === courseId) &&
          s.isActive && new Date(s.expiresAt).getTime() > Date.now()
        ) || null;
      }
      const snap = await this.sdk.get(this.sdk.ref(this.db, `${CLOUD_ROOT}/activeCodes/${this.sanitizeKey(trimmed)}`));
      const meta = snap && snap.val ? snap.val() : null;
      if (!meta || !meta.isActive || new Date(meta.expiresAt).getTime() <= Date.now()) return null;
      return {
        id: meta.sessionId,
        courseId: meta.courseId,
        code: trimmed,
        expiresAt: meta.expiresAt,
        isActive: true,
        ownerKey: meta.ownerKey
      };
    } catch (e) {
      return null;
    }
  }
}

window.FIREBASE_RULES_SNIPPET = FIREBASE_RULES_SNIPPET;
window.cloudSync = new CloudSyncManager();
