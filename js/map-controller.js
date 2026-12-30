/**
 * Interactive Classroom Map & Geofencing Controller - AttendanceHub
 * Uses Leaflet + OpenStreetMap when loaded via CDN, with a built-in interactive SVG
 * campus radar fallback when offline/CDN blocked.
 * Supports:
 * - Teacher view: classroom location pin, geofence radius circle, student check-in pins (with GPS), update classroom GPS
 * - Student view: classroom location map, "Check My Location" browser GPS distance & geofence status
 */

class MapController {
  constructor() {
    this.teacherMap = null;
    this.teacherLayerGroup = null;
    this.studentMap = null;
    this.studentLayerGroup = null;
    this.lastStudentPosition = null;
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

  renderFallbackRadar(container, { centerLat, centerLng, radiusM, points = [], studentPos = null }) {
    // Map relative offsets around center into a clean SVG radar
    const size = 300;
    const cx = size / 2;
    const cy = size / 2;
    const degScale = 900; // pixels per ~0.001 deg (~110m) -> adaptive
    const maxRadiusPx = 115;
    const radiusPx = Math.max(18, Math.min(maxRadiusPx, (radiusM / 110) * 140));

    const project = (lat, lng) => {
      const dLat = lat - centerLat;
      const dLng = (lng - centerLng) * Math.cos((centerLat * Math.PI) / 180);
      let x = cx + dLng * 110000 * 3;
      let y = cy - dLat * 110000 * 3;
      // Clamp inside svg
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
          Interactive map tiles offline — showing campus radar fallback<br>
          Classroom: ${centerLat.toFixed(5)}, ${centerLng.toFixed(5)}
        </div>
      </div>
    `;
  }

  ensureLeaflet() {
    return typeof window !== 'undefined' && !!window.L;
  }

  renderTeacherMap(courseId) {
    const container = document.getElementById('teacher-map-container');
    if (!container) return;
    const store = window.attendanceStore;
    const course = store.getCourseById(courseId) || store.getCourses()[0];
    if (!course) {
      container.innerHTML = '';
      return;
    }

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

    const headerHtml = `
      <div style="display:flex; justify-content:space-between; align-items:center; gap:0.75rem; flex-wrap:wrap; margin-bottom:0.85rem;">
        <div>
          <h3 style="font-size:1.08rem; font-weight:700;">Classroom Map &amp; Geofence</h3>
          <p style="font-size:0.78rem; color:var(--text-muted);">${course.room || 'Classroom'} · Radius ${coords.radius}m · ${studentPoints.length} GPS point(s)</p>
        </div>
        <div style="display:flex; gap:0.4rem; flex-wrap:wrap;">
          <button class="btn btn-secondary btn-sm" onclick="window.mapController.useTeacherGPSForCourse('${course.id}')">Use My GPS</button>
        </div>
      </div>
    `;

    if (!this.ensureLeaflet()) {
      const temp = document.createElement('div');
      this.renderFallbackRadar(temp, {
        centerLat: coords.lat,
        centerLng: coords.lng,
        radiusM: coords.radius,
        points: studentPoints
      });
      container.innerHTML = headerHtml + temp.innerHTML;
      return;
    }

    container.innerHTML = headerHtml + `<div id="teacher-map-canvas" style="width:100%; height:280px; border-radius:14px; overflow:hidden; border:1px solid var(--glass-border);"></div>
      <div style="margin-top:0.6rem; display:flex; gap:0.5rem; align-items:center; flex-wrap:wrap; font-size:0.78rem;">
        <label style="color:var(--text-muted);">Lat: <input id="course-lat-input" class="form-input" style="width:105px; display:inline-block; padding:0.25rem 0.45rem; font-size:0.78rem;" value="${coords.lat.toFixed(5)}"></label>
        <label style="color:var(--text-muted);">Lng: <input id="course-lng-input" class="form-input" style="width:105px; display:inline-block; padding:0.25rem 0.45rem; font-size:0.78rem;" value="${coords.lng.toFixed(5)}"></label>
        <label style="color:var(--text-muted);">Radius(m): <input id="course-radius-input" class="form-input" style="width:72px; display:inline-block; padding:0.25rem 0.45rem; font-size:0.78rem;" type="number" min="10" max="500" value="${coords.radius}"></label>
        <button class="btn btn-primary btn-sm" onclick="window.mapController.saveCourseLocation('${course.id}')">Save Location</button>
      </div>`;

    const mapEl = document.getElementById('teacher-map-canvas');
    if (!mapEl || !window.L) return;

    if (!this.teacherMap) {
      this.teacherMap = window.L.map(mapEl, { zoomControl: true, scrollWheelZoom: false }).setView([coords.lat, coords.lng], 17);
      window.L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        attribution: '&copy; OpenStreetMap contributors'
      }).addTo(this.teacherMap);
      this.teacherLayerGroup = window.L.layerGroup().addTo(this.teacherMap);
    } else {
      // Rebind map if container was recreated in DOM
      if (this.teacherMap.getContainer() !== mapEl) {
        this.teacherMap.remove();
        this.teacherMap = null;
        this.teacherLayerGroup = null;
        return this.renderTeacherMap(courseId);
      }
    }

    this.teacherLayerGroup.clearLayers();
    this.teacherMap.setView([coords.lat, coords.lng], 17, { animate: false });

    // Classroom pin
    window.L.circle([coords.lat, coords.lng], {
      radius: coords.radius,
      color: '#10b981',
      fillColor: '#10b981',
      fillOpacity: 0.16,
      weight: 2
    }).addTo(this.teacherLayerGroup).bindPopup(`<strong>${course.room || 'Classroom'}</strong><br>Geofence: ${coords.radius}m`);

    window.L.marker([coords.lat, coords.lng]).addTo(this.teacherLayerGroup).bindPopup(`<strong>${course.code}</strong> Classroom`);

    studentPoints.forEach(pt => {
      window.L.circleMarker([pt.lat, pt.lng], {
        radius: 6,
        color: '#ffffff',
        weight: 2,
        fillColor: '#6366f1',
        fillOpacity: 0.95
      }).addTo(this.teacherLayerGroup).bindPopup(pt.label);
    });
  }

  saveCourseLocation(courseId) {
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
      { enableHighAccuracy: true, timeout: 8000 }
    );
  }

  renderStudentMap(courseId) {
    const container = document.getElementById('student-map-container');
    if (!container) return;
    const store = window.attendanceStore;
    const courses = store.getCourses();
    const course = (courseId && store.getCourseById(courseId)) || courses[0];
    if (!course) return;

    const coords = this.getCourseCoords(course);
    const pos = this.lastStudentPosition;
    const distInfo = pos
      ? `${Math.round(this.haversineMeters(pos.lat, pos.lng, coords.lat, coords.lng))}m from ${course.room || 'classroom'} (${this.haversineMeters(pos.lat, pos.lng, coords.lat, coords.lng) <= coords.radius ? 'Within Range' : 'Outside Range'})`
      : 'Click "Check My Location" to verify classroom range';

    const headerHtml = `
      <div style="display:flex; justify-content:space-between; align-items:center; gap:0.75rem; flex-wrap:wrap; margin-bottom:0.85rem;">
        <div>
          <h3 style="font-size:1.08rem; font-weight:700;">Classroom Location &amp; Range</h3>
          <p id="student-map-distance" style="font-size:0.78rem; color:var(--text-muted);">${distInfo}</p>
        </div>
        <button class="btn btn-secondary btn-sm" onclick="window.mapController.locateStudent('${course.id}')">Check My Location</button>
      </div>
    `;

    if (!this.ensureLeaflet()) {
      const temp = document.createElement('div');
      this.renderFallbackRadar(temp, {
        centerLat: coords.lat,
        centerLng: coords.lng,
        radiusM: coords.radius,
        studentPos: pos
      });
      container.innerHTML = headerHtml + temp.innerHTML;
      return;
    }

    container.innerHTML = headerHtml + `<div id="student-map-canvas" style="width:100%; height:250px; border-radius:14px; overflow:hidden; border:1px solid var(--glass-border);"></div>`;

    const mapEl = document.getElementById('student-map-canvas');
    if (!mapEl || !window.L) return;

    if (!this.studentMap) {
      this.studentMap = window.L.map(mapEl, { zoomControl: true, scrollWheelZoom: false }).setView([coords.lat, coords.lng], 17);
      window.L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        attribution: '&copy; OpenStreetMap contributors'
      }).addTo(this.studentMap);
      this.studentLayerGroup = window.L.layerGroup().addTo(this.studentMap);
    } else if (this.studentMap.getContainer() !== mapEl) {
      this.studentMap.remove();
      this.studentMap = null;
      this.studentLayerGroup = null;
      return this.renderStudentMap(courseId);
    }

    this.studentLayerGroup.clearLayers();
    this.studentMap.setView([coords.lat, coords.lng], 17, { animate: false });
    window.L.circle([coords.lat, coords.lng], {
      radius: coords.radius,
      color: '#10b981',
      fillColor: '#10b981',
      fillOpacity: 0.16,
      weight: 2
    }).addTo(this.studentLayerGroup).bindPopup(`<strong>${course.room || 'Classroom'}</strong> (${coords.radius}m radius)`);
    window.L.marker([coords.lat, coords.lng]).addTo(this.studentLayerGroup).bindPopup(`<strong>${course.code}</strong> ${course.title}`);

    if (pos) {
      window.L.circleMarker([pos.lat, pos.lng], {
        radius: 7,
        color: '#ffffff',
        weight: 2,
        fillColor: '#6366f1',
        fillOpacity: 0.95
      }).addTo(this.studentLayerGroup).bindPopup('Your current location');
    }
  }

  locateStudent(courseId) {
    if (!navigator.geolocation) {
      if (window.app) window.app.showToast('Geolocation is not supported in this browser.', 'error');
      return;
    }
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
      { enableHighAccuracy: true, timeout: 8000 }
    );
  }
}

window.MapController = MapController;
window.mapController = new MapController();
