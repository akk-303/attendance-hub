/**
 * Student Dashboard & Check-in Controller - AttendanceHub
 * Handles fast check-in, 4-digit PIN entry, camera QR scanning, confetti trigger, and personal attendance statistics.
 */

class StudentController {
  constructor() {
    this.scanner = null;
    this.initListeners();
  }

  initListeners() {
    window.addEventListener('attendance-store-updated', () => {
      if (window.authManager && window.authManager.isStudent()) {
        this.render();
      }
    });

    // Auto-fill from URL query parameters (e.g. ?code=1234&course=c-cs101)
    const params = new URLSearchParams(window.location.search);
    const codeParam = params.get('code');
    const courseParam = params.get('course');
    if (codeParam) {
      setTimeout(() => {
        const pinInputs = document.querySelectorAll('.pin-digit-box');
        if (pinInputs.length === 4) {
          for (let i = 0; i < 4 && i < codeParam.length; i++) {
            pinInputs[i].value = codeParam[i];
          }
        }
        const guestCodeInput = document.getElementById('guest-pin-input');
        if (guestCodeInput) guestCodeInput.value = codeParam;

        if (courseParam) {
          const courseSelect = document.getElementById('student-course-select');
          if (courseSelect) courseSelect.value = courseParam;
        }
      }, 500);
    }
  }

  init() {
    this.render();
    this.setupPinInputBoxes();
  }

  setupPinInputBoxes() {
    const boxes = document.querySelectorAll('.pin-digit-box');
    boxes.forEach((box, idx) => {
      box.addEventListener('input', (e) => {
        const val = e.target.value;
        if (val.length === 1 && idx < boxes.length - 1) {
          boxes[idx + 1].focus();
        }
      });

      box.addEventListener('keydown', (e) => {
        if (e.key === 'Backspace' && !box.value && idx > 0) {
          boxes[idx - 1].focus();
        }
      });

      box.addEventListener('paste', (e) => {
        e.preventDefault();
        const text = (e.clipboardData || window.clipboardData).getData('text').trim();
        if (/^\d{4}$/.test(text)) {
          boxes.forEach((b, i) => b.value = text[i]);
          boxes[3].focus();
        }
      });
    });
  }

  getEnteredPin() {
    const boxes = document.querySelectorAll('.pin-digit-box');
    let pin = '';
    boxes.forEach(b => pin += b.value.trim());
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
  }

  renderCourseSelect() {
    const select = document.getElementById('student-course-select');
    if (!select) return;

    const courses = window.attendanceStore.getCourses();
    select.innerHTML = '<option value="">-- Any Active Class Session --</option>';
    courses.forEach(c => {
      const opt = document.createElement('option');
      opt.value = c.id;
      opt.textContent = `${c.code}: ${c.title}`;
      select.appendChild(opt);
    });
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

  handleSubmitStudentCheckin() {
    const user = window.authManager.getCurrentUser();
    if (!user) {
      window.app.showToast('Please sign in or use Fast Guest Check-in.', 'error');
      return;
    }

    const pin = this.getEnteredPin();
    if (pin.length !== 4) {
      window.app.showToast('Please enter the 4-digit Passcode displayed by your instructor.', 'error');
      return;
    }

    const courseSelect = document.getElementById('student-course-select');
    const courseId = courseSelect ? courseSelect.value : null;

    const res = window.attendanceStore.submitAttendance({
      studentId: user.studentId || 'STU-' + user.name.replace(/\s+/g, '').toUpperCase(),
      studentName: user.name,
      passcode: pin,
      courseId: courseId
    });

    if (res.success) {
      // Fire celebratory confetti!
      if (window.confetti) window.confetti.fire();
      this.clearPinBoxes();
      window.app.showSuccessModal({
        studentName: user.name,
        studentId: user.studentId,
        courseName: res.courseName,
        courseCode: res.courseCode,
        status: res.status,
        timestamp: res.record.timestamp
      });
      this.render();
    } else {
      window.app.showToast(res.message, 'error');
    }
  }

  // --- Fast Guest Check-in (No Account Required) ---
  handleGuestCheckin(e) {
    if (e) e.preventDefault();
    const idInput = document.getElementById('guest-student-id');
    const nameInput = document.getElementById('guest-student-name');
    const pinInput = document.getElementById('guest-pin-input');

    const studentId = idInput ? idInput.value.trim() : '';
    const studentName = nameInput ? nameInput.value.trim() : '';
    const passcode = pinInput ? pinInput.value.trim() : '';

    if (!studentId || !studentName || passcode.length !== 4) {
      window.app.showToast('Please provide your Student ID, Full Name, and the 4-digit PIN.', 'error');
      return;
    }

    // Cache to localStorage for fast future autofill
    localStorage.setItem('attendance_guest_profile', JSON.stringify({ studentId, studentName }));

    const res = window.attendanceStore.submitAttendance({
      studentId,
      studentName,
      passcode
    });

    if (res.success) {
      if (window.confetti) window.confetti.fire();
      window.app.closeModal('guest-checkin-modal');
      window.app.showSuccessModal({
        studentName,
        studentId,
        courseName: res.courseName,
        courseCode: res.courseCode,
        status: res.status,
        timestamp: res.record.timestamp
      });
      if (pinInput) pinInput.value = '';
    } else {
      window.app.showToast(res.message, 'error');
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
    window.app.showToast('QR Code Scanned successfully!', 'success');

    // Extract PIN code and course if URL, or raw code
    let pin = '';
    let course = '';

    try {
      if (qrText.includes('code=')) {
        const url = new URL(qrText);
        pin = url.searchParams.get('code') || '';
        course = url.searchParams.get('course') || '';
      } else if (/^\d{4}$/.test(qrText.trim())) {
        pin = qrText.trim();
      }
    } catch (e) {
      const match = qrText.match(/code=(\d{4})/);
      if (match) pin = match[1];
    }

    if (pin) {
      if (targetType === 'guest') {
        const pinInput = document.getElementById('guest-pin-input');
        if (pinInput) pinInput.value = pin;
      } else {
        const boxes = document.querySelectorAll('.pin-digit-box');
        if (boxes.length === 4) {
          for (let i = 0; i < 4; i++) boxes[i].value = pin[i] || '';
        }
        if (course) {
          const courseSelect = document.getElementById('student-course-select');
          if (courseSelect) courseSelect.value = course;
        }
        // Auto trigger submit
        this.handleSubmitStudentCheckin();
      }
    }
  }
}

window.studentController = new StudentController();
