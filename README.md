# 🎓 AttendanceHub — Modern Online Student Attendance Web App

A gorgeous, fast, and intuitive student attendance web application built with **Modern Glassmorphic UI**, role-based **Email Login Dashboards**, anti-proxy **Passcode & QR Code** verification, and zero required installation.

---

## ✨ Features at a Glance

### 🔒 Anti-Proxy Verification
- **Dynamic 4-Digit PIN & Canvas QR Code:** Generated per session with a live countdown timer for display on classroom projectors.
- **One-Submission Lock:** Duplicate Student IDs/Roll Numbers are automatically rejected within the same session.
- **Configurable Expiry:** Sessions automatically expire after 5, 10, 15, or 30 minutes.

### 👨‍🏫 Instructor / Teacher Dashboard
- **Course Management:** Create, switch, and **delete unnecessary courses** (with cascading cleanup of sessions & attendance records and cloud sync).
- **Interactive Projector Mode:** Fullscreen mode displaying a giant PIN, scannable QR code, and countdown timer.
- **Live Attendance Roster:** Real-time updates as students submit attendance, with manual override controls (`Present`, `Late`, `Excused`, `Absent`).
- **Course Attendance Analytics:** Track overall attendance rates, highlight students below `<75%` with warning badges.
- **1-Click Export:** Download clean CSV reports formatted for Excel and Google Sheets.

### 👩‍🎓 Student Portal (Dual-Mode)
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

### ☁️ Cloud Sync (Firebase Realtime Database)
- **Pre-Configured & Ready:** Firebase Realtime Database is configured in `js/firebase-config.js` (`attendance-hub-37c07`), so every teacher and student device automatically connects on page load.
- **Cross-Device Live Roster:** Teacher starts a session → students scan the QR or enter the 4-digit PIN on their phones → attendance writes directly to Firebase → the teacher's Live Roster, Projector Mode feed, and analytics update in real time automatically.
- **Offline-First with Fallback:** If offline or unreachable, the app continues working locally via `localStorage` (plus instant same-browser multi-tab sync via `BroadcastChannel`).
- **In-App Override:** Click the **Cloud Sync** button in the navigation bar to view status, paste a different Firebase config, copy a Student Sync Link, push local data, or copy the database rules.
- **Required Realtime Database Rules:**
```json
{
  "rules": {
    "attendanceHub": {
      "v1": {
        ".read": true,
        ".write": true
      }
    }
  }
}
```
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

For instant testing, click the **Demo Teacher** or **Demo Student** buttons on the login screen, or use these credentials:

| Role | Email | Password | Details |
| :--- | :--- | :--- | :--- |
| **Teacher** | `teacher@univ.edu` | `demo123` | Dr. Sarah Jenkins (3 Courses, Live Roster, Analytics) |
| **Student** | `alex@student.edu` | `demo123` | Alex Rivera (ID: `STU-2024-042`) |

*(You can also create brand-new accounts with any email and password via the "Create Account" tab).*

---

## 📁 Project Structure

```
Attendance_app/
├── index.html              # Core application interface & modals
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
