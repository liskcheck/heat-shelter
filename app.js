// =====================================================
//  app.js — 수원 폭염 쉼터 모니터링 메인 로직
//  레이어 1 (파란핀): 구글시트 "쉼터목록" 탭 → 무더위쉼터 위치
//  레이어 2 (색상핀): 구글시트 "신고데이터" 탭 → 시민 신고
// =====================================================

let map, reports = [], shelters = [];
let reportMarkers = [], shelterMarkers = [];
let selStatus = '', selStar = 0, selEmoji = '';
let currentFilter = 'all';

const FEEDBACK = ['','😤 매우 불만족','😞 불만족','😐 보통이에요','😊 만족해요','🤩 매우 만족!'];

const STATUS_MAP = {
  broken: { label:'파손',   color:'#D93025', pillClass:'pill-broken' },
  ok:     { label:'정상',   color:'#1E8E3E', pillClass:'pill-ok'     },
  off:    { label:'미작동', color:'#E07B00', pillClass:'pill-off'    },
};
const TYPE_CLASS = {
  '그늘막':'type-shade', '쿨링포그':'type-fog',
  '무더위쉼터':'type-shelter', '그늘나무/녹지':'type-tree',
};

// ── 초기화 ──────────────────────────────────────────
document.addEventListener('DOMContentLoaded', () => {
  initMap();
  loadAll();
  if (CONFIG.AUTO_REFRESH_MS > 0) setInterval(loadAll, CONFIG.AUTO_REFRESH_MS);
  checkConfig();
});

function checkConfig() {
  if (CONFIG.APPS_SCRIPT_URL === 'YOUR_APPS_SCRIPT_WEB_APP_URL_HERE') {
    document.getElementById('config-notice').style.display = 'block';
    showToast('⚙️ config.js에 Apps Script URL을 입력해주세요', 'error', 5000);
  }
}

async function loadAll() {
  showLoading(true);
  await Promise.all([loadShelters(), loadReports()]);
  showLoading(false);
  document.getElementById('last-sync').textContent = '최근 갱신: ' + new Date().toLocaleTimeString('ko-KR');
}

// ── 지도 초기화 ──────────────────────────────────────
function initMap() {
  map = L.map('map').setView(CONFIG.MAP_CENTER, CONFIG.MAP_ZOOM);
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    attribution:'© OpenStreetMap contributors', maxZoom:19,
  }).addTo(map);

  const legend = L.control({ position:'bottomleft' });
  legend.onAdd = () => {
    const d = L.DomUtil.create('div');
    d.style.cssText = 'background:#fff;padding:10px 14px;border-radius:8px;border:1px solid #e0e0e0;font-size:12px;font-family:Noto Sans KR,sans-serif;line-height:2;box-shadow:0 1px 4px rgba(0,0,0,.1)';
    d.innerHTML = `<div style="font-weight:700;color:#3C4043;margin-bottom:2px">지도 범례</div>
      <div><span style="display:inline-block;width:11px;height:11px;border-radius:50%;background:#1A6FBF;margin-right:6px;vertical-align:middle"></span>무더위쉼터 위치</div>
      <div><span style="display:inline-block;width:11px;height:11px;border-radius:50%;background:#D93025;margin-right:6px;vertical-align:middle"></span>파손 신고</div>
      <div><span style="display:inline-block;width:11px;height:11px;border-radius:50%;background:#E07B00;margin-right:6px;vertical-align:middle"></span>미작동 신고</div>
      <div><span style="display:inline-block;width:11px;height:11px;border-radius:50%;background:#1E8E3E;margin-right:6px;vertical-align:middle"></span>정상 신고</div>`;
    return d;
  };
  legend.addTo(map);
}

// ── 레이어 1: 무더위쉼터 위치 (파란핀) ──────────────
async function loadShelters() {
  if (CONFIG.APPS_SCRIPT_URL === 'YOUR_APPS_SCRIPT_WEB_APP_URL_HERE') {
    shelters = getDemoShelters();
  } else {
    try {
      const res  = await fetch(`${CONFIG.APPS_SCRIPT_URL}?action=getShelters`);
      const json = await res.json();
      if (json.status === 'ok') shelters = json.data;
    } catch(e) { console.error('쉼터 로드 실패:', e); }
  }
  renderShelterMarkers();
}

function renderShelterMarkers() {
  shelterMarkers.forEach(m => map.removeLayer(m));
  shelterMarkers = [];
  shelters.forEach(s => {
    if (!s.lat || !s.lng) return;
    const icon = L.divIcon({
      html:`<svg xmlns="http://www.w3.org/2000/svg" width="30" height="38" viewBox="0 0 30 38">
        <path d="M15 0C6.72 0 0 6.72 0 15c0 10.65 13.35 21.3 14.4 22.2.3.3.9.3 1.2 0C16.65 36.3 30 25.65 30 15 30 6.72 23.28 0 15 0z" fill="#1A6FBF" stroke="white" stroke-width="1.5"/>
        <text x="15" y="21" font-size="11" fill="white" text-anchor="middle" font-family="sans-serif" font-weight="bold">쉼</text>
      </svg>`,
      className:'', iconSize:[30,38], iconAnchor:[15,38], popupAnchor:[0,-40],
    });
    const m = L.marker([s.lat, s.lng], { icon }).addTo(map);
    m.bindPopup(() => buildShelterPopup(s), { maxWidth:290 });
    shelterMarkers.push(m);
  });
}

function buildShelterPopup(s) {
  const linked = reports.filter(r => r.shelterName === s.name && r.rating > 0);
  const avg    = linked.length ? (linked.reduce((a,b) => a+b.rating, 0) / linked.length).toFixed(1) : null;
  const latest = reports.find(r => r.shelterName === s.name);
  const stBadge = latest
    ? `<span style="background:${STATUS_MAP[latest.status]?.color}22;color:${STATUS_MAP[latest.status]?.color};font-size:10px;padding:1px 7px;border-radius:10px;font-weight:700">${STATUS_MAP[latest.status]?.label}</span>`
    : '';
  const starsHtml = avg ? '★'.repeat(Math.round(avg)) : '';
  return `<div style="font-family:'Noto Sans KR',sans-serif;font-size:13px;min-width:215px">
    <div style="display:flex;align-items:center;gap:5px;margin-bottom:6px">
      <span style="background:#E8F2FB;color:#1A6FBF;font-size:10px;padding:1px 7px;border-radius:10px;font-weight:700">무더위쉼터</span>${stBadge}
    </div>
    <div style="font-weight:700;font-size:14px;margin-bottom:7px">${s.name}</div>
    <div style="color:#5F6368;font-size:12px;margin-bottom:2px">📍 ${s.address}</div>
    ${s.hours    ? `<div style="color:#5F6368;font-size:12px;margin-bottom:2px">🕐 ${s.hours}</div>`         : ''}
    ${s.capacity ? `<div style="color:#5F6368;font-size:12px;margin-bottom:2px">👥 최대 ${s.capacity}명</div>` : ''}
    ${s.phone    ? `<div style="color:#5F6368;font-size:12px;margin-bottom:2px">📞 ${s.phone}</div>`          : ''}
    <div style="margin-top:8px;padding:8px;background:#FFF8EC;border-radius:8px;text-align:center">
      ${avg
        ? `<div style="color:#F9AB00;font-size:16px;letter-spacing:1px">${starsHtml}</div>
           <div style="color:#BA7517;font-weight:700;font-size:13px">${avg}점
             <span style="font-size:11px;color:#9AA0A6;font-weight:400">(${linked.length}명 평가)</span>
           </div>`
        : `<div style="color:#BDC1C6;font-size:12px">아직 평가가 없습니다</div>`}
    </div>
    <button onclick="openModalForShelter('${s.name.replace(/'/g,"&#39;")}')"
      style="margin-top:10px;width:100%;padding:8px;background:#1A6FBF;color:#fff;border:none;border-radius:7px;font-size:12px;cursor:pointer;font-family:inherit;font-weight:700">
      이 쉼터 신고 · 평가하기
    </button>
  </div>`;
}

// ── 레이어 2: 시민 신고 (상태 색상 핀) ──────────────
async function loadReports() {
  if (CONFIG.APPS_SCRIPT_URL === 'YOUR_APPS_SCRIPT_WEB_APP_URL_HERE') {
    reports = getDemoReports();
  } else {
    try {
      const res  = await fetch(`${CONFIG.APPS_SCRIPT_URL}?action=get`);
      const json = await res.json();
      if (json.status === 'ok') reports = json.data.map(normalizeRow);
    } catch(e) { showToast('신고 데이터 로드 실패', 'error'); }
  }
  renderAll(reports);
}

function normalizeRow(row) {
  return {
    id:          row.id || String(Math.random()),
    name:        row.name || '-',
    shelterName: row.shelterName || row.name || '',
    type:        row.type || '-',
    status:      row.status || 'ok',
    rating:      parseFloat(row.rating) || 0,
    emoji:       row.emoji || '',
    comment:     row.comment || '',
    lat:         parseFloat(row.lat) || 0,
    lng:         parseFloat(row.lng) || 0,
    photoUrl:    row.photoUrl || '',
    timestamp:   row.timestamp || '',
  };
}

function refreshReportMarkers(data) {
  reportMarkers.forEach(m => map.removeLayer(m));
  reportMarkers = [];
  const list = currentFilter === 'all' ? data : data.filter(r => r.status === currentFilter);
  list.forEach(r => {
    if (!r.lat || !r.lng) return;
    const c = STATUS_MAP[r.status]?.color || '#80868B';
    const icon = L.divIcon({
      html:`<svg xmlns="http://www.w3.org/2000/svg" width="26" height="34" viewBox="0 0 26 34">
        <path d="M13 0C5.82 0 0 5.82 0 13c0 9.1 11.57 18.48 12.48 19.24.26.26.78.26 1.04 0C14.43 31.48 26 22.1 26 13 26 5.82 20.18 0 13 0z" fill="${c}" stroke="white" stroke-width="1.5"/>
        <circle cx="13" cy="13" r="5" fill="white" opacity="0.9"/>
      </svg>`,
      className:'', iconSize:[26,34], iconAnchor:[13,34], popupAnchor:[0,-36],
    });
    const m = L.marker([r.lat, r.lng], { icon }).addTo(map);
    const st = STATUS_MAP[r.status] || {};
    const starsDisp = r.rating ? '★'.repeat(Math.round(r.rating)) + ' ' + r.rating : '-';
    m.bindPopup(`<div style="font-family:'Noto Sans KR',sans-serif;font-size:13px;min-width:195px">
      <div style="display:flex;gap:5px;align-items:center;margin-bottom:5px">
        <span style="background:#E8EAED;padding:1px 7px;border-radius:10px;font-size:10px">${r.type}</span>
        <span style="background:${st.color}22;color:${st.color};padding:1px 7px;border-radius:10px;font-size:10px;font-weight:700">${st.label}</span>
        ${r.emoji ? `<span style="font-size:15px">${r.emoji}</span>` : ''}
      </div>
      <div style="font-weight:700;font-size:13px;margin-bottom:5px">${r.name}</div>
      ${r.comment ? `<div style="color:#5F6368;margin-bottom:5px;line-height:1.5;font-size:12px">${r.comment}</div>` : ''}
      ${r.rating  ? `<div style="background:#FFF8EC;padding:5px 8px;border-radius:7px;color:#F9AB00;font-size:13px;font-weight:700">${starsDisp}</div>` : ''}
      <div style="color:#BDC1C6;font-size:10px;margin-top:4px">${r.timestamp}</div>
    </div>`, { maxWidth:260 });
    m.on('click', () => highlightCard(r.id));
    reportMarkers.push(m);
  });
}

// ── 렌더링 ──────────────────────────────────────────
function renderAll(data) {
  renderList(data);
  refreshReportMarkers(data);
  renderDash(data);
}

function renderList(data) {
  const filtered = currentFilter === 'all' ? data : data.filter(r => r.status === currentFilter);
  document.getElementById('count-badge').textContent = filtered.length;
  const el = document.getElementById('report-list');
  if (!filtered.length) {
    el.innerHTML = `<div class="empty-state"><svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7z"/></svg><p>해당 조건의 신고가 없습니다.</p></div>`;
    return;
  }
  el.innerHTML = filtered.map(r => {
    const st = STATUS_MAP[r.status] || {};
    return `<div class="report-card" id="card-${r.id}" onclick="focusReport('${r.id}',${r.lat},${r.lng})">
      <div class="rc-top">
        <div class="rc-name">${r.emoji ? r.emoji + ' ' : ''}${r.name}</div>
        <span class="rc-type ${TYPE_CLASS[r.type] || 'type-shelter'}">${r.type}</span>
      </div>
      <div class="rc-mid">
        <span class="status-pill ${st.pillClass}"><span class="status-dot"></span>${st.label}</span>
        ${r.rating ? `<div class="rc-stars">★ ${r.rating}</div>` : ''}
      </div>
      ${r.comment ? `<div class="rc-comment">${r.comment.substring(0,55)}${r.comment.length>55?'…':''}</div>` : ''}
      <div class="rc-time">${r.timestamp}</div>
    </div>`;
  }).join('');
}

function renderDash(data) {
  document.getElementById('m-shelter').textContent = shelters.length;
  document.getElementById('m-total').textContent   = data.length;
  document.getElementById('m-broken').textContent  = data.filter(r => r.status === 'broken').length;
  document.getElementById('m-off').textContent     = data.filter(r => r.status === 'off').length;
  document.getElementById('m-ok').textContent      = data.filter(r => r.status === 'ok').length;

  const types  = ['그늘막','쿨링포그','무더위쉼터','그늘나무/녹지'];
  const colors = ['#1E8E3E','#1A6FBF','#E07B00','#2E7D32'];
  const counts = types.map(t => data.filter(r => r.type === t).length);
  const maxC   = Math.max(...counts, 1);
  document.getElementById('type-bars').innerHTML = types.map((t,i) =>
    `<div class="bar-row"><div class="bar-lbl">${t}</div>
      <div class="bar-track"><div class="bar-fill" style="width:${Math.round(counts[i]/maxC*100)}%;background:${colors[i]}"></div></div>
      <div class="bar-n">${counts[i]}</div></div>`).join('');

  const ratings = types.map(t => {
    const rated = data.filter(r => r.type === t && r.rating > 0);
    return rated.length ? (rated.reduce((s,r) => s+r.rating, 0) / rated.length).toFixed(1) : null;
  });
  document.getElementById('rating-bars').innerHTML = types.map((t,i) =>
    `<div class="bar-row"><div class="bar-lbl">${t}</div>
      <div class="bar-track"><div class="bar-fill" style="width:${ratings[i] ? Math.round(ratings[i]/5*100) : 0}%;background:#F9AB00"></div></div>
      <div class="bar-n" style="color:#E07B00">${ratings[i] ?? '-'}</div></div>`).join('');

  document.getElementById('dash-table').innerHTML = [...data]
    .sort((a,b) => b.timestamp.localeCompare(a.timestamp)).slice(0,10).map(r => {
      const st = STATUS_MAP[r.status] || {};
      return `<tr>
        <td style="font-weight:500">${r.emoji ? r.emoji+' ' : ''}${r.name}</td>
        <td><span class="rc-type ${TYPE_CLASS[r.type]||'type-shelter'}" style="font-size:11px">${r.type}</span></td>
        <td><span class="status-pill ${st.pillClass}" style="font-size:11px"><span class="status-dot"></span>${st.label}</span></td>
        <td style="color:#F9AB00">${r.rating ? '★ '+r.rating : '-'}</td>
        <td style="color:#80868B;font-size:12px">${r.timestamp}</td></tr>`;
    }).join('');
}

// ── UI 인터랙션 ─────────────────────────────────────
function focusReport(id, lat, lng) {
  document.querySelectorAll('.report-card').forEach(c => c.classList.remove('active'));
  const card = document.getElementById('card-'+id);
  if (card) { card.classList.add('active'); card.scrollIntoView({behavior:'smooth',block:'nearest'}); }
  if (lat && lng) {
    map.setView([lat, lng], 17, {animate:true});
    const m = reportMarkers.find(m => {
      const ll = m.getLatLng();
      return Math.abs(ll.lat-lat) < 0.0001 && Math.abs(ll.lng-lng) < 0.0001;
    });
    if (m) setTimeout(() => m.openPopup(), 350);
  }
}

function highlightCard(id) {
  document.querySelectorAll('.report-card').forEach(c => c.classList.remove('active'));
  const card = document.getElementById('card-'+id);
  if (card) { card.classList.add('active'); card.scrollIntoView({behavior:'smooth',block:'nearest'}); }
}

function applyFilter(el, filter) {
  currentFilter = filter;
  document.querySelectorAll('.filter-chip').forEach(c => c.classList.remove('active'));
  el.classList.add('active');
  renderList(reports);
  refreshReportMarkers(reports);
}

function switchView(view) {
  document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
  event.target.classList.add('active');
  document.getElementById('view-map').style.display = view === 'map' ? 'flex' : 'none';
  document.getElementById('view-dash').classList.toggle('visible', view === 'dash');
  if (view === 'map') setTimeout(() => map.invalidateSize(), 100);
}

// ── 만족도 함수 ──────────────────────────────────────
function hoverStar(n) {
  document.querySelectorAll('.star').forEach((s,i) => s.classList.toggle('on', i < n));
  document.getElementById('rating-feedback').textContent = FEEDBACK[n];
}
function leaveStar() {
  document.querySelectorAll('.star').forEach((s,i) => s.classList.toggle('on', i < selStar));
  document.getElementById('rating-feedback').textContent = selStar ? FEEDBACK[selStar] : '별점을 선택해주세요';
}
function setStar(n) {
  selStar = n;
  document.querySelectorAll('.star').forEach((s,i) => {
    s.classList.toggle('on', i < n);
    if (i === n-1) { s.classList.add('pulse'); setTimeout(() => s.classList.remove('pulse'), 200); }
  });
  document.getElementById('rating-feedback').textContent = FEEDBACK[n];
  const emojiMap = {1:'불편해요', 2:'그저그래요', 3:'괜찮아요', 4:'좋아요', 5:'최고예요'};
  const emojiIco = {1:'😥', 2:'😐', 3:'🙂', 4:'😊', 5:'🤩'};
  setEmoji(emojiMap[n], emojiIco[n], n, true);
}
function setEmoji(label, ico, score, fromStar=false) {
  selEmoji = ico;
  document.querySelectorAll('.emoji-opt').forEach((e,i) => e.classList.toggle('sel', i === score-1));
  if (!fromStar) {
    selStar = score;
    document.querySelectorAll('.star').forEach((s,i) => s.classList.toggle('on', i < score));
    document.getElementById('rating-feedback').textContent = FEEDBACK[score];
  }
}

// ── 신고 모달 ────────────────────────────────────────
function openModal() {
  document.getElementById('modal').classList.add('open');
  populateShelterSelect();
}

function openModalForShelter(name) {
  map.closePopup();
  openModal();
  const sel = document.getElementById('f-shelter');
  if (sel) { sel.value = name; sel.dispatchEvent(new Event('change')); }
}

function populateShelterSelect() {
  const sel = document.getElementById('f-shelter');
  if (!sel) return;
  sel.innerHTML = '<option value="">-- 목록에서 선택 (또는 직접 입력) --</option>'
    + shelters.map(s => `<option value="${s.name}">${s.name}</option>`).join('');
  sel.onchange = () => {
    const found = shelters.find(s => s.name === sel.value);
    if (found) {
      document.getElementById('f-name').value = found.name;
      document.getElementById('f-lat').value  = found.lat;
      document.getElementById('f-lng').value  = found.lng;
      document.getElementById('f-type').value = '무더위쉼터';
      document.getElementById('loc-txt').textContent = '위치 연동됨 — ' + found.name;
      document.getElementById('loc-btn').classList.add('got');
    } else {
      document.getElementById('f-name').value = '';
      document.getElementById('f-lat').value  = '';
      document.getElementById('f-lng').value  = '';
      document.getElementById('loc-txt').textContent = '현재 GPS 위치 가져오기';
      document.getElementById('loc-btn').classList.remove('got');
    }
  };
}

function closeModal() { document.getElementById('modal').classList.remove('open'); resetForm(); }

function setStatus(s) {
  selStatus = s;
  ['broken','ok','off'].forEach(x => document.getElementById('sopt-'+x).className = 'sopt' + (x===s ? ' s-'+x : ''));
}

function getLocation() {
  const btn = document.getElementById('loc-btn'), txt = document.getElementById('loc-txt');
  if (!navigator.geolocation) { txt.textContent = 'GPS 미지원 환경입니다'; return; }
  txt.textContent = '위치 확인 중...';
  navigator.geolocation.getCurrentPosition(
    pos => {
      document.getElementById('f-lat').value = pos.coords.latitude;
      document.getElementById('f-lng').value = pos.coords.longitude;
      txt.textContent = `GPS 확인됨 (${pos.coords.latitude.toFixed(4)}, ${pos.coords.longitude.toFixed(4)})`;
      btn.classList.add('got');
      map.setView([pos.coords.latitude, pos.coords.longitude], 16);
    },
    () => { txt.textContent = '위치 권한이 필요합니다'; }
  );
}

function previewPhoto(input) {
  if (!input.files?.length) return;
  if (input.files[0].size > 5*1024*1024) { showToast('파일 크기가 5MB를 초과합니다', 'error'); return; }
  const r = new FileReader();
  r.onload = e => {
    const p = document.getElementById('photo-prev');
    p.src = e.target.result; p.style.display = 'block';
    document.getElementById('photo-note').style.display = 'block';
  };
  r.readAsDataURL(input.files[0]);
}

async function submitReport() {
  const type    = document.getElementById('f-type').value;
  const name    = document.getElementById('f-name').value.trim();
  const comment = document.getElementById('f-comment').value.trim();
  const lat     = document.getElementById('f-lat').value || '';
  const lng     = document.getElementById('f-lng').value || '';
  const shelter = document.getElementById('f-shelter')?.value || '';
  const photoFile = document.getElementById('f-photo').files[0];

  if (!type || !name || !selStatus) {
    showToast('시설 유형, 위치, 상태는 필수 항목입니다', 'error'); return;
  }

  const btn = document.getElementById('submit-btn');
  btn.disabled = true; btn.textContent = '제출 중...';

  if (CONFIG.APPS_SCRIPT_URL === 'YOUR_APPS_SCRIPT_WEB_APP_URL_HERE') {
    const found = shelters.find(s => s.name === (shelter || name));
    reports.unshift({
      id: 'local-'+Date.now(), name, shelterName: shelter||name, type,
      status: selStatus, rating: selStar||0, emoji: selEmoji||'', comment,
      lat: parseFloat(lat)||found?.lat||37.2636,
      lng: parseFloat(lng)||found?.lng||127.0286,
      photoUrl: '', timestamp: new Date().toLocaleString('ko-KR'),
    });
    renderAll(reports);
    renderShelterMarkers();
    closeModal();
    showToast('신고·평가가 접수되었습니다! 감사합니다 🙏', 'success');
    btn.disabled = false; btn.textContent = '제출하기';
    return;
  }

  try {
    let photoBase64 = '';
    if (photoFile) photoBase64 = await fileToBase64(photoFile);
    const payload = {
      action: 'add', name, shelterName: shelter||name, type, status: selStatus,
      rating: selStar, emoji: selEmoji, comment, lat, lng,
      photo: photoBase64, photoName: photoFile?.name||'',
      timestamp: new Date().toLocaleString('ko-KR'),
    };
    const res  = await fetch(CONFIG.APPS_SCRIPT_URL, {
      method:'POST', mode:'cors',
      headers:{'Content-Type':'application/json'},
      body: JSON.stringify(payload),
    });
    const json = await res.json();
    if (json.status === 'ok') {
      showToast('신고·평가가 접수되었습니다! 감사합니다 🙏', 'success');
      closeModal();
      await loadAll();
    } else throw new Error(json.message);
  } catch(e) { showToast('제출 실패: '+e.message, 'error'); }
  btn.disabled = false; btn.textContent = '제출하기';
}

function fileToBase64(file) {
  return new Promise((res,rej) => {
    const r = new FileReader();
    r.onload = () => res(r.result.split(',')[1]);
    r.onerror = rej;
    r.readAsDataURL(file);
  });
}

function resetForm() {
  ['f-type','f-name','f-comment'].forEach(id => document.getElementById(id).value = '');
  ['f-lat','f-lng'].forEach(id => document.getElementById(id).value = '');
  document.getElementById('f-photo').value = '';
  const s = document.getElementById('f-shelter'); if (s) s.value = '';
  document.getElementById('photo-prev').style.display = 'none';
  document.getElementById('photo-note').style.display = 'none';
  document.getElementById('loc-txt').textContent = '현재 GPS 위치 가져오기';
  document.getElementById('loc-btn').classList.remove('got');
  selStatus = ''; selStar = 0; selEmoji = '';
  ['broken','ok','off'].forEach(x => document.getElementById('sopt-'+x).className = 'sopt');
  document.querySelectorAll('.star').forEach(s => s.classList.remove('on'));
  document.querySelectorAll('.emoji-opt').forEach(e => e.classList.remove('sel'));
  document.getElementById('rating-feedback').textContent = '별점을 선택해주세요';
}

function openPhotoModal(url) { document.getElementById('photo-modal-img').src = url; document.getElementById('photo-modal').classList.add('open'); }
function closePhotoModal() { document.getElementById('photo-modal').classList.remove('open'); }
function showLoading(v) { document.getElementById('loading-bar').style.display = v ? 'block' : 'none'; }
function showToast(msg, type='', duration=3000) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.className = 'toast show' + (type ? ' '+type : '');
  setTimeout(() => { t.className = 'toast'; }, duration);
}

// ── 데모 데이터 ──────────────────────────────────────
function getDemoShelters() {
  return [
    { name:'매탄1동 행정복지센터', address:'수원시 영통구 매탄로 45',       hours:'09:00~18:00', capacity:30, phone:'031-228-8411', lat:37.2723, lng:127.0478 },
    { name:'영통구청 로비 쉼터',   address:'수원시 영통구 영통로 200',      hours:'09:00~18:00', capacity:50, phone:'031-228-8000', lat:37.2556, lng:127.0590 },
    { name:'팔달구청 무더위쉼터',  address:'수원시 팔달구 효원로 1',        hours:'09:00~21:00', capacity:40, phone:'031-228-7000', lat:37.2635, lng:127.0044 },
    { name:'장안구청 주민쉼터',    address:'수원시 장안구 조원로 10',       hours:'09:00~18:00', capacity:35, phone:'031-228-5000', lat:37.2961, lng:127.0098 },
    { name:'권선구청 쉼터',        address:'수원시 권선구 권선로 1번길 5',  hours:'09:00~18:00', capacity:30, phone:'031-228-6000', lat:37.2482, lng:127.0052 },
    { name:'수원역 무더위쉼터',    address:'수원시 팔달구 덕영대로 924',    hours:'상시 운영',   capacity:20, phone:'',            lat:37.2664, lng:126.9996 },
    { name:'망포역 쿨링센터',      address:'수원시 영통구 광교중앙로 175',  hours:'07:00~22:00', capacity:25, phone:'',            lat:37.2435, lng:127.0599 },
    { name:'수원시청 로비 쉼터',   address:'수원시 팔달구 효원로 241',      hours:'09:00~18:00', capacity:60, phone:'031-228-2000', lat:37.2636, lng:127.0323 },
  ];
}
function getDemoReports() {
  return [
    { id:'d1', name:'매탄1동 행정복지센터', shelterName:'매탄1동 행정복지센터', type:'무더위쉼터', status:'broken', rating:1.5, emoji:'😥', comment:'에어컨이 작동하지 않아 매우 덥습니다.', lat:37.2723, lng:127.0478, photoUrl:'', timestamp:'2025-07-18 10:23' },
    { id:'d2', name:'영통구청 쿨링포그',    shelterName:'',                     type:'쿨링포그',   status:'ok',     rating:4.0, emoji:'😊', comment:'시원하게 잘 작동 중!',               lat:37.2540, lng:127.0562, photoUrl:'', timestamp:'2025-07-18 09:10' },
    { id:'d3', name:'팔달구청 앞 그늘막',   shelterName:'',                     type:'그늘막',     status:'off',    rating:2.0, emoji:'😐', comment:'방수포가 반쯤 내려와 있습니다.',      lat:37.2650, lng:127.0030, photoUrl:'', timestamp:'2025-07-17 15:40' },
    { id:'d4', name:'장안구청 주민쉼터',    shelterName:'장안구청 주민쉼터',    type:'무더위쉼터', status:'ok',     rating:4.5, emoji:'🤩', comment:'에어컨 시원하고 쾌적합니다.',          lat:37.2961, lng:127.0098, photoUrl:'', timestamp:'2025-07-17 13:00' },
    { id:'d5', name:'수원역 앞 그늘막',     shelterName:'',                     type:'그늘막',     status:'broken', rating:1.0, emoji:'😥', comment:'구조물이 기울어져 위험합니다.',        lat:37.2655, lng:126.9985, photoUrl:'', timestamp:'2025-07-17 11:30' },
  ];
}
