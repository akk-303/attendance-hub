/**
 * Teacher Dashboard Controller - AttendanceHub
 * Handles course selection, session creation, Projector Mode (huge PIN/QR), live roster, overrides, and CSV export.
 */

class TeacherController {
  constructor() {
    this.selectedCourseId = null;
    this.timerInterval = null;
    this.projectorSessionId = null;
    this.knownSessionId = null;
    this.knownRecordIds = new Set();
    this.initListeners();
  }

  getCurrentUser() {
    return (window.authManager && typeof window.authManager.getCurrentUser === 'function')
      ? window.authManager.getCurrentUser()
      : null;
  }

  isStaffUser() {
    return !!(window.authManager && (window.authManager.isStaff ? window.authManager.isStaff() : window.authManager.isTeacher()));
  }

  getScopedCourses() {
    const user = this.getCurrentUser();
    if (!user) return [];
    if (window.attendanceStore && typeof window.attendanceStore.getCoursesForUser === 'function') {
      return window.attendanceStore.getCoursesForUser(user);
    }
    return window.attendanceStore.getCourses();
  }

  getScopedSessions() {
    const user = this.getCurrentUser();
    if (!user) return [];
    if (window.attendanceStore && typeof window.attendanceStore.getSessionsForUser === 'function') {
      return window.attendanceStore.getSessionsForUser(user);
    }
    return window.attendanceStore.getSessions();
  }

  getScopedAttendance() {
    const user = this.getCurrentUser();
    if (!user) return [];
    if (window.attendanceStore && typeof window.attendanceStore.getAttendanceForUser === 'function') {
      return window.attendanceStore.getAttendanceForUser(user);
    }
    return window.attendanceStore.getAttendance();
  }

  canManageCourse(courseId) {
    const user = this.getCurrentUser();
    const course = window.attendanceStore.getCourseById(courseId);
    if (!user || !course) return false;
    if (window.attendanceStore.isAdminUser(user)) return true;
    return window.attendanceStore.isCourseOwnedBy(course, user);
  }

  initListeners() {
    // Listen for storage/data updates
    window.addEventListener('attendance-store-updated', () => {
      if (this.isStaffUser()) {
        this.onStoreUpdated();
      }
    });

    // Listen for cloud sync status updates
    window.addEventListener('cloud-sync-status-changed', () => {
      if (this.isStaffUser()) {
        this.renderActiveSessionCard();
        if (this.projectorSessionId) {
          const active = window.attendanceStore.getSessionById(this.projectorSessionId);
          if (active) this.renderProjectorQr(active);
          this.updateProjectorLiveStats(this.projectorSessionId);
        }
      }
    });

    // Close projector on Escape
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        this.closeProjectorOverlay();
      }
    });
  }

  onStoreUpdated() {
    const activeSession = this.selectedCourseId
      ? window.attendanceStore.getActiveSession(this.selectedCourseId)
      : null;

    if (activeSession) {
      const records = window.attendanceStore.getSessionAttendance(activeSession.id);
      const currentIds = new Set(records.map(r => r.id));

      if (this.knownSessionId === activeSession.id) {
        // Notify newly arrived check-ins from other devices
        for (const r of records) {
          if (!this.knownRecordIds.has(r.id)) {
            this.knownRecordIds.add(r.id);
            if (window.notificationManager) {
              window.notificationManager.push(
                'New Check-in',
                `${r.studentName} (${r.studentId}) marked ${r.status} at ${r.timestamp}`,
                'success',
                { toast: true }
              );
            } else if (window.app) {
              window.app.showToast(`New check-in: ${r.studentName} (${r.studentId}) — ${r.status}`, 'success');
            }
          }
        }
      } else {
        this.knownSessionId = activeSession.id;
        this.knownRecordIds = currentIds;
      }
    } else {
      this.knownSessionId = null;
      this.knownRecordIds = new Set();
    }

    this.render();
    if (this.projectorSessionId) {
      this.updateProjectorLiveStats(this.projectorSessionId);
    }
  }

  init() {
    const user = this.getCurrentUser();
    if (user && user.role === 'teacher' && window.attendanceStore.claimUnownedCoursesForTeacher) {
      window.attendanceStore.claimUnownedCoursesForTeacher(user);
    }
    const courses = this.getScopedCourses();
    if (courses.length === 0) {
      this.selectedCourseId = null;
    } else if (!this.selectedCourseId || !courses.some(c => c.id === this.selectedCourseId)) {
      this.selectedCourseId = courses[0].id;
    }
    this.render();
  }

  setSelectedCourse(courseId) {
    this.selectedCourseId = courseId;
    this.render();
  }

  render() {
    this.renderStats();
    this.renderCourseSelector();
    this.renderActiveSessionCard();
    this.renderLiveRoster();
    this.renderAnalyticsTable();
    if (window.analyticsController) {
      window.analyticsController.renderTeacherAnalytics(this.selectedCourseId);
    }
    if (window.mapController) {
      window.mapController.renderTeacherMap(this.selectedCourseId);
    }
    if (window.app && typeof window.app.updateCloudSyncUI === 'function') {
      window.app.updateCloudSyncUI();
    }
  }

  renderStats() {
    const user = this.getCurrentUser();
    const courses = this.getScopedCourses();
    const scopedCourseIds = new Set(courses.map(c => c.id));
    const activeSessions = this.getScopedSessions().filter(s => {
      return s.isActive && new Date(s.expiresAt).getTime() > Date.now() && (!user || window.attendanceStore.isAdminUser(user) || scopedCourseIds.has(s.courseId));
    });

    const todayStr = new Date().toISOString().split('T')[0];
    const todayRecords = this.getScopedAttendance().filter(a => a.date === todayStr);

    // Count students with low attendance across current course
    const analytics = this.selectedCourseId ? window.attendanceStore.getCourseAnalytics(this.selectedCourseId) : null;
    const lowCount = analytics ? analytics.students.filter(s => s.isLowAttendance).length : 0;

    const elCoursesCount = document.getElementById('stat-total-courses');
    const elActiveSessions = document.getElementById('stat-active-sessions');
    const elTodayCheckins = document.getElementById('stat-today-checkins');
    const elLowAttendance = document.getElementById('stat-low-attendance');

    if (elCoursesCount) elCoursesCount.textContent = courses.length;
    if (elActiveSessions) elActiveSessions.textContent = activeSessions.length;
    if (elTodayCheckins) elTodayCheckins.textContent = todayRecords.length;
    if (elLowAttendance) elLowAttendance.textContent = lowCount;
  }

  renderCourseSelector() {
    const selector = document.getElementById('teacher-course-select');
    if (!selector) return;

    const user = this.getCurrentUser();
    const isAdmin = !!(window.attendanceStore.isAdminUser && window.attendanceStore.isAdminUser(user));
    const courses = this.getScopedCourses();
    selector.innerHTML = '';

    if (courses.length === 0) {
      this.selectedCourseId = null;
      selector.disabled = true;
      selector.innerHTML = '<option value="">No courses yet — create one</option>';
    } else {
      selector.disabled = false;
      if (!this.selectedCourseId || !courses.some(c => c.id === this.selectedCourseId)) {
        this.selectedCourseId = courses[0].id;
      }
      courses.forEach(c => {
        const opt = document.createElement('option');
        opt.value = c.id;
        const ownerLabel = isAdmin && c.instructor ? ` (${c.instructor})` : '';
        opt.textContent = `${c.code}: ${c.title}${ownerLabel}`;
        if (c.id === this.selectedCourseId) opt.selected = true;
        selector.appendChild(opt);
      });
    }

    selector.onchange = (e) => {
      if (e.target.value) this.setSelectedCourse(e.target.value);
    };

    const deleteBtn = document.getElementById('delete-course-btn');
    if (deleteBtn) {
      deleteBtn.disabled = !this.selectedCourseId;
    }
  }

  renderActiveSessionCard() {
    const container = document.getElementById('teacher-session-container');
    if (!container) return;

    const activeSession = window.attendanceStore.getActiveSession(this.selectedCourseId);
    const course = window.attendanceStore.getCourseById(this.selectedCourseId);

    if (!course) {
      container.innerHTML = `
        <div class="glass-panel" style="padding: 1.75rem; text-align: center;">
          <div style="max-width: 460px; margin: 0 auto;">
            <h3 style="font-size: 1.25rem; font-weight: 700; margin-bottom: 0.5rem;">No Courses Available</h3>
            <p style="color: var(--text-secondary); font-size: 0.9rem; margin-bottom: 1.25rem;">
              Create a course to start launching attendance sessions.
            </p>
            <button class="btn btn-primary" onclick="window.app.openModal('add-course-modal')">Create New Course</button>
          </div>
        </div>
      `;
      return;
    }

    if (!activeSession) {
      // Show "Start Attendance Session" Launcher
      container.innerHTML = `
        <div class="glass-panel" style="padding: 1.75rem; text-align: center;">
          <div style="max-width: 500px; margin: 0 auto;">
            <div style="width: 56px; height: 56px; border-radius: 50%; background: rgba(99, 102, 241, 0.15); color: var(--accent-primary); display: flex; align-items: center; justify-content: center; font-size: 1.75rem; margin: 0 auto 1rem;">
              <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <rect x="3" y="4" width="18" height="18" rx="2" ry="2"></rect>
                <line x1="16" y1="2" x2="16" y2="6"></line>
                <line x1="8" y1="2" x2="8" y2="6"></line>
                <line x1="3" y1="10" x2="21" y2="10"></line>
              </svg>
            </div>
            <h3 style="font-size: 1.25rem; font-weight: 700; margin-bottom: 0.5rem;">No Active Attendance Session</h3>
            <p style="color: var(--text-secondary); font-size: 0.9rem; margin-bottom: 1.5rem;">
              Ready to take attendance for <strong>${course ? course.code : 'this course'}</strong>? Launching a session generates a time-limited 4-digit PIN and scannable QR code.
            </p>
            <div style="display: flex; gap: 0.75rem; justify-content: center; align-items: center; flex-wrap: wrap;">
              <select id="session-duration-select" class="form-select" style="max-width: 140px; padding: 0.65rem 0.85rem;">
                <option value="5">5 Minutes</option>
                <option value="10" selected>10 Minutes</option>
                <option value="15">15 Minutes</option>
                <option value="30">30 Minutes</option>
              </select>
              <button class="btn btn-emerald btn-lg" onclick="window.teacherController.handleStartSession()">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="5 3 19 12 5 21 5 3"></polygon></svg>
                Launch Session
              </button>
            </div>
          </div>
        </div>
      `;
    } else {
      // Active Session is Running!
      const attendees = window.attendanceStore.getSessionAttendance(activeSession.id);
      container.innerHTML = `
        <div class="glass-panel" style="padding: 1.5rem; border-color: rgba(16, 185, 129, 0.4); box-shadow: 0 0 25px rgba(16, 185, 129, 0.15);">
          <div style="display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 1rem; margin-bottom: 1.25rem;">
            <div style="display: flex; align-items: center; gap: 0.75rem;">
              <span class="timer-pulse"></span>
              <div>
                <span style="font-size: 0.75rem; text-transform: uppercase; font-weight: 700; color: var(--accent-emerald); letter-spacing: 0.05em;">Live Session Active</span>
                <h3 style="font-size: 1.25rem; font-weight: 800;">${course ? course.code : 'Course'}: ${course ? course.title : ''}</h3>
              </div>
            </div>
            <div style="display: flex; align-items: center; gap: 0.75rem;">
              <button class="btn btn-secondary btn-sm" onclick="window.app.openFirebaseConfigModal()" title="Cloud Sync Status">
                <span class="sync-dot ${(window.cloudSync && window.cloudSync.isConnected()) ? 'live' : (window.cloudSync && window.cloudSync.getStatus().status === 'error' ? 'error' : '')}"></span>
                ${(window.cloudSync && window.cloudSync.isConnected()) ? 'Cloud Sync Live' : 'Local Mode'}
              </button>
              <button class="btn btn-primary" onclick="window.teacherController.openProjectorOverlay('${activeSession.id}')">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="3" width="20" height="14" rx="2" ry="2"></rect><line x1="8" y1="21" x2="16" y2="21"></line><line x1="12" y1="17" x2="12" y2="21"></line></svg>
                Open Projector Mode
              </button>
              <button class="btn btn-danger btn-sm" onclick="window.teacherController.handleCloseSession('${activeSession.id}')">
                End Session
              </button>
            </div>
          </div>

          <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 1rem; padding: 1rem; background: rgba(0, 0, 0, 0.03); border-radius: var(--radius-md); border: 1px solid var(--glass-border);">
            <div>
              <div style="font-size: 0.75rem; color: var(--text-muted); font-weight: 600; text-transform: uppercase;">Passcode (PIN)</div>
              <div style="font-size: 2rem; font-weight: 900; letter-spacing: 0.1em; color: var(--accent-primary);">${activeSession.code}</div>
            </div>
            <div>
              <div style="font-size: 0.75rem; color: var(--text-muted); font-weight: 600; text-transform: uppercase;">Time Remaining</div>
              <div id="active-session-timer-display" style="font-size: 1.5rem; font-weight: 800; color: var(--text-primary);">--:--</div>
            </div>
            <div>
              <div style="font-size: 0.75rem; color: var(--text-muted); font-weight: 600; text-transform: uppercase;">Live Attendees</div>
              <div style="font-size: 1.5rem; font-weight: 800; color: var(--accent-emerald);">${attendees.length} Checked In</div>
            </div>
          </div>
        </div>
      `;

      this.startCountdownTimer(activeSession.expiresAt, 'active-session-timer-display');
    }
  }

  startCountdownTimer(expiresAtIso, elementId) {
    if (this.timerInterval) clearInterval(this.timerInterval);

    const updateTimer = () => {
      const now = Date.now();
      const expiresAt = new Date(expiresAtIso).getTime();
      const diffMs = expiresAt - now;

      const el = document.getElementById(elementId);
      const projEl = document.getElementById('projector-timer-countdown');

      if (diffMs <= 0) {
        clearInterval(this.timerInterval);
        if (el) el.textContent = 'Expired';
        if (projEl) projEl.textContent = 'Session Expired';
        window.attendanceStore.broadcastChange();
        return;
      }

      const minutes = Math.floor(diffMs / 60000);
      const seconds = Math.floor((diffMs % 60000) / 1000);
      const timeStr = `${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`;

      if (el) el.textContent = timeStr;
      if (projEl) projEl.textContent = timeStr + ' remaining';
    };

    updateTimer();
    this.timerInterval = setInterval(updateTimer, 1000);
  }

  async handleStartSession() {
    const durSelect = document.getElementById('session-duration-select');
    const duration = durSelect ? parseInt(durSelect.value, 10) : 10;
    if (!this.selectedCourseId || !this.canManageCourse(this.selectedCourseId)) {
      window.app.showToast('You do not have permission to manage this course.', 'error');
      return;
    }
    if (window.cloudSync && typeof window.cloudSync.ensureConnected === 'function') {
      await window.cloudSync.ensureConnected().catch(() => false);
    }
    const session = window.attendanceStore.startSession(this.selectedCourseId, duration);
    if (session) {
      if (window.cloudSync && window.cloudSync.isConnected()) {
        await window.cloudSync.publishSession(session).catch((err) => {
          console.warn('Failed to publish session to Firebase:', err);
          if (window.app) window.app.showToast('Session started locally, but Cloud Sync publish failed. Check Firebase rules/Auth.', 'info');
        });
      }
      window.app.showToast(`Attendance Session started! Code: ${session.code}`, 'success');
      this.render();
      // Automatically open projector overlay for convenience
      this.openProjectorOverlay(session.id);
    }
  }

  handleCloseSession(sessionId) {
    const session = window.attendanceStore.getSessionById(sessionId);
    if (session && !this.canManageCourse(session.courseId)) {
      window.app.showToast('You do not have permission to manage this session.', 'error');
      return;
    }
    window.attendanceStore.closeSession(sessionId);
    if (window.cloudSync && window.cloudSync.isConnected()) {
      window.cloudSync.closeSession(sessionId).catch(() => {});
    }
    if (this.timerInterval) clearInterval(this.timerInterval);
    this.closeProjectorOverlay();
    window.app.showToast('Attendance Session closed.', 'info');
    this.render();
  }

  openProjectorOverlay(sessionId) {
    const session = window.attendanceStore.getSessions().find(s => s.id === sessionId);
    if (!session) return;
    if (!this.canManageCourse(session.courseId)) {
      window.app.showToast('You do not have permission to open this session.', 'error');
      return;
    }
    const course = window.attendanceStore.getCourseById(session.courseId);

    const overlay = document.getElementById('projector-modal');
    if (!overlay) return;

    this.projectorSessionId = sessionId;
    document.getElementById('projector-course-title').textContent = `${course ? course.code : ''}: ${course ? course.title : ''}`;
    document.getElementById('projector-pin-code').textContent = session.code;
    this.renderProjectorQr(session);

    overlay.classList.add('active');
    this.startCountdownTimer(session.expiresAt, 'projector-timer-countdown');
    this.updateProjectorLiveStats(sessionId);
  }

  renderProjectorQr(session) {
    if (!session) return;
    const qrCanvas = document.getElementById('projector-qr-canvas');
    if (!qrCanvas || !window.QRCodeGenerator) return;
    const checkinUrl = window.attendanceStore.buildCheckinUrl
      ? window.attendanceStore.buildCheckinUrl(session)
      : `${window.location.origin}${window.location.pathname}?course=${session.courseId}&code=${session.code}`;
    window.QRCodeGenerator.renderToCanvas(qrCanvas, checkinUrl, {
      width: 260,
      pixelSize: 8,
      fgColor: '#0f172a',
      bgColor: '#ffffff'
    });
  }

  closeProjectorOverlay() {
    this.projectorSessionId = null;
    const overlay = document.getElementById('projector-modal');
    if (overlay) overlay.classList.remove('active');
  }

  updateProjectorLiveStats(sessionId) {
    if (!sessionId) return;
    const records = window.attendanceStore.getSessionAttendance(sessionId);
    const countEl = document.getElementById('projector-live-count');
    const feedEl = document.getElementById('projector-live-feed');
    const syncEl = document.getElementById('projector-sync-badge');

    if (countEl) {
      countEl.textContent = `${records.length} Checked In`;
    }

    if (syncEl) {
      if (window.cloudSync && window.cloudSync.isConnected()) {
        syncEl.innerHTML = '<span class="sync-dot live"></span> Cloud Sync Live';
        syncEl.style.color = '#6ee7b7';
      } else {
        syncEl.innerHTML = '<span class="sync-dot"></span> Local Mode';
        syncEl.style.color = '#cbd5e1';
      }
    }

    if (feedEl) {
      if (records.length === 0) {
        feedEl.innerHTML = '<div style="font-size: 0.85rem; opacity: 0.65; text-align: center; padding: 0.5rem;">Waiting for students to check in...</div>';
      } else {
        feedEl.innerHTML = records.slice(0, 6).map(r => `
          <div style="display: flex; justify-content: space-between; align-items: center; padding: 0.45rem 0.75rem; background: rgba(255,255,255,0.1); border-radius: 10px; font-size: 0.85rem;">
            <span style="font-weight: 700; color: #fff;">${r.studentName} <span style="opacity: 0.65; font-weight: 500;">(${r.studentId})</span></span>
            <span style="display: flex; align-items: center; gap: 0.5rem;">
              <span style="opacity: 0.75; font-size: 0.78rem;">${r.timestamp}</span>
              <span class="badge badge-${r.status.toLowerCase()}">${r.status}</span>
            </span>
          </div>
        `).join('');
      }
    }
  }

  renderLiveRoster() {
    const tbody = document.getElementById('teacher-roster-tbody');
    const counterEl = document.getElementById('roster-attendee-count');
    if (!tbody) return;

    // Get attendance for current course or active session
    const activeSession = window.attendanceStore.getActiveSession(this.selectedCourseId);
    let records = [];
    if (activeSession) {
      records = window.attendanceStore.getSessionAttendance(activeSession.id);
    } else {
      records = window.attendanceStore.getAttendance()
        .filter(a => a.courseId === this.selectedCourseId)
        .slice(0, 15);
    }

    if (counterEl) {
      counterEl.textContent = `${records.length} Student${records.length === 1 ? '' : 's'}`;
    }

    if (records.length === 0) {
      tbody.innerHTML = `
        <tr>
          <td colspan="5" style="text-align: center; padding: 2.5rem; color: var(--text-muted);">
            No attendance records yet for this session. Start a session or invite students to check in!
          </td>
        </tr>
      `;
      return;
    }

    tbody.innerHTML = records.map(r => `
      <tr>
        <td style="font-weight: 700; color: var(--accent-primary);">${r.studentId}</td>
        <td style="font-weight: 600;">${r.studentName}</td>
        <td style="color: var(--text-secondary);">${r.date} ${r.timestamp}</td>
        <td>
          <span class="badge badge-${r.status.toLowerCase()}">${r.status}</span>
        </td>
        <td style="text-align: right;">
          <select class="form-select" style="max-width: 120px; padding: 0.35rem 0.5rem; font-size: 0.8rem;" onchange="window.teacherController.handleOverrideStatus('${r.id}', this.value)">
            <option value="Present" ${r.status === 'Present' ? 'selected' : ''}>Present</option>
            <option value="Late" ${r.status === 'Late' ? 'selected' : ''}>Late</option>
            <option value="Excused" ${r.status === 'Excused' ? 'selected' : ''}>Excused</option>
            <option value="Absent" ${r.status === 'Absent' ? 'selected' : ''}>Absent</option>
          </select>
        </td>
      </tr>
    `).join('');
  }

  handleOverrideStatus(recordId, newStatus) {
    const records = window.attendanceStore.getAttendance();
    const rec = records.find(r => r.id === recordId);
    if (!rec || !this.canManageCourse(rec.courseId)) {
      window.app.showToast('You do not have permission to modify this record.', 'error');
      return;
    }
    const updated = window.attendanceStore.updateAttendanceStatus(recordId, newStatus);
    if (updated && window.cloudSync && window.cloudSync.isConnected()) {
      window.cloudSync.syncRecordUpsert(updated).catch(() => {});
    }
    window.app.showToast(`Updated attendance status to ${newStatus}.`, 'success');
    this.render();
  }

  renderAnalyticsTable() {
    const tbody = document.getElementById('teacher-analytics-tbody');
    if (!tbody) return;
    if (!this.selectedCourseId) {
      tbody.innerHTML = `
        <tr>
          <td colspan="5" style="text-align: center; padding: 2rem; color: var(--text-muted);">
            Create or select a course to view attendance analytics.
          </td>
        </tr>
      `;
      return;
    }
    if (!this.canManageCourse(this.selectedCourseId)) {
      tbody.innerHTML = `
        <tr>
          <td colspan="5" style="text-align: center; padding: 2rem; color: var(--text-muted);">
            You do not have access to this course.
          </td>
        </tr>
      `;
      return;
    }

    const analytics = window.attendanceStore.getCourseAnalytics(this.selectedCourseId);
    if (!analytics || analytics.students.length === 0) {
      tbody.innerHTML = `
        <tr>
          <td colspan="5" style="text-align: center; padding: 2rem; color: var(--text-muted);">
            No historical data available for this course yet.
          </td>
        </tr>
      `;
      return;
    }

    tbody.innerHTML = analytics.students.map(s => `
      <tr>
        <td style="font-weight: 700;">${s.studentId}</td>
        <td style="font-weight: 600;">${s.studentName}</td>
        <td>${s.presentCount} Present / ${s.lateCount} Late</td>
        <td>
          <div style="display: flex; align-items: center; gap: 0.75rem;">
            <div style="flex: 1; height: 8px; background: rgba(0,0,0,0.08); border-radius: 4px; overflow: hidden; max-width: 120px;">
              <div style="height: 100%; width: ${s.attendanceRate}%; background: ${s.attendanceRate >= 75 ? 'var(--accent-emerald)' : 'var(--accent-rose)'};"></div>
            </div>
            <span style="font-weight: 700; font-size: 0.85rem;">${s.attendanceRate}%</span>
          </div>
        </td>
        <td>
          ${s.isLowAttendance 
            ? '<span class="badge badge-warning">Low (&lt;75%)</span>' 
            : '<span class="badge badge-present">Good Standing</span>'}
        </td>
      </tr>
    `).join('');
  }

  handleExportCSV() {
    if (!this.selectedCourseId || !this.canManageCourse(this.selectedCourseId)) {
      window.app.showToast('You do not have permission to export this course.', 'error');
      return;
    }
    const success = window.attendanceStore.exportCSV(this.selectedCourseId);
    if (success) {
      window.app.showToast('Attendance report exported to CSV.', 'success');
    } else {
      window.app.showToast('No attendance records found to export.', 'error');
    }
  }

  async handleExportPDF() {
    if (!this.selectedCourseId || !this.canManageCourse(this.selectedCourseId)) {
      window.app.showToast('You do not have permission to export this course.', 'error');
      return;
    }
    if (!window.pdfReports) return;
    await window.pdfReports.exportCourseReport(this.selectedCourseId);
  }

  async handleSendLowAttendanceAlerts() {
    if (!this.selectedCourseId || !this.canManageCourse(this.selectedCourseId)) {
      window.app.showToast('You do not have permission to send alerts for this course.', 'error');
      return;
    }
    if (!window.notificationManager) return;
    await window.notificationManager.sendLowAttendanceAlerts(this.selectedCourseId);
  }

  handleOpenDeleteCourseModal() {
    const courseId = this.selectedCourseId;
    if (!courseId) {
      window.app.showToast('Select a course to delete.', 'info');
      return;
    }
    if (!this.canManageCourse(courseId)) {
      window.app.showToast('You do not have permission to delete this course.', 'error');
      return;
    }
    const summary = window.attendanceStore.getCourseDeleteSummary(courseId);
    if (!summary) return;

    const nameEl = document.getElementById('delete-course-name');
    const impactEl = document.getElementById('delete-course-impact');
    if (nameEl) nameEl.textContent = `${summary.course.code}: ${summary.course.title}`;
    if (impactEl) {
      impactEl.innerHTML = `
        <div style="display:flex; flex-direction:column; gap:0.4rem; font-size:0.88rem;">
          <div><strong>Sessions to remove:</strong> ${summary.sessionsCount}</div>
          <div><strong>Attendance records to remove:</strong> ${summary.recordsCount}</div>
          ${summary.hasActiveSession ? '<div style="color:var(--accent-rose); font-weight:700;">⚠️ This course has a live session right now. Deleting it will end the session immediately.</div>' : ''}
          <div style="color:var(--text-muted); font-size:0.82rem; margin-top:0.35rem;">This action cannot be undone.</div>
        </div>
      `;
    }
    window.app.openModal('delete-course-modal');
  }

  handleDeleteCourseClick() {
    this.handleOpenDeleteCourseModal();
  }

  async handleConfirmDeleteCourse() {
    const courseId = this.selectedCourseId;
    if (!courseId) {
      window.app.closeModal('delete-course-modal');
      return;
    }
    if (!this.canManageCourse(courseId)) {
      window.app.showToast('You do not have permission to delete this course.', 'error');
      window.app.closeModal('delete-course-modal');
      return;
    }

    const result = window.attendanceStore.deleteCourse(courseId);
    if (!result) {
      window.app.showToast('Course not found.', 'error');
      window.app.closeModal('delete-course-modal');
      return;
    }

    if (window.cloudSync && window.cloudSync.isConnected()) {
      try {
        await window.cloudSync.deleteCourse(courseId, result.deletedSessionIds);
      } catch (err) {
        console.warn('Cloud course delete failed:', err);
      }
    }

    if (this.timerInterval) clearInterval(this.timerInterval);
    if (this.projectorSessionId && result.deletedSessionIds.includes(this.projectorSessionId)) {
      this.closeProjectorOverlay();
    }

    const remaining = this.getScopedCourses();
    this.selectedCourseId = remaining.length > 0 ? remaining[0].id : null;
    window.app.closeModal('delete-course-modal');
    window.app.showToast(
      `Deleted ${result.course.code} (${result.deletedSessionsCount} session(s), ${result.deletedRecordsCount} record(s) removed).`,
      'success'
    );
    this.render();
  }

  handleCreateCourse(e) {
    if (e) e.preventDefault();
    const code = document.getElementById('new-course-code').value;
    const title = document.getElementById('new-course-title').value;
    const schedule = document.getElementById('new-course-schedule').value;
    const room = document.getElementById('new-course-room').value;
    const latRaw = document.getElementById('new-course-lat') ? document.getElementById('new-course-lat').value : '';
    const lngRaw = document.getElementById('new-course-lng') ? document.getElementById('new-course-lng').value : '';
    const radRaw = document.getElementById('new-course-radius') ? document.getElementById('new-course-radius').value : '75';

    if (!code || !title) {
      window.app.showToast('Please fill in Course Code and Title.', 'error');
      return;
    }

    const user = this.getCurrentUser();
    const course = window.attendanceStore.createCourse({
      code,
      title,
      schedule,
      room,
      instructor: user ? user.name : 'Instructor',
      teacherId: user ? user.id : undefined,
      teacherEmail: user ? user.email : undefined,
      ownerKey: user ? (user.ownerKey || user.id) : undefined,
      latitude: latRaw ? parseFloat(latRaw) : 40.7128,
      longitude: lngRaw ? parseFloat(lngRaw) : -74.0060,
      geofenceRadius: radRaw ? (parseInt(radRaw, 10) || 75) : 75
    });
    if (window.cloudSync && window.cloudSync.isConnected()) {
      window.cloudSync.publishCourse(course).catch(() => {});
    }
    this.selectedCourseId = course.id;
    window.app.closeModal('add-course-modal');
    window.app.showToast(`Course ${course.code} created successfully!`, 'success');
    this.render();
  }
}

window.teacherController = new TeacherController();
