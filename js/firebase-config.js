/**
 * Firebase Web App Configuration for Cloud Sync
 *
 * Configured for Firebase Realtime Database live sync with per-teacher isolation.
 *
 * IMPORTANT SETUP:
 * 1. In Firebase Console -> Authentication -> Sign-in method, enable:
 *    - Email/Password
 *    - Anonymous (for Fast Guest Check-in)
 * 2. In Realtime Database -> Rules, paste firebase.rules.json (v2 isolated rules).
 * 3. Admin bootstrap: register admin@univ.edu (or change the admin email in rules)
 *    and ensure the matching user profile has role: "admin".
 *
 * Note: Firebase web config values are public client identifiers by design.
 */
window.FIREBASE_CONFIG = window.FIREBASE_CONFIG || {
  apiKey: "AIzaSyAWkFYpkMIi_zkC0iRPdLHysLl4Pm3LRnY",
  authDomain: "attendance-hub-37c07.firebaseapp.com",
  databaseURL: "https://attendance-hub-37c07-default-rtdb.asia-southeast1.firebasedatabase.app",
  projectId: "attendance-hub-37c07",
  storageBucket: "attendance-hub-37c07.firebasestorage.app",
  messagingSenderId: "83870364651",
  appId: "1:83870364651:web:5a29a1bde84a9712ab1fae",
  measurementId: "G-DRZWN7MB8D"
};
