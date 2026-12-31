/**
 * PDF Report Generator - AttendanceHub
 * Generates polished PDF attendance reports for courses and individual students
 * using jsPDF + jspdf-autotable via CDN with a graceful printable-HTML fallback.
 */

const JSPDF_CDN = 'https://cdn.jsdelivr.net/npm/jspdf@2.5.1/dist/jspdf.umd.min.js';
const AUTOTABLE_CDN = 'https://cdn.jsdelivr.net/npm/jspdf-autotable@3.8.2/dist/jspdf.plugin.autotable.min.js';

class PDFReportManager {
  constructor() {
    this.libsPromise = null;
  }

  loadScript(src, timeoutMs = 8000) {
    return new Promise((resolve, reject) => {
      const existing = document.querySelector(`script[src="${src}"]`);
      if (existing) {
        if (existing.dataset.loaded === 'true') return resolve(true);
        existing.addEventListener('load', () => resolve(true), { once: true });
        existing.addEventListener('error', () => reject(new Error('Failed to load ' + src)), { once: true });
        return;
      }
      const script = document.createElement('script');
      script.src = src;
      script.async = true;
      const timer = setTimeout(() => reject(new Error('Timeout loading ' + src)), timeoutMs);
      script.onload = () => {
        clearTimeout(timer);
        script.dataset.loaded = 'true';
        resolve(true);
      };
      script.onerror = () => {
        clearTimeout(timer);
        reject(new Error('Network error loading ' + src));
      };
      document.head.appendChild(script);
    });
  }

  async ensureLibs() {
    if (window.jspdf && window.jspdf.jsPDF) {
      if (!window.jspdf.jsPDF.API.autoTable) {
        try { await this.loadScript(AUTOTABLE_CDN); } catch (e) {}
      }
      return { jsPDF: window.jspdf.jsPDF, hasAutoTable: !!window.jspdf.jsPDF.API.autoTable };
    }
    if (!this.libsPromise) {
      this.libsPromise = (async () => {
        await this.loadScript(JSPDF_CDN);
        if (!window.jspdf || !window.jspdf.jsPDF) {
          throw new Error('jsPDF failed to initialize');
        }
        try {
          await this.loadScript(AUTOTABLE_CDN);
        } catch (e) {
          // autoTable optional; fallback to manual table drawing
        }
        return {
          jsPDF: window.jspdf.jsPDF,
          hasAutoTable: !!(window.jspdf.jsPDF.API && window.jspdf.jsPDF.API.autoTable)
        };
      })().catch((err) => {
        this.libsPromise = null;
        throw err;
      });
    }
    return this.libsPromise;
  }

  _safeName(name) {
    return String(name || 'Report').replace(/[^a-z0-9_\-]/gi, '_');
  }

  _computeCourseReportData(courseId) {
    const store = window.attendanceStore;
    const course = store.getCourseById(courseId);
    const sessions = store.getSessions().filter(s => s.courseId === courseId);
    const records = store.getAttendance().filter(r => r.courseId === courseId);
    const analytics = store.getCourseAnalytics(courseId);

    const totalRecords = records.length;
    const present = records.filter(r => r.status === 'Present').length;
    const late = records.filter(r => r.status === 'Late').length;
    const excused = records.filter(r => r.status === 'Excused').length;
    const absent = records.filter(r => r.status === 'Absent').length;
    const atRisk = analytics.students.filter(s => s.isLowAttendance);
    const avgRate = analytics.students.length
      ? Math.round(analytics.students.reduce((sum, s) => sum + s.attendanceRate, 0) / analytics.students.length)
      : 0;

    return {
      course: course || { code: 'ALL', title: 'All Courses', instructor: 'Institution', room: '', schedule: '' },
      sessions,
      records,
      analytics,
      totals: { totalRecords, present, late, excused, absent, atRiskCount: atRisk.length, avgRate }
    };
  }

  _printFallback(title, subtitle, summaryLines, columns, rows) {
    const win = window.open('', '_blank', 'width=960,height=760');
    if (!win) {
      if (window.app) window.app.showToast('Popup blocked. Allow popups to print PDF report.', 'error');
      return false;
    }
    const safe = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const html = `<!doctype html><html><head><meta charset="utf-8"><title>${safe(title)}</title>
      <style>
        body { font-family: Inter, -apple-system, Segoe UI, sans-serif; margin: 32px; color: #0f172a; }
        h1 { font-size: 22px; margin-bottom: 4px; color: #4f46e5; }
        .sub { color: #64748b; margin-bottom: 18px; font-size: 13px; }
        .summary { display: flex; flex-wrap: wrap; gap: 12px; margin-bottom: 20px; }
        .card { border: 1px solid #e2e8f0; border-radius: 10px; padding: 10px 14px; min-width: 120px; }
        .card b { display: block; font-size: 18px; }
        table { width: 100%; border-collapse: collapse; margin-top: 12px; font-size: 12px; }
        th, td { border: 1px solid #cbd5e1; padding: 6px 8px; text-align: left; }
        th { background: #0f172a; color: #fff; }
        tr:nth-child(even) td { background: #f8fafc; }
        @media print { button { display: none; } }
      </style></head><body>
      <h1>${safe(title)}</h1>
      <div class="sub">${safe(subtitle)}</div>
      <div class="summary">${summaryLines.map(l => `<div class="card"><span>${safe(l.label)}</span><b>${safe(l.value)}</b></div>`).join('')}</div>
      <table><thead><tr>${columns.map(c => `<th>${safe(c)}</th>`).join('')}</tr></thead>
      <tbody>${rows.map(r => `<tr>${r.map(c => `<td>${safe(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>
      <p style="margin-top:20px;"><button onclick="window.print()" style="padding:10px 18px;background:#4f46e5;color:#fff;border:none;border-radius:8px;cursor:pointer;font-weight:600;">Print / Save as PDF</button></p>
      <script>setTimeout(() => window.print(), 300);</script>
      </body></html>`;
    win.document.open();
    win.document.write(html);
    win.document.close();
    return true;
  }

  async exportCourseReport(courseId) {
    if (!window.attendanceStore) return false;
    const user = window.authManager ? window.authManager.getCurrentUser() : null;
    const targetCourse = window.attendanceStore.getCourseById(courseId);
    if (user && targetCourse && window.attendanceStore.isCourseOwnedBy && !window.attendanceStore.isCourseOwnedBy(targetCourse, user)) {
      if (window.app) window.app.showToast('You do not have permission to export this course.', 'error');
      return false;
    }
    const data = this._computeCourseReportData(courseId);
    const { course, analytics, records, totals } = data;

    if (records.length === 0 && analytics.students.length === 0) {
      if (window.app) window.app.showToast('No attendance data available to export for this course.', 'info');
      return false;
    }

    const summaryTableRows = analytics.students.map(s => [
      s.studentId,
      s.studentName,
      s.presentCount,
      s.lateCount,
      `${s.attendanceRate}%`,
      s.isLowAttendance ? 'Low (<75%)' : 'Good Standing'
    ]);

    const detailRows = records.map(r => [
      r.date,
      r.timestamp,
      r.studentId,
      r.studentName,
      r.status
    ]);

    try {
      const { jsPDF, hasAutoTable } = await this.ensureLibs();
      const doc = new jsPDF({ orientation: 'p', unit: 'mm', format: 'a4' });
      const pageWidth = doc.internal.pageSize.getWidth();

      // Header band
      doc.setFillColor(79, 70, 229);
      doc.rect(0, 0, pageWidth, 30, 'F');
      doc.setTextColor(255, 255, 255);
      doc.setFontSize(17);
      doc.setFont('helvetica', 'bold');
      doc.text('AttendanceHub - Course Attendance Report', 14, 13);
      doc.setFontSize(10);
      doc.setFont('helvetica', 'normal');
      doc.text(`${course.code}: ${course.title}  |  Instructor: ${course.instructor || 'Instructor'}`, 14, 21);
      doc.text(`Generated: ${new Date().toLocaleString()}`, pageWidth - 14, 21, { align: 'right' });

      // Summary cards
      doc.setTextColor(30, 41, 59);
      doc.setFontSize(10);
      const boxes = [
        { label: 'Sessions', value: String(analytics.totalSessions) },
        { label: 'Avg Attendance', value: `${totals.avgRate}%` },
        { label: 'Present', value: String(totals.present) },
        { label: 'Late', value: String(totals.late) },
        { label: 'Absent', value: String(totals.absent) },
        { label: 'At Risk (<75%)', value: String(totals.atRiskCount) }
      ];
      const boxW = (pageWidth - 28 - (boxes.length - 1) * 3) / boxes.length;
      boxes.forEach((b, i) => {
        const x = 14 + i * (boxW + 3);
        doc.setFillColor(241, 245, 249);
        doc.roundedRect(x, 36, boxW, 15, 2, 2, 'F');
        doc.setFontSize(7.5);
        doc.setTextColor(100, 116, 139);
        doc.text(b.label, x + boxW / 2, 41.5, { align: 'center' });
        doc.setFontSize(11);
        doc.setFont('helvetica', 'bold');
        doc.setTextColor(15, 23, 42);
        doc.text(b.value, x + boxW / 2, 47.5, { align: 'center' });
        doc.setFont('helvetica', 'normal');
      });

      let cursorY = 58;
      if (hasAutoTable) {
        doc.setFontSize(11);
        doc.setTextColor(15, 23, 42);
        doc.setFont('helvetica', 'bold');
        doc.text('Student Attendance Summary', 14, cursorY);
        doc.autoTable({
          startY: cursorY + 3,
          head: [['Student ID', 'Student Name', 'Present', 'Late', 'Rate', 'Standing']],
          body: summaryTableRows,
          theme: 'striped',
          headStyles: { fillColor: [15, 23, 42], textColor: 255, fontSize: 8.5 },
          bodyStyles: { fontSize: 8.5 },
          alternateRowStyles: { fillColor: [248, 250, 252] }
        });
        cursorY = (doc.lastAutoTable ? doc.lastAutoTable.finalY : cursorY + 40) + 10;

        doc.setFontSize(11);
        doc.setFont('helvetica', 'bold');
        doc.text('Detailed Attendance Records', 14, cursorY);
        doc.autoTable({
          startY: cursorY + 3,
          head: [['Date', 'Time', 'Student ID', 'Student Name', 'Status']],
          body: detailRows.slice(0, 120),
          theme: 'grid',
          headStyles: { fillColor: [79, 70, 229], textColor: 255, fontSize: 8.5 },
          bodyStyles: { fontSize: 8 },
          alternateRowStyles: { fillColor: [248, 250, 252] }
        });
      } else {
        // Manual minimal layout fallback without autoTable
        doc.setFontSize(10);
        let y = 62;
        summaryTableRows.forEach((row) => {
          if (y > 270) { doc.addPage(); y = 20; }
          doc.text(row.join('  |  '), 14, y);
          y += 6;
        });
      }

      const filename = `${this._safeName(course.code)}_Attendance_Report_${new Date().toISOString().split('T')[0]}.pdf`;
      doc.save(filename);
      if (window.app) window.app.showToast('PDF report downloaded successfully!', 'success');
      return true;
    } catch (err) {
      console.warn('jsPDF unavailable, using print fallback:', err);
      const ok = this._printFallback(
        `Attendance Report: ${course.code} - ${course.title}`,
        `Instructor: ${course.instructor || 'Instructor'} | Generated ${new Date().toLocaleString()}`,
        [
          { label: 'Sessions', value: analytics.totalSessions },
          { label: 'Average Rate', value: `${totals.avgRate}%` },
          { label: 'At Risk (<75%)', value: totals.atRiskCount }
        ],
        ['Student ID', 'Student Name', 'Present', 'Late', 'Rate', 'Standing'],
        summaryTableRows
      );
      if (ok && window.app) window.app.showToast('Printable PDF report opened in new tab.', 'success');
      return ok;
    }
  }

  async exportStudentReport(studentId) {
    if (!window.attendanceStore || !studentId) return false;
    const store = window.attendanceStore;
    const user = window.authManager ? window.authManager.getCurrentUser() : null;
    const records = store.getStudentAttendance(studentId);
    const stats = store.getStudentStats(studentId);
    const displayName = (user && user.studentId && user.studentId.toUpperCase() === studentId.toUpperCase())
      ? user.name
      : (records[0] ? records[0].studentName : studentId);

    const rows = records.map(r => {
      const c = store.getCourseById(r.courseId);
      return [r.date, r.timestamp, c ? c.code : r.courseId, c ? c.title : '', r.status];
    });

    try {
      const { jsPDF, hasAutoTable } = await this.ensureLibs();
      const doc = new jsPDF({ orientation: 'p', unit: 'mm', format: 'a4' });
      const pageWidth = doc.internal.pageSize.getWidth();

      doc.setFillColor(16, 185, 129);
      doc.rect(0, 0, pageWidth, 30, 'F');
      doc.setTextColor(255, 255, 255);
      doc.setFontSize(17);
      doc.setFont('helvetica', 'bold');
      doc.text('AttendanceHub - Student Attendance Report', 14, 13);
      doc.setFontSize(10);
      doc.setFont('helvetica', 'normal');
      doc.text(`Student: ${displayName} (${studentId})`, 14, 21);
      doc.text(`Generated: ${new Date().toLocaleString()}`, pageWidth - 14, 21, { align: 'right' });

      doc.setTextColor(15, 23, 42);
      doc.setFontSize(12);
      doc.setFont('helvetica', 'bold');
      doc.text(`Overall Attendance Rate: ${stats.rate}%  (${stats.rate >= 75 ? 'Good Standing' : 'Below 75% Threshold'})`, 14, 42);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(10);
      doc.text(`Total Records: ${stats.total}   |   Present: ${stats.present}   |   Late: ${stats.late}   |   Absent: ${stats.absent}`, 14, 49);

      if (hasAutoTable) {
        doc.autoTable({
          startY: 56,
          head: [['Date', 'Time', 'Course Code', 'Course Title', 'Status']],
          body: rows.length ? rows : [['-', '-', '-', 'No attendance records yet', '-']],
          theme: 'striped',
          headStyles: { fillColor: [15, 23, 42], textColor: 255 },
          alternateRowStyles: { fillColor: [248, 250, 252] }
        });
      } else {
        let y = 60;
        rows.forEach(row => {
          doc.text(row.join(' | '), 14, y);
          y += 6;
        });
      }

      doc.save(`${this._safeName(studentId)}_Attendance_${new Date().toISOString().split('T')[0]}.pdf`);
      if (window.app) window.app.showToast('Personal attendance PDF downloaded!', 'success');
      return true;
    } catch (err) {
      console.warn('jsPDF unavailable, fallback print:', err);
      const ok = this._printFallback(
        `Student Attendance Report: ${displayName} (${studentId})`,
        `Overall Rate: ${stats.rate}% | Generated ${new Date().toLocaleString()}`,
        [
          { label: 'Rate', value: `${stats.rate}%` },
          { label: 'Present', value: stats.present },
          { label: 'Late', value: stats.late },
          { label: 'Absent', value: stats.absent }
        ],
        ['Date', 'Time', 'Course Code', 'Course Title', 'Status'],
        rows
      );
      if (ok && window.app) window.app.showToast('Printable report opened.', 'success');
      return ok;
    }
  }
}

window.PDFReportManager = PDFReportManager;
window.pdfReports = new PDFReportManager();
