/**
 * Authentication Module - AttendanceHub
 * In-browser email & password authentication with persistent sessions and 1-click demo logins.
 */

class AuthManager {
  constructor() {
    this.currentUser = this.loadSession();
  }

  loadSession() {
    try {
      const stored = localStorage.getItem('attendance_current_user');
      return stored ? JSON.parse(stored) : null;
    } catch (e) {
      return null;
    }
  }

  getCurrentUser() {
    return this.currentUser;
  }

  isLoggedIn() {
    return !!this.currentUser;
  }

  isTeacher() {
    return this.currentUser && this.currentUser.role === 'teacher';
  }

  isStudent() {
    return this.currentUser && this.currentUser.role === 'student';
  }

  login(email, password) {
    const users = JSON.parse(localStorage.getItem('attendance_users')) || [];
    const normalizedEmail = email.trim().toLowerCase();

    const user = users.find(u => u.email.toLowerCase() === normalizedEmail && u.password === password);
    if (!user) {
      return { success: false, message: 'Invalid email or password.' };
    }

    this.currentUser = {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      studentId: user.studentId || null
    };

    localStorage.setItem('attendance_current_user', JSON.stringify(this.currentUser));
    this.broadcastAuthChange();
    return { success: true, user: this.currentUser };
  }

  register({ name, email, password, role, studentId }) {
    const users = JSON.parse(localStorage.getItem('attendance_users')) || [];
    const normalizedEmail = email.trim().toLowerCase();

    if (users.some(u => u.email.toLowerCase() === normalizedEmail)) {
      return { success: false, message: 'An account with this email already exists.' };
    }

    const newUser = {
      id: 'u-' + Date.now().toString(36),
      name: name.trim(),
      email: normalizedEmail,
      password: password,
      role: role || 'student',
      studentId: role === 'student' ? (studentId ? studentId.trim().toUpperCase() : 'STU-' + Math.floor(1000 + Math.random() * 9000)) : null
    };

    users.push(newUser);
    localStorage.setItem('attendance_users', JSON.stringify(users));

    // Auto-login after registration
    this.currentUser = {
      id: newUser.id,
      email: newUser.email,
      name: newUser.name,
      role: newUser.role,
      studentId: newUser.studentId
    };

    localStorage.setItem('attendance_current_user', JSON.stringify(this.currentUser));
    this.broadcastAuthChange();
    return { success: true, user: this.currentUser };
  }

  loginAsDemoTeacher() {
    return this.login('teacher@univ.edu', 'demo123');
  }

  loginAsDemoStudent() {
    return this.login('alex@student.edu', 'demo123');
  }

  logout() {
    this.currentUser = null;
    localStorage.removeItem('attendance_current_user');
    this.broadcastAuthChange();
  }

  broadcastAuthChange() {
    window.dispatchEvent(new CustomEvent('auth-state-changed', { detail: this.currentUser }));
  }
}

window.authManager = new AuthManager();
