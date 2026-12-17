const GAS_WEB_APP_URL = 'https://script.google.com/macros/s/AKfycbyzgar0fBEo35BdTn1UxGCGVWcYgC5jKbY9iRgnHVjI9usWlzYsqM8XZeMQQntEWN6Ojw/exec';

window.sharedFoodNotes = {};
window.sharedHospitalNotes = {};

let inputEl, clearBtn, verifyBtn, statusDiv, mapWrapper, historyContainer, historyList;

let map;
let marker;
let boundaryPolygon;
let boundaryBounds;
let geocoder;
let autocomplete;
let searchHistory = [];
let userLocation = null;
let currentEatsCategory = 'all';
let currentSearchedAddress = '';
let dispatchIntervalTimer = null;

const stmfdStations = [
    { unit: "146", lat: 38.2520, lng: -85.6441 },
    { unit: "147", lat: 38.2818, lng: -85.6322 },
    { unit: "148", lat: 38.2611, lng: -85.5898 },
    { unit: "149", lat: 38.2785, lng: -85.5841 }
];

document.addEventListener("DOMContentLoaded", () => {
    inputEl = document.getElementById('addressInput');
    clearBtn = document.getElementById('clearBtn');
    verifyBtn = document.getElementById('verifyBtn');
    statusDiv = document.getElementById('status');
    mapWrapper = document.getElementById('mapWrapper');
    historyContainer = document.getElementById('historyContainer');
    historyList = document.getElementById('historyList');

    if (inputEl) {
        inputEl.addEventListener('focus', function() { if (this.value) resetForm(); });
        inputEl.addEventListener('input', function() { clearBtn.style.display = this.value ? 'block' : 'none'; });
        inputEl.addEventListener('keydown', e => { if (e.key === 'Enter') verifyAddress(); });
    }

    const currentAppUrl = window.location.href.split('?')[0];
    const appUrlTextEl = document.getElementById('appUrlText');
    const qrCodeImgEl = document.getElementById('qrCodeImg');
    const smsShareBtnEl = document.getElementById('smsShareBtn');

    if (appUrlTextEl) appUrlTextEl.innerText = currentAppUrl;
    if (qrCodeImgEl) qrCodeImgEl.src = `https://api.qrserver.com/v1/create-qr-code/?size=250x250&data=${encodeURIComponent(currentAppUrl)}`;
    if (smsShareBtnEl) smsShareBtnEl.href = `sms:?body=${encodeURIComponent("Check out the STMFD SMART EMS App: " + currentAppUrl)}`;

    getUserGeolocation();
    renderRoutingHospitals();
    loadGoogleMaps();
    loadSharedNotes();
    
    initFastDispatchLoad();
    startDispatchAutoPolling();
    updateUniformDetermination();
    setInterval(updateUniformDetermination, 60000);
});

async function initProtocolsView() {
    const listEl = document.getElementById('protocolsList');
    const selectEl = document.getElementById('protocolCategorySelect');
    if (!listEl || !selectEl || typeof ProtocolService === 'undefined') return;

    try {
        await ProtocolService.load('./stmfd_protocols.json');

        if (selectEl.options.length === 1) {
            ProtocolService.getCategories().forEach(cat => {
                if (!cat.protocols || cat.protocols.length === 0) return;
                const opt = document.createElement('option');
                opt.value = cat.title;
                opt.textContent = cat.title;
                selectEl.appendChild(opt);
            });
        }

        renderProtocolsList();
    } catch (err) {
        console.error('Failed to load protocols:', err);
        listEl.innerHTML = `<div style="color:#9b2c2c; padding:12px; text-align:center;">Unable to load protocols (${err.message}).</div>`;
    }
}

function renderProtocolsList() {
    const listEl = document.getElementById('protocolsList');
    const detailEl = document.getElementById('protocolDetailView');
    const query = (document.getElementById('protocolSearchInput')?.value || '');
    const category = (document.getElementById('protocolCategorySelect')?.value || 'ALL');

    if (!listEl || typeof ProtocolService === 'undefined') return;
    if (detailEl) detailEl.style.display = 'none';
    listEl.style.display = '';

    const matches = ProtocolService.search(query, category);
    if (matches.length === 0) {
        listEl.innerHTML = `<div style="color:#718096; text-align:center; padding:15px;">No matching protocols found.</div>`;
        return;
    }

    listEl.innerHTML = matches.map(item => `
        <div class="er-card protocol-card" onclick="openProtocolDetail('${item.id}')">
            <div class="er-header-row">
                <div class="er-title-area">
                    <span>${item.title}</span>
                    <span class="protocol-category-tag">${item.category}</span>
                </div>
                <button class="nav-link-btn" type="button">Open</button>
            </div>
        </div>
    `).join('');
}

function openProtocolDetail(id) {
    const listEl = document.getElementById('protocolsList');
    const detailEl = document.getElementById('protocolDetailView');
    if (!detailEl || typeof ProtocolService === 'undefined') return;

    const item = ProtocolService.getAll().find(p => p.id === id);
    if (!item) return;

    const sectionHeaders = new Set([
        'Indications:',
        'Contraindications:',
        'Basic Care:',
        'Advanced Care:',
        'Advanced Care & Paramedic:',
        'Paramedic:',
        'Paramedic Care:',
        'Special Considerations:',
        'Dosage and administration',
        'Class'
    ]);

    const bodyHtml = item.content
        .split('\n')
        .map(line => line.trim())
        .filter(Boolean)
        .map(line => {
            if (sectionHeaders.has(line)) {
                return `<div class="protocol-section-heading">${line}</div>`;
            }
            return `<div class="protocol-line">${line}</div>`;
        })
        .join('');

    detailEl.innerHTML = `
        <div class="protocol-detail-card">
            <button type="button" class="note-toggle-btn" style="margin-bottom:10px;" onclick="closeProtocolDetail()">← Back to Protocols</button>
            <div class="protocol-category-tag">${item.category}</div>
            <div class="protocol-detail-title">${item.title}</div>
            <div>${bodyHtml}</div>
        </div>
    `;
    detailEl.style.display = 'block';
    if (listEl) listEl.style.display = 'none';
    detailEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

function closeProtocolDetail() {
    const listEl = document.getElementById('protocolsList');
    const detailEl = document.getElementById('protocolDetailView');
    if (detailEl) detailEl.style.display = 'none';
    if (listEl) listEl.style.display = '';
}

function calculateDistance(lat1, lon1, lat2, lon2) {
    const R = 3958.8;
    const dLat = (lat2 - lat1) * Math.PI / 180;
    const dLon = (lon2 - lon1) * Math.PI / 180;
    const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
              Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
              Math.sin(dLon / 2) * Math.sin(dLon / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return R * c;
}

function getUserGeolocation() {
    const locStatus = document.getElementById('locationStatus');
    const routingLocStatus = document.getElementById('routingLocationStatus');
    
    const updateStatusText = (html) => {
        if (locStatus) locStatus.innerHTML = html;
        if (routingLocStatus) routingLocStatus.innerHTML = html;
    };

    if ("geolocation" in navigator) {
        navigator.geolocation.getCurrentPosition(
            (position) => {
                userLocation = { lat: position.coords.latitude, lng: position.coords.longitude };
                updateStatusText(`<span>📍 Distance sorted from current GPS position</span>`);
                evaluateDestination();
                renderRoutingHospitals();
            },
            (error) => {
                userLocation = { lat: 38.2520, lng: -85.6441 };
                updateStatusText(`<span>📍 GPS unavailable. Distance sorted from St. Matthews St. 46</span>`);
                evaluateDestination();
                renderRoutingHospitals();
            },
            { enableHighAccuracy: true, timeout: 5000, maximumAge: 60000 }
        );
    } else {
        userLocation = { lat: 38.2520, lng: -85.6441 };
        updateStatusText(`<span>📍 Distance sorted from St. Matthews St. 46</span>`);
        evaluateDestination();
        renderRoutingHospitals();
    }
}

function updateUniformDetermination() {
    const badgeEl = document.getElementById('uniformBadge');
    if (!badgeEl) return;

    const now = new Date();
    const hours = now.getHours();
    const minutes = now.getMinutes();
    const currentTimeDecimal = hours + minutes / 60;

    const isNighttime = currentTimeDecimal >= 20 || currentTimeDecimal < 8;
    
    let heatExceededTime = null;
    const hourlyData = window.weatherHourlyData || [];
    
    for (let i = 0; i < hourlyData.length; i++) {
        const h = hourlyData[i];
        const fDate = new Date(h.forecast_time || h.time);
        const fHours = fDate.getHours();
        
        if (fHours >= 8 && fHours < 20) {
            const temp = parseFloat(h.temperature || h.temp) || 0;
            const feelsLike = parseFloat(h.feels_like_temperature || h.heat_index || temp) || temp;
            if (temp > 93 || feelsLike > 93) {
                heatExceededTime = fDate.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
                break;
            }
        }
    }

    let tshirtsAllowed = false;
    let reason = '';

    if (isNighttime) {
        tshirtsAllowed = true;
        reason = 'Night Hours (2000–0800)';
    } else if (heatExceededTime) {
        tshirtsAllowed = true;
        reason = `Forecast >93°F Reached at ${heatExceededTime}`;
    }

    if (tshirtsAllowed) {
        badgeEl.style.display = 'block';
        badgeEl.className = 'uniform-badge tshirts';
        badgeEl.innerHTML = `👕 <b>UNIFORM STATUS:</b> T-Shirts Authorized (${reason})`;
    } else {
        badgeEl.style.display = 'none';
    }
}

function renderRoutingHospitals() {
    const jeffersonGrid = document.getElementById('jeffersonErGrid');
    const outsideGrid = document.getElementById('outsideErGrid');
    if (!jeffersonGrid || !outsideGrid) return;

    let sortedHospitals = masterHospitals.map(hosp => {
        let dist = userLocation ? calculateDistance(userLocation.lat, userLocation.lng, hosp.lat, hosp.lng) : null;
        return { ...hosp, distance: dist };
    });

    if (userLocation) sortedHospitals.sort((a, b) => a.distance - b.distance);

    const jeffersonList = sortedHospitals.filter(h => h.region === 'jefferson');
    const outsideList = sortedHospitals.filter(h => h.region === 'outside');

    const createCardHtml = (hosp) => {
        let cardClass = "er-card";
        if (hosp.type === "peds") cardClass += " peds";
        if (hosp.type === "split") cardClass += " split-peds";
        
        const distText = hosp.distance !== null ? `<span class="dist-tag">(${hosp.distance.toFixed(1)} mi)</span>` : '';
        const existingNote = (window.sharedHospitalNotes && window.sharedHospitalNotes[hosp.id]) || '';
        const noteIndicator = existingNote ? ' 📝' : '';

        return `
            <div class="${cardClass}">
                <div class="er-header-row">
                    <div class="er-title-area">
                        <span>${hosp.name}${distText}${noteIndicator}</span>
                    </div>
                    <div style="display: flex; gap: 6px; flex-shrink: 0;">
                        <button class="note-toggle-btn" onclick="toggleHospitalNotes('hosp-${hosp.id}')">📝 Notes</button>
                        <button class="nav-link-btn" onclick="openNav(${hosp.lat}, ${hosp.lng})">MAP Nav</button>
                    </div>
                </div>
                <div id="hosp-notes-hosp-${hosp.id}" class="notes-section">
                    <input type="text" id="hosp-note-input-hosp-${hosp.id}" value="${existingNote}" placeholder="Add shared crew note (e.g. ambulance entrance tips)...">
                    <button class="web-link-btn" onclick="saveHospitalNote('${hosp.id}', document.getElementById('hosp-note-input-hosp-${hosp.id}').value)">💾 Save Note to Cloud</button>
                </div>
            </div>
        `;
    };

    jeffersonGrid.innerHTML = jeffersonList.map(createCardHtml).join('');
    outsideGrid.innerHTML = outsideList.map(createCardHtml).join('');
}

function updateEmergencyOptions() {
    const cat = document.getElementById('patientCategory').value;
    const select = document.getElementById('conditionSelect');
    select.innerHTML = '';

    const list = cat === 'adult' ? adultConditions : pedConditions;
    list.forEach(item => {
        const opt = document.createElement('option');
        opt.value = item.id;
        opt.innerText = item.title;
        select.appendChild(opt);
    });

    evaluateDestination();
}

function evaluateDestination() {
    const cat = document.getElementById('patientCategory').value;
    const condId = document.getElementById('conditionSelect').value;
    const list = cat === 'adult' ? adultConditions : pedConditions;
    const selected = list.find(x => x.id === condId);

    const resultPanel = document.getElementById('guidelineResult');
    if (!selected) {
        resultPanel.classList.remove('active');
        return;
    }

    resultPanel.classList.add('active');
    document.getElementById('resultCategory').innerText = cat === 'adult' ? 'Adult Emergency Category' : 'Pediatric Emergency Category';
    document.getElementById('resultTitle').innerText = selected.title;
    document.getElementById('resultDef').innerText = selected.def;

    const noteEl = document.getElementById('protocolNote');
    if (selected.note) {
        noteEl.style.display = 'block';
        noteEl.innerText = selected.note;
    } else {
        noteEl.style.display = 'none';
    }

    let capableList = selected.hospitalIds.map(id => {
        const hosp = masterHospitals.find(h => h.id === id);
        let dist = (hosp && userLocation) ? calculateDistance(userLocation.lat, userLocation.lng, hosp.lat, hosp.lng) : null;
        return { ...hosp, distance: dist };
    }).filter(h => h.name);

    if (userLocation) capableList.sort((a, b) => a.distance - b.distance);

    const hospContainer = document.getElementById('capableHospitals');
    hospContainer.innerHTML = '';
    
    capableList.forEach(hosp => {
        let cardClass = "er-card";
        if (hosp.type === "peds") cardClass += " peds";
        if (hosp.type === "split") cardClass += " split-peds";
        
        const distText = hosp.distance !== null ? `<span class="dist-tag">(${hosp.distance.toFixed(1)} mi)</span>` : '';
        const existingNote = (window.sharedHospitalNotes && window.sharedHospitalNotes[hosp.id]) || '';
        const noteIndicator = existingNote ? ' 📝' : '';

        const card = document.createElement('div');
        card.className = cardClass;
        card.innerHTML = `
            <div class="er-header-row">
                <div class="er-title-area">
                    <span>${hosp.name}${distText}${noteIndicator}</span>
                </div>
                <div style="display: flex; gap: 6px; flex-shrink: 0;">
                    <button class="note-toggle-btn" onclick="toggleHospitalNotes('triage-${hosp.id}')">📝 Notes</button>
                    <button class="nav-link-btn" onclick="openNav(${hosp.lat}, ${hosp.lng})">MAP Nav</button>
                </div>
            </div>
            <div id="hosp-notes-triage-${hosp.id}" class="notes-section">
                <input type="text" id="hosp-note-input-triage-${hosp.id}" value="${existingNote}" placeholder="Add shared crew note (e.g. ambulance entrance tips)...">
                <button class="web-link-btn" onclick="saveHospitalNote('${hosp.id}', document.getElementById('hosp-note-input-triage-${hosp.id}').value)">💾 Save Note to Cloud</button>
            </div>
        `;
        hospContainer.appendChild(card);
    });
}

function initFastDispatchLoad() {
    const cachedData = localStorage.getItem('cached_firstdue_dispatches');
    if (cachedData) {
        try {
            const parsed = JSON.parse(cachedData);
            renderDispatchList(parsed);
            const statusEl = document.getElementById('dispatchRefreshStatus');
            if (statusEl) statusEl.innerText = 'Loaded from cache (syncing...)';
        } catch (e) {}
    }
}

async function fetchRecentDispatches() {
    const statusEl = document.getElementById('dispatchRefreshStatus');
    if (statusEl && !localStorage.getItem('cached_firstdue_dispatches')) {
        statusEl.innerText = 'Syncing...';
    }

    try {
        const response = await fetch(`${GAS_WEB_APP_URL}?action=get_dispatches`, { redirect: 'follow' });
        if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
        const data = await response.json();

        if (data.status === 'error' || data.error) {
            console.error('FirstDue Proxy Error:', data.message || data.error);
            if (statusEl) statusEl.innerText = 'Sync error';
            return;
        }

        let calls = [];
        if (Array.isArray(data)) {
            calls = data;
        } else if (typeof data === 'object' && data !== null) {
            calls = data.calls || data.dispatches || data.data || data.incidents || data.events || [];
        }

        if (calls.length > 0) {
            localStorage.setItem('cached_firstdue_dispatches', JSON.stringify(calls));
        }

        renderDispatchList(data);
        if (statusEl) statusEl.innerText = `Updated: ${new Date().toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'})}`;
    } catch (err) {
        console.error('Failed to pull FirstDue dispatches:', err);
        if (statusEl) statusEl.innerText = 'Sync error (using cache)';
    }
}

function renderDispatchList(data) {
    const container = document.getElementById('recentDispatchesList');
    if (!container) return;

    let calls = [];
    if (Array.isArray(data)) {
        calls = data;
    } else if (typeof data === 'object' && data !== null) {
        calls = data.calls || data.dispatches || data.data || data.incidents || data.events || [];
    }

    const allowedUnits = ['M146', 'M147', 'M148', 'M149', 'M146G', 'M147G', 'M148G', 'MB46', 'FB46'];

    const filteredCalls = calls.filter(call => {
        let unitsArray = [];
        if (Array.isArray(call.dispatch_unit_codes)) {
            unitsArray = call.dispatch_unit_codes;
        } else if (Array.isArray(call.unit_codes)) {
            unitsArray = call.unit_codes;
        } else if (typeof call.unit === 'string') {
            unitsArray = [call.unit];
        } else if (typeof call.assigned_units === 'string') {
            unitsArray = call.assigned_units.split(',');
        }

        return unitsArray.some(u => allowedUnits.includes(u.trim().toUpperCase()));
    });

    const recentTen = filteredCalls.slice(0, 10);

    if (recentTen.length === 0) {
        container.innerHTML = '<div style="font-size:12px; color:#718096; padding:10px; text-align:center;">No recent calls for M146, M147, M148, M149, MB46, or FB46.</div>';
        return;
    }

    container.innerHTML = recentTen.map(call => {
        const rawAddress = call.address || call.location || call.incident_address || call.street_address || 'Unknown Address';
        const city = call.city ? `, ${call.city}` : '';
        const fullAddress = `${rawAddress}${city}`;
        
        let businessName = call.business_name || call.location_name || call.premise_name || call.place_name || call.location_title || '';
        if (!businessName && call.location && typeof call.location === 'object') {
            businessName = call.location.name || call.location.business_name || '';
        }

        const callType = call.type || call.incident_type_code || call.description || call.nature || 'Dispatch Call';
        
        let rawBeat = call.cad_beat || call.beat || call.beat_district || call.reporting_beat || call.grid || call.box_area || call.sector || '';
        
        if (!rawBeat) {
            const beatMatch = (fullAddress + ' ' + callType).match(/\b(BEAT\s*\d{2,4}|SE\d{2,3}|SECTOR\s*\d{2,3}|BOX\s*\d{2,4})\b/i);
            if (beatMatch) rawBeat = beatMatch[0];
        }

        let beatBadge = '';
        if (rawBeat) {
            let cleanBeat = rawBeat.toString().trim().toUpperCase();
            if (/^\d+$/.test(cleanBeat)) {
                cleanBeat = 'BEAT ' + cleanBeat;
            } else if (!cleanBeat.startsWith('SE') && !cleanBeat.startsWith('BEAT')) {
                cleanBeat = 'BEAT ' + cleanBeat;
            }
            beatBadge = `<span style="background-color: #003366; color: #ffffff; font-size: 11px; font-weight: bold; padding: 2px 6px; border-radius: 4px; margin-left: 6px;">${cleanBeat}</span>`;
        }

        let businessBadge = '';
        if (businessName) {
            businessBadge = `<span style="display: block; font-size: 13px; font-weight: bold; color: #9b2c2c; margin-top: 2px;">🏢 ${businessName}</span>`;
        }

        const units = Array.isArray(call.unit_codes) && call.unit_codes.length > 0 
            ? call.unit_codes.join(', ') 
            : (call.unit || call.assigned_units || call.dispatch_units || '');

        const timeStr = call.created_at || call.dispatch_time ? 
            new Date(call.created_at || call.dispatch_time).toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'}) : '';

        const rawLat = parseFloat(call.latitude || call.lat || (call.location && call.location.lat));
        const rawLng = parseFloat(call.longitude || call.lng || call.lon || (call.location && call.location.lng));
        const hasCoords = !isNaN(rawLat) && !isNaN(rawLng);

        const clickHandler = hasCoords 
            ? `verifyDispatchCoords(${rawLat}, ${rawLng}, '${fullAddress.replace(/'/g, "\\'")}')`
            : `selectDispatchAddress('${fullAddress.replace(/'/g, "\\'")}')`;

        const locationTag = hasCoords ? `<span style="color:#2b6cb0; font-size:11px; font-weight:600; margin-left:4px;">📍 GPS Pin</span>` : '';

        return `
            <div class="er-card" style="margin-bottom: 6px; padding: 10px; background-color: #f8fafc; border-left: 4px solid #3182ce;">
                <div class="er-header-row">
                    <div class="er-title-area">
                        <strong style="color: #003366; font-size: 14px;">${callType}</strong>${beatBadge}${locationTag}
                        ${businessBadge}
                        <span style="display: block; font-size: 13px; color: #2d3748; margin-top: 3px;">${fullAddress}</span>
                        <span class="station-subtitle" style="display: block; font-size: 11px; color: #718096; margin-top: 2px;">
                            ${units ? 'Unit: ' + units + ' | ' : ''}${timeStr}
                        </span>
                    </div>
                    <button class="action-btn" style="padding: 6px 12px; font-size: 12px; flex-shrink: 0;" onclick="${clickHandler}">
                        Verify
                    </button>
                </div>
            </div>
        `;
    }).join('');
}

function verifyDispatchCoords(lat, lng, fallbackLabel) {
    if (typeof google !== 'undefined' && google.maps && map) {
        const latLng = new google.maps.LatLng(lat, lng);
        map.setCenter(latLng);
        map.setZoom(16);

        if (marker) marker.setMap(null);
        marker = new google.maps.Marker({
            position: latLng,
            map: map,
            animation: google.maps.Animation.DROP,
            title: fallbackLabel
        });

        statusDiv.className = 'loading';
        statusDiv.style.display = 'block';
        statusDiv.innerHTML = '📍 Evaluating exact coordinates against boundary...';
        currentSearchedAddress = fallbackLabel;

        const isInside = google.maps.geometry.poly.containsLocation(latLng, boundaryPolygon);
        const dirBtnHtml = `<br><button class="dir-btn-inline" onclick="openNav(${lat}, ${lng})">MAP Get Directions to Pin</button>`;

        if (isInside) {
            statusDiv.className = 'inside';
            statusDiv.style.display = 'block';
            statusDiv.innerHTML = `✅ IN DISTRICT: Location (${fallbackLabel}) is WITHIN coverage area.${dirBtnHtml}`;
            addHistoryEntry(fallbackLabel, 'in-district', 'In District');
        } else {
            statusDiv.className = 'outside';
            statusDiv.style.display = 'block';
            statusDiv.innerHTML = `❌ OUT OF DISTRICT: Checking agency...${dirBtnHtml}`;

            fetchOutsideAgencyName(lat, lng).then(agency => {
                statusDiv.innerHTML = `❌ OUT OF DISTRICT: Location is in <b>${agency}</b>.${dirBtnHtml}`;
            });

            addHistoryEntry(fallbackLabel, 'out-district', 'Out of District');
        }
    } else {
        selectDispatchAddress(fallbackLabel);
    }
}

function selectDispatchAddress(address) {
    if (inputEl) {
        inputEl.value = address;
        clearBtn.style.display = 'block';
        verifyAddress();
    }
}

function startDispatchAutoPolling() {
    fetchRecentDispatches();
    if (dispatchIntervalTimer) clearInterval(dispatchIntervalTimer);
    
    dispatchIntervalTimer = setInterval(fetchRecentDispatches, 10000);

    document.addEventListener("visibilitychange", () => {
        if (!document.hidden) {
            fetchRecentDispatches();
        }
    });
}

function pickRandomRestaurant() {
    const resultCard = document.getElementById('randomResult');
    const nameEl = document.getElementById('randomName');
    const noteEl = document.getElementById('randomNote');
    const navBtn = document.getElementById('randomNavBtn');
    const googleBtn = document.getElementById('randomGoogleBtn');
    const webBtn = document.getElementById('randomWebBtn');

    resultCard.style.display = 'block';
    nameEl.innerText = 'Spinning... 🎲';
    noteEl.style.display = 'none';
    noteEl.innerText = '';

    let counter = 0;
    const interval = setInterval(() => {
        const tempIdx = Math.floor(Math.random() * restaurantList.length);
        nameEl.innerText = restaurantList[tempIdx];
        counter++;
        if (counter > 12) {
            clearInterval(interval);
            const finalIdx = Math.floor(Math.random() * restaurantList.length);
            const picked = restaurantList[finalIdx];
            nameEl.innerText = picked;
            
            const noteText = window.sharedFoodNotes && window.sharedFoodNotes[picked];
            if (noteText) {
                noteEl.style.display = 'block';
                noteEl.innerText = '📝 Note: ' + noteText;
            } else {
                noteEl.style.display = 'none';
            }

            navBtn.onclick = () => openNavAddress(picked + ', Louisville, KY');
            googleBtn.onclick = () => openWebSearch(picked + ' Louisville KY');
            webBtn.onclick = () => openWebSearch(picked + ' Louisville KY order menu');
        }
    }, 80);
}

function setCategoryFilter(cat, btnEl) {
    currentEatsCategory = cat;
    document.querySelectorAll('.pill-btn').forEach(b => b.classList.remove('active'));
    if (btnEl) btnEl.classList.add('active');
    filterRestaurants();
}

function filterRestaurants() {
    const grid = document.getElementById('restaurantGrid');
    const searchInputEl = document.getElementById('eatsSearchInput');
    const totalCountEl = document.getElementById('totalCount');
    if (totalCountEl) totalCountEl.innerText = restaurantList.length;

    if (!grid || !searchInputEl) return;
    
    const query = (searchInputEl.value || '').toLowerCase();

    const categoryKeywords = {
        'pizza': ['pizza', 'bearnos', 'boombozz', 'diorio', 'jet', 'papa json', 'pizzaville', 'redbrick', 'coals', 'blaze', 'saints', 'impellizzeri', 'craft house'],
        'mexican': ['mexican', 'taco', 'nopal', 'tarasco', 'condado', 'aztecas', 'cocina', 'tres amigos', 'limón', 'limon', 'bandido', 'chuy', 'felipe', 'las maria', 'salsarita', 'qdoba', 'chipotle', 'mariachi', 'guanajuato'],
        'bbq': ['barbeque', 'bbq', 'momma', 'city barbeque', 'mission bbq', 'charcoal', 'pickles & bbq', 'kupbop'],
        'burgers': ['burger', 'smashburger', 'white castle', 'wendy', 'mcdonald', 'five guys', 'red robin', 'cousins', 'drake', 'jack in the box', 'jaggers', 'charleys'],
        'asian': ['thai', 'asahi', 'china', 'ginza', 'jade palace', 'lemongrass', 'nam nam', 'oriental house', 'p.f. chang', 'panda express', 'pho', 'sakura', 'simply thai', 'tokyo', 'togo sushi', 'wasabi', 'bahn thai', 'jasmin', 'hiko-A-mon', 'choi', 'ruby thai'],
        'breakfast': ['cafe', 'coffee', 'bagel', 'biscuit belly', 'bruegger', 'con huevos', 'dunkin', 'first watch', 'heine', 'highland morning', 'ihop', 'wild eggs', 'waffle house', 'cinnaholic', 'donut', 'plehn', 'bakery', 'eats', 'paris baguette', 'north lime', 'starving artists', 'bamboo', 'cinnabon', 'nothing bundt', 'sunergos', 'graeter', 'comfy cow', 'deli', 'fruit', 'blossom', 'elderberry', 'half-peach', 'crumbl', 'panaderia', 'tortilleria', 'supermercado', 'carniceria', 'baskin-robbins']
    };

    const filtered = restaurantList.filter(name => {
        const lowerName = name.toLowerCase();
        const matchesQuery = lowerName.includes(query);
        if (!matchesQuery) return false;
        if (currentEatsCategory === 'all') return true;
        const keywords = categoryKeywords[currentEatsCategory] || [];
        return keywords.some(kw => lowerName.includes(kw));
    });

    if (filtered.length === 0) {
        grid.innerHTML = `<div style="color: #718096; text-align: center; padding: 15px; grid-column: 1 / -1;">No matching places found. Try another search!</div>`;
        return;
    }

    grid.innerHTML = filtered.map(name => {
        const safeName = name.replace(/[^a-zA-Z0-9]/g, '_');
        const existingNote = (window.sharedFoodNotes && window.sharedFoodNotes[name]) || '';
        const noteIndicator = existingNote ? ' 📝' : '';
        
        return `
            <div class="er-card">
                <div class="er-header-row">
                    <div class="er-title-area">
                        <span>${name}${noteIndicator}</span>
                    </div>
                    <div style="display: flex; gap: 4px; flex-shrink: 0;">
                        <button class="note-toggle-btn" onclick="toggleFoodNotes('${safeName}')">📝 Notes</button>
                        <button class="google-link-btn" onclick="openWebSearch('${name.replace(/'/g, "\\'")}, Louisville KY')">🔍 Google</button>
                        <button class="nav-link-btn" onclick="openNavAddress('${name.replace(/'/g, "\\'")}, Louisville, KY')">MAP Nav</button>
                    </div>
                </div>
                <div id="food-notes-${safeName}" class="notes-section">
                    <input type="text" id="food-note-input-${safeName}" value="${existingNote}" placeholder="Add shared crew note (e.g. fast delivery, parking tip)...">
                    <button class="web-link-btn" onclick="saveFoodNote('${name.replace(/'/g, "\\'")}', document.getElementById('food-note-input-${safeName}').value)">💾 Save Note to Cloud</button>
                </div>
            </div>
        `;
    }).join('');
}

async function loadSharedNotes() {
    try {
        const response = await fetch(GAS_WEB_APP_URL);
        const data = await response.json();
        window.sharedFoodNotes = (data.record && data.record.notes) || data.notes || {};
        window.sharedHospitalNotes = (data.record && data.record.hospitalNotes) || data.hospitalNotes || {};
        filterRestaurants();
        renderRoutingHospitals();
    } catch (err) {
        console.error('Failed to load shared notes', err);
    }
}

async function saveFoodNote(restaurantName, noteText) {
    if (!window.sharedFoodNotes) window.sharedFoodNotes = {};
    window.sharedFoodNotes[restaurantName] = noteText;

    try {
        const response = await fetch(GAS_WEB_APP_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'text/plain;charset=utf-8' },
            body: JSON.stringify({ 
                notes: window.sharedFoodNotes, 
                hospitalNotes: window.sharedHospitalNotes 
            })
        });
        
        if (response.ok) alert('Food note saved to cloud!');
    } catch (err) {
        console.error('Failed to save food note', err);
    }
}

async function saveHospitalNote(hospId, noteText) {
    if (!window.sharedHospitalNotes) window.sharedHospitalNotes = {};
    window.sharedHospitalNotes[hospId] = noteText;

    try {
        const response = await fetch(GAS_WEB_APP_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'text/plain;charset=utf-8' },
            body: JSON.stringify({ 
                notes: window.sharedFoodNotes, 
                hospitalNotes: window.sharedHospitalNotes 
            })
        });
        
        if (response.ok) {
            alert('Hospital note saved and shared with the crew!');
            renderRoutingHospitals();
            if (document.getElementById('guidelinesTab').classList.contains('active')) {
                evaluateDestination();
            }
        }
    } catch (err) {
        console.error('Failed to save hospital note', err);
    }
}

function toggleFoodNotes(id) {
    const panel = document.getElementById(`food-notes-${id}`);
    if (panel) panel.classList.toggle('active');
}

function toggleHospitalNotes(compoundId) {
    const panel = document.getElementById(`hosp-notes-${compoundId}`);
    if (panel) panel.classList.toggle('active');
}

if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
        navigator.serviceWorker.register('./sw.js').catch(err => console.log('SW registration failed: ', err));
    });
}

function copyAppUrl() {
    const currentAppUrl = window.location.href.split('?')[0];
    navigator.clipboard.writeText(currentAppUrl).then(() => {
        alert('App link copied to clipboard!');
    });
}

function switchTab(tab) {
    document.querySelectorAll('.tab-btn').forEach(btn => btn.classList.remove('active'));
    document.querySelectorAll('.tab-content').forEach(content => content.classList.remove('active'));

    const activeBtn = document.querySelector(`.tab-btn[data-tab="${tab}"]`);
    if (activeBtn) activeBtn.classList.add('active');

    const tabEl = document.getElementById(tab + 'Tab');
    if (tabEl) tabEl.classList.add('active');

    if (tab === 'verifier') {
        if (!userLocation) getUserGeolocation();
        if (map && boundaryBounds) map.fitBounds(boundaryBounds);
    } else if (tab === 'protocols') {
        initProtocolsView();
    } else if (tab === 'guidelines') {
        if (!userLocation) getUserGeolocation();
        updateEmergencyOptions();
    } else if (tab === 'routing') {
        if (!userLocation) getUserGeolocation();
        renderRoutingHospitals();
    } else if (tab === 'eats') {
        loadSharedNotes();
    }
}

function resetForm() {
    if (inputEl) inputEl.value = '';
    if (clearBtn) clearBtn.style.display = 'none';
    if (statusDiv) {
        statusDiv.className = '';
        statusDiv.style.display = 'none';
        statusDiv.innerHTML = '';
    }
    if (marker) { marker.setMap(null); marker = null; }
    if (map && boundaryBounds) map.fitBounds(boundaryBounds);
}

function addHistoryEntry(address, statusClass, badgeText) {
    searchHistory = searchHistory.filter(item => item.address.toLowerCase() !== address.toLowerCase());
    searchHistory.unshift({ address, statusClass, badgeText });
    if (searchHistory.length > 10) searchHistory.pop();
    renderHistory();
}

function renderHistory() {
    if (!historyContainer || !historyList) return;
    if (searchHistory.length === 0) {
        historyContainer.style.display = 'none';
        historyList.innerHTML = '';
        return;
    }
    if (document.getElementById('verifierTab').classList.contains('active')) {
        historyContainer.style.display = 'block';
    }
    historyList.innerHTML = searchHistory.map(item => `
        <li class="history-item">
            <span class="history-address" title="${item.address}">${item.address}</span>
            <span class="badge ${item.statusClass}">${item.badgeText}</span>
        </li>
    `).join('');
}

function clearHistory() {
    searchHistory = [];
    renderHistory();
}

function openNav(lat, lng) {
    const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || 
                (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    let navUrl = isIOS ? `maps://maps.apple.com/?daddr=${lat},${lng}&dirflg=d` : `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}&travelmode=driving`;
    window.open(navUrl, '_blank');
}

function openNavAddress(address) {
    const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || 
                (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const encodedAddress = encodeURIComponent(address);
    let navUrl = isIOS ? `maps://maps.apple.com/?daddr=${encodedAddress}&dirflg=d` : `https://www.google.com/maps/dir/?api=1&destination=${encodedAddress}&travelmode=driving`;
    window.open(navUrl, '_blank');
}

function openWebSearch(query) {
    window.open(`https://www.google.com/search?q=${encodeURIComponent(query)}`, '_blank');
}

function loadGoogleMaps() {
    const script = document.createElement("script");
    script.src = "https://maps.googleapis.com/maps/api/js?key=AIzaSyBCnFOrSS9cHJjJOKQ8Nsp0unHZs_IsYu0&libraries=geometry,places&callback=initMap&loading=async";
    script.async = true;
    script.defer = true;
    document.head.appendChild(script);
}

window.initMap = function() {
    map = new google.maps.Map(document.getElementById('map'), {
        zoom: 12,
        center: { lat: 38.2500, lng: -85.6500 },
        disableDefaultUI: true,
        zoomControl: true,
        gestureHandling: 'greedy'
    });

    geocoder = new google.maps.Geocoder();

    const louisvilleBounds = new google.maps.LatLngBounds(
        new google.maps.LatLng(38.0000, -85.9500),
        new google.maps.LatLng(38.4500, -85.3500)
    );

    autocomplete = new google.maps.places.Autocomplete(inputEl, {
        bounds: louisvilleBounds,
        strictBounds: false,
        componentRestrictions: { country: 'us' },
        fields: ['formatted_address', 'geometry']
    });

    autocomplete.addListener('place_changed', function() {
        const place = autocomplete.getPlace();
        if (place && place.formatted_address) {
            inputEl.value = place.formatted_address;
            clearBtn.style.display = 'block';
            verifyAddress();
        }
    });

    map.data.addGeoJson(geojsonData);
    map.data.setStyle(function(feature) {
        return {
            fillColor: feature.getProperty('fill') || '#003366',
            fillOpacity: feature.getProperty('fill-opacity') || 0.25,
            strokeColor: feature.getProperty('stroke') || '#003366',
            strokeWeight: feature.getProperty('stroke-width') || 2,
            strokeOpacity: feature.getProperty('stroke-opacity') || 1
        };
    });

    const ring = geojsonData.features[0].geometry.coordinates[0];
    const path = ring.map(coord => ({ lat: coord[1], lng: coord[0] }));
    boundaryPolygon = new google.maps.Polygon({ paths: path });

    boundaryBounds = new google.maps.LatLngBounds();
    path.forEach(pt => boundaryBounds.extend(pt));
    map.fitBounds(boundaryBounds);

    map.addListener('click', function(e) { handleMapClick(e.latLng); });
    map.data.addListener('click', function(e) { handleMapClick(e.latLng); });
};

async function fetchOutsideAgencyName(lat, lng) {
    try {
        const baseUrl = "https://gis.lojic.org/maps/rest/services/LojicSolutions/OpenDataPublicSafety/MapServer/1/query";
        const params = new URLSearchParams({
            geometry: `${lng},${lat}`,
            geometryType: "esriGeometryPoint",
            spatialRel: "esriSpatialRelIntersects",
            inSR: "4326",
            outFields: "*",
            f: "json"
        });
        
        const res = await fetch(`${baseUrl}?${params.toString()}`);
        if (!res.ok) throw new Error(`HTTP error! status: ${res.status}`);
        
        const data = await res.json();
        if (data.features && data.features.length > 0) {
            const attrs = data.features[0].attributes || {};
            return attrs.JCFD_DIST || attrs.NAME || attrs.DISTRICT || attrs.FD_NAME || attrs.COMPANY || attrs.AGENCY || attrs.LABEL || 'Outside District';
        }
    } catch(e) {
        console.error("LOJIC lookup error:", e);
    }
    return 'Outside District';
}

function getHighwayLabelForCoords(lat, lng) {
    if (lat >= 38.230 && lat <= 38.290 && lng >= -85.670 && lng <= -85.570) {
        return "Henry Watterson Expy (I-264)";
    }
    return null;
}

function handleMapClick(latLng) {
    if (marker) marker.setMap(null);
    marker = new google.maps.Marker({
        position: latLng,
        map: map,
        animation: google.maps.Animation.DROP,
        title: "Selected Location"
    });

    statusDiv.className = 'loading';
    statusDiv.style.display = 'block';
    statusDiv.innerHTML = '📍 Reverse-geocoding dropped pin...';

    const lat = latLng.lat();
    const lng = latLng.lng();
    const highwayOverride = getHighwayLabelForCoords(lat, lng);

    geocoder.geocode({ location: latLng }, function(results, status) {
        let displayAddress = '';

        if (highwayOverride) {
            displayAddress = `${highwayOverride}, Louisville, KY`;
        } else if (status === 'OK' && results[0]) {
            displayAddress = results[0].formatted_address;
        } else {
            displayAddress = `Coordinates: ${lat.toFixed(5)}, ${lng.toFixed(5)}`;
        }

        inputEl.value = displayAddress;
        clearBtn.style.display = 'block';
        currentSearchedAddress = displayAddress;

        const isInside = google.maps.geometry.poly.containsLocation(latLng, boundaryPolygon);
        const dirBtnHtml = `<br><button class="dir-btn-inline" onclick="openNav(${lat}, ${lng})">MAP Get Directions to Dropped Pin</button>`;

        if (isInside) {
            statusDiv.className = 'inside';
            statusDiv.style.display = 'block';
            statusDiv.innerHTML = `✅ IN DISTRICT: Dropped pin (${displayAddress}) is WITHIN coverage area.${dirBtnHtml}`;
            addHistoryEntry(displayAddress, 'in-district', 'In District');
        } else {
            statusDiv.className = 'outside';
            statusDiv.style.display = 'block';
            statusDiv.innerHTML = `❌ OUT OF DISTRICT: Checking agency...${dirBtnHtml}`;

            fetchOutsideAgencyName(lat, lng).then(agency => {
                statusDiv.innerHTML = `❌ OUT OF DISTRICT: Dropped pin is in <b>${agency}</b>.${dirBtnHtml}`;
            });

            addHistoryEntry(displayAddress, 'out-district', 'Out of District');
        }
    });
}

function parseInterstateMileMarker(inputStr) {
    const text = inputStr.toUpperCase();
    if (text.includes('I-264') || text.includes('WATTERSON') || text.includes('I-64')) {
        const mmMatch = text.match(/MM\s*(\d+)/) || text.match(/MILE\s*MARKER\s*(\d+)/) || text.match(/(\d+)\s*MM/);
        if (mmMatch) {
            const mm = parseInt(mmMatch[1]);
            const highway = text.includes('I-64') ? 'I-64' : 'I-264';
            return {
                isInterstate: true,
                highway: highway,
                mileMarker: mm,
                formatted: `${highway} at Mile Marker ${mm}, Louisville, KY`
            };
        }
    }
    return { isInterstate: false };
}

function verifyAddress() {
    const rawInput = inputEl.value.trim();

    if (!rawInput) {
        statusDiv.className = 'outside';
        statusDiv.style.display = 'block';
        statusDiv.innerHTML = '⚠️ Please enter an address to verify.';
        return;
    }

    const interstateCheck = parseInterstateMileMarker(rawInput);
    const address = interstateCheck.isInterstate ? interstateCheck.formatted : rawInput;

    verifyBtn.disabled = true;
    statusDiv.className = 'loading';
    statusDiv.style.display = 'block';
    statusDiv.innerHTML = '🔍 Checking address...';

    const searchAddress = address.toLowerCase().includes('ky') || address.toLowerCase().includes('kentucky') 
        ? address 
        : `${address}, Louisville, KY`;

    geocoder.geocode({ address: searchAddress }, function(results, status) {
        verifyBtn.disabled = false;

        if (status === 'OK' && results[0]) {
            const location = results[0].geometry.location;
            const formattedAddress = results[0].formatted_address;
            currentSearchedAddress = formattedAddress;
            const isInside = google.maps.geometry.poly.containsLocation(location, boundaryPolygon);

            const dirBtnHtml = `<br><button class="dir-btn-inline" onclick="openNav(${location.lat()}, ${location.lng()})">MAP Get Directions to Address</button>`;

            if (isInside) {
                statusDiv.className = 'inside';
                statusDiv.style.display = 'block';
                statusDiv.innerHTML = '✅ IN DISTRICT: Address is WITHIN coverage area.' + dirBtnHtml;
                addHistoryEntry(formattedAddress, 'in-district', 'In District');
            } else {
                statusDiv.className = 'outside';
                statusDiv.style.display = 'block';
                statusDiv.innerHTML = '❌ OUT OF DISTRICT: Checking agency...' + dirBtnHtml;

                fetchOutsideAgencyName(location.lat(), location.lng()).then(agency => {
                    statusDiv.innerHTML = `❌ OUT OF DISTRICT: Address is in <b>${agency}</b>.` + dirBtnHtml;
                });

                addHistoryEntry(formattedAddress, 'out-district', 'Out of District');
            }

            if (marker) marker.setMap(null);
            marker = new google.maps.Marker({ position: location, map: map, title: address });
            map.setCenter(location);
            map.setZoom(15);
        } else {
            statusDiv.className = 'outside';
            statusDiv.style.display = 'block';
            statusDiv.innerHTML = '❌ Address not found. Check spelling or street number.';
            addHistoryEntry(address, 'not-found', 'Not Found');
        }
    });
}
