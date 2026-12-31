/**
 * Student Dashboard & Check-in Controller - AttendanceHub
 * Handles fast check-in, 4-digit PIN entry, camera QR scanning, confetti trigger, and personal attendance statistics.
 */

class StudentController {
  constructor() {
    this.scanner = null;
    this.submittingCheckIn = false;
    this.pendingQr = { code: null, course: null, sid: null, exp: null, sig: null, cc: null, fb: null };
    this.autoOpenedGuest = false;
    this._pinListenersBound = false;
    this.initListeners();
  }

  initListeners() {
    window.addEventListener('attendance-store-updated', () => {
      if (window.authManager && window.authManager.isStudent()) {
        this.render();
      }
      if (this.pendingQr.code) this.applyPendingQrParams();
    });

    window.addEventListener('cloud-sync-status-changed', () => {
      if (this.pendingQr.code) this.applyPendingQrParams();
      if (window.authManager && window.authManager.isStudent()) {
        this.render();
      }
    });

    // Auto-fill from URL query parameters (e.g. ?code=1234&course=c-cs101&sid=...&exp=...&sig=...#fb=...)
    const params = new URLSearchParams(window.location.search);
    const codeParam = params.get('code');
    const courseParam = params.get('course');
    let fbParam = params.get('fb');
    if (!fbParam && window.location.hash) {
      const m = String(window.location.hash).match(/(?:^#|&)fb=([^&]+)/);
      if (m) fbParam = m[1];
    }
    if (fbParam && window.cloudSync && typeof window.cloudSync.connectFromToken === 'function') {
      window.cloudSync.connectFromToken(fbParam).catch(() => {});
    }
    if (codeParam) {
      this.pendingQr = {
        code: codeParam.trim(),
        course: courseParam ? courseParam.trim() : null,
        sid: params.get('sid'),
        exp: params.get('exp'),
        sig: params.get('sig'),
        cc: params.get('cc'),
        fb: fbParam || null
      };
      this.tryAdoptQrSession(this.pendingQr);
      window.addEventListener('load', () => {
        setTimeout(() => this.applyPendingQrParams(), 400);
      });
    }
  }

  tryAdoptQrSession(qr) {
    if (!qr || !qr.code || !window.attendanceStore || typeof window.attendanceStore.adoptSessionFromQr !== 'function') {
      return null;
    }
    return window.attendanceStore.adoptSessionFromQr({
      courseId: qr.course,
      code: qr.code,
      sessionId: qr.sid,
      exp: qr.exp,
      sig: qr.sig,
      courseCode: qr.cc
    });
  }

  applyPendingQrParams() {
    const qr = this.pendingQr;
    if (!qr || !qr.code) return;
    const code = qr.code;
    const course = qr.course;

    if (qr.fb && window.cloudSync && typeof window.cloudSync.connectFromToken === 'function' && !window.cloudSync.isConnected()) {
      window.cloudSync.connectFromToken(qr.fb).catch(() => {});
    }

    const adopted = this.tryAdoptQrSession(qr);

    const pinInputs = document.querySelectorAll('.pin-digit-box');
    if (pinInputs.length === 4) {
      for (let i = 0; i < 4 && i < code.length; i++) {
        pinInputs[i].value = code[i];
      }
    }

    const guestCodeInput = document.getElementById('guest-pin-input');
    if (guestCodeInput) {
      guestCodeInput.value = code;
    }

    let resolvedCourseId = course;
    if (!resolvedCourseId && window.attendanceStore) {
      const sessions = window.attendanceStore.getSessions();
      const now = Date.now();
      const match = sessions.find(s => String(s.code || '').trim() === code && s.isActive && new Date(s.expiresAt).getTime() > now);
      if (match) resolvedCourseId = match.courseId;
    }
    if (!resolvedCourseId && adopted && adopted.session) {
      resolvedCourseId = adopted.session.courseId;
    }

    if (resolvedCourseId) {
      const courseSelect = document.getElementById('student-course-select');
      if (courseSelect) {
        if (Array.from(courseSelect.options).some(o => o.value === resolvedCourseId)) {
          courseSelect.value = resolvedCourseId;
        } else {
          const pendingCourse = window.attendanceStore.getCourseById(resolvedCourseId);
          if (pendingCourse) {
            const opt = document.createElement('option');
            opt.value = pendingCourse.id;
            opt.textContent = `${pendingCourse.code}: ${pendingCourse.title}`;
            courseSelect.appendChild(opt);
            courseSelect.value = resolvedCourseId;
          }
          courseSelect.dataset.qrPending = resolvedCourseId;
        }
      }
    }

    // If opening from a scanned QR URL while logged out, open prefilled Guest Check-in
    if (!window.authManager || !window.authManager.getCurrentUser()) {
      if (!this.autoOpenedGuest && window.app) {
        this.autoOpenedGuest = true;
        this.prefillGuestProfile();
        window.app.openModal('guest-checkin-modal');
        window.app.showToast(`QR code detected (${code}) — enter your details to mark attendance!`, 'info');
      }
    }
  }

  init() {
    this.render();
    this.setupPinInputBoxes();
    if (this.pendingQr.code) {
      setTimeout(() => this.applyPendingQrParams(), 100);
    }
  }

  setupPinInputBoxes() {
    if (this._pinListenersBound) return;
    const boxes = document.querySelectorAll('.pin-digit-box');
    if (!boxes.length) return;
    this._pinListenersBound = true;

    boxes.forEach((box, idx) => {
      box.addEventListener('input', (e) => {
        const raw = String(e.target.value || '').replace(/\D/g, '');
        if (raw.length > 1) {
          const chars = raw.slice(0, boxes.length - idx);
          chars.split('').forEach((ch, offset) => {
            if (boxes[idx + offset]) boxes[idx + offset].value = ch;
          });
          const nextIdx = Math.min(boxes.length - 1, idx + chars.length);
          boxes[nextIdx].focus();
          return;
        }
        e.target.value = raw.slice(0, 1);
        if (raw.length === 1 && idx < boxes.length - 1) {
          boxes[idx + 1].focus();
        }
      });

      box.addEventListener('keydown', (e) => {
        if (e.key === 'Backspace' && !box.value && idx > 0) {
          boxes[idx - 1].focus();
        } else if (e.key === 'Enter') {
          e.preventDefault();
          this.handleSubmitStudentCheckin();
        }
      });

      box.addEventListener('paste', (e) => {
        e.preventDefault();
        const text = (e.clipboardData || window.clipboardData).getData('text') || '';
        const digits = text.replace(/\D/g, '');
        if (digits.length >= 4) {
          const four = digits.slice(0, 4);
          boxes.forEach((b, i) => b.value = four[i]);
          boxes[3].focus();
        }
      });
    });
  }

  getEnteredPin() {
    const boxes = document.querySelectorAll('.pin-digit-box');
    let pin = '';
    boxes.forEach(b => pin += String(b.value || '').replace(/\D/g, ''));
    return pin;
  }

  clearPinBoxes() {
    const boxes = document.querySelectorAll('.pin-digit-box');
    boxes.forEach(b => b.value = '');
    if (boxes[0]) boxes[0].focus();
  }

  render() {
    const user = window.authManager.getCurrentUser();
    if (!user || user.role !== 'student') return;

    this.renderCourseSelect();
    this.renderPersonalStats(user.studentId);
    this.renderAttendanceHistory(user.studentId);

    const courseSelect = document.getElementById('student-course-select');
    const selectedCourseId = courseSelect && courseSelect.value ? courseSelect.value : (window.attendanceStore.getCourses()[0]?.id || null);

    if (window.analyticsController) {
      window.analyticsController.renderStudentAnalytics(user.studentId);
    }
    if (window.mapController) {
      window.mapController.renderStudentMap(selectedCourseId);
    }
  }

  renderCourseSelect() {
    const select = document.getElementById('student-course-select');
    if (!select) return;

    const user = window.authManager ? window.authManager.getCurrentUser() : null;
    const studentId = user ? user.studentId : null;
    const enrolledCourses = (window.attendanceStore.getCoursesForStudent
      ? window.attendanceStore.getCoursesForStudent(studentId, user)
      : window.attendanceStore.getCourses()).slice();
    // Include pending QR course if not yet enrolled
    const pendingCourseId = select.dataset.qrPending || (this.pendingQr && this.pendingQr.course);
    if (pendingCourseId && !enrolledCourses.some(c => c.id === pendingCourseId)) {
      const pc = window.attendanceStore.getCourseById(pendingCourseId);
      if (pc) enrolledCourses.push(pc);
    }
    const previousValue = select.value;
    select.innerHTML = '<option value="">-- Any Active Class Session --</option>';
    enrolledCourses.forEach(c => {
      const opt = document.createElement('option');
      opt.value = c.id;
      opt.textContent = `${c.code}: ${c.title}`;
      select.appendChild(opt);
    });

    const preferred = select.dataset.qrPending || (this.pendingQr && this.pendingQr.course) || previousValue;
    if (preferred && Array.from(select.options).some(o => o.value === preferred)) {
      select.value = preferred;
    }

    select.onchange = () => {
      if (window.mapController) {
        window.mapController.renderStudentMap(select.value);
      }
    };
  }

  renderPersonalStats(studentId) {
    if (!studentId) return;
    const stats = window.attendanceStore.getStudentStats(studentId);

    const rateValEl = document.getElementById('student-rate-val');
    const totalClassesEl = document.getElementById('student-total-attended');
    const lateClassesEl = document.getElementById('student-total-late');
    const ringCircle = document.getElementById('student-progress-circle');

    if (rateValEl) rateValEl.textContent = `${stats.rate}%`;
    if (totalClassesEl) totalClassesEl.textContent = stats.present;
    if (lateClassesEl) lateClassesEl.textContent = stats.late;

    // Animate circular ring: circumference for r=58 is 2 * PI * 58 ≈ 364.4
    if (ringCircle) {
      const circumference = 364.4;
      const offset = circumference - (stats.rate / 100) * circumference;
      ringCircle.style.strokeDasharray = `${circumference}`;
      ringCircle.style.strokeDashoffset = `${offset}`;
      ringCircle.style.stroke = stats.rate >= 75 ? 'var(--accent-emerald)' : 'var(--accent-rose)';
    }
  }

  renderAttendanceHistory(studentId) {
    const tbody = document.getElementById('student-history-tbody');
    if (!tbody || !studentId) return;

    const history = window.attendanceStore.getStudentAttendance(studentId);
    if (history.length === 0) {
      tbody.innerHTML = `
        <tr>
          <td colspan="4" style="text-align: center; padding: 2rem; color: var(--text-muted);">
            No attendance records yet. Enter a session passcode above to mark your first class!
          </td>
        </tr>
      `;
      return;
    }

    tbody.innerHTML = history.map(h => {
      const course = window.attendanceStore.getCourseById(h.courseId);
      return `
        <tr>
          <td style="font-weight: 700;">${course ? course.code : h.courseId}</td>
          <td>${course ? course.title : ''}</td>
          <td style="color: var(--text-secondary);">${h.date} at ${h.timestamp}</td>
          <td>
            <span class="badge badge-${h.status.toLowerCase()}">${h.status}</span>
          </td>
        </tr>
      `;
    }).join('');
  }

  async handleSubmitStudentCheckin() {
    if (this.submittingCheckIn) return;
    const user = window.authManager.getCurrentUser();
    if (!user) {
      window.app.showToast('Please sign in or use Fast Guest Check-in.', 'error');
      return;
    }

    const pin = this.getEnteredPin().replace(/\D/g, '');
    if (pin.length !== 4) {
      window.app.showToast('Please enter the 4-digit Passcode displayed by your instructor.', 'error');
      return;
    }

    if (this.pendingQr && this.pendingQr.code === pin) {
      this.tryAdoptQrSession(this.pendingQr);
    }

    const courseSelect = document.getElementById('student-course-select');
    const courseId = courseSelect && courseSelect.value ? courseSelect.value : null;
    const studentId = user.studentId || 'STU-' + user.name.replace(/\s+/g, '').toUpperCase();

    this.submittingCheckIn = true;
    try {
      let res = null;
      let usedCloud = false;
      const pos = window.mapController ? window.mapController.lastStudentPosition : null;
      if (window.cloudSync && typeof window.cloudSync.ensureConnected === 'function') {
        await window.cloudSync.ensureConnected().catch(() => false);
      }
      if (window.cloudSync && window.cloudSync.isConnected()) {
        try {
          res = await window.cloudSync.submitAttendanceRemote({
            studentId,
            studentName: user.name,
            passcode: pin,
            courseId,
            latitude: pos ? pos.lat : undefined,
            longitude: pos ? pos.lng : undefined
          });
          if (res && res.success) usedCloud = true;
        } catch (cloudErr) {
          console.warn('Cloud check-in failed, falling back to local:', cloudErr);
          window.app.showToast('Cloud sync unreachable — saving attendance locally.', 'info');
        }
      }
      if (!res) {
        res = window.attendanceStore.submitAttendance({
          studentId,
          studentName: user.name,
          passcode: pin,
          courseId,
          latitude: pos ? pos.lat : undefined,
          longitude: pos ? pos.lng : undefined
        });
      }

      if (res && res.success) {
        // Fire celebratory confetti!
        if (window.confetti) window.confetti.fire();
        this.clearPinBoxes();
        if (window.notificationManager) {
          const stats = window.attendanceStore.getStudentStats(studentId);
          window.notificationManager.push(
            'Attendance Confirmed',
            `${res.courseCode || 'Class'} marked ${res.status} at ${res.record.timestamp} (${stats.rate}% overall).`,
            'success',
            { browser: true }
          );
          if (stats.rate < 75) {
            window.notificationManager.push(
              'Low Attendance Warning',
              `Your overall rate is ${stats.rate}% (below 75% requirement).`,
              'warning',
              { browser: false }
            );
          }
        }
        window.app.showSuccessModal({
          studentName: user.name,
          studentId,
          courseName: res.courseName,
          courseCode: res.courseCode,
          status: res.status,
          timestamp: res.record.timestamp,
          syncedToCloud: usedCloud
        });
        this.render();
        if (window.authManager && window.authManager.isTeacher() && window.teacherController) {
          window.teacherController.render();
        }
      } else {
        window.app.showToast((res && res.message) || 'Check-in failed.', 'error');
      }
    } finally {
      this.submittingCheckIn = false;
    }
  }

  // --- Fast Guest Check-in (No Account Required) ---
  async handleGuestCheckin(e) {
    if (e) e.preventDefault();
    if (this.submittingCheckIn) return;
    const idInput = document.getElementById('guest-student-id');
    const nameInput = document.getElementById('guest-student-name');
    const pinInput = document.getElementById('guest-pin-input');

    const studentId = idInput ? idInput.value.trim() : '';
    const studentName = nameInput ? nameInput.value.trim() : '';
    const passcode = pinInput ? pinInput.value.replace(/\D/g, '').trim() : '';

    if (!studentId || !studentName || passcode.length !== 4) {
      window.app.showToast('Please provide your Student ID, Full Name, and the 4-digit PIN.', 'error');
      return;
    }

    if (this.pendingQr && this.pendingQr.code === passcode) {
      this.tryAdoptQrSession(this.pendingQr);
      if (this.pendingQr.fb && window.cloudSync && typeof window.cloudSync.connectFromToken === 'function') {
        window.cloudSync.connectFromToken(this.pendingQr.fb).catch(() => {});
      }
    }

    // Cache to localStorage for fast future autofill
    localStorage.setItem('attendance_guest_profile', JSON.stringify({ studentId, studentName }));

    this.submittingCheckIn = true;
    try {
      let res = null;
      let usedCloud = false;
      if (window.cloudSync && typeof window.cloudSync.ensureConnected === 'function') {
        await window.cloudSync.ensureConnected().catch(() => false);
      }
      if (window.cloudSync && window.cloudSync.isConnected()) {
        try {
          res = await window.cloudSync.submitAttendanceRemote({
            studentId,
            studentName,
            passcode
          });
          if (res && res.success) usedCloud = true;
        } catch (cloudErr) {
          console.warn('Cloud guest check-in failed, falling back to local:', cloudErr);
          window.app.showToast('Cloud sync unreachable — saving attendance locally.', 'info');
        }
      }
      if (!res) {
        res = window.attendanceStore.submitAttendance({
          studentId,
          studentName,
          passcode
        });
      }

      if (res && res.success) {
        if (window.confetti) window.confetti.fire();
        if (window.notificationManager) {
          window.notificationManager.push(
            'Guest Check-in Confirmed',
            `${studentName} (${studentId}) marked ${res.status} for ${res.courseCode || 'class'}.`,
            'success',
            { browser: true }
          );
        }
        window.app.closeModal('guest-checkin-modal');
        window.app.showSuccessModal({
          studentName,
          studentId,
          courseName: res.courseName,
          courseCode: res.courseCode,
          status: res.status,
          timestamp: res.record.timestamp,
          syncedToCloud: usedCloud
        });
        if (pinInput) pinInput.value = '';
        if (window.authManager && window.authManager.isStudent() && window.studentController) {
          window.studentController.render();
        }
        if (window.authManager && window.authManager.isTeacher() && window.teacherController) {
          window.teacherController.render();
          if (window.teacherController.projectorSessionId) {
            window.teacherController.updateProjectorLiveStats(window.teacherController.projectorSessionId);
          }
        }
      } else {
        window.app.showToast((res && res.message) || 'Check-in failed.', 'error');
      }
    } finally {
      this.submittingCheckIn = false;
    }
  }

  prefillGuestProfile() {
    try {
      const cached = JSON.parse(localStorage.getItem('attendance_guest_profile'));
      if (cached) {
        const idInput = document.getElementById('guest-student-id');
        const nameInput = document.getElementById('guest-student-name');
        if (idInput && !idInput.value) idInput.value = cached.studentId;
        if (nameInput && !nameInput.value) nameInput.value = cached.studentName;
      }
    } catch (e) {}
  }

  // --- Camera QR Scanner ---
  openCameraScanner(targetType = 'student') {
    const modal = document.getElementById('scanner-modal');
    if (!modal) return;
    modal.classList.add('active');
    this.currentScanTarget = targetType;

    if (!this.scanner) {
      this.scanner = new window.QRScannerController('scanner-video-feed', (qrText) => {
        this.handleQrScanResult(qrText, this.currentScanTarget || 'student');
      });
    }

    this.scanner.start().then(started => {
      if (!started) {
        window.app.showToast('Camera access unavailable. Please enter the 4-digit PIN manually.', 'info');
        this.closeCameraScanner();
      }
    });
  }

  closeCameraScanner() {
    if (this.scanner) {
      this.scanner.stop();
    }
    const modal = document.getElementById('scanner-modal');
    if (modal) modal.classList.remove('active');
  }

  handleQrScanResult(qrText, targetType) {
    this.closeCameraScanner();
    window.app.showToast('QR Code scanned successfully!', 'success');

    // Extract PIN code, course, signed session token, and optional Firebase config token
    let pin = '';
    let course = '';
    let sid = null;
    let exp = null;
    let sig = null;
    let cc = null;
    let fb = null;

    try {
      const text = String(qrText || '').trim();
      if (text.includes('code=')) {
        const url = new URL(text, window.location.origin);
        pin = (url.searchParams.get('code') || '').trim();
        course = (url.searchParams.get('course') || '').trim();
        sid = url.searchParams.get('sid');
        exp = url.searchParams.get('exp');
        sig = url.searchParams.get('sig');
        cc = url.searchParams.get('cc');
        fb = url.searchParams.get('fb');
        if (!fb && url.hash) {
          const hm = url.hash.match(/(?:^#|&)fb=([^&]+)/);
          if (hm) fb = hm[1];
        }
      } else if (/^\d{4}$/.test(text)) {
        pin = text;
      }
    } catch (e) {
      const match = String(qrText || '').match(/code=(\d{4})/);
      if (match) pin = match[1];
      const sidMatch = String(qrText || '').match(/[?&]sid=([^&]+)/);
      if (sidMatch) sid = decodeURIComponent(sidMatch[1]);
      const expMatch = String(qrText || '').match(/[?&]exp=(\d+)/);
      if (expMatch) exp = expMatch[1];
      const sigMatch = String(qrText || '').match(/[?&]sig=([a-z0-9]+)/i);
      if (sigMatch) sig = sigMatch[1];
      const fbMatch = String(qrText || '').match(/(?:#|&|\?)fb=([^&]+)/);
      if (fbMatch) fb = fbMatch[1];
    }

    if (pin) {
      const qrPayload = { code: pin, course: course || null, sid, exp, sig, cc, fb };
      this.pendingQr = qrPayload;
      if (fb && window.cloudSync && typeof window.cloudSync.connectFromToken === 'function') {
        window.cloudSync.connectFromToken(fb).catch(() => {});
      }
      const adopted = this.tryAdoptQrSession(qrPayload);

      if (targetType === 'guest') {
        const pinInput = document.getElementById('guest-pin-input');
        if (pinInput) pinInput.value = pin;
      } else {
        // Only auto-submit if the scanned QR carried a valid live session token or exists locally
        const hasValidSession = (adopted && adopted.valid) || (() => {
          const now = Date.now();
          return window.attendanceStore.getSessions().some(s =>
            String(s.code || '').trim() === pin && s.isActive && new Date(s.expiresAt).getTime() > now
          );
        })();

        if (!hasValidSession && adopted && adopted.invalidSignature) {
          window.app.showToast('QR code signature invalid. Ask your teacher for a fresh QR code.', 'error');
          return;
        }

        const boxes = document.querySelectorAll('.pin-digit-box');
        if (boxes.length === 4) {
          for (let i = 0; i < 4; i++) boxes[i].value = pin[i] || '';
        }
        if (course) {
          const courseSelect = document.getElementById('student-course-select');
          if (courseSelect) {
            if (!Array.from(courseSelect.options).some(o => o.value === course)) {
              const cObj = window.attendanceStore.getCourseById(course);
              if (cObj) {
                const opt = document.createElement('option');
                opt.value = cObj.id;
                opt.textContent = `${cObj.code}: ${cObj.title}`;
                courseSelect.appendChild(opt);
              }
            }
            courseSelect.value = course;
            courseSelect.dataset.qrPending = course;
          }
        }
        // Auto trigger submit
        this.handleSubmitStudentCheckin();
      }
    }
  }

  async handleExportStudentPDF() {
    const user = window.authManager.getCurrentUser();
    if (!user || !window.pdfReports) return;
    const studentId = user.studentId || 'STU-' + user.name.replace(/\s+/g, '').toUpperCase();
    await window.pdfReports.exportStudentReport(studentId);
  }
}

window.studentController = new StudentController();
