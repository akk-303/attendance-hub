/**
 * AI Help Chatbot - AttendanceHub
 * Context-aware help assistant available in both Teacher and Student modes.
 * Works 100% offline with a built-in knowledge engine + live app data queries,
 * and optionally connects to Google Gemini API when a user supplies an API key.
 */

const GEMINI_KEY_STORAGE = 'attendance_gemini_api_key';
const GEMINI_MODEL = 'gemini-2.0-flash';
const GEMINI_ENDPOINT = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`;

class AIChatbotController {
  constructor() {
    this.open = false;
    this.messages = [];
    this.busy = false;
    this.initialized = false;
  }

  init() {
    if (this.initialized) return;
    this.initialized = true;
    this.renderSuggestions();
    this.addBotMessage(
      "Hi! I'm your AttendanceHub AI Assistant. Ask me how to start a class, scan QR codes, connect Cloud Sync, check attendance %, export PDF reports, or use the classroom map.",
      ['How do I start a session?', 'QR code not scanning?', 'How to connect Cloud Sync?', 'Check my attendance']
    );
  }

  toggle() {
    this.open = !this.open;
    const panel = document.getElementById('ai-chat-panel');
    const fab = document.getElementById('ai-chat-fab');
    if (panel) panel.classList.toggle('active', this.open);
    if (fab) fab.classList.toggle('active', this.open);
    if (this.open) {
      this.init();
      this.focusInput();
    }
  }

  close() {
    this.open = false;
    const panel = document.getElementById('ai-chat-panel');
    const fab = document.getElementById('ai-chat-fab');
    if (panel) panel.classList.remove('active');
    if (fab) fab.classList.remove('active');
  }

  focusInput() {
    const input = document.getElementById('ai-chat-input');
    if (input) setTimeout(() => input.focus(), 60);
  }

  getGeminiKey() {
    try {
      return (localStorage.getItem(GEMINI_KEY_STORAGE) || '').trim();
    } catch (e) {
      return '';
    }
  }

  setGeminiKey(key) {
    const clean = (key || '').trim();
    if (clean) localStorage.setItem(GEMINI_KEY_STORAGE, clean);
    else localStorage.removeItem(GEMINI_KEY_STORAGE);
  }

  openSettings() {
    const modal = document.getElementById('ai-chat-settings-modal');
    const input = document.getElementById('gemini-api-key-input');
    if (input) {
      input.value = this.getGeminiKey();
      input.type = 'password';
    }
    if (modal) modal.classList.add('active');
  }

  saveGeminiKey() {
    const input = document.getElementById('gemini-api-key-input');
    this.setGeminiKey(input ? input.value : '');
    if (window.app) window.app.showToast('AI settings saved.', 'success');
    if (window.app) window.app.closeModal('ai-chat-settings-modal');
  }

  renderSuggestions() {
    const wrap = document.getElementById('ai-chat-chips');
    if (!wrap) return;
    const user = window.authManager ? window.authManager.getCurrentUser() : null;
    const isTeacher = user && user.role === 'teacher';
    const chips = isTeacher
      ? ['Start a session', 'Export PDF report', 'Low attendance alerts', 'Classroom map', 'Connect Firebase']
      : ['How do I scan QR?', 'Check my attendance', 'Check classroom location', 'Download my PDF', 'Guest check-in'];
    wrap.innerHTML = chips.map(text =>
      `<button type="button" class="ai-chip" onclick="window.aiChatbot.sendQuick('${text.replace(/'/g, "\\'")}')">${text}</button>`
    ).join('');
  }

  escapeHtml(str) {
    return String(str || '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  appendMessageToDOM(msg) {
    const list = document.getElementById('ai-chat-messages');
    if (!list) return;
    const div = document.createElement('div');
    div.className = `ai-msg ai-msg-${msg.role}`;

    // Convert simple markdown-style bold and line breaks
    const formatted = this.escapeHtml(msg.text)
      .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
      .replace(/`(.+?)`/g, '<code style="background:rgba(148,163,184,0.2);padding:1px 4px;border-radius:4px;">$1</code>')
      .replace(/\n/g, '<br>');

    let actionsHtml = '';
    if (msg.actions && msg.actions.length) {
      actionsHtml = `<div class="ai-actions">${msg.actions.map(a =>
        `<button type="button" class="ai-action-btn" onclick="${a.onclick}">${this.escapeHtml(a.label)}</button>`
      ).join('')}</div>`;
    }

    div.innerHTML = `<div class="ai-msg-bubble">${formatted}${actionsHtml}</div>`;
    list.appendChild(div);
    list.scrollTop = list.scrollHeight;
  }

  addUserMessage(text) {
    const msg = { role: 'user', text, ts: Date.now() };
    this.messages.push(msg);
    this.appendMessageToDOM(msg);
  }

  addBotMessage(text, suggestions = [], actions = []) {
    const msg = { role: 'bot', text, ts: Date.now(), actions };
    this.messages.push(msg);
    this.appendMessageToDOM(msg);

    const list = document.getElementById('ai-chat-messages');
    if (list && suggestions && suggestions.length) {
      const wrap = document.createElement('div');
      wrap.style.cssText = 'display:flex; flex-wrap:wrap; gap:0.35rem; margin-top:0.3rem;';
      suggestions.forEach(s => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'ai-chip';
        btn.textContent = s;
        btn.onclick = () => this.sendQuick(s);
        wrap.appendChild(btn);
      });
      list.appendChild(wrap);
      list.scrollTop = list.scrollHeight;
    }
  }

  sendQuick(text) {
    const input = document.getElementById('ai-chat-input');
    if (input) input.value = text;
    this.handleSend();
  }

  async handleSend(e) {
    if (e) e.preventDefault();
    if (this.busy) return;
    const input = document.getElementById('ai-chat-input');
    const text = (input ? input.value : '').trim();
    if (!text) return;
    if (input) input.value = '';

    this.addUserMessage(text);
    this.busy = true;

    const list = document.getElementById('ai-chat-messages');
    const typing = document.createElement('div');
    typing.className = 'ai-msg ai-msg-bot';
    typing.innerHTML = '<div class="ai-msg-bubble" style="opacity:0.7;">Thinking...</div>';
    if (list) { list.appendChild(typing); list.scrollTop = list.scrollHeight; }

    try {
      const reply = await this.generateReply(text);
      if (typing && typing.parentNode) typing.remove();
      this.addBotMessage(reply.text, reply.suggestions || [], reply.actions || []);
    } catch (err) {
      if (typing && typing.parentNode) typing.remove();
      this.addBotMessage("Sorry, I couldn't process that right now. Try asking about QR scanning, sessions, attendance %, PDF export, Cloud Sync, or the classroom map.");
    } finally {
      this.busy = false;
      this.focusInput();
    }
  }

  // Build live app context for both local engine and Gemini
  buildLiveContext() {
    const store = window.attendanceStore;
    const user = window.authManager ? window.authManager.getCurrentUser() : null;
    const courses = store.getCourses();
    const sessions = store.getSessions();
    const activeSessions = sessions.filter(s => s.isActive && new Date(s.expiresAt).getTime() > Date.now());
    const cloudConnected = !!(window.cloudSync && window.cloudSync.isConnected());

    let extra = '';
    if (user && user.role === 'teacher' && courses.length > 0) {
      const insights = window.analyticsController ? window.analyticsController.computeCourseInsights(courses[0].id) : null;
      if (insights) {
        extra = `Course ${courses[0].code} average rate: ${insights.avgRate}%; at-risk students (<75%): ${insights.atRisk.length} (${insights.atRisk.map(s => s.studentName + ' ' + s.attendanceRate + '%').join(', ') || 'none'}).`;
      }
    }
    return {
      user,
      coursesCount: courses.length,
      courseCodes: courses.map(c => c.code).join(', '),
      activeSessionCount: activeSessions.length,
      activeSessionCodes: activeSessions.map(s => `${s.code} (${s.courseId})`).join(', '),
      cloudConnected,
      extra
    };
  }

  // Contextual live-data query handling (offline, deterministic)
  checkLiveDataReply(q) {
    const store = window.attendanceStore;
    const user = window.authManager ? window.authManager.getCurrentUser() : null;

    if (/\b(check|show|view|what'?s?|my)\b.*\battendance\b|\battendance\s*%|\bpercentage\b|\brate\b/.test(q)) {
      if (user && user.role === 'student' && user.studentId) {
        const stats = store.getStudentStats(user.studentId);
        return {
          text: `**${user.name} (${user.studentId})**: Overall attendance rate is **${stats.rate}%** across ${stats.total} records (${stats.present} Present, ${stats.late} Late, ${stats.absent} Absent). ${stats.rate >= 75 ? 'You are in good standing (≥75%).' : '⚠️ Below the 75% threshold — attend upcoming classes!'}`,
          suggestions: ['How do I scan QR?', 'Download my PDF', 'Check classroom location']
        };
      }
      if (user && user.role === 'teacher') {
        const courses = store.getCourses();
        const first = courses[0];
        const insights = first && window.analyticsController ? window.analyticsController.computeCourseInsights(first.id) : null;
        if (insights) {
          return {
            text: `For **${first.code}**: Average attendance is **${insights.avgRate}%** across ${insights.totalSessions} sessions. At-risk students (<75%): **${insights.atRisk.length}**${insights.atRisk.length ? ' — ' + insights.atRisk.map(s => `${s.studentName} (${s.attendanceRate}%)`).join(', ') : ''}.`,
            suggestions: ['Export PDF report', 'Low attendance alerts', 'Start a session']
          };
        }
      }
    }

    if (/\bactive\s*session|\bcurrent\s*(code|pin)|live\s*session\b/.test(q)) {
      const active = store.getSessions().find(s => s.isActive && new Date(s.expiresAt).getTime() > Date.now());
      if (active) {
        return {
          text: `There is **1 active session** with PIN **${active.code}**. Students can scan the QR or enter **${active.code}** to check in.`,
          suggestions: ['How do I scan QR?', 'Classroom map']
        };
      }
      return {
        text: 'There are currently **no active sessions**. Teachers can click **Launch Session** in the Instructor Dashboard to generate a 4-digit PIN and QR code.',
        actions: user && user.role === 'teacher'
          ? [{ label: 'Open Teacher Dashboard', onclick: "window.aiChatbot.close()" }]
          : []
      };
    }

    return null;
  }

  buildLocalResponse(rawText) {
    const q = rawText.toLowerCase().trim();
    const user = window.authManager ? window.authManager.getCurrentUser() : null;
    const isTeacher = !!(user && user.role === 'teacher');

    const live = this.checkLiveDataReply(q);
    if (live) return live;

    // Intent matching
    if (/\b(start|launch|create)\b.*\bsession\b/.test(q)) {
      return {
        text: "**How to start a class session:**\n1. Switch to **Teacher Mode** (top navbar or Demo Teacher login).\n2. Select your course from the dropdown.\n3. Pick a duration (5–30 mins) and click **Launch Session**.\n4. Projector Mode opens automatically with a 4-digit PIN and scannable QR code.",
        actions: isTeacher ? [{ label: 'Open Cloud Sync', onclick: "window.aiChatbot.close(); window.app.openFirebaseConfigModal()" }] : []
      };
    }

    if (/\b(delete|remove)\b.*\b(course|class)\b/.test(q)) {
      return {
        text: "**How to delete a course:**\n1. Switch to **Teacher Mode**.\n2. Pick the course from the course dropdown.\n3. Click the red **Delete Course** button next to **New Course**.\n4. Review the impacted sessions and attendance records in the confirmation modal and click **Delete Permanently**.\n\nDeletion cascades to that course's sessions and attendance records and syncs automatically when Firebase Cloud Sync is connected.",
        suggestions: ['Start a session', 'Connect Firebase', 'Classroom map']
      };
    }

    if (/\bqr\b.*(not|fail|scan|broken|camera|permission)|\bcamera\b.*(not|denied|fail|error)|not\s*scann/.test(q)) {
      return {
        text: "**QR Scanning Troubleshooting:**\n1. Make sure you opened the live HTTPS URL (camera requires HTTPS).\n2. Tap **Scan QR**, allow camera permission, and keep the screen inside the scan frame.\n3. If your browser lacks native QR detection, the app automatically loads the `jsQR` fallback.\n4. If the camera is blocked or lighting is poor, type the **4-digit PIN** shown under the QR code.\n5. Teachers can also increase brightness or enlarge Projector Mode.",
        suggestions: ['How do I scan QR?', 'Guest check-in']
      };
    }

    if (/\bscan\b.*\bqr\b|\bhow.*check\s*in\b|\bmark\s*(my|present)\b/.test(q)) {
      return {
        text: "**Student Check-in Steps:**\n1. Sign in as Demo Student (`alex@student.edu` / `demo123`) or open **Guest Check-in**.\n2. Tap **Scan QR** and point your camera at the projector QR code (or type the 4-digit PIN).\n3. Enter your Student ID & Name (remembered automatically for next time) and tap **Submit**.\n4. You'll get an instant confirmation + confetti!",
        suggestions: ['QR code not scanning?', 'Guest check-in', 'Check my attendance']
      };
    }

    if (/\bfirebase\b|\bcloud\s*sync\b|\b(real[- ]?time|live)\s*(roster|sync|update)\b/.test(q)) {
      return {
        text: "**Firebase Cloud Sync Setup:**\n1. Create a free project at console.firebase.google.com.\n2. Enable **Realtime Database** and paste the `attendanceHub/v1` rules (available in the Cloud Sync modal).\n3. Register a Web app and copy `firebaseConfig`.\n4. Click **Cloud Sync** in the top navbar, paste your config, and click **Connect & Save**.\n5. When the indicator turns green (**Cloud Sync Live**), teacher rosters and Projector Mode update in real time across all student phones.",
        actions: [{ label: 'Open Cloud Sync Settings', onclick: "window.aiChatbot.close(); window.app.openFirebaseConfigModal()" }]
      };
    }

    if (/\bpdf\b|\breport\b|\bexport\b/.test(q)) {
      return {
        text: "**PDF & CSV Reports:**\n- **Teachers:** Click **PDF Report** or **Export CSV** in the top bar of the Instructor Dashboard to download a formatted report with summary metrics, student standings, and detailed attendance logs.\n- **Students:** Click **Download My PDF** on the Student Portal to save a personal attendance report.",
        actions: [
          { label: 'Open Notifications', onclick: "window.aiChatbot.close(); window.notificationManager.togglePanel()" }
        ]
      };
    }

    if (/\bmap\b|\bgps\b|\blocation\b|\bgeofence\b|\bradius\b/.test(q)) {
      return {
        text: "**Classroom Map & Geofencing:**\n- **Teachers:** The Classroom Map displays the room pin, a 75m (customizable) geofence circle, and live GPS pins from check-ins. Use **Use My GPS** to instantly set your classroom coordinates.\n- **Students:** Scroll to **Classroom Location & Range** and tap **Check My Location** to see your distance from the classroom.",
        suggestions: ['Start a session', 'Connect Firebase']
      };
    }

    if (/\bnotif|\balert\b|\bemail\b|\blow\s*attendance\b|\b75%?\b/.test(q)) {
      return {
        text: "**Notifications & Low-Attendance Alerts (<75%):**\n- Click the **🔔 bell icon** in the top navbar to open the Notification Center.\n- Enable **Browser Notifications** for real-time check-in popups.\n- Optionally connect **EmailJS** inside the panel to email students/parents.\n- As a Teacher, click **Send Alerts** on the dashboard to notify all students below 75%.",
        actions: [{ label: 'Open Notification Center', onclick: "window.aiChatbot.close(); window.notificationManager.togglePanel()" }]
      };
    }

    if (/\bverif(y|ication)\b.*\b(email|account|code)\b|\b(email|account)\b.*\bverif/.test(q)) {
      return {
        text: "**Email Verification After Sign-Up:**\n1. Create an account on the **Create Account** tab.\n2. A 6-digit verification code is generated (valid for 15 minutes).\n3. If **EmailJS** is configured in Notifications, the code is emailed automatically; otherwise it is shown in the verification modal for local/demo mode with **Auto-fill** and **Copy** buttons.\n4. Enter the code and click **Verify Email & Continue** — you are signed in automatically.\n5. Unverified accounts cannot sign in until verified. Use **Resend Code** after the 30-second cooldown if needed.",
        suggestions: ['Demo credentials', 'Connect Firebase', 'How do I scan QR?']
      };
    }

    if (/\bdemo\b|\blogin\b|\bcredential|\baccount|\bpassword\b/.test(q)) {
      return {
        text: "**Demo Credentials:**\n- **Teacher 1:** `teacher@univ.edu` / `demo123` (Dr. Sarah Jenkins — CS101, ENG204)\n- **Teacher 2:** `marcus@univ.edu` / `demo123` (Prof. Marcus Vance — MTH201)\n- **Student:** `alex@student.edu` / `demo123` (Alex Rivera — `STU-2024-042`)\n- **Admin:** `admin@univ.edu` / `demo123` (views all teachers' data)\n\nEach teacher only sees their own courses and attendance; students only see enrolled courses."
      };
    }

    if (/\b(isolat|other\s+teacher|owner|admin\s+role|permission)\b/.test(q)) {
      return {
        text: "**Privacy & Role Isolation:**\n- Every course stores `teacherId`, `teacherEmail`, and `ownerKey` (sanitized email).\n- Firebase Realtime Database stores each teacher's courses, sessions, and attendance under `/attendanceHub/v2/owners/{ownerKey}` with Auth-backed rules.\n- Teachers only see and manage their own courses, rosters, analytics, exports, and alerts.\n- **Admin** (`admin@univ.edu`) can view and manage all teachers' data.\n- **Students** only see enrolled courses (auto-enrolled on check-in).",
        suggestions: ['Demo credentials', 'Connect Firebase', 'Classroom map']
      };
    }

    if (/\bguest\b/.test(q)) {
      return {
        text: "**Fast Guest Check-in:**\nClick **Guest Check-in** in the top navbar (or open a scanned QR link while logged out). Enter your Student ID, Full Name, and 4-digit PIN — no registration required. Your details are remembered for future check-ins.",
        actions: [{ label: 'Open Guest Check-in', onclick: "window.aiChatbot.close(); window.app.openModal('guest-checkin-modal'); window.studentController.prefillGuestProfile();" }]
      };
    }

    if (/\bcalculate|percentage|formula|rate\b.*\bhow\b/.test(q)) {
      return {
        text: "**Attendance Rate Formula:**\n`Rate = (Present + 0.5 × Late + Excused) / Total Sessions × 100`\n\nStudents below **75%** are flagged with a low-attendance warning badge in both Teacher and Student dashboards."
      };
    }

    if (/\breset\b|\bclear\b.*\bdata\b/.test(q)) {
      return {
        text: "Click **Reset Demo Data** in the page footer to restore sample courses, sessions, and historical attendance."
      };
    }

    return {
      text: `I can help with AttendanceHub features! Try asking:\n- **Start a session** or **How do I scan QR?**\n- **Connect Firebase Cloud Sync**\n- **Export PDF report** / **Download my PDF**\n- **Classroom map & geofencing**\n- **Low attendance alerts & notifications**\n- **Check my attendance** (live data)\n\nTip: Click the ⚙️ icon in the chat header to optionally connect a Gemini API key for open-ended AI answers.`,
      suggestions: ['How do I scan QR?', 'Connect Firebase', 'Export PDF report', 'Classroom map']
    };
  }

  async generateReply(userText) {
    const geminiKey = this.getGeminiKey();
    if (geminiKey) {
      try {
        const ctx = this.buildLiveContext();
        const prompt = `You are the helpful AI assistant inside AttendanceHub, a student attendance web app with rotating 4-digit PIN & QR check-in, Firestore/Firebase Realtime Database Cloud Sync, PDF/CSV reports, SVG analytics, Leaflet classroom maps with geofence, notifications, and 1-click demo logins.\nCurrent user role: ${ctx.user ? ctx.user.role : 'guest'}. Active courses: ${ctx.courseCodes || 'none'}. Active sessions: ${ctx.activeSessionCount}. Cloud sync connected: ${ctx.cloudConnected}. ${ctx.extra}\nAnswer concisely in plain text with short bullet points.\nUser question: ${userText}`;

        const res = await fetch(`${GEMINI_ENDPOINT}?key=${encodeURIComponent(geminiKey)}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ role: 'user', parts: [{ text: prompt }] }],
            generationConfig: { temperature: 0.4, maxOutputTokens: 300 }
          })
        });
        if (res.ok) {
          const data = await res.json();
          const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
          if (text) {
            return { text: text.trim() };
          }
        }
      } catch (e) {
        console.warn('Gemini API fallback to local assistant:', e);
      }
    }
    return this.buildLocalResponse(userText);
  }
}

window.AIChatbotController = AIChatbotController;
window.aiChatbot = new AIChatbotController();
