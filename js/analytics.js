/**
 * Advanced Analytics Visualizations - AttendanceHub
 * Renders crisp, theme-aware, zero-dependency SVG charts for teacher and student dashboards:
 * - Status distribution donut chart (Present / Late / Excused / Absent)
 * - Session-by-session attendance trend chart
 * - Student attendance comparison bar chart with 75% threshold marker
 * - Student per-course progress breakdown
 */

class AnalyticsController {
  constructor() {
    this.colors = {
      present: '#10b981',
      late: '#f59e0b',
      excused: '#06b6d4',
      absent: '#f43f5e',
      primary: '#6366f1',
      muted: 'rgba(148, 163, 184, 0.25)',
      text: 'currentColor'
    };
  }

  computeCourseInsights(courseId) {
    const store = window.attendanceStore;
    const sessions = store.getSessions().filter(s => s.courseId === courseId);
    const records = store.getAttendance().filter(r => r.courseId === courseId);

    const statusCounts = { Present: 0, Late: 0, Excused: 0, Absent: 0 };
    records.forEach(r => {
      const key = r.status || 'Present';
      if (statusCounts[key] !== undefined) statusCounts[key]++;
      else statusCounts.Present++;
    });

    // Session-by-session breakdown (chronological)
    const sessionStats = sessions.map(sess => {
      const sRecs = records.filter(r => r.sessionId === sess.id);
      const present = sRecs.filter(r => r.status === 'Present').length;
      const late = sRecs.filter(r => r.status === 'Late').length;
      const excused = sRecs.filter(r => r.status === 'Excused').length;
      const absent = sRecs.filter(r => r.status === 'Absent').length;
      const total = sRecs.length;
      const rate = total === 0 ? 0 : Math.min(100, Math.round(((present + late * 0.5 + excused) / total) * 100));
      return {
        sessionId: sess.id,
        label: sess.date ? sess.date.slice(5) : 'Live',
        fullDate: `${sess.date || ''} ${sess.startTime || ''}`.trim(),
        isActive: !!sess.isActive,
        present, late, excused, absent, total, rate
      };
    }).reverse();

    const analytics = store.getCourseAnalytics(courseId);
    const students = analytics.students || [];
    const atRisk = students.filter(s => s.isLowAttendance);
    const avgRate = students.length
      ? Math.round(students.reduce((acc, s) => acc + s.attendanceRate, 0) / students.length)
      : 0;
    const bestStudent = students.length
      ? students.reduce((best, cur) => cur.attendanceRate > best.attendanceRate ? cur : best, students[0])
      : null;

    return {
      statusCounts,
      sessionStats,
      students,
      atRisk,
      avgRate,
      bestStudent,
      totalRecords: records.length,
      totalSessions: sessions.length
    };
  }

  renderDonutChart(counts) {
    const entries = [
      { key: 'Present', label: 'Present', value: counts.Present || 0, color: this.colors.present },
      { key: 'Late', label: 'Late', value: counts.Late || 0, color: this.colors.late },
      { key: 'Excused', label: 'Excused', value: counts.Excused || 0, color: this.colors.excused },
      { key: 'Absent', label: 'Absent', value: counts.Absent || 0, color: this.colors.absent }
    ];
    const total = entries.reduce((sum, e) => sum + e.value, 0);
    const radius = 54;
    const circumference = 2 * Math.PI * radius;
    let offset = 0;

    const segments = entries.map(e => {
      const frac = total > 0 ? e.value / total : 0;
      const dash = frac * circumference;
      const seg = `<circle cx="80" cy="80" r="${radius}" fill="none" stroke="${e.color}" stroke-width="20"
        stroke-dasharray="${dash.toFixed(2)} ${(circumference - dash).toFixed(2)}"
        stroke-dashoffset="${(-offset).toFixed(2)}" transform="rotate(-90 80 80)" stroke-linecap="butt" />`;
      offset += dash;
      return seg;
    }).join('');

    return `
      <div style="display: flex; align-items: center; gap: 1.25rem; flex-wrap: wrap; justify-content: center;">
        <svg viewBox="0 0 160 160" width="160" height="160" role="img" aria-label="Attendance status distribution">
          <circle cx="80" cy="80" r="${radius}" fill="none" stroke="${this.colors.muted}" stroke-width="20" />
          ${total > 0 ? segments : ''}
          <text x="80" y="75" text-anchor="middle" fill="currentColor" font-size="22" font-weight="800">${total}</text>
          <text x="80" y="93" text-anchor="middle" fill="currentColor" font-size="10" opacity="0.65" font-weight="600">RECORDS</text>
        </svg>
        <div style="display: flex; flex-direction: column; gap: 0.5rem; min-width: 130px;">
          ${entries.map(e => `
            <div style="display: flex; align-items: center; justify-content: space-between; gap: 0.75rem; font-size: 0.85rem;">
              <span style="display: flex; align-items: center; gap: 0.45rem; color: var(--text-secondary); font-weight: 600;">
                <span style="width: 10px; height: 10px; border-radius: 3px; background: ${e.color}; display: inline-block;"></span>
                ${e.label}
              </span>
              <span style="font-weight: 800; color: var(--text-primary);">${e.value}</span>
            </div>
          `).join('')}
        </div>
      </div>
    `;
  }

  renderTrendChart(sessionStats) {
    if (!sessionStats || sessionStats.length === 0) {
      return `<div style="text-align: center; padding: 2rem; color: var(--text-muted); font-size: 0.85rem;">No sessions recorded yet. Start a session to see attendance trends.</div>`;
    }

    const width = 440;
    const height = 190;
    const padL = 36;
    const padR = 16;
    const padT = 18;
    const padB = 36;
    const plotW = width - padL - padR;
    const plotH = height - padT - padB;
    const n = sessionStats.length;
    const barGap = n > 1 ? plotW / n : 0;
    const barW = n === 1 ? 48 : Math.max(14, Math.min(42, barGap * 0.55));

    const gridLines = [0, 25, 50, 75, 100].map(val => {
      const y = padT + plotH - (val / 100) * plotH;
      return `
        <line x1="${padL}" y1="${y}" x2="${width - padR}" y2="${y}" stroke="currentColor" stroke-opacity="0.12" stroke-dasharray="3 3" />
        <text x="${padL - 6}" y="${y + 3}" text-anchor="end" fill="currentColor" fill-opacity="0.55" font-size="9.5">${val}%</text>
      `;
    }).join('');

    const thresholdY = padT + plotH - 0.75 * plotH;

    const bars = sessionStats.map((s, i) => {
      const cx = n === 1 ? padL + plotW / 2 : padL + barGap * i + barGap / 2;
      const barH = Math.max(4, (s.rate / 100) * plotH);
      const x = cx - barW / 2;
      const y = padT + plotH - barH;
      const fill = s.rate >= 75 ? 'url(#trendGradGood)' : 'url(#trendGradRisk)';
      const label = String(s.label || `#${i + 1}`).slice(0, 6);
      return `
        <g>
          <title>${s.fullDate || label}: ${s.rate}% (${s.present}P / ${s.late}L / ${s.absent}A)</title>
          <rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${barH.toFixed(1)}" rx="5" fill="${fill}" />
          <text x="${cx.toFixed(1)}" y="${(y - 4).toFixed(1)}" text-anchor="middle" fill="currentColor" font-size="9.5" font-weight="700">${s.rate}%</text>
          <text x="${cx.toFixed(1)}" y="${height - 14}" text-anchor="middle" fill="currentColor" fill-opacity="0.65" font-size="9">${label}</text>
        </g>
      `;
    }).join('');

    return `
      <svg viewBox="0 0 ${width} ${height}" width="100%" style="max-height: 210px; overflow: visible;" role="img" aria-label="Session attendance trend">
        <defs>
          <linearGradient id="trendGradGood" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#34d399" />
            <stop offset="100%" stop-color="#059669" />
          </linearGradient>
          <linearGradient id="trendGradRisk" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#fb7185" />
            <stop offset="100%" stop-color="#e11d48" />
          </linearGradient>
        </defs>
        ${gridLines}
        <line x1="${padL}" y1="${thresholdY}" x2="${width - padR}" y2="${thresholdY}" stroke="#f59e0b" stroke-width="1.5" stroke-dasharray="5 4" />
        ${bars}
      </svg>
    `;
  }

  renderStudentComparisonChart(students) {
    if (!students || students.length === 0) {
      return `<div style="text-align: center; padding: 2rem; color: var(--text-muted); font-size: 0.85rem;">No student records yet.</div>`;
    }
    const sorted = students.slice().sort((a, b) => b.attendanceRate - a.attendanceRate);
    return `
      <div style="display: flex; flex-direction: column; gap: 0.7rem;">
        ${sorted.map(s => {
          const color = s.attendanceRate >= 75 ? 'var(--accent-emerald)' : 'var(--accent-rose)';
          return `
            <div>
              <div style="display: flex; justify-content: space-between; font-size: 0.82rem; margin-bottom: 0.25rem;">
                <span style="font-weight: 600;">${s.studentName} <span style="color: var(--text-muted); font-weight: 500;">(${s.studentId})</span></span>
                <span style="font-weight: 700; color: ${color};">${s.attendanceRate}%</span>
              </div>
              <div style="position: relative; height: 8px; background: rgba(148,163,184,0.2); border-radius: 99px; overflow: hidden;">
                <div style="height: 100%; width: ${s.attendanceRate}%; background: ${color}; border-radius: 99px; transition: width 0.5s ease;"></div>
                <div style="position: absolute; left: 75%; top: 0; bottom: 0; width: 2px; background: rgba(245,158,11,0.85);" title="75% threshold"></div>
              </div>
            </div>
          `;
        }).join('')}
      </div>
    `;
  }

  renderTeacherAnalytics(courseId) {
    const container = document.getElementById('teacher-analytics-charts');
    if (!container) return;
    if (!courseId) {
      container.innerHTML = '';
      return;
    }
    const user = window.authManager ? window.authManager.getCurrentUser() : null;
    const course = window.attendanceStore ? window.attendanceStore.getCourseById(courseId) : null;
    if (user && course && window.attendanceStore.isCourseOwnedBy && !window.attendanceStore.isCourseOwnedBy(course, user)) {
      container.innerHTML = '';
      return;
    }

    const insights = this.computeCourseInsights(courseId);
    container.innerHTML = `
      <div class="glass-panel" style="padding: 1.4rem;">
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 0.85rem;">
          <div>
            <h3 style="font-size: 1.05rem; font-weight: 700;">Status Distribution</h3>
            <p style="font-size: 0.78rem; color: var(--text-muted);">Overall breakdown for this course</p>
          </div>
          <span class="badge" style="background: rgba(99,102,241,0.14); color: var(--accent-primary);">Avg ${insights.avgRate}%</span>
        </div>
        ${this.renderDonutChart(insights.statusCounts)}
      </div>

      <div class="glass-panel" style="padding: 1.4rem;">
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 0.85rem;">
          <div>
            <h3 style="font-size: 1.05rem; font-weight: 700;">Session Trend</h3>
            <p style="font-size: 0.78rem; color: var(--text-muted);">Attendance rate by class session (dashed = 75% target)</p>
          </div>
          <span class="badge badge-present">${insights.totalSessions} Sessions</span>
        </div>
        ${this.renderTrendChart(insights.sessionStats)}
      </div>

      <div class="glass-panel" style="padding: 1.4rem; grid-column: 1 / -1;">
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 0.85rem; flex-wrap: wrap; gap: 0.5rem;">
          <div>
            <h3 style="font-size: 1.05rem; font-weight: 700;">Student Attendance Ranking</h3>
            <p style="font-size: 0.78rem; color: var(--text-muted);">Amber line marks the 75% minimum attendance threshold</p>
          </div>
          <div style="display: flex; gap: 0.5rem; flex-wrap: wrap;">
            <span class="badge badge-warning">${insights.atRisk.length} At Risk (&lt;75%)</span>
            ${insights.bestStudent ? `<span class="badge badge-present">Top: ${insights.bestStudent.studentName} (${insights.bestStudent.attendanceRate}%)</span>` : ''}
          </div>
        </div>
        ${this.renderStudentComparisonChart(insights.students)}
      </div>
    `;
  }

  renderStudentAnalytics(studentId) {
    const container = document.getElementById('student-analytics-section');
    if (!container || !studentId) return;
    const store = window.attendanceStore;
    const user = window.authManager ? window.authManager.getCurrentUser() : null;
    const records = store.getStudentAttendance(studentId);
    const courses = store.getCoursesForStudent ? store.getCoursesForStudent(studentId, user) : store.getCourses();

    const perCourse = courses.map(c => {
      const cRecs = records.filter(r => r.courseId === c.id);
      const total = cRecs.length;
      const present = cRecs.filter(r => r.status === 'Present').length;
      const late = cRecs.filter(r => r.status === 'Late').length;
      const rate = total === 0 ? 0 : Math.round(((present + late * 0.5) / total) * 100);
      return { course: c, total, present, late, rate };
    });

    container.innerHTML = `
      <div class="glass-panel" style="padding: 1.5rem;">
        <h3 style="font-size: 1.1rem; font-weight: 700; margin-bottom: 0.25rem;">Course Attendance Breakdown</h3>
        <p style="font-size: 0.8rem; color: var(--text-muted); margin-bottom: 1.1rem;">Per-course attendance rate compared to 75% requirement</p>
        <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 1rem;">
          ${perCourse.length === 0 ? '<div style="color:var(--text-muted); font-size:0.85rem;">No enrolled courses yet. Check in with a class QR/PIN to enroll.</div>' : ''}
          ${perCourse.map(item => {
            const color = item.rate >= 75 ? 'var(--accent-emerald)' : 'var(--accent-rose)';
            return `
              <div style="padding: 1rem; border-radius: var(--radius-md); border: 1px solid var(--glass-border); background: rgba(255,255,255,0.03);">
                <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 0.35rem;">
                  <span style="font-weight: 800; color: var(--accent-primary); font-size: 0.85rem;">${item.course.code}</span>
                  <span class="badge badge-${item.rate >= 75 ? 'present' : 'absent'}">${item.rate}%</span>
                </div>
                <div style="font-size: 0.88rem; font-weight: 600; margin-bottom: 0.5rem;">${item.course.title}</div>
                <div style="height: 7px; background: rgba(148,163,184,0.2); border-radius: 99px; overflow: hidden; margin-bottom: 0.45rem;">
                  <div style="height: 100%; width: ${item.rate}%; background: ${color}; border-radius: 99px;"></div>
                </div>
                <div style="font-size: 0.75rem; color: var(--text-muted);">${item.present} Present · ${item.late} Late · ${item.total} Total</div>
              </div>
            `;
          }).join('')}
        </div>
      </div>
    `;
  }
}

window.AnalyticsController = AnalyticsController;
window.analyticsController = new AnalyticsController();
