// ==================== STATE ====================
const state = {
  tracks: [],
  currentIndex: -1,
  isPlaying: false,
  shuffle: false,
  repeat: false, // false | 'one' | 'all'
  volume: 80,
  currentTime: 0,
  duration: 0,
  ytReady: false,
  player: null,
  progressInterval: null,
  filter: 'all',
};

// ==================== STORAGE ====================
function saveLibrary() {
  localStorage.setItem('echobox_tracks', JSON.stringify(state.tracks));
}

function loadLibrary() {
  try {
    const data = localStorage.getItem('echobox_tracks');
    if (data) state.tracks = JSON.parse(data);
  } catch { state.tracks = []; }
}

// ==================== YOUTUBE IFrame API ====================
window.onYouTubeIframeAPIReady = function () {
  state.ytReady = true;
  state.player = new YT.Player('yt-player', {
    height: '1',
    width: '1',
    playerVars: {
      autoplay: 0,
      controls: 0,
      playsinline: 1,
      rel: 0,
      origin: window.location.origin,
    },
    events: {
      onReady: () => {
        state.player.setVolume(state.volume);
      },
      onStateChange: (e) => {
        if (e.data === YT.PlayerState.PLAYING) {
          state.isPlaying = true;
          state.duration = state.player.getDuration();
          updatePlayUI();
          startProgress();
          startVinyl();
        } else if (e.data === YT.PlayerState.PAUSED) {
          state.isPlaying = false;
          updatePlayUI();
          stopProgress();
          stopVinyl();
        } else if (e.data === YT.PlayerState.ENDED) {
          handleTrackEnd();
        } else if (e.data === YT.PlayerState.BUFFERING) {
          // optional: show buffering
        }
      },
      onError: (e) => {
        showToast('⚠️ Дуу тоглуулж чадсангүй');
        state.isPlaying = false;
        updatePlayUI();
      },
    },
  });
};

// Load YT API script
(function loadYTApi() {
  const tag = document.createElement('script');
  tag.src = 'https://www.youtube.com/iframe_api';
  document.head.appendChild(tag);
})();

// ==================== YOUTUBE VIDEO ID PARSER ====================
function parseYtId(url) {
  try {
    const u = new URL(url.trim());
    if (u.hostname.includes('youtu.be')) return u.pathname.slice(1).split('?')[0];
    if (u.hostname.includes('youtube.com')) {
      if (u.searchParams.get('v')) return u.searchParams.get('v');
      if (u.pathname.startsWith('/shorts/')) return u.pathname.split('/shorts/')[1].split('?')[0];
      if (u.pathname.startsWith('/embed/')) return u.pathname.split('/embed/')[1].split('?')[0];
    }
  } catch {}
  // Plain ID
  if (/^[a-zA-Z0-9_-]{11}$/.test(url.trim())) return url.trim();
  return null;
}

// ==================== FETCH VIDEO INFO ====================
async function fetchVideoInfo(videoId) {
  // Use oEmbed for title (no API key needed)
  try {
    const r = await fetch(`https://www.youtube.com/oembed?url=https://youtube.com/watch?v=${videoId}&format=json`);
    if (!r.ok) throw new Error();
    const d = await r.json();
    return {
      id: videoId,
      title: d.title || 'Untitled',
      artist: d.author_name || 'YouTube',
      thumb: `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg`,
      liked: false,
      addedAt: Date.now(),
    };
  } catch {
    return {
      id: videoId,
      title: `YouTube Video`,
      artist: 'YouTube',
      thumb: `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg`,
      liked: false,
      addedAt: Date.now(),
    };
  }
}

// ==================== IMPORT ====================
document.getElementById('import-btn').addEventListener('click', handleImport);
document.getElementById('yt-url-input').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') handleImport();
});

async function handleImport() {
  const input = document.getElementById('yt-url-input');
  const status = document.getElementById('import-status');
  const url = input.value.trim();
  if (!url) return;

  const videoId = parseYtId(url);
  if (!videoId) {
    setStatus('❌ Буруу YouTube линк', 'error');
    return;
  }

  // Check duplicate
  if (state.tracks.find(t => t.id === videoId)) {
    setStatus('✅ Аль хэдийн нэмэгдсэн байна', 'success');
    input.value = '';
    return;
  }

  const btn = document.getElementById('import-btn');
  btn.disabled = true;
  setStatus('🔍 Мэдээлэл татаж байна...', 'loading');

  const info = await fetchVideoInfo(videoId);
  state.tracks.unshift(info);
  saveLibrary();
  renderAll();

  input.value = '';
  btn.disabled = false;
  setStatus(`✅ "${truncate(info.title, 30)}" нэмэгдлээ`, 'success');
  setTimeout(() => setStatus('', ''), 3000);

  // Auto-play if nothing playing
  if (state.currentIndex === -1) {
    playTrack(0);
  }
}

function setStatus(msg, type) {
  const el = document.getElementById('import-status');
  el.textContent = msg;
  el.className = 'import-status ' + type;
}

// ==================== PLAYBACK ====================
function playTrack(index) {
  if (!state.ytReady || !state.player) {
    showToast('⏳ Түр хүлээнэ үү...');
    setTimeout(() => playTrack(index), 1000);
    return;
  }

  const filtered = getFilteredTracks();
  if (index < 0 || index >= filtered.length) return;

  state.currentIndex = index;
  const track = filtered[index];

  state.player.loadVideoById(track.id);
  state.isPlaying = true;

  updatePlayerUI(track);
  updateMiniPlayer(track);
  updatePlayUI();
  renderTrackLists();

  document.getElementById('mini-player').style.display = 'flex';
}

function getFilteredTracks() {
  if (state.filter === 'liked') return state.tracks.filter(t => t.liked);
  return [...state.tracks];
}

function togglePlayPause() {
  if (!state.player) return;
  if (state.isPlaying) {
    state.player.pauseVideo();
  } else {
    if (state.currentIndex === -1 && state.tracks.length > 0) {
      playTrack(0);
    } else {
      state.player.playVideo();
    }
  }
}

function handleTrackEnd() {
  stopVinyl();
  const tracks = getFilteredTracks();

  if (state.repeat === 'one') {
    state.player.seekTo(0);
    state.player.playVideo();
    return;
  }

  let next;
  if (state.shuffle) {
    next = Math.floor(Math.random() * tracks.length);
  } else {
    next = state.currentIndex + 1;
  }

  if (next >= tracks.length) {
    if (state.repeat === 'all') {
      playTrack(0);
    } else {
      state.isPlaying = false;
      updatePlayUI();
    }
    return;
  }

  playTrack(next);
}

function playNext() {
  const tracks = getFilteredTracks();
  if (!tracks.length) return;
  let next;
  if (state.shuffle) {
    next = Math.floor(Math.random() * tracks.length);
  } else {
    next = (state.currentIndex + 1) % tracks.length;
  }
  playTrack(next);
}

function playPrev() {
  const tracks = getFilteredTracks();
  if (!tracks.length) return;
  if (state.player && state.player.getCurrentTime() > 3) {
    state.player.seekTo(0);
    return;
  }
  let prev = state.currentIndex - 1;
  if (prev < 0) prev = tracks.length - 1;
  playTrack(prev);
}

// ==================== PROGRESS ====================
function startProgress() {
  stopProgress();
  state.progressInterval = setInterval(updateProgress, 500);
}

function stopProgress() {
  if (state.progressInterval) {
    clearInterval(state.progressInterval);
    state.progressInterval = null;
  }
}

function updateProgress() {
  if (!state.player || !state.isPlaying) return;
  const current = state.player.getCurrentTime() || 0;
  const duration = state.player.getDuration() || 0;
  state.currentTime = current;
  state.duration = duration;

  const pct = duration > 0 ? (current / duration) * 100 : 0;

  const fill = document.getElementById('progress-fill');
  const thumb = document.getElementById('progress-thumb');
  const curEl = document.getElementById('current-time');
  const totEl = document.getElementById('total-time');
  const miniBar = document.getElementById('mini-progress');

  if (fill) fill.style.width = pct + '%';
  if (thumb) { thumb.style.left = pct + '%'; thumb.style.transition = 'left 0.5s linear'; }
  if (curEl) curEl.textContent = formatTime(current);
  if (totEl) totEl.textContent = formatTime(duration);
  if (miniBar) miniBar.style.width = pct + '%';
}

// Seek
document.getElementById('progress-wrap').addEventListener('click', (e) => {
  if (!state.player || !state.duration) return;
  const rect = e.currentTarget.getBoundingClientRect();
  const pct = (e.clientX - rect.left) / rect.width;
  state.player.seekTo(pct * state.duration, true);
});

// ==================== VOLUME ====================
document.getElementById('volume-slider').addEventListener('input', (e) => {
  state.volume = parseInt(e.target.value);
  if (state.player) state.player.setVolume(state.volume);
});

// ==================== CONTROLS UI ====================
document.getElementById('play-btn').addEventListener('click', togglePlayPause);
document.getElementById('next-btn').addEventListener('click', playNext);
document.getElementById('prev-btn').addEventListener('click', playPrev);
document.getElementById('mini-play-btn').addEventListener('click', (e) => { e.stopPropagation(); togglePlayPause(); });
document.getElementById('mini-next-btn').addEventListener('click', (e) => { e.stopPropagation(); playNext(); });

document.getElementById('shuffle-btn').addEventListener('click', () => {
  state.shuffle = !state.shuffle;
  document.getElementById('shuffle-btn').classList.toggle('active', state.shuffle);
  showToast(state.shuffle ? '🔀 Холих асаалттай' : '🔀 Холих унтраалттай');
});

document.getElementById('repeat-btn').addEventListener('click', () => {
  const modes = [false, 'one', 'all'];
  const i = modes.indexOf(state.repeat);
  state.repeat = modes[(i + 1) % modes.length];
  const btn = document.getElementById('repeat-btn');
  btn.classList.toggle('active', !!state.repeat);
  const msgs = { false: '🔁 Давтахгүй', one: '🔂 Нэгийг давтах', all: '🔁 Бүгдийг давтах' };
  showToast(msgs[state.repeat]);
});

// ==================== LIKE ====================
document.getElementById('like-btn').addEventListener('click', () => {
  const filtered = getFilteredTracks();
  if (state.currentIndex < 0 || state.currentIndex >= filtered.length) return;
  const track = filtered[state.currentIndex];
  const orig = state.tracks.find(t => t.id === track.id);
  if (orig) {
    orig.liked = !orig.liked;
    saveLibrary();
    updateLikeBtn(orig.liked);
    showToast(orig.liked ? '❤️ Таалагдсанд нэмэгдлээ' : '💔 Хасагдлаа');
  }
});

function updateLikeBtn(liked) {
  const btn = document.getElementById('like-btn');
  btn.classList.toggle('liked', liked);
}

// ==================== VINYL ANIMATION ====================
function startVinyl() {
  document.getElementById('vinyl-ring').classList.add('spinning');
}
function stopVinyl() {
  document.getElementById('vinyl-ring').classList.remove('spinning');
}

// ==================== UPDATE UI ====================
function updatePlayUI() {
  const pi = document.getElementById('play-icon');
  const pa = document.getElementById('pause-icon');
  const mpi = document.getElementById('mini-play-icon');
  const mpa = document.getElementById('mini-pause-icon');

  if (state.isPlaying) {
    pi.style.display = 'none'; pa.style.display = '';
    mpi.style.display = 'none'; mpa.style.display = '';
  } else {
    pi.style.display = ''; pa.style.display = 'none';
    mpi.style.display = ''; mpa.style.display = 'none';
  }
}

function updatePlayerUI(track) {
  document.getElementById('player-title').textContent = track.title;
  document.getElementById('player-artist').textContent = track.artist;
  updateLikeBtn(track.liked);

  const art = document.getElementById('player-thumb');
  art.innerHTML = track.thumb
    ? `<img src="${track.thumb}" alt="${track.title}" onerror="this.parentElement.innerHTML='<div class=album-placeholder><svg width=48 height=48 viewBox=0 0 24 24 fill=none stroke=currentColor stroke-width=1.5><path d=M9 18V5l12-2v13/><circle cx=6 cy=18 r=3/><circle cx=18 cy=16 r=3/></svg></div>'">`
    : '<div class="album-placeholder"><svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg></div>';

  // Up next
  const filtered = getFilteredTracks();
  const nextIdx = (state.currentIndex + 1) % filtered.length;
  const nextTrack = filtered[nextIdx];
  const upNextWrap = document.getElementById('up-next-wrap');
  if (nextTrack && nextTrack.id !== track.id) {
    upNextWrap.style.display = 'block';
    document.getElementById('up-next-info').innerHTML = `
      <div class="track-thumb">${nextTrack.thumb ? `<img src="${nextTrack.thumb}">` : ''}</div>
      <div class="track-info"><p class="track-title">${truncate(nextTrack.title, 28)}</p><p class="track-artist">${nextTrack.artist}</p></div>
    `;
  } else {
    upNextWrap.style.display = 'none';
  }
}

function updateMiniPlayer(track) {
  document.getElementById('mini-title').textContent = truncate(track.title, 30);
  document.getElementById('mini-artist').textContent = track.artist;
  const thumb = document.getElementById('mini-thumb');
  thumb.innerHTML = track.thumb ? `<img src="${track.thumb}" style="width:100%;height:100%;object-fit:cover;">` : '';
}

// ==================== RENDER ====================
function renderAll() {
  renderEmptyState();
  renderRecentSection();
  renderQueueSection();
  renderTrackLists();
  renderLibraryPage();
}

function renderEmptyState() {
  document.getElementById('empty-state').style.display = state.tracks.length ? 'none' : 'flex';
}

function renderRecentSection() {
  const sec = document.getElementById('recent-section');
  const grid = document.getElementById('recent-grid');
  if (!state.tracks.length) { sec.style.display = 'none'; return; }
  sec.style.display = 'block';
  const recent = state.tracks.slice(0, 4);
  grid.innerHTML = recent.map((t, i) => `
    <div class="card" onclick="playTrack(${i})">
      <div class="card-thumb">
        ${t.thumb ? `<img src="${t.thumb}" loading="lazy">` : '<div class="card-thumb-placeholder"><svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg></div>'}
        <div class="card-play-overlay"><svg width="32" height="32" viewBox="0 0 24 24" fill="white"><path d="M8 5v14l11-7z"/></svg></div>
      </div>
      <div class="card-body">
        <p class="card-title">${escHtml(truncate(t.title, 40))}</p>
        <p class="card-sub">${escHtml(truncate(t.artist, 20))}</p>
      </div>
    </div>
  `).join('');
}

function renderQueueSection() {
  const sec = document.getElementById('queue-section');
  const list = document.getElementById('home-queue-list');
  const cnt = document.getElementById('queue-count');
  if (!state.tracks.length) { sec.style.display = 'none'; return; }
  sec.style.display = 'block';
  cnt.textContent = `${state.tracks.length} дуу`;
  renderTrackListInto(list, state.tracks, 0);
}

function renderTrackListInto(container, tracks, offset) {
  container.innerHTML = tracks.map((t, i) => {
    const globalIdx = i + offset;
    const isActive = getFilteredTracks()[state.currentIndex]?.id === t.id;
    return `
      <div class="track-item ${isActive ? 'active' : ''}" onclick="playTrackById('${t.id}')">
        <div class="track-thumb">
          ${t.thumb ? `<img src="${t.thumb}" loading="lazy">` : '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>'}
        </div>
        <div class="track-info">
          <p class="track-title">${escHtml(truncate(t.title, 35))}</p>
          <p class="track-artist">${escHtml(t.artist)} ${t.liked ? '❤️' : ''}</p>
        </div>
        <div class="track-actions">
          <button class="icon-btn" onclick="event.stopPropagation();showCtxMenu(event,'${t.id}')" aria-label="Цэс">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="5" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="12" cy="19" r="2"/></svg>
          </button>
        </div>
      </div>
    `;
  }).join('');
}

function renderTrackLists() {
  const list = document.getElementById('home-queue-list');
  if (list) renderTrackListInto(list, state.tracks, 0);
  renderLibraryPage();
}

function renderLibraryPage() {
  const filtered = state.filter === 'liked' ? state.tracks.filter(t => t.liked) : state.tracks;
  const cnt = document.getElementById('library-count');
  const list = document.getElementById('library-list');
  const empty = document.getElementById('library-empty');
  if (cnt) cnt.textContent = `${filtered.length} дуу`;
  if (!filtered.length) {
    if (list) list.innerHTML = '';
    if (empty) empty.style.display = 'flex';
    return;
  }
  if (empty) empty.style.display = 'none';
  if (list) renderTrackListInto(list, filtered, 0);
}

function playTrackById(id) {
  const filtered = getFilteredTracks();
  const idx = filtered.findIndex(t => t.id === id);
  if (idx !== -1) playTrack(idx);
}

// ==================== CONTEXT MENU ====================
function showCtxMenu(e, trackId) {
  removeCtxMenu();
  const track = state.tracks.find(t => t.id === trackId);
  if (!track) return;

  const menu = document.createElement('div');
  menu.className = 'ctx-menu';
  menu.innerHTML = `
    <div class="ctx-item" onclick="playTrackById('${trackId}');removeCtxMenu()">
      <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg> Тоглуулах
    </div>
    <div class="ctx-item" onclick="toggleLikeById('${trackId}');removeCtxMenu()">
      <svg width="16" height="16" viewBox="0 0 24 24" fill="${track.liked ? '#ff6b9d' : 'none'}" stroke="${track.liked ? '#ff6b9d' : 'currentColor'}" stroke-width="2"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg>
      ${track.liked ? 'Хасах' : 'Таалагдсан'}
    </div>
    <div class="ctx-item" onclick="openInYt('${trackId}');removeCtxMenu()">
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>
      YouTube-д нээх
    </div>
    <div class="ctx-item danger" onclick="deleteTrack('${trackId}');removeCtxMenu()">
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>
      Устгах
    </div>
  `;

  const x = Math.min(e.clientX, window.innerWidth - 200);
  const y = Math.min(e.clientY, window.innerHeight - 180);
  menu.style.left = x + 'px';
  menu.style.top = y + 'px';

  document.body.appendChild(menu);
  setTimeout(() => document.addEventListener('click', removeCtxMenu, { once: true }), 10);
}

function removeCtxMenu() {
  document.querySelectorAll('.ctx-menu').forEach(m => m.remove());
}

function toggleLikeById(id) {
  const t = state.tracks.find(t => t.id === id);
  if (t) {
    t.liked = !t.liked;
    saveLibrary();
    renderAll();
    if (getFilteredTracks()[state.currentIndex]?.id === id) updateLikeBtn(t.liked);
    showToast(t.liked ? '❤️ Таалагдсанд нэмэгдлээ' : '💔 Хасагдлаа');
  }
}

function openInYt(id) {
  window.open(`https://youtube.com/watch?v=${id}`, '_blank');
}

function deleteTrack(id) {
  const idx = state.tracks.findIndex(t => t.id === id);
  if (idx === -1) return;
  const wasPlaying = getFilteredTracks()[state.currentIndex]?.id === id;
  state.tracks.splice(idx, 1);
  saveLibrary();
  if (wasPlaying) {
    if (state.player) state.player.stopVideo();
    state.currentIndex = -1;
    state.isPlaying = false;
    updatePlayUI();
    document.getElementById('mini-player').style.display = state.tracks.length ? 'flex' : 'none';
  }
  renderAll();
  showToast('🗑 Устгагдлаа');
}

// ==================== SEARCH ====================
document.getElementById('search-toggle-btn').addEventListener('click', () => {
  document.getElementById('search-overlay').classList.add('open');
  setTimeout(() => document.getElementById('search-input').focus(), 300);
});

document.getElementById('search-close-btn').addEventListener('click', () => {
  document.getElementById('search-overlay').classList.remove('open');
  document.getElementById('search-input').value = '';
  document.getElementById('search-results').innerHTML = '';
});

document.getElementById('search-input').addEventListener('input', (e) => {
  const q = e.target.value.toLowerCase().trim();
  const results = document.getElementById('search-results');
  if (!q) { results.innerHTML = ''; return; }
  const matches = state.tracks.filter(t =>
    t.title.toLowerCase().includes(q) || t.artist.toLowerCase().includes(q)
  );
  if (!matches.length) {
    results.innerHTML = '<div class="empty-state"><p>Хайлт олдсонгүй</p></div>';
    return;
  }
  const list = document.createElement('div');
  list.className = 'track-list';
  renderTrackListInto(list, matches, 0);
  results.innerHTML = '';
  results.appendChild(list);
  // close on play
  list.addEventListener('click', () => {
    document.getElementById('search-overlay').classList.remove('open');
  });
});

// ==================== NAVIGATION ====================
document.querySelectorAll('.nav-btn').forEach(btn => {
  btn.addEventListener('click', () => showPage(btn.dataset.page));
});

function showPage(page) {
  document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
  document.querySelectorAll('.nav-btn').forEach(b => b.classList.remove('active'));
  document.getElementById('page-' + page).classList.add('active');
  document.querySelector(`.nav-btn[data-page="${page}"]`).classList.add('active');
  if (page === 'library') renderLibraryPage();
}

// Filter tabs
document.querySelectorAll('.filter-tab').forEach(tab => {
  tab.addEventListener('click', () => {
    document.querySelectorAll('.filter-tab').forEach(t => t.classList.remove('active'));
    tab.classList.add('active');
    state.filter = tab.dataset.filter;
    renderLibraryPage();
  });
});

// ==================== TOAST ====================
let toastTimer;
function showToast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2500);
}

// ==================== HELPERS ====================
function formatTime(s) {
  if (!s || isNaN(s)) return '0:00';
  const m = Math.floor(s / 60);
  const sec = Math.floor(s % 60);
  return `${m}:${sec.toString().padStart(2, '0')}`;
}

function truncate(str, len) {
  if (!str) return '';
  return str.length > len ? str.slice(0, len) + '…' : str;
}

function escHtml(str) {
  return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// ==================== INIT ====================
loadLibrary();
renderAll();
if (state.tracks.length > 0) {
  document.getElementById('mini-player').style.display = 'flex';
  const t = state.tracks[0];
  updateMiniPlayer(t);
  document.getElementById('player-title').textContent = t.title;
  document.getElementById('player-artist').textContent = t.artist;
  const art = document.getElementById('player-thumb');
  if (t.thumb) art.innerHTML = `<img src="${t.thumb}">`;
  updateLikeBtn(t.liked);
}
