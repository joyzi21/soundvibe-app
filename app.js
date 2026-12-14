const tg = window.Telegram.WebApp;
if (tg) { tg.ready(); tg.expand(); }

const defaultTracks = [
  { id: 'd1', artist: 'Alex M.', title: 'Midnight Loop', duration: 14, score: 9.4, avatar: '' },
  { id: 'd2', artist: 'Kira.Sound', title: 'Bass Drop', duration: 15, score: 8.8, avatar: 'green' },
  { id: 'd3', artist: 'Mono', title: 'Lo-fi Rain', duration: 12, score: 8.5, avatar: 'orange' }
];

let tracks = loadTracks();

let currentFile = null;
let currentAudioUrl = null;
let currentDuration = 0;
let trimmedBlob = null;
let trimmedDuration = 0;
let trimAudio = null;
let trimStart = 0;
let trimEnd = 15;

function loadTracks() {
  try {
    const saved = localStorage.getItem('sv_tracks');
    if (saved) return JSON.parse(saved);
  } catch(e) {}
  return [...defaultTracks];
}

function saveTracks() {
  try {
    const toSave = tracks.map(t => {
      const copy = { ...t };
      if (copy.id.startsWith('u_')) delete copy.audioUrl;
      return copy;
    });
    localStorage.setItem('sv_tracks', JSON.stringify(toSave));
  } catch(e) {}
}

function fmt(sec) {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return m + ':' + String(s).padStart(2, '0');
}

function renderFeed() {
  const list = document.getElementById('feedList');
  list.innerHTML = '';
  const all = [...tracks].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));

  all.forEach(t => {
    const card = document.createElement('div');
    card.className = 'track-card';
    const avatarClass = t.avatar ? 'avatar ' + t.avatar : 'avatar';
    const initial = (t.artist || 'A').trim().charAt(0).toUpperCase();

    card.innerHTML =
      '<div class="track-top">' +
        '<div class="' + avatarClass + '">' + initial + '</div>' +
        '<div class="track-meta">' +
          '<div class="track-artist">' + escapeHtml(t.artist || 'Без имени') + '</div>' +
          '<div class="track-title">' + escapeHtml(t.title || 'Без названия') + ' · ' + t.duration + ' сек</div>' +
        '</div>' +
      '</div>' +
      '<div class="player">' +
        '<div class="play-btn" onclick="playTrack(\'' + t.id + '\', this)">' +
          '<svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg>' +
        '</div>' +
        '<div class="waveform">' +
          Array.from({length:16}).map(() => '<span style="height:' + (20 + Math.random()*70) + '%"></span>').join('') +
        '</div>' +
      '</div>' +
      '<div class="rate-row">' +
        '<button class="rate-btn rate-up" onclick="rateTrack(\'' + t.id + '\', true)">🔥 ' + t.score.toFixed(1) + '</button>' +
        '<button class="rate-btn rate-down" onclick="rateTrack(\'' + t.id + '\', false)">💤 ' + (10 - t.score).toFixed(1) + '</button>' +
      '</div>';
    list.appendChild(card);
  });
}

function renderTop() {
  const list = document.getElementById('topList');
  list.innerHTML = '';
  const sorted = [...tracks].sort((a, b) => b.score - a.score);

  sorted.forEach((t, i) => {
    const row = document.createElement('div');
    row.className = 'lb-row';
    const rankClass = i === 0 ? 'gold' : i === 1 ? 'silver' : i === 2 ? 'bronze' : '';
    const initial = (t.artist || 'A').trim().charAt(0).toUpperCase();

    row.innerHTML =
      '<div class="lb-rank ' + rankClass + '">' + (i + 1) + '</div>' +
      '<div class="lb-avatar ' + (t.avatar || '') + '">' + initial + '</div>' +
      '<div class="lb-info">' +
        '<div class="lb-name">' + escapeHtml(t.artist || 'Без имени') + '</div>' +
        '<div class="lb-track">' + escapeHtml(t.title || 'Без названия') + '</div>' +
      '</div>' +
      '<div class="lb-score">' + t.score.toFixed(1) + '</div>';
    list.appendChild(row);
  });
}

let currentAudio = null;
function playTrack(id, btn) {
  const t = tracks.find(x => x.id === id);
  if (!t) return;

  if (!t.audioUrl) {
    showToast('Демо-трек: звук недоступен', true);
    return;
  }

  if (currentAudio) { currentAudio.pause(); currentAudio = null; }

  const audio = new Audio(t.audioUrl);
  currentAudio = audio;
  const card = btn.closest('.track-card');
  const spans = card.querySelectorAll('.waveform span');

  audio.play().then(() => showToast('Играет: ' + t.title))
    .catch(() => showToast('Не удалось воспроизвести', true));

  const total = t.duration || audio.duration || 1;
  const timer = setInterval(() => {
    if (audio.paused || audio.ended) { clearInterval(timer); return; }
    const ratio = Math.min(1, audio.currentTime / total);
    const count = Math.floor(ratio * spans.length);
    spans.forEach((s, i) => s.classList.toggle('played', i < count));
  }, 100);

  audio.addEventListener('ended', () => {
    clearInterval(timer);
    spans.forEach(s => s.classList.remove('played'));
    currentAudio = null;
  });
}

function rateTrack(id, up) {
  const t = tracks.find(x => x.id === id);
  if (!t) return;
  if (up) { t.score = Math.min(10, t.score + 0.1); showToast('🔥 +0.1'); }
  else { t.score = Math.max(0, t.score - 0.1); showToast('💤 −0.1'); }
  saveTracks();
  renderFeed();
  renderTop();
}

const fileInput = document.getElementById('fileInput');
const dropzone = document.getElementById('dropzone');

fileInput.addEventListener('change', e => {
  if (e.target.files.length) handleFile(e.target.files[0]);
});

dropzone.addEventListener('dragover', e => {
  e.preventDefault();
  dropzone.classList.add('dragover');
});
dropzone.addEventListener('dragleave', () => dropzone.classList.remove('dragover'));
dropzone.addEventListener('drop', e => {
  e.preventDefault();
  dropzone.classList.remove('dragover');
  if (e.dataTransfer.files.length) handleFile(e.dataTransfer.files[0]);
});

function handleFile(file) {
  if (!file.type.startsWith('audio/') && !/\.(mp3|wav|ogg|m4a|aac|flac)$/i.test(file.name)) {
    showToast('Это не аудиофайл', true);
    return;
  }

  if (trimAudio) { trimAudio.pause(); trimAudio = null; }

  currentFile = file;
  if (currentAudioUrl) URL.revokeObjectURL(currentAudioUrl);
  currentAudioUrl = URL.createObjectURL(file);
  trimmedBlob = null;
  trimmedDuration = 0;

  const audio = new Audio();
  audio.preload = 'metadata';
  audio.src = currentAudioUrl;

  audio.addEventListener('loadedmetadata', () => {
    currentDuration = Math.round(audio.duration);
    if (currentDuration < 1) {
      showToast('Не удалось определить длительность', true);
      return;
    }

    trimStart = 0;
    trimEnd = Math.min(15, currentDuration);

    document.getElementById('fileName').textContent = file.name;
    document.getElementById('fileDuration').textContent =
      'Длительность: ' + fmt(currentDuration) + ' (' + currentDuration + ' сек)';
    document.getElementById('fileInfo').classList.add('show');
    document.getElementById('dropzone').style.display = 'none';

    setupTrimmer();
    document.getElementById('trimmer').classList.add('show');
    document.getElementById('publishBtn').disabled = true;
  });

  audio.addEventListener('error', () => {
    showToast('Не удалось прочитать файл', true);
  });
}

function setupTrimmer() {
  const wave = document.getElementById('wavePreview');
  wave.innerHTML = '';
  for (let i = 0; i < 60; i++) {
    const span = document.createElement('span');
    span.style.height = (15 + Math.random() * 75) + '%';
    wave.appendChild(span);
  }

  const rangeStart = document.getElementById('rangeStart');
  const rangeEnd = document.getElementById('rangeEnd');
  rangeStart.value = 0;
  rangeEnd.value = 1000;

  rangeStart.oninput = () => {
    const startSec = (rangeStart.value / 1000) * currentDuration;
    const endSec = (rangeEnd.value / 1000) * currentDuration;
    if (endSec - startSec > 15) {
      const newEndVal = Math.round(((startSec + 15) / currentDuration) * 1000);
      rangeEnd.value = Math.min(1000, newEndVal);
    }
    updateTrimUI();
  };

  rangeEnd.oninput = () => {
    const startSec = (rangeStart.value / 1000) * currentDuration;
    const endSec = (rangeEnd.value / 1000) * currentDuration;
    if (endSec - startSec > 15) {
      const newStartVal = Math.round(((endSec - 15) / currentDuration) * 1000);
      rangeStart.value = Math.max(0, newStartVal);
    }
    updateTrimUI();
  };

  updateTrimUI();
}

function updateTrimUI() {
  const rangeStart = document.getElementById('rangeStart');
  const rangeEnd = document.getElementById('rangeEnd');
  const fill = document.getElementById('rangeFill');

  const startPct = parseFloat(rangeStart.value) / 10;
  const endPct = parseFloat(rangeEnd.value) / 10;

  fill.style.left = startPct + '%';
  fill.style.width = (endPct - startPct) + '%';

  trimStart = (parseFloat(rangeStart.value) / 1000) * currentDuration;
  trimEnd = (parseFloat(rangeEnd.value) / 1000) * currentDuration;

  document.getElementById('startLabel').textContent = fmt(trimStart);
  document.getElementById('endLabel').textContent = fmt(trimEnd);
  document.getElementById('trimRange').textContent =
    fmt(trimStart) + ' – ' + fmt(trimEnd) + ' (' + (trimEnd - trimStart).toFixed(1) + ' сек)';

  // Подсветка волны
  const wave = document.getElementById('wavePreview');
  const spans = wave.querySelectorAll('span');
  const startIdx = Math.floor((startPct / 100) * spans.length);
  const endIdx = Math.ceil((endPct / 100) * spans.length);
  spans.forEach((s, i) => {
    s.classList.toggle('in-range', i >= startIdx && i < endIdx);
  });
}

function toggleTrimPlay() {
  const btn = document.getElementById('trimPlayBtn');

  if (trimAudio && !trimAudio.paused) {
    trimAudio.pause();
    btn.classList.remove('playing');
    btn.textContent = '▶ Слушать';
    return;
  }

  if (!trimAudio) {
    trimAudio = new Audio(currentAudioUrl);
  }

  trimAudio.currentTime = trimStart;
  trimAudio.play().then(() => {
    btn.classList.add('playing');
    btn.textContent = '⏸ Пауза';
  }).catch(() => {
    showToast('Не удалось воспроизвести', true);
  });

  trimAudio.ontimeupdate = () => {
    if (trimAudio.currentTime >= trimEnd) {
      trimAudio.pause();
      trimAudio.currentTime = trimStart;
      btn.classList.remove('playing');
      btn.textContent = '▶ Слушать';
    }
  };
}

async function applyTrim() {
  if (!currentFile) return;
  if (trimEnd - trimStart < 0.5) {
    showToast('Слишком короткий фрагмент', true);
    return;
  }

  showToast('Обрезаю...');

  try {
    const arrayBuffer = await currentFile.arrayBuffer();
    const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    const fullBuffer = await audioCtx.decodeAudioData(arrayBuffer);

    const sr = fullBuffer.sampleRate;
    const startSample = Math.floor(trimStart * sr);
    const endSample = Math.floor(trimEnd * sr);
    const length = Math.max(1, endSample - startSample);

    const trimmedBuffer = audioCtx.createBuffer(fullBuffer.numberOfChannels, length, sr);
    for (let ch = 0; ch < fullBuffer.numberOfChannels; ch++) {
      const src = fullBuffer.getChannelData(ch);
      const dst = trimmedBuffer.getChannelData(ch);
      for (let i = 0; i < length; i++) {
        dst[i] = src[startSample + i];
      }
    }

    trimmedBlob = bufferToWav(trimmedBuffer);
    trimmedDuration = Math.round(trimmedBuffer.duration);
    audioCtx.close();

    showToast('Фрагмент готов: ' + trimmedDuration + ' сек');
    document.getElementById('publishBtn').disabled = false;
    document.getElementById('trimPlayBtn').textContent = '▶ Слушать';
    document.getElementById('trimPlayBtn').classList.remove('playing');
  } catch (err) {
    console.error(err);
    showToast('Не удалось обрезать: ' + err.message, true);
  }
}

function bufferToWav(buffer) {
  const numCh = buffer.numberOfChannels;
  const sampleRate = buffer.sampleRate;
  const length = buffer.length * numCh * 2 + 44;
  const arrayBuffer = new ArrayBuffer(length);
  const view = new DataView(arrayBuffer);

  const writeStr = (off, s) => {
    for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i));
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, length - 8, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numCh, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * numCh * 2, true);
  view.setUint16(32, numCh * 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, length - 44, true);

  let offset = 44;
  const channels = [];
  for (let i = 0; i < numCh; i++) channels.push(buffer.getChannelData(i));

  for (let i = 0; i < buffer.length; i++) {
    for (let ch = 0; ch < numCh; ch++) {
      let s = Math.max(-1, Math.min(1, channels[ch][i]));
      view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7FFF, true);
      offset += 2;
    }
  }

  return new Blob([view], { type: 'audio/wav' });
}

function removeFile() {
  currentFile = null;
  if (currentAudioUrl) { URL.revokeObjectURL(currentAudioUrl); currentAudioUrl = null; }
  if (trimAudio) { trimAudio.pause(); trimAudio = null; }
  trimmedBlob = null;
  trimmedDuration = 0;
  currentDuration = 0;

  document.getElementById('fileInput').value = '';
  document.getElementById('fileInfo').classList.remove('show');
  document.getElementById('trimmer').classList.remove('show');
  document.getElementById('dropzone').style.display = 'block';
  document.getElementById('publishBtn').disabled = true;
}

function publishTrack() {
  if (!trimmedBlob) {
    showToast('Сначала вырежи фрагмент (кнопка "Вырезать")', true);
    return;
  }

  const title = document.getElementById('trackTitle').value.trim() || 'Без названия';
  const artist = document.getElementById('trackArtist').value.trim() || 'Аноним';

  const id = 'u_' + Date.now();
  const audioUrl = URL.createObjectURL(trimmedBlob);

  tracks.unshift({
    id,
    artist,
    title,
    duration: trimmedDuration,
    score: 5.0,
    avatar: 'blue',
    audioUrl,
    createdAt: Date.now()
  });

  saveTracks();
  renderFeed();
  renderTop();

  showToast('Трек опубликован!');
  removeFile();
  document.getElementById('trackTitle').value = '';
  document.getElementById('trackArtist').value = '';

  switchScreen('feed', document.querySelector('.nav-item'));
}

function switchScreen(name, btn) {
  document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
  document.getElementById('screen-' + name).classList.add('active');
  document.querySelectorAll('.nav-item').forEach(b => b.classList.remove('active'));
  if (btn) btn.classList.add('active');
  if (tg && tg.HapticFeedback) tg.HapticFeedback.selectionChanged();
}

let toastTimer;
function showToast(text, isError) {
  isError = !!isError;
  const el = document.getElementById('toast');
  el.textContent = text;
  el.classList.toggle('error', isError);
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2200);
  if (tg && tg.HapticFeedback) tg.HapticFeedback.notificationOccurred(isError ? 'error' : 'success');
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, m => ({
    '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'
  })[m]);
}

renderFeed();
renderTop();