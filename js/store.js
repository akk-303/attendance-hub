/**
 * Unified Data Store - AttendanceHub
 * Manages courses, sessions, attendance records, and seed data with LocalStorage persistence.
 */

const STORAGE_KEYS = {
  USERS: 'attendance_users',
  COURSES: 'attendance_courses',
  SESSIONS: 'attendance_sessions',
  ATTENDANCE: 'attendance_records',
  CURRENT_USER: 'attendance_current_user',
  THEME: 'attendance_theme'
};

class AttendanceStore {
  constructor() {
    this.initDemoData();
  }

  // Initialize realistic demo dataset if first time
  initDemoData(force = false) {
    if (force || !localStorage.getItem(STORAGE_KEYS.COURSES)) {
      const demoCourses = [
        {
          id: 'c-cs101',
          code: 'CS101',
          title: 'Introduction to Computer Science',
          instructor: 'Dr. Sarah Jenkins',
          schedule: 'Mon / Wed 10:00 AM - 11:30 AM',
          room: 'Hall B-102',
          latitude: 40.7128,
          longitude: -74.0060,
          geofenceRadius: 75
        },
        {
          id: 'c-eng204',
          code: 'ENG204',
          title: 'Software Engineering & Architecture',
          instructor: 'Dr. Sarah Jenkins',
          schedule: 'Tue / Thu 02:00 PM - 03:30 PM',
          room: 'Lab 4',
          latitude: 40.7135,
          longitude: -74.0055,
          geofenceRadius: 75
        },
        {
          id: 'c-mth201',
          code: 'MTH201',
          title: 'Discrete Mathematics & Probability',
          instructor: 'Prof. Marcus Vance',
          schedule: 'Fri 09:00 AM - 12:00 PM',
          room: 'Lecture Hall 1',
          latitude: 40.7122,
          longitude: -74.0068,
          geofenceRadius: 75
        }
      ];

      const demoUsers = [
        {
          id: 'u-teacher-1',
          email: 'teacher@univ.edu',
          password: 'demo123',
          name: 'Dr. Sarah Jenkins',
          role: 'teacher',
          emailVerified: true
        },
        {
          id: 'u-student-1',
          email: 'alex@student.edu',
          password: 'demo123',
          name: 'Alex Rivera',
          studentId: 'STU-2024-042',
          role: 'student',
          emailVerified: true
        }
      ];

      // Sample roster students
      const rosterStudents = [
        { id: 'STU-2024-042', name: 'Alex Rivera' },
        { id: 'STU-2024-001', name: 'Emma Watson' },
        { id: 'STU-2024-002', name: 'Liam Chen' },
        { id: 'STU-2024-003', name: 'Sophia Rodriguez' },
        { id: 'STU-2024-004', name: 'Noah Patel' },
        { id: 'STU-2024-005', name: 'Olivia Taylor' },
        { id: 'STU-2024-006', name: 'Lucas Bennett' },
        { id: 'STU-2024-007', name: 'Mia Tanaka' }
      ];

      // Create historical sessions
      const demoSessions = [
        {
          id: 's-hist-1',
          courseId: 'c-cs101',
          code: '3912',
          date: '2026-11-16',
          startTime: '10:00 AM',
          durationMinutes: 10,
          expiresAt: new Date(Date.now() - 6 * 24 * 3600 * 1000).toISOString(),
          isActive: false
        },
        {
          id: 's-hist-2',
          courseId: 'c-cs101',
          code: '7721',
          date: '2026-11-18',
          startTime: '10:00 AM',
          durationMinutes: 10,
          expiresAt: new Date(Date.now() - 4 * 24 * 3600 * 1000).toISOString(),
          isActive: false
        },
        {
          id: 's-hist-3',
          courseId: 'c-cs101',
          code: '8402',
          date: '2026-11-20',
          startTime: '10:00 AM',
          durationMinutes: 10,
          expiresAt: new Date(Date.now() - 2 * 24 * 3600 * 1000).toISOString(),
          isActive: false
        }
      ];

      // Create historical attendance records
      const demoAttendance = [];
      demoSessions.forEach((sess, sIdx) => {
        rosterStudents.forEach((stu, stuIdx) => {
          // Give realistic variation: Lucas Bennett has low attendance (<75%)
          let status = 'Present';
          if (stu.id === 'STU-2024-006' && sIdx >= 1) {
            status = 'Absent';
          } else if (stuIdx === 4 && sIdx === 2) {
            status = 'Late';
          }

          demoAttendance.push({
            id: 'att-' + sess.id + '-' + stu.id,
            sessionId: sess.id,
            courseId: sess.courseId,
            studentId: stu.id,
            studentName: stu.name,
            timestamp: new Date(new Date(sess.date).getTime() + (sIdx * 60 + stuIdx * 2) * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
            date: sess.date,
            status: status
          });
        });
      });

      // Save to localStorage
      localStorage.setItem(STORAGE_KEYS.USERS, JSON.stringify(demoUsers));
      localStorage.setItem(STORAGE_KEYS.COURSES, JSON.stringify(demoCourses));
      localStorage.setItem(STORAGE_KEYS.SESSIONS, JSON.stringify(demoSessions));
      localStorage.setItem(STORAGE_KEYS.ATTENDANCE, JSON.stringify(demoAttendance));
      this.broadcastChange();
    }
  }

  // --- Helpers ---
  _get(key) {
    try {
      return JSON.parse(localStorage.getItem(key)) || [];
    } catch (e) {
      return [];
    }
  }

  _set(key, val) {
    localStorage.setItem(key, JSON.stringify(val));
    this.broadcastChange();
  }

  broadcastChange() {
    window.dispatchEvent(new CustomEvent('attendance-store-updated'));
    if (window.cloudSync && typeof window.cloudSync.broadcastLocalChange === 'function') {
      window.cloudSync.broadcastLocalChange();
    }
  }

  // --- Courses ---
  getCourses() {
    return this._get(STORAGE_KEYS.COURSES);
  }

  getCourseById(courseId) {
    return this.getCourses().find(c => c.id === courseId);
  }

  createCourse(courseData) {
    const courses = this.getCourses();
    const newCourse = {
      id: 'c-' + Date.now().toString(36),
      code: courseData.code.trim().toUpperCase(),
      title: courseData.title.trim(),
      instructor: courseData.instructor || 'Instructor',
      schedule: courseData.schedule || 'TBD',
      room: courseData.room || 'Room 101',
      latitude: typeof courseData.latitude === 'number' && !Number.isNaN(courseData.latitude) ? courseData.latitude : 40.7128,
      longitude: typeof courseData.longitude === 'number' && !Number.isNaN(courseData.longitude) ? courseData.longitude : -74.0060,
      geofenceRadius: typeof courseData.geofenceRadius === 'number' && courseData.geofenceRadius > 0 ? courseData.geofenceRadius : 75
    };
    courses.push(newCourse);
    this._set(STORAGE_KEYS.COURSES, courses);
    return newCourse;
  }

  updateCourse(courseId, updates) {
    const courses = this.getCourses();
    const idx = courses.findIndex(c => c.id === courseId);
    if (idx === -1) return null;
    courses[idx] = { ...courses[idx], ...updates };
    this._set(STORAGE_KEYS.COURSES, courses);
    return courses[idx];
  }

  getCourseDeleteSummary(courseId) {
    const course = this.getCourseById(courseId);
    if (!course) return null;
    const sessions = this.getSessions().filter(s => s.courseId === courseId);
    const records = this.getAttendance().filter(r => r.courseId === courseId);
    const hasActiveSession = sessions.some(s => s.isActive && new Date(s.expiresAt).getTime() > Date.now());
    return {
      course,
      sessionsCount: sessions.length,
      recordsCount: records.length,
      hasActiveSession
    };
  }

  deleteCourse(courseId) {
    if (!courseId) return null;
    const courses = this.getCourses();
    const course = courses.find(c => c.id === courseId);
    if (!course) return null;

    const remainingCourses = courses.filter(c => c.id !== courseId);
    const allSessions = this.getSessions();
    const removedSessions = allSessions.filter(s => s.courseId === courseId);
    const remainingSessions = allSessions.filter(s => s.courseId !== courseId);
    const allRecords = this.getAttendance();
    const removedRecords = allRecords.filter(r => r.courseId === courseId);
    const remainingRecords = allRecords.filter(r => r.courseId !== courseId);

    localStorage.setItem(STORAGE_KEYS.COURSES, JSON.stringify(remainingCourses));
    localStorage.setItem(STORAGE_KEYS.SESSIONS, JSON.stringify(remainingSessions));
    localStorage.setItem(STORAGE_KEYS.ATTENDANCE, JSON.stringify(remainingRecords));
    this.broadcastChange();

    return {
      course,
      deletedSessionIds: removedSessions.map(s => s.id),
      deletedSessionsCount: removedSessions.length,
      deletedRecordsCount: removedRecords.length,
      remainingCoursesCount: remainingCourses.length
    };
  }

  mergeCloudCourses(cloudList, options = {}) {
    if (!Array.isArray(cloudList)) return false;
    const prune = !!options.prune;
    if (cloudList.length === 0 && !prune) return false;
    const courses = this.getCourses();
    const byId = new Map(courses.map(c => [c.id, c]));
    const incomingIds = new Set();
    let changed = false;

    for (const raw of cloudList) {
      if (!raw || !raw.id) continue;
      incomingIds.add(raw.id);
      const { updatedAt, ...clean } = raw;
      const existing = byId.get(clean.id);
      if (!existing) {
        courses.push(clean);
        byId.set(clean.id, clean);
        changed = true;
      } else {
        const merged = { ...existing, ...clean };
        if (JSON.stringify(existing) !== JSON.stringify(merged)) {
          const idx = courses.findIndex(c => c.id === clean.id);
          courses[idx] = merged;
          byId.set(clean.id, merged);
          changed = true;
        }
      }
    }

    // Prune courses deleted from the cloud on other devices (cascades sessions & records)
    if (prune && incomingIds.size > 0) {
      const prunedIds = courses.filter(c => !incomingIds.has(c.id)).map(c => c.id);
      if (prunedIds.length > 0) {
        const remainingCourses = courses.filter(c => incomingIds.has(c.id));
        const remainingSessions = this.getSessions().filter(s => !prunedIds.includes(s.courseId));
        const remainingRecords = this.getAttendance().filter(r => !prunedIds.includes(r.courseId));
        localStorage.setItem(STORAGE_KEYS.COURSES, JSON.stringify(remainingCourses));
        localStorage.setItem(STORAGE_KEYS.SESSIONS, JSON.stringify(remainingSessions));
        localStorage.setItem(STORAGE_KEYS.ATTENDANCE, JSON.stringify(remainingRecords));
        this.broadcastChange();
        return true;
      }
    }

    if (changed) {
      localStorage.setItem(STORAGE_KEYS.COURSES, JSON.stringify(courses));
      this.broadcastChange();
    }
    return changed;
  }

  // --- Sessions ---
  getSessions() {
    return this._get(STORAGE_KEYS.SESSIONS);
  }

  getSessionById(sessionId) {
    return this.getSessions().find(s => s.id === sessionId);
  }

  mergeCloudSessions(cloudList) {
    if (!Array.isArray(cloudList) || cloudList.length === 0) return false;
    const sessions = this.getSessions();
    const records = this.getAttendance();
    let changed = false;

    for (const raw of cloudList) {
      if (!raw || !raw.id) continue;
      const { records: nestedRecords, updatedAt, ...cloudMeta } = raw;

      // Merge session metadata
      const idx = sessions.findIndex(s => s.id === cloudMeta.id);
      if (idx === -1) {
        sessions.unshift(cloudMeta);
        changed = true;
      } else {
        const mergedMeta = { ...sessions[idx], ...cloudMeta };
        if (JSON.stringify(sessions[idx]) !== JSON.stringify(mergedMeta)) {
          sessions[idx] = mergedMeta;
          changed = true;
        }
      }

      // Merge nested attendance records
      if (nestedRecords && typeof nestedRecords === 'object') {
        const recValues = Object.values(nestedRecords);
        for (const r of recValues) {
          if (!r || !r.id) continue;
          const { updatedAt: rUpd, ...cleanRec } = r;
          const rIdx = records.findIndex(x => x.id === cleanRec.id);
          if (rIdx === -1) {
            records.unshift(cleanRec);
            changed = true;
          } else if (JSON.stringify(records[rIdx]) !== JSON.stringify({ ...records[rIdx], ...cleanRec })) {
            records[rIdx] = { ...records[rIdx], ...cleanRec };
            changed = true;
          }
        }
      }
    }

    if (changed) {
      localStorage.setItem(STORAGE_KEYS.SESSIONS, JSON.stringify(sessions));
      localStorage.setItem(STORAGE_KEYS.ATTENDANCE, JSON.stringify(records));
      this.broadcastChange();
    }
    return changed;
  }

  getActiveSession(courseId) {
    const sessions = this.getSessions();
    const now = Date.now();
    return sessions.find(s => {
      const matchCourse = courseId ? s.courseId === courseId : true;
      const notExpired = new Date(s.expiresAt).getTime() > now;
      return matchCourse && s.isActive && notExpired;
    });
  }

  startSession(courseId, durationMinutes = 10) {
    // End any currently active session for this course first
    const sessions = this.getSessions();
    sessions.forEach(s => {
      if (s.courseId === courseId && s.isActive) {
        s.isActive = false;
      }
    });

    // Generate random 4-digit PIN
    const code = Math.floor(1000 + Math.random() * 9000).toString();
    const now = new Date();
    const expiresAt = new Date(now.getTime() + durationMinutes * 60 * 1000).toISOString();

    const newSession = {
      id: 's-' + Date.now().toString(36),
      courseId: courseId,
      code: code,
      date: now.toISOString().split('T')[0],
      startTime: now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      durationMinutes: durationMinutes,
      expiresAt: expiresAt,
      isActive: true
    };

    sessions.unshift(newSession);
    this._set(STORAGE_KEYS.SESSIONS, sessions);
    return newSession;
  }

  // --- QR Session Token (works across devices even in Local Mode) ---
  computeQrSessionSig(courseId, code, sessionId, expMs) {
    const raw = `${courseId}|${code}|${sessionId}|${expMs}|attendancehub-qr-v1`;
    let hash1 = 0x811c9dc5;
    let hash2 = 0x01000193;
    for (let i = 0; i < raw.length; i++) {
      const ch = raw.charCodeAt(i);
      hash1 ^= ch;
      hash1 = Math.imul(hash1, 0x01000193) >>> 0;
      hash2 = Math.imul(hash2 ^ ch, 0x85ebca6b) >>> 0;
    }
    return (hash1.toString(36) + hash2.toString(36)).slice(0, 10);
  }

  buildCheckinUrl(session) {
    if (!session) return '';
    const expMs = new Date(session.expiresAt).getTime();
    const sig = this.computeQrSessionSig(session.courseId, session.code, session.id, expMs);
    const base = (typeof window !== 'undefined' && window.location)
      ? `${window.location.origin}${window.location.pathname}`
      : '';
    let url = `${base}?course=${encodeURIComponent(session.courseId)}&code=${encodeURIComponent(session.code)}&sid=${encodeURIComponent(session.id)}&exp=${expMs}&sig=${sig}`;
    // If Cloud Sync is active on teacher device, embed compact Firebase config so student phones auto-connect
    if (window.cloudSync && typeof window.cloudSync.isConnected === 'function' && window.cloudSync.isConnected()) {
      const cfg = window.cloudSync.getConfig();
      const token = cfg && typeof window.cloudSync.encodeCompactConfigForUrl === 'function'
        ? window.cloudSync.encodeCompactConfigForUrl(cfg)
        : '';
      if (token && (url.length + token.length + 5) <= 270) {
        url += `#fb=${token}`;
      }
    }
    return url;
  }

  adoptSessionFromQr(payload = {}) {
    const courseId = payload.courseId || payload.course || '';
    const code = payload.code;
    const sessionId = payload.sessionId || payload.sid || '';
    const exp = payload.exp;
    const sig = payload.sig;
    const courseCode = payload.courseCode || payload.cc || '';
    const trimmedCode = String(code || '').trim();
    if (!trimmedCode) return null;

    const expMs = Number(exp);
    const now = Date.now();
    if (!expMs || Number.isNaN(expMs) || expMs <= now) {
      return { valid: false, expired: true };
    }

    // If signed payload is present, verify signature
    if (sessionId && sig) {
      const expected = this.computeQrSessionSig(courseId, trimmedCode, sessionId, expMs);
      if (String(sig) !== expected) {
        return { valid: false, invalidSignature: true };
      }
    } else if (sessionId && !sig) {
      return { valid: false, invalidSignature: true };
    }

    // Ensure course exists locally (if custom course from another device, create lightweight placeholder)
    let resolvedCourseId = courseId || 'c-cs101';
    if (courseId && !this.getCourseById(courseId)) {
      const courses = this.getCourses();
      courses.push({
        id: courseId,
        code: (courseCode || 'CLASS').toUpperCase(),
        title: courseCode ? `${courseCode} (Synced from QR)` : 'Active Class',
        instructor: 'Instructor',
        schedule: 'Live Session',
        room: 'Classroom'
      });
      localStorage.setItem(STORAGE_KEYS.COURSES, JSON.stringify(courses));
    }

    const sessions = this.getSessions();
    const resolvedSessionId = sessionId || ('s-qr-' + trimmedCode + '-' + expMs);
    const existingIdx = sessions.findIndex(s => s.id === resolvedSessionId || (String(s.code) === trimmedCode && s.isActive));

    const sessionObj = {
      id: resolvedSessionId,
      courseId: resolvedCourseId,
      code: trimmedCode,
      date: new Date(now).toISOString().split('T')[0],
      startTime: new Date(now).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      durationMinutes: Math.max(1, Math.round((expMs - now) / 60000)),
      expiresAt: new Date(expMs).toISOString(),
      isActive: true,
      fromQr: true
    };

    if (existingIdx === -1) {
      sessions.unshift(sessionObj);
      localStorage.setItem(STORAGE_KEYS.SESSIONS, JSON.stringify(sessions));
    } else {
      sessions[existingIdx] = { ...sessions[existingIdx], ...sessionObj };
      localStorage.setItem(STORAGE_KEYS.SESSIONS, JSON.stringify(sessions));
    }

    this.broadcastChange();
    return { valid: true, session: sessionObj };
  }

  closeSession(sessionId) {
    const sessions = this.getSessions();
    const session = sessions.find(s => s.id === sessionId);
    if (session) {
      session.isActive = false;
      this._set(STORAGE_KEYS.SESSIONS, sessions);
    }
    return session;
  }

  // --- Attendance Records ---
  getAttendance() {
    return this._get(STORAGE_KEYS.ATTENDANCE);
  }

  getSessionAttendance(sessionId) {
    return this.getAttendance().filter(a => a.sessionId === sessionId);
  }

  upsertAttendanceRecord(record) {
    if (!record || !record.id) return false;
    const records = this.getAttendance();
    const idx = records.findIndex(r => r.id === record.id || (r.sessionId === record.sessionId && r.studentId.toUpperCase() === String(record.studentId).toUpperCase()));
    if (idx === -1) {
      records.unshift(record);
    } else {
      const merged = { ...records[idx], ...record };
      if (JSON.stringify(records[idx]) === JSON.stringify(merged)) return false;
      records[idx] = merged;
    }
    this._set(STORAGE_KEYS.ATTENDANCE, records);
    return true;
  }

  getStudentAttendance(studentId) {
    return this.getAttendance().filter(a => a.studentId.trim().toUpperCase() === studentId.trim().toUpperCase());
  }

  submitAttendance({ studentId, studentName, passcode, courseId, latitude, longitude }) {
    const trimmedId = String(studentId || '').trim().toUpperCase();
    const trimmedName = String(studentName || '').trim();
    const trimmedCode = String(passcode || '').replace(/\D/g, '').trim();

    // Find active session matching code
    const sessions = this.getSessions();
    const now = Date.now();

    const isLiveSession = (s) => s && s.isActive && new Date(s.expiresAt).getTime() > now;
    const codeMatches = (s) => String(s.code || '').trim() === trimmedCode;

    // Prefer matching courseId if provided, but fall back to any live session with the code
    let session = sessions.find(s => isLiveSession(s) && codeMatches(s) && (!courseId || s.courseId === courseId))
      || sessions.find(s => isLiveSession(s) && codeMatches(s));

    if (!session) {
      const expiredSession = sessions.find(s => codeMatches(s));
      if (expiredSession) {
        return { success: false, message: 'This attendance session has already ended or expired.' };
      }
      const anyActive = sessions.some(isLiveSession);
      if (!anyActive) {
        return {
          success: false,
          message: 'No active session found on this device. Scan the teacher\'s QR code or connect Firebase Cloud Sync (top bar) to check in across devices.'
        };
      }
      return { success: false, message: 'Invalid 4-digit Passcode. Please check the projector screen.' };
    }

    // Check duplicate roll number in this session
    const allAttendance = this.getAttendance();
    const alreadySubmitted = allAttendance.some(
      a => a.sessionId === session.id && a.studentId.toUpperCase() === trimmedId
    );

    if (alreadySubmitted) {
      return { 
        success: false, 
        message: `Attendance has already been recorded for ${trimmedId} in this session.` 
      };
    }

    // Determine status (check if late, e.g. entered in last 2 mins of a 10 min session)
    const timeRemainingSec = Math.floor((new Date(session.expiresAt).getTime() - now) / 1000);
    const status = timeRemainingSec < 120 ? 'Late' : 'Present';

    const newRecord = {
      id: 'att-' + Date.now().toString(36) + '-' + Math.random().toString(36).substr(2, 4),
      sessionId: session.id,
      courseId: session.courseId,
      studentId: trimmedId,
      studentName: trimmedName,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      date: session.date,
      status: status
    };
    if (typeof latitude === 'number' && typeof longitude === 'number') {
      newRecord.latitude = latitude;
      newRecord.longitude = longitude;
    }

    allAttendance.unshift(newRecord);
    this._set(STORAGE_KEYS.ATTENDANCE, allAttendance);

    const course = this.getCourseById(session.courseId);

    return {
      success: true,
      record: newRecord,
      courseName: course ? course.title : 'Course',
      courseCode: course ? course.code : '',
      status: status
    };
  }

  updateAttendanceStatus(recordId, newStatus) {
    const records = this.getAttendance();
    const rec = records.find(r => r.id === recordId);
    if (rec) {
      rec.status = newStatus;
      this._set(STORAGE_KEYS.ATTENDANCE, records);
      return rec;
    }
    return null;
  }

  // Analytics for a course
  getCourseAnalytics(courseId) {
    const sessions = this.getSessions().filter(s => s.courseId === courseId);
    const records = this.getAttendance().filter(a => a.courseId === courseId);
    const totalSessions = sessions.length;

    // Aggregate by student
    const studentMap = {};
    records.forEach(r => {
      if (!studentMap[r.studentId]) {
        studentMap[r.studentId] = {
          studentId: r.studentId,
          studentName: r.studentName,
          presentCount: 0,
          lateCount: 0,
          absentCount: 0,
          total: 0
        };
      }
      studentMap[r.studentId].total++;
      if (r.status === 'Present') studentMap[r.studentId].presentCount++;
      else if (r.status === 'Late') studentMap[r.studentId].lateCount++;
      else if (r.status === 'Absent') studentMap[r.studentId].absentCount++;
    });

    const students = Object.values(studentMap).map(s => {
      // Rate = (present + late * 0.5) / totalSessions * 100
      const denominator = Math.max(totalSessions, 1);
      const effectiveScore = s.presentCount + (s.lateCount * 0.5);
      const rate = Math.min(100, Math.round((effectiveScore / denominator) * 100));
      return {
        ...s,
        attendanceRate: rate,
        isLowAttendance: rate < 75
      };
    });

    return {
      totalSessions,
      totalRecords: records.length,
      students
    };
  }

  // Student specific overall stats
  getStudentStats(studentId) {
    const records = this.getStudentAttendance(studentId);
    const total = records.length;
    const present = records.filter(r => r.status === 'Present').length;
    const late = records.filter(r => r.status === 'Late').length;
    const absent = records.filter(r => r.status === 'Absent').length;
    const rate = total === 0 ? 0 : Math.round(((present + late * 0.5) / total) * 100);

    return {
      total,
      present,
      late,
      absent,
      rate
    };
  }

  // Export to CSV
  exportCSV(courseId) {
    const course = this.getCourseById(courseId);
    const records = courseId 
      ? this.getAttendance().filter(r => r.courseId === courseId) 
      : this.getAttendance();

    if (records.length === 0) {
      return false;
    }

    const headers = ['Record ID', 'Course Code', 'Student ID', 'Student Name', 'Date', 'Time', 'Status'];
    const rows = records.map(r => {
      const c = this.getCourseById(r.courseId);
      return [
        `"${r.id}"`,
        `"${c ? c.code : r.courseId}"`,
        `"${r.studentId}"`,
        `"${r.studentName}"`,
        `"${r.date}"`,
        `"${r.timestamp}"`,
        `"${r.status}"`
      ];
    });

    const csvContent = 'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows.map(e => e.join(','))].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    const filename = `${course ? course.code : 'All_Courses'}_Attendance_${new Date().toISOString().split('T')[0]}.csv`;
    link.setAttribute('download', filename);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    return true;
  }
}

window.attendanceStore = new AttendanceStore();
