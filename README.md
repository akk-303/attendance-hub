# 🎓 AttendanceHub — Modern Online Student Attendance Web App

A gorgeous, fast, and intuitive student attendance web application built with **Modern Glassmorphic UI**, role-based **Email Login Dashboards**, anti-proxy **Passcode & QR Code** verification, and zero required installation.

---

## ✨ Features at a Glance

### 🔒 Anti-Proxy Verification
- **Dynamic 4-Digit PIN & Canvas QR Code:** Generated per session with a live countdown timer for display on classroom projectors.
- **One-Submission Lock:** Duplicate Student IDs/Roll Numbers are automatically rejected within the same session.
- **Configurable Expiry:** Sessions automatically expire after 5, 10, 15, or 30 minutes.

### 👨‍🏫 Instructor / Teacher Dashboard
- **Course Management:** Create and switch between courses (CS101, ENG204, MTH201, etc.).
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

---

## 🚀 How to Run

Because this is a standalone web application, **no server or package installation is required**:

1. Simply double-click **`index.html`** or right-click and select **Open with... (Chrome / Edge / Firefox / Brave)**.
2. Alternatively, serve it via any static file server or host it for free on GitHub Pages, Vercel, or Netlify.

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
    └── confetti.js         # Canvas celebration particle animation
```
