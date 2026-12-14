
const tg = window.Telegram ? window.Telegram.WebApp : null;

if (tg) {
  tg.ready();
  tg.expand();
}

// ==========================================
// SOUNDVIBE — MAIN APPLICATION
// ==========================================

const defaultTracks = [
  { id: 'd1', artist: 'Alex M.', title: 'Midnight Loop', duration: 14, score: 9.4, avatar: '' },
  { id: 'd2', artist: 'Kira.Sound', title: 'Bass Drop', duration: 15, score: 8.8, avatar: 'green' },
  { id: 'd3', artist: 'Mono', title: 'Lo-fi Rain', duration: 12, score: 8.5, avatar: 'orange' }
];

const DB_NAME = 'soundvibe';
const DB_VERSION = 1;
const STORE_NAME = 'audio';

let tracks = loadTracks();

let currentFile = null;
let currentAudioUrl = null;
let currentDuration = 0;
let trimmedBlob = null;
let trimmedDuration = 0;
let trimAudio = null;
let trimStart = 0;
let trimEnd = 15;
let decodedAudioBuffer = null;
let isTrimming = false;
let currentAudio = null;
let toastTimer = null;

// ==========================================
// INDEXEDDB
// ==========================================

let dbPromise = null;

function openDatabase() {
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve, reject) => {
    if (!window.indexedDB) {
      reject(new Error('IndexedDB не поддерживается'));
      return;
    }

    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;

      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };

    request.onsuccess = () => {
      resolve(request.result);
    };

    request.onerror = () => {
      reject(request.error || new Error('Ошибка открытия базы'));
    };

    request.onblocked = () => {
      reject(new Error('База данных заблокирована'));
    };
  });

  return dbPromise;
}

async function saveAudioToDB(id, blob) {
  const db = await openDatabase();

  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE_NAME, 'readwrite');
    const store = transaction.objectStore(STORE_NAME);

    store.put(blob, id);

    transaction.oncomplete = () => resolve(true);

    transaction.onerror = () => {
      reject(transaction.error || new Error('Не удалось сохранить аудио'));
    };

    transaction.onabort = () => {
      reject(transaction.error || new Error('Сохранение отменено'));
    };
  });
}

async function getAudioFromDB(id) {
  const db = await openDatabase();

  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE_NAME, 'readonly');
    const request = transaction.objectStore(STORE_NAME).get(id);

    request.onsuccess = () => resolve(request.result || null);
    request.onerror = () => reject(request.error);
  });
}

async function deleteAudioFromDB(id) {
  const db = await openDatabase();

  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE_NAME, 'readwrite');

    transaction.objectStore(STORE_NAME).delete(id);

    transaction.oncomplete = () => resolve(true);
    transaction.onerror = () => reject(transaction.error);
  });
}

// ==========================================
// LOCAL STORAGE
// ==========================================

function loadTracks() {
  try {
    const saved = localStorage.getItem('sv_tracks');

    if (saved) {
      const parsed = JSON.parse(saved);

      if (Array.isArray(parsed)) {
        return parsed.map(track => {
          const copy = { ...track };
          delete copy.audioUrl;
          return copy;
        });
      }
    }
  } catch (e) {
    console.error('Ошибка чтения треков:', e);
  }

  return [...defaultTracks];
}

function saveTracks() {
  try {
    const toSave = tracks.map(track => {
      const copy = { ...track };
      delete copy.audioUrl;
      return copy;
    });

    localStorage.setItem('sv_tracks', JSON.stringify(toSave));
  } catch (e) {
    console.error('Ошибка сохранения треков:', e);
    showToast('Не удалось сохранить данные', true);
  }
}

// ==========================================
// RESTORE AUDIO AFTER RELOAD
// ==========================================

async function restoreAudio() {
  const userTracks = tracks.filter(track =>
    String(track.id).startsWith('u_')
  );

  for (const track of userTracks) {
    try {
      const blob = await getAudioFromDB(track.id);

      if (blob) {
        track.audioUrl = URL.createObjectURL(blob);
      }
    } catch (error) {
      console.error('Ошибка восстановления:', track.id, error);
    }
  }

  renderFeed();
  renderTop();
}

// ==========================================
// HELPERS
// ==========================================

function fmt(sec) {
  const safe = Math.max(0, Number(sec) || 0);
  const m = Math.floor(safe / 60);
  const s = Math.floor(safe % 60);

  return m + ':' + String(s).padStart(2, '0');
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, m => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  })[m]);
}

// ==========================================
// FEED
// ==========================================

const blindHeard = new Map();
let uniqueListens={};try{uniqueListens=JSON.parse(localStorage.getItem('sv_unique_listens')||'{}')||{}}catch(e){}
function listenCount(t){return Math.max(0,Number(t.listens)||0)+(uniqueListens[t.id]?1:0)}
function recordListen(id){if(uniqueListens[id]||(blindHeard.get(id)||0)<5)return;uniqueListens[id]=true;try{localStorage.setItem('sv_unique_listens',JSON.stringify(uniqueListens))}catch(e){delete uniqueListens[id];return}renderTop();}

const blindSkipped = new Set();
let blindVotes = {};
try { blindVotes = JSON.parse(localStorage.getItem('sv_blind_votes') || '{}') || {}; } catch(e) {}
function renderFeed() {
  const list = document.getElementById('feedList');
  if (!list) return;
  list.replaceChildren();
  const intro = document.createElement('p');
  intro.textContent = 'Оцени звук, а не имя. Слушай 5 секунд, чтобы открыть голосование.';
  intro.style.cssText = 'color:#a7a3b2;font-size:13px;margin:0 0 16px;line-height:1.5';
  list.append(intro);
  const all = [...tracks].sort((a,b)=>(b.createdAt||0)-(a.createdAt||0)).filter(t=>!blindSkipped.has(t.id));
  for (const t of all) {
    const own = String(t.id).startsWith('u_');
    const voted = Object.prototype.hasOwnProperty.call(blindVotes,t.id);
    const revealed = voted || own;
    const demo = !t.audioUrl && !own;
    const card = document.createElement('div');
    card.className = 'track-card';
    const needed = Math.min(5, Number(t.duration)||5);
    const ready = (blindHeard.get(t.id)||0)>=needed-.05;
    card.innerHTML = '<div class="track-top"><div class="avatar">'+(revealed?escapeHtml((t.artist||'?').charAt(0).toUpperCase()):'?')+'</div><div class="track-meta"><div class="track-artist">'+(revealed?escapeHtml(t.title):'Скрытый трек')+'</div><div class="track-title">'+(revealed?escapeHtml(t.artist):'Слепое прослушивание')+' · '+escapeHtml(t.duration)+' сек</div></div></div><div class="player"><button class="play-btn" aria-label="Воспроизвести" style="border:0"><svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg></button><div class="waveform">'+Array.from({length:32},(_,i)=>'<span style="height:'+(20+(i*37+19)%70)+'%"></span>').join('')+'</div></div>';
    const play = card.querySelector('.play-btn');
    play.onclick=()=>playTrack(t.id,play);
    const info=document.createElement('p');
    info.style.cssText='font-size:12px;color:#b4afbf;margin-top:12px';
    info.textContent=own?'Твой трек · голосование недоступно':voted?'Твой голос: '+(blindVotes[t.id]?'🔥 Цепляет':'💤 Не моё')+' · Локальная оценка: '+Number(t.score).toFixed(1)+'/10':demo?'Демо без аудио · голосование недоступно':ready?'Как тебе этот звук?':'Послушай ещё '+Math.ceil(Math.max(0,needed-(blindHeard.get(t.id)||0)))+' сек';
    card.append(info);
    const row=document.createElement('div');row.className='rate-row';
    if(!revealed){
      for(const up of [true,false]){
        const btn=document.createElement('button');btn.className='rate-btn '+(up?'rate-up':'rate-down');btn.textContent=up?'🔥 Цепляет':'💤 Не моё';btn.style.cssText='flex:1;text-align:center;background:#30283e;padding:10px 4px';btn.disabled=!ready||demo;btn.style.opacity=btn.disabled?'.4':'1';btn.onclick=()=>rateTrack(t.id,up);row.append(btn);
      }
    }
    const skip=document.createElement('button');skip.className='rate-btn';skip.textContent='Пропустить →';skip.style.cssText='flex:1;text-align:center';skip.onclick=()=>{if(currentAudioTrackId===t.id)stopCurrentPlayback();blindSkipped.add(t.id);renderFeed();};row.append(skip);card.append(row);list.append(card);
    card.blindRefresh=()=>{if(revealed||demo)return;const left=Math.max(0,needed-(blindHeard.get(t.id)||0));info.textContent=left<=.05?'Как тебе этот звук?':'Послушай ещё '+Math.ceil(left)+' сек';row.querySelectorAll('.rate-up,.rate-down').forEach(btn=>{btn.disabled=left>.05;btn.style.opacity=btn.disabled?'.4':'1';});};
  }
  if(blindSkipped.size){const reset=document.createElement('button');reset.className='primary-btn';reset.textContent='Вернуть пропущенные';reset.onclick=()=>{blindSkipped.clear();renderFeed();};list.append(reset);}
}
 
// ==========================================
// TOP
// ==========================================

function renderTop() {
  const list = document.getElementById('topList');

  if (!list) return;

  list.innerHTML = '';

  const sorted = tracks.filter(t => String(t.id).startsWith('u_') || Object.prototype.hasOwnProperty.call(blindVotes,t.id)).sort(
    (a, b) => b.score - a.score
  );

  sorted.forEach((t, i) => {
    const row = document.createElement('div');
    row.className = 'lb-row';

    const rankClass =
      i === 0 ? 'gold' :
      i === 1 ? 'silver' :
      i === 2 ? 'bronze' : '';

    const initial = (t.artist || 'A').trim()
      .charAt(0).toUpperCase();

    row.innerHTML =
      '<div class="lb-rank ' + rankClass + '">' +
        (i + 1) +
      '</div>' +
      '<div class="lb-avatar ' + escapeHtml(t.avatar || '') + '">' +
        escapeHtml(initial) +
      '</div>' +
      '<div class="lb-info">' +
        '<div class="lb-name">' +
          escapeHtml(t.artist || 'Без имени') +
        '</div>' +
        '<div class="lb-track">' +
          escapeHtml(t.title || 'Без названия') + ' · '+listenCount(t)+' просл.' +
        '</div>' +
      '</div>' +
      '<div class="lb-score">' +
        Number(t.score).toFixed(1) +
      '</div>';

    list.appendChild(row);
  });
}

// ==========================================
// TRACK PLAYBACK
// ==========================================


let currentPlaybackTimer = null;
let currentAudioTrackId = null;
let currentPlaybackButton = null;

function setPlayButton(btn, playing) {
  if (!btn) return;

  if (playing) {
    btn.innerHTML =
      '<svg viewBox="0 0 24 24">' +
      '<path d="M7 5h4v14H7zM15 5h4v14h-4z"/>' +
      '</svg>';
  } else {
    btn.innerHTML =
      '<svg viewBox="0 0 24 24">' +
      '<path d="M8 5v14l11-7z"/>' +
      '</svg>';
  }
}

function stopCurrentPlayback() {
  if (currentPlaybackTimer) {
    clearInterval(currentPlaybackTimer);
    currentPlaybackTimer = null;
  }

  if (currentAudio) {
    currentAudio.pause();
  }

  setPlayButton(currentPlaybackButton, false);

  if (currentPlaybackButton) {
    const card = currentPlaybackButton.closest('.track-card');

    if (card) {
      card.querySelectorAll('.waveform span').forEach(span => {
        span.classList.remove('played');
      });
    }
  }

  currentAudio = null;
  currentAudioTrackId = null;
  currentPlaybackButton = null;
}

function playTrack(id, btn) {
  const track = tracks.find(t => t.id === id);

  if (!track) return;

  if (!track.audioUrl) {
    showToast('Демо-трек: звук недоступен', true);
    return;
  }

  // Повторное нажатие на тот же трек — пауза или продолжение.
  if (currentAudio && currentAudioTrackId === id) {

    if (!currentAudio.paused) {
      currentAudio.pause();

      if (currentPlaybackTimer) {
        clearInterval(currentPlaybackTimer);
        currentPlaybackTimer = null;
      }

      setPlayButton(btn, false);
      return;
    }

    currentAudio.play()
      .then(() => {
        setPlayButton(btn, true);
        startWaveAnimation(currentAudio, btn);
      })
      .catch(() => {
        showToast('Не удалось продолжить воспроизведение', true);
      });

    return;
  }

  // Останавливаем предыдущий трек.
  stopCurrentPlayback();

  const audio = new Audio(track.audioUrl);

  currentAudio = audio;
  currentAudioTrackId = id;
  currentPlaybackButton = btn;

  audio.play()
    .then(() => {
      setPlayButton(btn, true);
      startWaveAnimation(audio, btn);
    })
    .catch(() => {
      if (currentAudio === audio) {
        stopCurrentPlayback();
      }

      showToast('Не удалось воспроизвести трек', true);
    });

  audio.addEventListener('ended', () => {
    if (currentAudio === audio) {
      stopCurrentPlayback();
    }
  });

  audio.addEventListener('error', () => {
    if (currentAudio === audio) {
      stopCurrentPlayback();
      showToast('Ошибка воспроизведения', true);
    }
  });
}

function startWaveAnimation(audio, btn) {
  if (currentPlaybackTimer) {
    clearInterval(currentPlaybackTimer);
  }

  const card = btn.closest('.track-card');

  if (!card) return;

  const spans = card.querySelectorAll('.waveform span');
  let previousTime = audio.currentTime;

  currentPlaybackTimer = setInterval(() => {
    if (audio.paused || audio.ended) {
      clearInterval(currentPlaybackTimer);
      currentPlaybackTimer = null;
      return;
    }

    const elapsed = audio.currentTime - previousTime;
    previousTime = audio.currentTime;
    if(elapsed>0 && elapsed<0.6 && currentAudioTrackId){blindHeard.set(currentAudioTrackId,(blindHeard.get(currentAudioTrackId)||0)+elapsed);if(card.blindRefresh)card.blindRefresh();recordListen(currentAudioTrackId);}
    const duration = audio.duration || 1;

    const progress = Math.min(
      1,
      audio.currentTime / duration
    );

    const playedCount = Math.floor(
      progress * spans.length
    );

    spans.forEach((span, i) => {
      span.classList.toggle('played', i < playedCount);
    });

  }, 100);
}


// ==========================================
// RATING
// ==========================================

function rateTrack(id, up) {
  const track=tracks.find(t=>t.id===id);
  if(!track||String(id).startsWith('u_')||!track.audioUrl||Object.prototype.hasOwnProperty.call(blindVotes,id))return;
  if((blindHeard.get(id)||0)<Math.min(5,Number(track.duration)||5)-.05)return;
  blindVotes[id]=!!up;
  try{localStorage.setItem('sv_blind_votes',JSON.stringify(blindVotes));}catch(e){delete blindVotes[id];showToast('Не удалось сохранить голос',true);return;}
  track.score=Math.round(Math.max(0,Math.min(10,Number(track.score)+(up ? 0.1 : -0.1)))*10)/10;
  stopCurrentPlayback();saveTracks();renderFeed();renderTop();showToast('Голос учтён');
}

// ==========================================
// FILE SELECTION
// ==========================================

const fileInput = document.getElementById('fileInput');
const dropzone = document.getElementById('dropzone');

fileInput.addEventListener('change', e => {
  if (e.target.files.length) {
    handleFile(e.target.files[0]);
  }
});

dropzone.addEventListener('dragover', e => {
  e.preventDefault();
  dropzone.classList.add('dragover');
});

dropzone.addEventListener('dragleave', () => {
  dropzone.classList.remove('dragover');
});

dropzone.addEventListener('drop', e => {
  e.preventDefault();
  dropzone.classList.remove('dragover');

  if (e.dataTransfer.files.length) {
    handleFile(e.dataTransfer.files[0]);
  }
});

// ==========================================
// RESET UPLOAD STATE
// ==========================================

function resetUploadState() {
  if (trimAudio) {
    trimAudio.pause();
    trimAudio.removeAttribute('src');
    trimAudio.load();
    trimAudio = null;
  }

  if (currentAudioUrl) {
    URL.revokeObjectURL(currentAudioUrl);
    currentAudioUrl = null;
  }

  currentFile = null;
  currentDuration = 0;
  decodedAudioBuffer = null;
  trimmedBlob = null;
  trimmedDuration = 0;
  trimStart = 0;
  trimEnd = 0;
  isTrimming = false;

  const applyBtn = document.querySelector('.trim-apply');

  if (applyBtn) {
    applyBtn.disabled = false;
    applyBtn.textContent = '✓ Вырезать';
  }

  document.getElementById('publishBtn').disabled = true;

  const playBtn = document.getElementById('trimPlayBtn');
  playBtn.classList.remove('playing');
  playBtn.textContent = '▶ Слушать';

  document.getElementById('fileInput').value = '';
}

// ==========================================
// REAL AUDIO WAVEFORM
// ==========================================

async function calculateWaveform(file) {
  const AudioContextClass =
    window.AudioContext || window.webkitAudioContext;

  if (!AudioContextClass) {
    throw new Error('Web Audio API недоступен');
  }

  const context = new AudioContextClass();

  try {
    const arrayBuffer = await file.arrayBuffer();

    const audioBuffer = await context.decodeAudioData(arrayBuffer);

    const channelData = [];

    for (let channel = 0; channel < audioBuffer.numberOfChannels; channel++) {
      channelData.push(audioBuffer.getChannelData(channel));
    }

    const totalSamples = audioBuffer.length;
    const peaks = [];
    const count = 60;

    for (let i = 0; i < count; i++) {
      const start = Math.floor(i * totalSamples / count);
      const end = Math.floor((i + 1) * totalSamples / count);

      let peak = 0;

      for (let ch = 0; ch < channelData.length; ch++) {
        const data = channelData[ch];

        for (let j = start; j < end; j++) {
          const value = Math.abs(data[j]);

          if (value > peak) {
            peak = value;
          }
        }
      }

      peaks.push(peak);
    }

    const maxPeak = Math.max(...peaks, 0.001);

    return {
      audioBuffer,
      peaks: peaks.map(value => value / maxPeak)
    };

  } finally {
    await context.close().catch(() => {});
  }
}

function renderWaveform(peaks) {
  const wave = document.getElementById('wavePreview');

  wave.innerHTML = '';

  peaks.forEach(peak => {
    const span = document.createElement('span');

    const height = Math.max(5, peak * 90);

    span.style.height = height + '%';

    wave.appendChild(span);
  });
}

// ==========================================
// HANDLE AUDIO FILE
// ==========================================

async function handleFile(file) {
  if (
    !file.type.startsWith('audio/') &&
    !/\.(mp3|wav|ogg|m4a|aac|flac)$/i.test(file.name)
  ) {
    showToast('Это не аудиофайл', true);
    return;
  }

  resetUploadState();

  currentFile = file;

  const fileReference = file;

  currentAudioUrl = URL.createObjectURL(file);

  const audio = new Audio();

  audio.preload = 'metadata';
  audio.src = currentAudioUrl;

  audio.addEventListener('loadedmetadata', async () => {
    if (currentFile !== fileReference) return;

    if (!Number.isFinite(audio.duration) || audio.duration < 0.5) {
      showToast('Не удалось определить длительность', true);
      return;
    }

    currentDuration = audio.duration;

    trimStart = 0;
    trimEnd = Math.min(30, currentDuration);

    document.getElementById('fileName').textContent = file.name;

    document.getElementById('fileDuration').textContent =
      'Длительность: ' + fmt(currentDuration) +
      ' (' + currentDuration.toFixed(1) + ' сек)';

    document.getElementById('fileInfo').classList.add('show');

    document.getElementById('dropzone').style.display = 'none';

    document.getElementById('trimmer').classList.add('show');

    document.getElementById('publishBtn').disabled = true;

    showToast('Анализирую аудио...');

    try {
      const result = await calculateWaveform(file);

      if (currentFile !== fileReference) return;

      decodedAudioBuffer = result.audioBuffer;

      renderWaveform(result.peaks);

      setupTrimmer();

      showToast('Аудио готово к обработке');

    } catch (error) {
      console.error('Ошибка анализа аудио:', error);

      if (currentFile === fileReference) {
        showToast('Не удалось проанализировать аудио', true);
        removeFile();
      }
    }
  }, { once: true });

  audio.addEventListener('error', () => {
    if (currentFile === fileReference) {
      showToast('Не удалось прочитать файл', true);
      removeFile();
    }
  }, { once: true });
}

// ==========================================
// TRIMMER
// ==========================================

function setupTrimmer() {
  const rangeStart = document.getElementById('rangeStart');
  const rangeEnd = document.getElementById('rangeEnd');

  rangeStart.value = 0;

  rangeEnd.value = Math.round(
    (trimEnd / currentDuration) * 1000
  );

  rangeStart.oninput = () => {
    let start = (Number(rangeStart.value) / 1000) * currentDuration;
    let end = (Number(rangeEnd.value) / 1000) * currentDuration;

    const minLength = Math.min(0.5, currentDuration);
    const maxLength = Math.min(30, currentDuration);

    start = Math.max(0, Math.min(start, currentDuration - minLength));

    if (start >= end - minLength) {
      end = start + minLength;
    }

    if (end - start > maxLength) {
      end = start + maxLength;
    }

    if (end > currentDuration) {
      end = currentDuration;
      start = Math.max(0, end - maxLength);
    }

    rangeStart.value = Math.round(start / currentDuration * 1000);
    rangeEnd.value = Math.round(end / currentDuration * 1000);

    updateTrimUI();
  };

  rangeEnd.oninput = () => {
    let start = (Number(rangeStart.value) / 1000) * currentDuration;
    let end = (Number(rangeEnd.value) / 1000) * currentDuration;

    const minLength = Math.min(0.5, currentDuration);
    const maxLength = Math.min(30, currentDuration);

    end = Math.max(minLength, Math.min(end, currentDuration));

    if (end <= start + minLength) {
      start = end - minLength;
    }

    if (end - start > maxLength) {
      start = end - maxLength;
    }

    if (start < 0) {
      start = 0;
      end = Math.min(currentDuration, maxLength);
    }

    rangeStart.value = Math.round(start / currentDuration * 1000);
    rangeEnd.value = Math.round(end / currentDuration * 1000);

    updateTrimUI();
  };

  updateTrimUI();
}

function updateTrimUI() {
  const rangeStart = document.getElementById('rangeStart');
  const rangeEnd = document.getElementById('rangeEnd');
  const fill = document.getElementById('rangeFill');

  const startPct = Number(rangeStart.value) / 10;
  const endPct = Number(rangeEnd.value) / 10;

  fill.style.left = startPct + '%';
  fill.style.width = Math.max(0, endPct - startPct) + '%';

  trimStart = (Number(rangeStart.value) / 1000) * currentDuration;
  trimEnd = (Number(rangeEnd.value) / 1000) * currentDuration;

  document.getElementById('startLabel').textContent = fmt(trimStart);
  document.getElementById('endLabel').textContent = fmt(trimEnd);

  document.getElementById('trimRange').textContent =
    fmt(trimStart) + ' – ' + fmt(trimEnd) +
    ' (' + (trimEnd - trimStart).toFixed(1) + ' сек)';

  const wave = document.getElementById('wavePreview');
  const spans = wave.querySelectorAll('span');

  const startIdx = Math.floor(startPct / 100 * spans.length);
  const endIdx = Math.ceil(endPct / 100 * spans.length);

  spans.forEach((span, i) => {
    span.classList.toggle(
      'in-range',
      i >= startIdx && i < endIdx
    );
  });

  // При изменении диапазона предыдущая обрезка становится недействительной.
  if (trimmedBlob) {
    trimmedBlob = null;
    trimmedDuration = 0;
    document.getElementById('publishBtn').disabled = true;
  }
}

// ==========================================
// TRIM PREVIEW
// ==========================================

function toggleTrimPlay() {
  if (!currentAudioUrl || !currentFile) return;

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
    if (trimAudio && trimAudio.currentTime >= trimEnd) {
      trimAudio.pause();
      trimAudio.currentTime = trimStart;

      btn.classList.remove('playing');
      btn.textContent = '▶ Слушать';
    }
  };

  trimAudio.onended = () => {
    btn.classList.remove('playing');
    btn.textContent = '▶ Слушать';
  };
}

// ==========================================
// APPLY TRIM
// ==========================================

async function applyTrim() {
  if (isTrimming) return;

  if (!currentFile || !decodedAudioBuffer) {
    showToast('Сначала выбери аудиофайл', true);
    return;
  }

  if (trimEnd - trimStart < 0.5) {
    showToast('Слишком короткий фрагмент', true);
    return;
  }

  const applyBtn = document.querySelector('.trim-apply');

  isTrimming = true;

  applyBtn.disabled = true;
  applyBtn.textContent = 'Обрабатываю...';

  if (trimAudio) {
    trimAudio.pause();
    trimAudio = null;
  }

  const playBtn = document.getElementById('trimPlayBtn');

  playBtn.classList.remove('playing');
  playBtn.textContent = '▶ Слушать';

  showToast('Обрезаю аудио...');

  let audioContext = null;

  try {
    const fullBuffer = decodedAudioBuffer;

    const sampleRate = fullBuffer.sampleRate;

    const startSample = Math.floor(trimStart * sampleRate);

    const endSample = Math.min(
      fullBuffer.length,
      Math.floor(trimEnd * sampleRate)
    );

    const length = endSample - startSample;

    if (length <= 0) {
      throw new Error('Некорректный диапазон');
    }

    audioContext = new (
      window.AudioContext || window.webkitAudioContext
    )();

    const trimmedBuffer = audioContext.createBuffer(
      fullBuffer.numberOfChannels,
      length,
      sampleRate
    );

    for (let channel = 0; channel < fullBuffer.numberOfChannels; channel++) {
      const source = fullBuffer.getChannelData(channel);
      const destination = trimmedBuffer.getChannelData(channel);

      destination.set(
        source.subarray(startSample, endSample)
      );
    }

    const blob = bufferToWav(trimmedBuffer);

    if (blob.size === 0) {
      throw new Error('Получен пустой аудиофайл');
    }

    trimmedBlob = blob;
    trimmedDuration = trimmedBuffer.duration;

    document.getElementById('publishBtn').disabled = false;

    showToast(
      'Фрагмент готов: ' + trimmedDuration.toFixed(1) + ' сек'
    );

  } catch (error) {
    console.error('Ошибка обрезки:', error);

    trimmedBlob = null;
    trimmedDuration = 0;

    document.getElementById('publishBtn').disabled = true;

    showToast('Не удалось обрезать аудио', true);

  } finally {
    if (audioContext) {
      await audioContext.close().catch(() => {});
    }

    isTrimming = false;

    applyBtn.disabled = false;
    applyBtn.textContent = '✓ Вырезать';
  }
}

// ==========================================
// WAV ENCODER
// ==========================================

function bufferToWav(buffer) {
  const numChannels = buffer.numberOfChannels;
  const sampleRate = buffer.sampleRate;

  const dataLength = buffer.length * numChannels * 2;
  const totalLength = dataLength + 44;

  const arrayBuffer = new ArrayBuffer(totalLength);
  const view = new DataView(arrayBuffer);

  function writeString(offset, value) {
    for (let i = 0; i < value.length; i++) {
      view.setUint8(offset + i, value.charCodeAt(i));
    }
  }

  writeString(0, 'RIFF');
  view.setUint32(4, totalLength - 8, true);
  writeString(8, 'WAVE');

  writeString(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);

  view.setUint32(
    28,
    sampleRate * numChannels * 2,
    true
  );

  view.setUint16(32, numChannels * 2, true);
  view.setUint16(34, 16, true);

  writeString(36, 'data');
  view.setUint32(40, dataLength, true);

  const channels = [];

  for (let i = 0; i < numChannels; i++) {
    channels.push(buffer.getChannelData(i));
  }

  let offset = 44;

  for (let i = 0; i < buffer.length; i++) {
    for (let channel = 0; channel < numChannels; channel++) {
      const sample = Math.max(
        -1,
        Math.min(1, channels[channel][i])
      );

      view.setInt16(
        offset,
        sample < 0
          ? sample * 0x8000
          : sample * 0x7FFF,
        true
      );

      offset += 2;
    }
  }

  return new Blob([arrayBuffer], {
    type: 'audio/wav'
  });
}

// ==========================================
// REMOVE SELECTED FILE
// ==========================================

function removeFile() {
  resetUploadState();

  document.getElementById('fileInfo').classList.remove('show');

  document.getElementById('trimmer').classList.remove('show');

  document.getElementById('dropzone').style.display = 'block';

  document.getElementById('wavePreview').innerHTML = '';
}

// ==========================================
// PUBLISH TRACK
// ==========================================

async function publishTrack() {
  if (isTrimming) return;

  if (!trimmedBlob) {
    showToast('Сначала вырежи фрагмент', true);
    return;
  }

  const publishBtn = document.getElementById('publishBtn');

  if (publishBtn.disabled) return;

  publishBtn.disabled = true;

  const title =
    document.getElementById('trackTitle').value.trim() ||
    'Без названия';

  const artist =
    document.getElementById('trackArtist').value.trim() ||
    'Аноним';

  const id = 'u_' + Date.now();

  const blob = trimmedBlob;
  const duration = trimmedDuration;

  const audioUrl = URL.createObjectURL(blob);

  const track = {
    id,
    artist,
    title,
    duration: Number(duration.toFixed(1)),
    score: 5.0,
    avatar: 'blue',
    audioUrl,
    createdAt: Date.now()
  };

  // Запускаем воспроизведение сразу из пользовательского нажатия.
  // Не ждём завершения IndexedDB, чтобы не потерять user activation.

  if (currentAudio) {
    currentAudio.pause();
    currentAudio = null;
  }

  const newAudio = new Audio(audioUrl);
  currentAudio = newAudio;

  const playbackPromise = newAudio.play();

  tracks.unshift(track);

  renderFeed();
  renderTop();

  switchScreen('feed', document.querySelector('.nav-item'));

  showToast('Сохраняю трек...');

  try {
    // Сначала сохраняем Blob в IndexedDB.
    await saveAudioToDB(id, blob);

    // Затем сохраняем метаданные.
    saveTracks();

    showToast('Трек опубликован!');

    // Сбрасываем только форму загрузки.
    // URL опубликованного трека не отзываем.

    currentFile = null;
    currentAudioUrl && URL.revokeObjectURL(currentAudioUrl);
    currentAudioUrl = null;

    if (trimAudio) {
      trimAudio.pause();
      trimAudio = null;
    }

    decodedAudioBuffer = null;
    trimmedBlob = null;
    trimmedDuration = 0;
    currentDuration = 0;
    trimStart = 0;
    trimEnd = 0;

    document.getElementById('fileInput').value = '';

    document.getElementById('fileInfo').classList.remove('show');
    document.getElementById('trimmer').classList.remove('show');

    document.getElementById('wavePreview').innerHTML = '';

    document.getElementById('dropzone').style.display = 'block';

    document.getElementById('trackTitle').value = '';
    document.getElementById('trackArtist').value = '';

    publishBtn.disabled = true;

    // Если браузер запретил автоматический запуск,
    // трек всё равно доступен в ленте для ручного запуска.

    if (playbackPromise) {
      playbackPromise.catch(() => {
        showToast('Трек опубликован. Нажми Play для прослушивания');
      });
    }

  } catch (error) {
    console.error('Ошибка публикации:', error);

    tracks = tracks.filter(t => t.id !== id);

    renderFeed();
    renderTop();

    if (currentAudio === newAudio) {
      newAudio.pause();
      currentAudio = null;
    }

    URL.revokeObjectURL(audioUrl);

    publishBtn.disabled = false;

    showToast('Ошибка сохранения аудио. Попробуй ещё раз', true);
  }
}

// ==========================================
// NAVIGATION
// ==========================================

function switchScreen(name, btn) {
  document.querySelectorAll('.screen').forEach(screen => {
    screen.classList.remove('active');
  });

  const target = document.getElementById('screen-' + name);

  if (target) {
    target.classList.add('active');
  }

  document.querySelectorAll('.nav-item').forEach(item => {
    item.classList.remove('active');
  });

  if (btn) {
    btn.classList.add('active');
  }

  if (tg && tg.HapticFeedback) {
    tg.HapticFeedback.selectionChanged();
  }
}

// ==========================================
// TOASTS AND HAPTIC
// ==========================================

function showToast(message, isError) {
  const el = document.getElementById('toast');

  el.textContent = message;

  el.classList.toggle('error', !!isError);
  el.classList.add('show');

  clearTimeout(toastTimer);

  toastTimer = setTimeout(() => {
    el.classList.remove('show');
  }, 2200);

  if (tg && tg.HapticFeedback) {
    tg.HapticFeedback.notificationOccurred(
      isError ? 'error' : 'success'
    );
  }
}

// ==========================================
// INITIALIZATION
// ==========================================

renderFeed();
renderTop();

restoreAudio().catch(error => {
  console.error('Ошибка восстановления аудио:', error);
  showToast('Не удалось восстановить аудиофайлы', true);
});

// === END OF FILE ===
