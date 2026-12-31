/**
 * Firebase Cloud Sync Engine - AttendanceHub
 * Real-time cross-device sync using Firebase Realtime Database (v10 modular SDK via CDN)
 * with offline-first localStorage fallback and BroadcastChannel same-browser sync.
 */

const CLOUD_ROOT = 'attendanceHub/v1';
const CLOUD_CONFIG_STORAGE_KEY = 'attendance_firebase_config';
const CLOUD_DISABLED_KEY = 'attendance_cloud_disabled';
const FIREBASE_SDK_BASE = 'https://www.gstatic.com/firebasejs/10.14.1';

const FIREBASE_RULES_SNIPPET = `{
  "rules": {
    "attendanceHub": {
      "v1": {
        ".read": true,
        ".write": true
      }
    }
  }
}`;

class CloudSyncManager {
  constructor() {
    this.sdk = null;
    this.sdkApp = null;
    this.db = null;
    this.config = null;
    this.status = 'local'; // 'local' | 'connecting' | 'connected' | 'error'
    this.statusMessage = 'Local Mode (browser only)';
    this.lastError = null;
    this.unsubs = [];
    this._connectPromise = null;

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
  }

  sanitizeKey(str) {
    return String(str || '').trim().replace(/[.#$\[\]\/]/g, '_');
  }

  sanitizeStudentKey(studentId) {
    return this.sanitizeKey(String(studentId || '').trim().toUpperCase());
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
      appId: raw.appId || raw.i || ''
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
    // Ultra-compact payload for QR codes: only databaseURL (and projectId if short)
    const compact = { u: normalized.databaseURL };
    if (normalized.projectId && normalized.projectId.length <= 24) {
      compact.p = normalized.projectId;
    }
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
    // URL-embedded Firebase config (e.g. from scanned teacher QR / sync link) takes precedence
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

  async ensureConnected() {
    if (this.isConnected()) return true;
    const cfg = this.getConfig();
    if (!cfg) return false;
    if (this._connectPromise) {
      return this._connectPromise.catch(() => false);
    }
    return this.connect(cfg).catch(() => false);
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
      error: this.lastError,
      projectId: this.config ? this.config.projectId : null,
      databaseURL: this.config ? this.config.databaseURL : null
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
    if (this.sdk && this.db) {
      for (const unsub of this.unsubs) {
        try {
          unsub();
        } catch (e) {}
      }
    }
    this.unsubs = [];
  }

  async connect(rawConfig) {
    const cfg = this.normalizeConfig(rawConfig);
    if (!cfg) {
      const err = new Error('Invalid Firebase config: databaseURL is required.');
      this.lastError = err.message;
      this.setStatus('error', err.message);
      throw err;
    }

    // Reuse existing connection if same databaseURL
    if (this.isConnected() && this.config && this.config.databaseURL === cfg.databaseURL) {
      return true;
    }

    if (this._connectPromise) return this._connectPromise;

    this._connectPromise = (async () => {
      this.cleanupSubscriptions();
      this.lastError = null;
      this.setStatus('connecting', 'Connecting to Firebase Cloud Sync...');

      try {
        const appMod = await import(`${FIREBASE_SDK_BASE}/firebase-app.js`);
        const dbMod = await import(`${FIREBASE_SDK_BASE}/firebase-database.js`);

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
        const app = appMod.initializeApp(appCfg, appName);
        const database = dbMod.getDatabase(app);

        // Verify read & write connectivity using configured rules
        await dbMod.get(dbMod.ref(database, `${CLOUD_ROOT}/courses`));
        await dbMod.set(dbMod.ref(database, `${CLOUD_ROOT}/meta/ping`), {
          ts: Date.now(),
          projectId: cfg.projectId || ''
        });

        this.sdkApp = app;
        this.db = database;
        this.config = cfg;
        this.sdk = {
          appMod,
          dbMod,
          ref: dbMod.ref,
          onValue: dbMod.onValue,
          get: dbMod.get,
          set: dbMod.set,
          update: dbMod.update,
          remove: dbMod.remove
        };

        this.subscribeCourses();
        this.subscribeSessions();

        this.setStatus('connected', `Live Cloud Sync (${cfg.projectId || 'Firebase'})`);

        if (window.authManager && window.authManager.isTeacher()) {
          this.refreshTeacherSubscriptions();
          // Ensure any currently active local session is published to cloud
          if (window.attendanceStore) {
            const activeLocal = window.attendanceStore.getSessions().find(
              s => s.isActive && new Date(s.expiresAt).getTime() > Date.now()
            );
            if (activeLocal) {
              this.publishSession(activeLocal).catch(() => {});
            }
          }
        }

        return true;
      } catch (err) {
        this.lastError = (err && err.message) ? err.message : 'Firebase connection failed';
        this.sdk = null;
        this.db = null;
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
    this.sdk = null;
    this.config = null;
    this.lastError = null;
    this.setStatus('local', 'Local Mode (browser only)');
    return false;
  }

  // --- Real-Time Subscriptions ---
  subscribeCourses() {
    if (!this.sdk || !this.db) return;
    const coursesRef = this.sdk.ref(this.db, `${CLOUD_ROOT}/courses`);
    const unsub = this.sdk.onValue(coursesRef, (snapshot) => {
      const val = snapshot.val() || {};
      const list = Object.values(val);
      if (list.length === 0) {
        if (window.authManager && window.authManager.isTeacher() && window.attendanceStore && window.attendanceStore.getCourses().length > 0) {
          this.pushLocalDataToCloud().catch(() => {});
        }
        return;
      }
      if (window.attendanceStore) {
        window.attendanceStore.mergeCloudCourses(list, { prune: true });
      }
    }, (err) => {
      console.warn('Firebase courses listener error:', err);
    });
    this.unsubs.push(unsub);
  }

  subscribeSessions() {
    if (!this.sdk || !this.db) return;
    const sessionsRef = this.sdk.ref(this.db, `${CLOUD_ROOT}/sessions`);
    const unsub = this.sdk.onValue(sessionsRef, (snapshot) => {
      const val = snapshot.val() || {};
      const list = Object.values(val);
      if (window.attendanceStore) {
        window.attendanceStore.mergeCloudSessions(list);
      }
    }, (err) => {
      console.warn('Firebase sessions listener error:', err);
    });
    this.unsubs.push(unsub);
  }

  refreshTeacherSubscriptions() {
    // Root /sessions listener already streams all sessions & nested records in real time.
    // Keep hook for auth/role switches.
    if (this.isConnected()) {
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
    if (!this.isConnected() || !course) return false;
    const key = this.sanitizeKey(course.id);
    await this.sdk.set(
      this.sdk.ref(this.db, `${CLOUD_ROOT}/courses/${key}`),
      { ...course, updatedAt: Date.now() }
    );
    return true;
  }

  async deleteCourse(courseId, sessionIds = []) {
    if (!this.isConnected() || !courseId) return false;
    const courseKey = this.sanitizeKey(courseId);
    await this.sdk.remove(this.sdk.ref(this.db, `${CLOUD_ROOT}/courses/${courseKey}`));
    for (const sid of sessionIds) {
      if (!sid) continue;
      await this.sdk.remove(this.sdk.ref(this.db, `${CLOUD_ROOT}/sessions/${this.sanitizeKey(sid)}`));
    }
    // If all courses were deleted on teacher device, clear stale sessions root too
    if (window.attendanceStore && window.attendanceStore.getCourses().length === 0) {
      await this.sdk.remove(this.sdk.ref(this.db, `${CLOUD_ROOT}/sessions`));
    }
    return true;
  }

  async publishSession(session) {
    if (!this.isConnected() || !session) return false;
    const key = this.sanitizeKey(session.id);
    const meta = {
      id: session.id,
      courseId: session.courseId,
      code: session.code,
      date: session.date,
      startTime: session.startTime,
      durationMinutes: session.durationMinutes,
      expiresAt: session.expiresAt,
      isActive: session.isActive,
      updatedAt: Date.now()
    };
    // Use update so existing records subtree is not wiped
    await this.sdk.update(this.sdk.ref(this.db, `${CLOUD_ROOT}/sessions/${key}`), meta);
    return true;
  }

  async closeSession(sessionId) {
    if (!this.isConnected() || !sessionId) return false;
    const key = this.sanitizeKey(sessionId);
    await this.sdk.update(
      this.sdk.ref(this.db, `${CLOUD_ROOT}/sessions/${key}`),
      { isActive: false, updatedAt: Date.now() }
    );
    return true;
  }

  async syncRecordUpsert(record) {
    if (!this.isConnected() || !record) return false;
    const sessionKey = this.sanitizeKey(record.sessionId);
    const studentKey = this.sanitizeStudentKey(record.studentId);
    await this.sdk.set(
      this.sdk.ref(this.db, `${CLOUD_ROOT}/sessions/${sessionKey}/records/${studentKey}`),
      { ...record, updatedAt: Date.now() }
    );
    return true;
  }

  async pushLocalDataToCloud() {
    if (!this.isConnected() || !window.attendanceStore) return false;
    const courses = window.attendanceStore.getCourses();
    const sessions = window.attendanceStore.getSessions();
    const records = window.attendanceStore.getAttendance();

    for (const c of courses) {
      await this.publishCourse(c);
    }
    for (const s of sessions) {
      await this.publishSession(s);
    }
    for (const r of records) {
      await this.syncRecordUpsert(r);
    }
    return true;
  }

  // --- Student Check-in with Authoritative Cloud Validation ---
  async submitAttendanceRemote({ studentId, studentName, passcode, courseId, latitude, longitude }) {
    if (!this.isConnected()) return null;

    const trimmedId = String(studentId || '').trim().toUpperCase();
    const trimmedName = String(studentName || '').trim();
    const trimmedCode = String(passcode || '').replace(/\D/g, '').trim();
    const now = Date.now();

    // Fetch latest sessions from cloud
    const snap = await this.sdk.get(this.sdk.ref(this.db, `${CLOUD_ROOT}/sessions`));
    const rawSessions = snap.val() || {};
    const sessionList = Object.values(rawSessions);
    if (sessionList.length > 0 && window.attendanceStore) {
      window.attendanceStore.mergeCloudSessions(sessionList);
    }

    const isLiveSession = (s) => s && s.isActive === true && new Date(s.expiresAt).getTime() > now;
    const codeMatches = (s) => String(s.code || '').trim() === trimmedCode;

    const session = sessionList.find((s) => isLiveSession(s) && codeMatches(s) && (!courseId || s.courseId === courseId))
      || sessionList.find((s) => isLiveSession(s) && codeMatches(s));

    if (!session) {
      const expired = sessionList.find((s) => codeMatches(s));
      if (expired) {
        return { success: false, message: 'This attendance session has already ended or expired.' };
      }
      const anyLiveCloud = sessionList.some(isLiveSession);
      if (!anyLiveCloud) {
        return {
          success: false,
          message: 'No active session found in Cloud Sync. Your teacher may not have started a session yet or Cloud Sync publish failed.'
        };
      }
      return { success: false, message: 'Invalid 4-digit Passcode. Please check the projector screen.' };
    }

    const sessionKey = this.sanitizeKey(session.id);
    const studentKey = this.sanitizeStudentKey(trimmedId);
    const recRef = this.sdk.ref(this.db, `${CLOUD_ROOT}/sessions/${sessionKey}/records/${studentKey}`);

    // Remote duplicate check (cross-device authoritative)
    const existing = await this.sdk.get(recRef);
    const already = existing && (typeof existing.exists === 'function' ? existing.exists() : existing.val() !== null);
    if (already) {
      return {
        success: false,
        message: `Attendance has already been recorded for ${trimmedId} in this session.`
      };
    }

    const timeRemainingSec = Math.floor((new Date(session.expiresAt).getTime() - now) / 1000);
    const status = timeRemainingSec < 120 ? 'Late' : 'Present';

    const record = {
      id: 'att-' + now.toString(36) + '-' + Math.random().toString(36).slice(2, 6),
      sessionId: session.id,
      courseId: session.courseId,
      studentId: trimmedId,
      studentName: trimmedName,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      date: session.date,
      status: status,
      updatedAt: now
    };
    if (typeof latitude === 'number' && typeof longitude === 'number') {
      record.latitude = latitude;
      record.longitude = longitude;
    }

    await this.sdk.set(recRef, record);

    if (window.attendanceStore) {
      window.attendanceStore.upsertAttendanceRecord(record);
    }

    const course = window.attendanceStore ? window.attendanceStore.getCourseById(session.courseId) : null;
    return {
      success: true,
      record,
      courseName: course ? course.title : 'Course',
      courseCode: course ? course.code : '',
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

    if (!this.isConnected()) return null;
    try {
      const snap = await this.sdk.get(this.sdk.ref(this.db, `${CLOUD_ROOT}/sessions`));
      const raw = snap.val() || {};
      const list = Object.values(raw);
      if (window.attendanceStore) window.attendanceStore.mergeCloudSessions(list);
      return list.find((s) => {
        const matchCode = String(s.code || '').trim() === trimmed;
        const matchCourse = courseId ? s.courseId === courseId : true;
        return matchCode && matchCourse && s.isActive && new Date(s.expiresAt).getTime() > Date.now();
      }) || null;
    } catch (e) {
      return null;
    }
  }
}

window.FIREBASE_RULES_SNIPPET = FIREBASE_RULES_SNIPPET;
window.cloudSync = new CloudSyncManager();
