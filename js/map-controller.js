/**
 * Interactive Classroom Map & Geofencing Controller - AttendanceHub
 * Uses Leaflet + OpenStreetMap when available, with an offline SVG radar fallback.
 * Keeps the Leaflet map instance alive across re-renders (no destroy/recreate flicker)
 * and auto-upgrades from the fallback radar as soon as Leaflet finishes loading.
 */

const LEAFLET_CSS_URLS = [
  'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css',
  'https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.css'
];
const LEAFLET_JS_URLS = [
  'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js',
  'https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.js'
];

class MapController {
  constructor() {
    this.teacherMap = null;
    this.teacherLayerGroup = null;
    this.studentMap = null;
    this.studentLayerGroup = null;
    this.lastStudentPosition = null;
    this.currentTeacherCourseId = null;
    this.currentStudentCourseId = null;
    this._leafletCallbacks = [];
    this._leafletLoading = false;
  }

  haversineMeters(lat1, lon1, lat2, lon2) {
    const R = 6371e3;
    const toRad = (d) => (d * Math.PI) / 180;
    const φ1 = toRad(lat1);
    const φ2 = toRad(lat2);
    const Δφ = toRad(lat2 - lat1);
    const Δλ = toRad(lon2 - lon1);
    const a = Math.sin(Δφ / 2) ** 2 + Math.cos(φ1) * Math.cos(φ2) * Math.sin(Δλ / 2) ** 2;
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return R * c;
  }

  getCourseCoords(course) {
    const lat = course && typeof course.latitude === 'number' ? course.latitude : 40.7128;
    const lng = course && typeof course.longitude === 'number' ? course.longitude : -74.0060;
    const radius = course && typeof course.geofenceRadius === 'number' ? course.geofenceRadius : 75;
    return { lat, lng, radius, isDefault: !(course && typeof course.latitude === 'number') };
  }

  ensureLeaflet() {
    return typeof window !== 'undefined' && !!window.L;
  }

  loadLeafletIfNeeded(onReady) {
    if (this.ensureLeaflet()) {
      if (typeof onReady === 'function') onReady();
      return true;
    }
    if (typeof document === 'undefined') return false;
    if (typeof onReady === 'function') this._leafletCallbacks.push(onReady);

    // Ensure CSS link exists
    if (!document.querySelector('link[href*="leaflet"]')) {
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = LEAFLET_CSS_URLS[0];
      link.onerror = () => { link.href = LEAFLET_CSS_URLS[1]; };
      document.head.appendChild(link);
    }

    if (this._leafletLoading) return false;
    this._leafletLoading = true;

    const tryLoad = (index) => {
      if (index >= LEAFLET_JS_URLS.length) {
        this._leafletLoading = false;
        this._leafletCallbacks = [];
        return;
      }
      const script = document.createElement('script');
      script.src = LEAFLET_JS_URLS[index];
      script.async = true;
      script.onload = () => {
        this._leafletLoading = false;
        const cbs = this._leafletCallbacks.slice();
        this._leafletCallbacks = [];
        cbs.forEach((cb) => {
          try { cb(); } catch (e) { console.warn('Leaflet ready callback error:', e); }
        });
      };
      script.onerror = () => tryLoad(index + 1);
      document.head.appendChild(script);
    };
    tryLoad(0);
    return false;
  }

  renderFallbackRadar(container, { centerLat, centerLng, radiusM, points = [], studentPos = null }) {
    if (!container) return;
    const size = 300;
    const cx = size / 2;
    const cy = size / 2;
    const clampRadius = 115;
    const radiusPx = Math.max(18, Math.min(clampRadius, (radiusM / 110) * 140));

    const project = (lat, lng) => {
      const dLat = lat - centerLat;
      const dLng = (lng - centerLng) * Math.cos((centerLat * Math.PI) / 180);
      let x = cx + dLng * 110000 * 3;
      let y = cy - dLat * 110000 * 3;
      x = Math.max(16, Math.min(size - 16, x));
      y = Math.max(16, Math.min(size - 16, y));
      return { x, y };
    };

    const studentDot = studentPos ? (() => {
      const p = project(studentPos.lat, studentPos.lng);
      const dist = this.haversineMeters(studentPos.lat, studentPos.lng, centerLat, centerLng);
      return `<circle cx="${p.x}" cy="${p.y}" r="7" fill="#6366f1" stroke="#fff" stroke-width="2"/>
              <text x="${p.x}" y="${p.y - 10}" text-anchor="middle" font-size="10" font-weight="700" fill="#6366f1">You (${Math.round(dist)}m)</text>`;
    })() : '';

    const pointDots = points.map(pt => {
      const p = project(pt.lat, pt.lng);
      return `<circle cx="${p.x}" cy="${p.y}" r="5" fill="#10b981" stroke="#fff" stroke-width="1.5">
        <title>${pt.label || 'Student'}</title>
      </circle>`;
    }).join('');

    container.innerHTML = `
      <div style="display:flex; flex-direction:column; align-items:center; gap:0.5rem;">
        <svg viewBox="0 0 ${size} ${size}" width="100%" style="max-width: 300px; border-radius: 14px; background: rgba(15,23,42,0.35); border: 1px solid var(--glass-border);">
          <defs>
            <pattern id="gridPattern" width="25" height="25" patternUnits="userSpaceOnUse">
              <path d="M 25 0 L 0 0 0 25" fill="none" stroke="rgba(148,163,184,0.15)" stroke-width="1"/>
            </pattern>
          </defs>
          <rect width="${size}" height="${size}" fill="url(#gridPattern)" />
          <circle cx="${cx}" cy="${cy}" r="${radiusPx}" fill="rgba(16,185,129,0.14)" stroke="#10b981" stroke-width="2" stroke-dasharray="5 4"/>
          <circle cx="${cx}" cy="${cy}" r="7" fill="#10b981" stroke="#fff" stroke-width="2"/>
          <text x="${cx}" y="${cy + 22}" text-anchor="middle" font-size="10" font-weight="700" fill="#10b981">Classroom (${radiusM}m)</text>
          ${pointDots}
          ${studentDot}
        </svg>
        <div style="font-size:0.75rem; color:var(--text-muted); text-align:center;">
          Loading interactive map… showing campus radar preview<br>
          Classroom: ${centerLat.toFixed(5)}, ${centerLng.toFixed(5)}
        </div>
      </div>
    `;
  }

  destroyTeacherMap() {
    if (this.teacherMap) {
      try { this.teacherMap.remove(); } catch (e) {}
      this.teacherMap = null;
      this.teacherLayerGroup = null;
    }
  }

  destroyStudentMap() {
    if (this.studentMap) {
      try { this.studentMap.remove(); } catch (e) {}
      this.studentMap = null;
      this.studentLayerGroup = null;
    }
  }

  createLeafletMap(canvasEl, centerLat, centerLng) {
    const map = window.L.map(canvasEl, {
      zoomControl: true,
      scrollWheelZoom: false,
      attributionControl: true
    }).setView([centerLat, centerLng], 17);
    window.L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      subdomains: 'abc',
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap contributors'
    }).addTo(map);
    const layerGroup = window.L.layerGroup().addTo(map);
    return { map, layerGroup };
  }

  ensureTeacherSkeleton(container, course, coords) {
    let wrapper = container.querySelector('#teacher-map-wrapper');
    if (!wrapper) {
      container.innerHTML = `
        <div style="display:flex; justify-content:space-between; align-items:center; gap:0.75rem; flex-wrap:wrap; margin-bottom:0.85rem;">
          <div>
            <h3 style="font-size:1.08rem; font-weight:700;">Classroom Map &amp; Geofence</h3>
            <p id="teacher-map-subtitle" style="font-size:0.78rem; color:var(--text-muted);"></p>
          </div>
          <div style="display:flex; gap:0.4rem; flex-wrap:wrap;">
            <button id="teacher-use-gps-btn" class="btn btn-secondary btn-sm" type="button">Use My GPS</button>
          </div>
        </div>
        <div id="teacher-map-wrapper" style="position:relative; width:100%;">
          <div id="teacher-map-canvas" style="width:100%; height:280px; border-radius:14px; overflow:hidden; border:1px solid var(--glass-border); background:rgba(15,23,42,0.25);"></div>
          <div id="teacher-map-fallback" style="display:none;"></div>
        </div>
        <div style="margin-top:0.6rem; display:flex; gap:0.5rem; align-items:center; flex-wrap:wrap; font-size:0.78rem;">
          <label style="color:var(--text-muted);">Lat: <input id="course-lat-input" class="form-input" style="width:105px; display:inline-block; padding:0.25rem 0.45rem; font-size:0.78rem;" value="${coords.lat.toFixed(5)}"></label>
          <label style="color:var(--text-muted);">Lng: <input id="course-lng-input" class="form-input" style="width:105px; display:inline-block; padding:0.25rem 0.45rem; font-size:0.78rem;" value="${coords.lng.toFixed(5)}"></label>
          <label style="color:var(--text-muted);">Radius(m): <input id="course-radius-input" class="form-input" style="width:72px; display:inline-block; padding:0.25rem 0.45rem; font-size:0.78rem;" type="number" min="10" max="500" value="${coords.radius}"></label>
          <button id="teacher-save-loc-btn" class="btn btn-primary btn-sm" type="button">Save Location</button>
        </div>
      `;
      wrapper = container.querySelector('#teacher-map-wrapper');
    }
    return wrapper;
  }

  renderTeacherMap(courseId) {
    const container = document.getElementById('teacher-map-container');
    if (!container) return;
    const store = window.attendanceStore;
    const user = window.authManager ? window.authManager.getCurrentUser() : null;
    const scopedCourses = store.getCoursesForUser ? store.getCoursesForUser(user) : store.getCourses();
    const course = store.getCourseById(courseId) || scopedCourses[0];
    if (!course) {
      this.destroyTeacherMap();
      this.currentTeacherCourseId = null;
      container.innerHTML = '';
      return;
    }
    if (user && store.isCourseOwnedBy && !store.isCourseOwnedBy(course, user)) {
      this.destroyTeacherMap();
      this.currentTeacherCourseId = null;
      container.innerHTML = '';
      return;
    }
    if (user && store.isAdminUser && !store.isAdminUser(user) && !store.isCourseOwnedBy(course, user)) {
      container.innerHTML = '';
      return;
    }

    this.currentTeacherCourseId = course.id;
    const coords = this.getCourseCoords(course);
    const activeSession = store.getActiveSession(course.id);
    const records = activeSession
      ? store.getSessionAttendance(activeSession.id)
      : store.getAttendance().filter(r => r.courseId === course.id && typeof r.latitude === 'number' && typeof r.longitude === 'number');

    const studentPoints = records
      .filter(r => typeof r.latitude === 'number' && typeof r.longitude === 'number')
      .map(r => ({
        lat: r.latitude,
        lng: r.longitude,
        label: `${r.studentName} (${r.studentId}) — ${r.status}`
      }));

    const wrapper = this.ensureTeacherSkeleton(container, course, coords);
    const canvasEl = document.getElementById('teacher-map-canvas');
    const fallbackEl = document.getElementById('teacher-map-fallback');
    const subtitleEl = document.getElementById('teacher-map-subtitle');

    if (subtitleEl) {
      subtitleEl.textContent = `${course.room || 'Classroom'} · Radius ${coords.radius}m · ${studentPoints.length} GPS point(s)`;
    }

    // Update controls and bind handlers for current course without re-creating the map container
    const gpsBtn = document.getElementById('teacher-use-gps-btn');
    if (gpsBtn) gpsBtn.onclick = () => this.useTeacherGPSForCourse(course.id);
    const saveBtn = document.getElementById('teacher-save-loc-btn');
    if (saveBtn) saveBtn.onclick = () => this.saveCourseLocation(course.id);
    const latInput = document.getElementById('course-lat-input');
    const lngInput = document.getElementById('course-lng-input');
    const radInput = document.getElementById('course-radius-input');
    if (latInput && document.activeElement !== latInput) latInput.value = coords.lat.toFixed(5);
    if (lngInput && document.activeElement !== lngInput) lngInput.value = coords.lng.toFixed(5);
    if (radInput && document.activeElement !== radInput) radInput.value = coords.radius;

    // If Leaflet is not yet available, show fallback and auto-upgrade once loaded
    if (!this.ensureLeaflet()) {
      if (canvasEl) canvasEl.style.display = 'none';
      if (fallbackEl) {
        fallbackEl.style.display = 'block';
        this.renderFallbackRadar(fallbackEl, {
          centerLat: coords.lat,
          centerLng: coords.lng,
          radiusM: coords.radius,
          points: studentPoints
        });
      }
      this.loadLeafletIfNeeded(() => {
        if (this.currentTeacherCourseId) this.renderTeacherMap(this.currentTeacherCourseId);
      });
      return;
    }

    if (fallbackEl) {
      fallbackEl.style.display = 'none';
      fallbackEl.innerHTML = '';
    }
    if (canvasEl) canvasEl.style.display = 'block';
    if (!canvasEl) return;

    if (!this.teacherMap || this.teacherMap.getContainer() !== canvasEl) {
      if (this.teacherMap) {
        try { this.teacherMap.remove(); } catch (e) {}
      }
      const created = this.createLeafletMap(canvasEl, coords.lat, coords.lng);
      this.teacherMap = created.map;
      this.teacherLayerGroup = created.layerGroup;
    } else {
      this.teacherMap.setView([coords.lat, coords.lng], 17, { animate: false });
    }

    if (!this.teacherLayerGroup) {
      this.teacherLayerGroup = window.L.layerGroup().addTo(this.teacherMap);
    }
    this.teacherLayerGroup.clearLayers();

    // Classroom geofence circle + pin
    window.L.circle([coords.lat, coords.lng], {
      radius: coords.radius,
      color: '#10b981',
      fillColor: '#10b981',
      fillOpacity: 0.16,
      weight: 2
    }).addTo(this.teacherLayerGroup).bindPopup(`<strong>${course.room || 'Classroom'}</strong><br>Geofence: ${coords.radius}m`);

    window.L.circleMarker([coords.lat, coords.lng], {
      radius: 8,
      color: '#ffffff',
      weight: 2,
      fillColor: '#10b981',
      fillOpacity: 1
    }).addTo(this.teacherLayerGroup).bindPopup(`<strong>${course.code}</strong> Classroom`);

    studentPoints.forEach(pt => {
      window.L.circleMarker([pt.lat, pt.lng], {
        radius: 6,
        color: '#ffffff',
        weight: 2,
        fillColor: '#6366f1',
        fillOpacity: 0.95
      }).addTo(this.teacherLayerGroup).bindPopup(pt.label);
    });

    setTimeout(() => {
      if (this.teacherMap && this.teacherMap.invalidateSize) this.teacherMap.invalidateSize();
    }, 50);
  }

  saveCourseLocation(courseId) {
    const user = window.authManager ? window.authManager.getCurrentUser() : null;
    const courseToEdit = window.attendanceStore.getCourseById(courseId);
    if (user && courseToEdit && window.attendanceStore.isCourseOwnedBy && !window.attendanceStore.isCourseOwnedBy(courseToEdit, user)) {
      if (window.app) window.app.showToast('You do not have permission to edit this course location.', 'error');
      return;
    }
    const lat = parseFloat(document.getElementById('course-lat-input')?.value);
    const lng = parseFloat(document.getElementById('course-lng-input')?.value);
    const radius = parseInt(document.getElementById('course-radius-input')?.value, 10) || 75;
    if (Number.isNaN(lat) || Number.isNaN(lng)) {
      if (window.app) window.app.showToast('Please enter valid latitude and longitude.', 'error');
      return;
    }
    const updated = window.attendanceStore.updateCourse(courseId, {
      latitude: lat,
      longitude: lng,
      geofenceRadius: radius
    });
    if (updated && window.cloudSync && window.cloudSync.isConnected()) {
      window.cloudSync.publishCourse(updated).catch(() => {});
    }
    if (window.app) window.app.showToast('Classroom location & geofence saved!', 'success');
    this.renderTeacherMap(courseId);
    if (window.studentController) window.studentController.render();
  }

  useTeacherGPSForCourse(courseId) {
    if (!navigator.geolocation) {
      if (window.app) window.app.showToast('Geolocation not supported in this browser.', 'error');
      return;
    }
    if (window.app) window.app.showToast('Fetching your classroom GPS location…', 'info');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(6));
        const lng = Number(pos.coords.longitude.toFixed(6));
        const latInput = document.getElementById('course-lat-input');
        const lngInput = document.getElementById('course-lng-input');
        if (latInput) latInput.value = lat;
        if (lngInput) lngInput.value = lng;
        this.saveCourseLocation(courseId);
      },
      (err) => {
        if (window.app) window.app.showToast(`Location unavailable: ${err.message}`, 'error');
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    );
  }

  ensureStudentSkeleton(container) {
    let wrapper = container.querySelector('#student-map-wrapper');
    if (!wrapper) {
      container.innerHTML = `
        <div style="display:flex; justify-content:space-between; align-items:center; gap:0.75rem; flex-wrap:wrap; margin-bottom:0.85rem;">
          <div>
            <h3 style="font-size:1.08rem; font-weight:700;">Classroom Location &amp; Range</h3>
            <p id="student-map-distance" style="font-size:0.78rem; color:var(--text-muted);"></p>
          </div>
          <button id="student-locate-btn" class="btn btn-secondary btn-sm" type="button">Check My Location</button>
        </div>
        <div id="student-map-wrapper" style="position:relative; width:100%;">
          <div id="student-map-canvas" style="width:100%; height:260px; border-radius:14px; overflow:hidden; border:1px solid var(--glass-border); background:rgba(15,23,42,0.25);"></div>
          <div id="student-map-fallback" style="display:none;"></div>
        </div>
      `;
      wrapper = container.querySelector('#student-map-wrapper');
    }
    return wrapper;
  }

  renderStudentMap(courseId) {
    const container = document.getElementById('student-map-container');
    if (!container) return;
    const store = window.attendanceStore;
    const user = window.authManager ? window.authManager.getCurrentUser() : null;
    const studentId = user ? user.studentId : null;
    const enrolledCourses = store.getCoursesForStudent
      ? store.getCoursesForStudent(studentId, user)
      : store.getCourses();
    let course = (courseId && store.getCourseById(courseId)) || enrolledCourses[0];
    // Allow a pending QR course if not yet enrolled
    if (course && user && user.role === 'student' && studentId && !enrolledCourses.some(c => c.id === course.id) && !(window.studentController && window.studentController.pendingQr && window.studentController.pendingQr.course === course.id)) {
      course = enrolledCourses[0] || null;
    }
    if (!course) {
      this.destroyStudentMap();
      this.currentStudentCourseId = null;
      container.innerHTML = `<div style="padding: 1rem; text-align: center; color: var(--text-muted); font-size: 0.85rem;">No enrolled courses yet. Scan a class QR or enter the PIN to enroll and see classroom range.</div>`;
      return;
    }

    this.currentStudentCourseId = course.id;
    const coords = this.getCourseCoords(course);
    const pos = this.lastStudentPosition;
    const distMeters = pos ? this.haversineMeters(pos.lat, pos.lng, coords.lat, coords.lng) : null;
    const distInfo = pos
      ? `${Math.round(distMeters)}m from ${course.room || 'classroom'} (${distMeters <= coords.radius ? 'Within Range' : 'Outside Range'})`
      : 'Click "Check My Location" to verify classroom range';

    const wrapper = this.ensureStudentSkeleton(container);
    const canvasEl = document.getElementById('student-map-canvas');
    const fallbackEl = document.getElementById('student-map-fallback');
    const distEl = document.getElementById('student-map-distance');
    const locateBtn = document.getElementById('student-locate-btn');

    if (distEl) distEl.textContent = distInfo;
    if (locateBtn) locateBtn.onclick = () => this.locateStudent(course.id);

    if (!this.ensureLeaflet()) {
      if (canvasEl) canvasEl.style.display = 'none';
      if (fallbackEl) {
        fallbackEl.style.display = 'block';
        this.renderFallbackRadar(fallbackEl, {
          centerLat: coords.lat,
          centerLng: coords.lng,
          radiusM: coords.radius,
          studentPos: pos
        });
      }
      this.loadLeafletIfNeeded(() => {
        if (this.currentStudentCourseId) this.renderStudentMap(this.currentStudentCourseId);
      });
      return;
    }

    if (fallbackEl) {
      fallbackEl.style.display = 'none';
      fallbackEl.innerHTML = '';
    }
    if (canvasEl) canvasEl.style.display = 'block';
    if (!canvasEl) return;

    if (!this.studentMap || this.studentMap.getContainer() !== canvasEl) {
      if (this.studentMap) {
        try { this.studentMap.remove(); } catch (e) {}
      }
      const created = this.createLeafletMap(canvasEl, coords.lat, coords.lng);
      this.studentMap = created.map;
      this.studentLayerGroup = created.layerGroup;
    } else {
      this.studentMap.setView([coords.lat, coords.lng], 17, { animate: false });
    }

    if (!this.studentLayerGroup) {
      this.studentLayerGroup = window.L.layerGroup().addTo(this.studentMap);
    }
    this.studentLayerGroup.clearLayers();

    window.L.circle([coords.lat, coords.lng], {
      radius: coords.radius,
      color: '#10b981',
      fillColor: '#10b981',
      fillOpacity: 0.16,
      weight: 2
    }).addTo(this.studentLayerGroup).bindPopup(`<strong>${course.room || 'Classroom'}</strong> (${coords.radius}m radius)`);

    window.L.circleMarker([coords.lat, coords.lng], {
      radius: 8,
      color: '#ffffff',
      weight: 2,
      fillColor: '#10b981',
      fillOpacity: 1
    }).addTo(this.studentLayerGroup).bindPopup(`<strong>${course.code}</strong> ${course.title}`);

    if (pos) {
      window.L.circleMarker([pos.lat, pos.lng], {
        radius: 7,
        color: '#ffffff',
        weight: 2,
        fillColor: '#6366f1',
        fillOpacity: 0.95
      }).addTo(this.studentLayerGroup).bindPopup('Your current location');
    }

    setTimeout(() => {
      if (this.studentMap && this.studentMap.invalidateSize) this.studentMap.invalidateSize();
    }, 50);
  }

  locateStudent(courseId) {
    if (!navigator.geolocation) {
      if (window.app) window.app.showToast('Geolocation is not supported in this browser.', 'error');
      return;
    }
    if (window.app) window.app.showToast('Checking your GPS location…', 'info');
    navigator.geolocation.getCurrentPosition(
      (position) => {
        this.lastStudentPosition = {
          lat: position.coords.latitude,
          lng: position.coords.longitude,
          accuracy: position.coords.accuracy
        };
        this.renderStudentMap(courseId);
        const course = window.attendanceStore.getCourseById(courseId) || window.attendanceStore.getCourses()[0];
        if (course && window.app) {
          const coords = this.getCourseCoords(course);
          const dist = this.haversineMeters(this.lastStudentPosition.lat, this.lastStudentPosition.lng, coords.lat, coords.lng);
          const msg = dist <= coords.radius
            ? `You are within classroom range (${Math.round(dist)}m / ${coords.radius}m).`
            : `You are ${Math.round(dist)}m away from ${course.room || 'classroom'} (allowed: ${coords.radius}m).`;
          window.app.showToast(msg, dist <= coords.radius ? 'success' : 'info');
        }
      },
      (err) => {
        if (window.app) window.app.showToast(`Could not get location: ${err.message}`, 'error');
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    );
  }
}

window.MapController = MapController;
window.mapController = new MapController();
