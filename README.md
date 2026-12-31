# 🎓 AttendanceHub — Modern Online Student Attendance Web App

A gorgeous, fast, and intuitive student attendance web application built with **Modern Glassmorphic UI**, role-based **Email Login Dashboards**, anti-proxy **Passcode & QR Code** verification, and zero required installation.

---

## ✨ Features at a Glance

### 🔒 Anti-Proxy Verification
- **Dynamic 4-Digit PIN & Canvas QR Code:** Generated per session with a live countdown timer for display on classroom projectors.
- **One-Submission Lock:** Duplicate Student IDs/Roll Numbers are automatically rejected within the same session.
- **Configurable Expiry:** Sessions automatically expire after 5, 10, 15, or 30 minutes.

### 👨‍🏫 Instructor / Teacher Dashboard (Isolated per Teacher)
- **Per-Teacher Isolation:** Each course stores `teacherId`, `teacherEmail`, and deterministic `ownerKey` (sanitized email). Sessions and attendance records inherit this owner and are isolated under `attendanceHub/v2/owners/{ownerKey}`.
- **Scoped Dashboard:** Each teacher only sees their own courses, live sessions, rosters, analytics charts, maps, exports (CSV/PDF), low-attendance alerts, and notifications. Manual overrides/deletes are blocked for other teachers' courses.
- **Admin Role:** Admin accounts (e.g. `admin@univ.edu`) can view and manage all teachers, courses, sessions, and attendance records across the institution.
- **Course Management:** Create, switch, and **delete unnecessary courses** (with cascading cleanup of sessions & attendance records and cloud sync).
- **Interactive Projector Mode:** Fullscreen mode displaying a giant PIN, scannable QR code, and countdown timer.
- **Live Attendance Roster:** Real-time updates as students submit attendance, with manual override controls (`Present`, `Late`, `Excused`, `Absent`).
- **Course Attendance Analytics:** Track overall attendance rates, highlight students below `<75%` with warning badges.
- **1-Click Export:** Download clean CSV and PDF reports.

### 👩‍🎓 Student Portal (Dual-Mode)
- **Enrolled Courses Only:** Students only see courses they are enrolled in (seeded for demo student; auto-enrolled when checking in via QR/PIN).
- **Personalized Student Dashboard:**
  - Enter the 4-digit PIN or scan the QR code via webcam/mobile camera.
  - Celebratory **Confetti Particle Animation** upon successful attendance check-in.
  - Interactive SVG circular progress ring displaying personal attendance rate.
  - Complete attendance history timeline.
- **Fast 5-Second Guest Check-in:**
  - No registration or login required! Students enter their Roll Number, Name, and PIN to mark presence instantly.
  - Automatically caches student details in local storage for 1-click future check-ins.

### 🎨 Visuals & Experience
- **Glassmorphic SaaS Aesthetic:** Frosted-glass translucent surfaces (`backdrop-filter: blur`), glowing borderlines, and smooth transitions.
- **Light & Dark Mode:** Instant toggle with persistent preference memory.
- **Toast Notifications:** Real-time alerts for actions and errors.
- **Preloaded Demo Accounts & Data:** Ready to test immediately.
- **Email Verification After Registration:** New accounts must verify their email with a 6-digit code (15-minute expiry, 30-second resend cooldown) before signing in. Sends via EmailJS when configured, or displays an auto-fillable demo code in local mode.

### ☁️ Cloud Sync (Firebase Auth + Isolated Realtime Database)
- **Firebase Authentication Required:** Teachers and students sign in to Firebase Auth (Email/Password); Fast Guest Check-in uses Firebase Anonymous Auth. Enable both providers in Firebase Console → Authentication → Sign-in method.
- **Per-Teacher Isolation (`attendanceHub/v2`):**
  - `owners/{ownerKey}` (email-based key): owner node with email, `courses/{id}`, `sessions/{id}/records/{studentId}`. Database rules verify the signed-in token's email matches the owner node email (or admin).
  - `activeCodes/{code}`: public-to-authenticated metadata lookup for PIN/QR check-in (no attendance records).
  - `enrollments/{uid}/{courseId}`: students only read enrolled courses; auto-enrolled on check-in.
  - `studentHistory/{uid}`: personal attendance history mirror.
  - `ownerIndex/{ownerKey}`: admin-only index of all teachers' spaces.
- **Legacy Migration:** When a teacher logs in, matching `attendanceHub/v1` courses/sessions are automatically migrated to their isolated v2 owner subtree.
- **Automatic Legacy Fallback:** If Firebase Auth providers are not yet enabled in the console, the app automatically runs in **Cloud (Legacy)** mode over `attendanceHub/v1` with client-side per-teacher filtering (amber status pill) instead of showing a Sync Error. Once Email/Password + Anonymous Auth are enabled and v2 rules are published, it switches to isolated `v2` automatically.
- **In-App Rules Viewer:** Click **Cloud Sync** in the navbar to view status and copy the complete v2 rules from `firebase.rules.json`.

#### Firebase Console Setup (Required for Cloud Sync)
1. **Authentication** → Get Started → **Sign-in method**: enable **Email/Password** and **Anonymous**.
2. **Realtime Database** → **Rules**: paste the full contents of `firebase.rules.json` (v2 isolated rules) and click **Publish**.
3. Refresh the app and log in. On first login, demo accounts are auto-created in Firebase Auth and v1 data is migrated to each teacher's isolated v2 space.
4. **Admin email:** rules treat `admin@univ.edu` as the bootstrap admin. Replace it with your production admin email (or set `role: "admin"` on the user's `/attendanceHub/v2/users/{uid}` node).
- **QR URL Auto-Check-In:** Scanning the projector QR with a phone camera opens the app with `?course=...&code=...` prefilled and opens Fast Guest Check-in automatically if not signed in.

### 🚀 Phase 3 Enhanced Features
- **PDF Reports:** One-click **PDF Report** button for teachers (full course summary, standings, and attendance log) and **Download My PDF** for students. Powered by jsPDF + jspdf-autotable with a printable HTML fallback.
- **Interactive Analytics:** Crisp SVG status-distribution donut chart, session-by-session attendance trend chart, student ranking chart with 75% threshold line, and per-course student progress cards.
- **Notifications & Low-Attendance Alerts (<75%):** Notification Center bell with unread badge, optional browser push notifications, EmailJS integration for low-attendance email alerts, and teacher **Send Alerts** batch action.
- **Classroom Map & Geofencing:** Leaflet + OpenStreetMap interactive campus map showing classroom pin, geofence radius circle, live check-in GPS pins, teacher **Use My GPS** setup, and student **Check My Location** range finder (with an offline SVG campus radar fallback).
- **AI Help Chatbot:** Floating role-aware assistant with live app data queries ("Check my attendance", "Active session"), guided troubleshooting, and optional Google Gemini API key support via the gear icon.

---

## 🚀 How to Run

Because this is a standalone web application, **no server or package installation is required**:

1. Simply double-click **`index.html`** or right-click and select **Open with... (Chrome / Edge / Firefox / Brave)**.
2. Alternatively, serve it via any static file server or host it for free on GitHub Pages, Vercel, or Netlify.
3. Live deployed version: **https://akk-303.github.io/attendance-hub/**

---

## 🔑 Pre-Configured Demo Accounts

For instant testing, click **Demo Teacher**, **Demo Student**, or **Demo Admin** on the login screen, or use these credentials:

| Role | Email | Password | Details |
| :--- | :--- | :--- | :--- |
| **Teacher 1** | `teacher@univ.edu` | `demo123` | Dr. Sarah Jenkins — owns CS101 & ENG204 (`teacher_univ_edu`) |
| **Teacher 2** | `marcus@univ.edu` | `demo123` | Prof. Marcus Vance — owns MTH201 (`marcus_univ_edu`) |
| **Student** | `alex@student.edu` | `demo123` | Alex Rivera (ID: `STU-2024-042`) — enrolled in CS101 & ENG204 |
| **Admin** | `admin@univ.edu` | `demo123` | System Administrator — views all teachers' data |

> **Admin bootstrap for Firebase:** Update `admin@univ.edu` in `firebase.rules.json` to your production admin email, or set `role: "admin"` on the admin user's profile node in Firebase Realtime Database console.

---

## 📁 Project Structure

```
Attendance_app/
├── index.html              # Core application interface & modals
├── firebase.rules.json     # Isolated v2 Realtime Database security rules
├── README.md               # User guide & documentation
├── css/
│   ├── styles.css          # Glassmorphism design system & dark/light theme variables
│   └── components.css      # Buttons, modals, tables, badges, and projector styles
└── js/
    ├── app.js              # Application coordinator & routing
    ├── auth.js             # Email/password authentication & session management
    ├── store.js            # Unified data store (courses, sessions, attendance, demo seed)
    ├── teacher.js          # Teacher dashboard, projector mode, roster, CSV export
    ├── student.js          # Student check-in, PIN entry, stats & guest check-in
    ├── qr-helper.js        # ISO/IEC QR code generator & camera scanner
    ├── firebase-config.js  # Firebase Web App config (for automatic Cloud Sync)
    ├── firebase-sync.js    # Real-time Firebase Realtime Database sync engine
    ├── pdf-reports.js      # jsPDF course & student PDF report generator
    ├── analytics.js        # Zero-dependency SVG analytics charts
    ├── notifications.js    # Notification center, browser alerts & EmailJS
    ├── map-controller.js   # Leaflet classroom map & geofence distance finder
    ├── ai-chatbot.js       # Role-aware AI Help Assistant (+ optional Gemini)
    └── confetti.js         # Canvas celebration particle animation
```
