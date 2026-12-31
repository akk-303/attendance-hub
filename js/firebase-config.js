/**
 * Firebase Web App Configuration for Cloud Sync
 *
 * Configured for Firebase Realtime Database live sync across teacher and student devices.
 * Security rules required (Firebase Console -> Realtime Database -> Rules):
 *
 * {
 *   "rules": {
 *     "attendanceHub": {
 *       "v1": {
 *         ".read": true,
 *         ".write": true
 *       }
 *     }
 *   }
 * }
 *
 * Note: Firebase web config values are public client identifiers by design.
 * Enforce strict rules and Firebase App Check / Auth in production.
 */
window.FIREBASE_CONFIG = window.FIREBASE_CONFIG || {
  apiKey: "AIzaSyAWkFYpkMIi_zkC0iRPdLHysLl4Pm3LRnY",
  authDomain: "attendance-hub-37c07.firebaseapp.com",
  databaseURL: "https://attendance-hub-37c07-default-rtdb.asia-southeast1.firebasedatabase.app",
  projectId: "attendance-hub-37c07",
  storageBucket: "attendance-hub-37c07.firebasestorage.app",
  messagingSenderId: "83870364651",
  appId: "1:83870364651:web:5a29a1bde84a9712ab1fae"
};
