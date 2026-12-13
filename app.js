/* ============================================================
   المصحف الإلكتروني — منطق التطبيق
   ============================================================ */

import { Mushaf } from './mushaf.js';
import { Player } from './player.js';

/* ---------------- أدوات ---------------- */
const AR = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];
const toAr = (n) => String(n).replace(/\d/g, (d) => AR[+d]);
const pad3 = (n) => String(n).padStart(3, '0');
const fmtTime = (sec) => {
  if (!sec || !isFinite(sec)) return '0:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
};

const store = {
  get(key, fallback) {
    try {
      const raw = localStorage.getItem(`quran:${key}`);
      return raw ? JSON.parse(raw) : fallback;
    } catch (e) { return fallback; }
  },
  set(key, value) {
    try { localStorage.setItem(`quran:${key}`, JSON.stringify(value)); } catch (e) { /* تجاهل */ }
  },
};

/* ---------------- الحالة ---------------- */
const state = {
  reciters: [],
  reciter: null,
  view: 'home',
  page: 1,
  ayah: null,
  follow: true,
  settings: Object.assign(
    { speed: 1, volume: 1, theme: 'light', scale: 1 },
    store.get('settings', {})
  ),
};

const data = {
  surahs: null, juzs: null, meta: null, surahNames: null,
  pages: null, ayahs: null,
  ayahKey: null, ayahPage: null, ayahJuz: null, ayahHizb: null,
  ayahNum: null, ayahInSurah: null, ayahText: null, ayahSurah: null,
  pageFirstAyah: null,
};

let mushaf = null;
let player = null;

/* ---------------- عناصر الصفحة ---------------- */
const el = (id) => document.getElementById(id);
const els = {
  home: el('viewHome'),
  mushaf: el('viewMushaf'),
  grid: el('recitersGrid'),
  empty: el('recitersEmpty'),
  search: el('reciterSearch'),
  sort: el('reciterSort'),
  modal: el('modal'),
  modalTitle: el('modalTitle'),
  modalBody: el('modalBody'),
  toast: el('toast'),
  metaSurah: el('metaSurah'),
  metaPage: el('metaPage'),
  metaJuz: el('metaJuz'),
  metaHizb: el('metaHizb'),
  paperSurah: el('paperSurah'),
  paperPage: el('paperPageNum'),
  paperJuz: el('paperJuz'),
  chipName: el('reciterChipName'),
  chipImg: el('reciterChipImg'),
  nowLabel: el('nowLabel'),
  nowAyah: el('nowAyah'),
  seek: el('seek'),
  timeNow: el('timeNow'),
  timeTotal: el('timeTotal'),
  btnPlay: el('btnPlay'),
  playIcon: el('playIcon'),
  btnRepeat: el('btnRepeat'),
  btnRange: el('btnRange'),
  rangeNote: el('rangeNote'),
  rangeClear: el('rangeClear'),
  volume: el('volume'),
  speed: el('speed'),
  pageLoading: el('pageLoading'),
  pageError: el('pageError'),
  pageErrorText: el('pageErrorText'),
};

/* ---------------- تحميل البيانات ---------------- */
async function loadJson(path) {
  const res = await fetch(path, { cache: 'force-cache' });
  if (!res.ok) throw new Error(`${path}: ${res.status}`);
  return res.json();
}

async function boot() {
  bindChrome();
  try {
    const [reciters, surahs, juzs, meta, surahNames] = await Promise.all([
      loadJson('data/reciters.json'),
      loadJson('data/surahs.json'),
      loadJson('data/juz.json'),
      loadJson('data/meta.json'),
      loadJson('data/surah_name.json'),
    ]);
    state.reciters = reciters;
    data.surahs = surahs;
    data.juzs = juzs;
    data.meta = meta;
    data.surahNames = surahNames;
  } catch (e) {
    showFatal('تعذّر تحميل بيانات الموقع. تحقّق من الاتصال وأعد تحميل الصفحة.');
    return;
  }

  applySettings();
  renderReciters();
  restoreLast();

  player = new Player(appApi);
  bindPlayer();
  route();
}

function showFatal(msg) {
  const box = document.createElement('div');
  box.className = 'fatal';
  box.textContent = msg;
  els.home.prepend(box);
}

async function loadQuranData() {
  if (data.pages) return;
  const [pages, ayahs] = await Promise.all([
    loadJson('data/pages.json'),
    loadJson('data/ayahs.json'),
  ]);
  data.pages = pages;
  data.ayahs = ayahs;
  const n = ayahs.length;
  data.ayahKey = new Array(n);
  data.ayahPage = new Int16Array(n);
  data.ayahJuz = new Uint8Array(n);
  data.ayahHizb = new Uint16Array(n);
  data.ayahNum = new Uint16Array(n);
  data.ayahInSurah = new Uint16Array(n);
  data.ayahText = new Array(n);
  data.ayahSurah = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const row = ayahs[i];
    data.ayahKey[i] = row[0];
    data.ayahPage[i] = row[1];
    data.ayahJuz[i] = row[2];
    data.ayahHizb[i] = row[3];
    data.ayahNum[i] = row[5 - 1] !== undefined ? row[4] : row[4];
    data.ayahText[i] = row[6];
    const parts = row[0].split(':');
    data.ayahSurah[i] = parseInt(parts[0], 10);
    data.ayahInSurah[i] = parseInt(parts[1], 10);
  }
  data.pageFirstAyah = new Uint16Array(605);
  for (const page of pages) {
    for (const line of page.lines) {
      if (line.t === 'a' && line.w.length) {
        data.pageFirstAyah[page.n] = line.w[0][1];
        break;
      }
    }
  }
}

/* ---------------- الواجهة الرئيسية ---------------- */
function renderReciters() {
  const term = (els.search.value || '').trim();
  const sort = els.sort.value;
  let list = state.reciters.slice();

  if (term) {
    const t = term.replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه');
    list = list.filter((r) => {
      const name = r.name.replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه');
      return name.includes(t) || r.short.includes(t);
    });
  }
  if (sort === 'alpha') list.sort((a, b) => a.name.localeCompare(b.name, 'ar'));
  if (sort === 'surah') list.sort((a, b) => (a.surahs === 'all' ? -1 : 0) - (b.surahs === 'all' ? -1 : 0));

  els.grid.replaceChildren(...list.map(reciterCard));
  els.empty.hidden = list.length > 0;
}


/* حرف المونوجرام: أول حرف بعد «ال» التعريف */
function monogramOf(r) {
  const base = (r.short || r.name || 'ق').replace(/^ال/, '').trim();
  return base.slice(0, 1) || 'ق';
}

function reciterCard(r) {
  const card = document.createElement('article');
  card.className = 'reciter-card';
  card.tabIndex = 0;
  card.setAttribute('role', 'button');
  card.setAttribute('aria-label', `افتح مصحف ${r.name}`);

  const photo = document.createElement('div');
  photo.className = 'reciter-photo';
  if (r.photo) {
    const img = document.createElement('img');
    img.src = r.photo;
    img.alt = r.name;
    img.loading = 'lazy';
    img.addEventListener('error', () => {
      img.remove();
      photo.classList.add('is-mono');
      photo.insertAdjacentHTML('afterbegin', `<span class="reciter-initials"><span class="initials-ring">${monogramOf(r)}</span></span>`);
    });
    photo.appendChild(img);
  } else {
    photo.classList.add('is-mono');
    photo.innerHTML = `<span class="reciter-initials"><span class="initials-ring">${monogramOf(r)}</span></span>`;
  }
  if (r.badge) {
    const badge = document.createElement('span');
    badge.className = 'reciter-badge';
    badge.textContent = r.badge;
    photo.appendChild(badge);
  }

  const body = document.createElement('div');
  body.className = 'reciter-body';
  body.innerHTML = `
    <h3 class="reciter-name">${r.name}</h3>
    <p class="reciter-sub">${r.style || ''}</p>
    <span class="reciter-cta">اقرأ واستمع
      <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M9 6l6 6-6 6" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg>
    </span>`;

  card.append(photo, body);
  const open = () => openMushaf(r.id);
  card.addEventListener('click', open);
  card.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); }
  });
  return card;
}

/* ---------------- التوجيه ---------------- */
function route() {
  const hash = location.hash.replace(/^#\/?/, '');
  if (hash.startsWith('mushaf')) {
    const params = new URLSearchParams(hash.split('?')[1] || '');
    const rid = params.get('r') || (state.reciter && state.reciter.id);
    const page = params.get('p');
    openMushaf(rid, { page: page ? Number(page) : null, silent: true });
  } else {
    showView('home');
    if (hash.startsWith('reciters')) {
      document.getElementById('recitersSection').scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }
}

function showView(name) {
  state.view = name;
  els.home.hidden = name !== 'home';
  els.home.classList.toggle('is-active', name === 'home');
  els.mushaf.hidden = name !== 'mushaf';
  els.mushaf.classList.toggle('is-active', name === 'mushaf');
  document.body.classList.toggle('in-mushaf', name === 'mushaf');
  document.querySelectorAll('[data-nav]').forEach((a) => {
    a.classList.toggle('is-active', a.dataset.nav === (name === 'home' ? 'home' : 'mushaf'));
  });
  window.scrollTo({ top: 0, behavior: 'instant' in window ? 'instant' : 'auto' });
}

/* ---------------- فتح المصحف ---------------- */
async function openMushaf(reciterId, { page = null, ayah = null, silent = false } = {}) {
  const reciter = state.reciters.find((r) => r.id === reciterId) || state.reciters[0];
  if (!reciter) return;

  state.reciter = reciter;
  const last = store.get('last', null);
  let targetPage = page;
  if (!targetPage) {
    targetPage = last && last.reciter === reciter.id ? last.page : 1;
  }
  targetPage = Math.min(604, Math.max(1, Number(targetPage) || 1));

  if (!data.pages) {
    showView('mushaf');
    els.pageLoading.hidden = false;
    try {
      await loadQuranData();
    } catch (e) {
      els.pageLoading.hidden = true;
      els.pageError.hidden = false;
      els.pageErrorText.textContent = 'تعذّر تحميل بيانات المصحف. أعد المحاولة.';
      return;
    }
  }

  if (!mushaf) {
    mushaf = new Mushaf({
      pageEl: el('quranPage'),
      paperEl: el('mushafPaper'),
      loadingEl: els.pageLoading,
      errorEl: els.pageError,
      errorTextEl: els.pageErrorText,
      data,
      onWordClick: (idx) => {
        state.follow = true;
        player.jumpTo(idx, { play: true });
      },
      onPageChange: (p) => {
        state.page = p;
        updateMeta();
        persist();
        history.replaceState(null, '', `#/mushaf?r=${state.reciter.id}&p=${p}`);
      },
    });
  }
  mushaf.setInk(state.settings.theme === 'dark' ? '#efe6d0' : '#16130f');
  mushaf.setScale(state.settings.scale);

  showView('mushaf');
  updateReciterChip();

  const startAyah = ayah != null ? ayah : (data.pageFirstAyah[targetPage] ?? 0);
  state.ayah = startAyah;
  state.follow = true;
  await mushaf.render(targetPage);
  mushaf.highlight(state.ayah);
  updateMeta();
  updateNow();
  if (!silent) el('btnPlay').focus({ preventScroll: true });
}

function updateReciterChip() {
  const r = state.reciter;
  if (!r) return;
  els.chipName.textContent = r.short;
  els.chipImg.style.backgroundImage = r.photo ? `url('${r.photo}')` : '';
  els.chipImg.style.background = r.photo
    ? `url('${r.photo}') center/cover`
    : 'linear-gradient(180deg, var(--green-700), var(--green-900))';
}

function updateMeta() {
  const page = state.page;
  const ayahIdx = state.ayah != null ? state.ayah : (data.pageFirstAyah ? data.pageFirstAyah[page] : 0);
  const surahNum = data.ayahSurah ? data.ayahSurah[ayahIdx] || 1 : 1;
  const surah = data.surahs[surahNum - 1];
  const juz = data.ayahJuz ? data.ayahJuz[ayahIdx] || 1 : 1;
  const hizb = data.ayahHizb ? Math.ceil(data.ayahHizb[ayahIdx] / 4) || 1 : 1;

  els.metaSurah.textContent = `سورة ${surah.name}`;
  els.metaPage.textContent = toAr(page);
  els.metaJuz.textContent = toAr(juz);
  els.metaHizb.textContent = `الحزب ${toAr(hizb)}`;
  if (el('prevJuz')) el('prevJuz').disabled = juz <= 1;
  if (el('nextJuz')) el('nextJuz').disabled = juz >= 30;
  els.paperSurah.textContent = `سورة ${surah.name}`;
  els.paperPage.textContent = toAr(page);
  els.paperJuz.textContent = `الجزء ${toAr(juz)}`;
  document.title = `سورة ${surah.name} — صفحة ${toAr(page)} | المصحف الإلكتروني`;
}

function updateNow() {
  if (state.ayah == null || !data.ayahText) {
    els.nowLabel.textContent = 'لم تبدأ التلاوة';
    els.nowAyah.textContent = '';
    return;
  }
  const i = state.ayah;
  const s = data.ayahSurah[i];
  const name = data.surahs[s - 1].name;
  els.nowLabel.textContent = `سورة ${name} — الآية ${toAr(data.ayahInSurah[i])}`;
  els.nowAyah.textContent = data.ayahText[i];
}

function persist() {
  if (!state.reciter) return;
  store.set('last', { reciter: state.reciter.id, page: state.page, ayah: state.ayah });
}

function restoreLast() {
  const last = store.get('last', null);
  const btn = el('continueBtn');
  if (last && state.reciters.some((r) => r.id === last.reciter)) {
    const r = state.reciters.find((x) => x.id === last.reciter);
    btn.textContent = `متابعة القراءة مع ${r.short}`;
    btn.dataset.reciter = r.id;
    btn.dataset.page = last.page;
  }
  state.reciter = last ? state.reciters.find((r) => r.id === last.reciter) || state.reciters[0] : state.reciters[0];
}

/* ---------------- واجهة برمجة المشغل ---------------- */
const appApi = {
  settings: state.settings,

  ayahUrl(idx) {
    if (idx == null || !state.reciter || !data.ayahKey) return null;
    const key = data.ayahKey[idx];
    const [s, a] = key.split(':').map(Number);
    if (!isSurahAvailable(state.reciter, s)) return null;
    return `${state.reciter.base}${pad3(s)}${pad3(a)}.mp3`;
  },

  canPlay(idx) { return !!this.ayahUrl(idx); },

  surahRangeOf(idx) {
    if (idx == null || !data.ayahSurah) return null;
    const s = data.ayahSurah[idx];
    const surah = data.surahs[s - 1];
    if (!surah) return null;
    return [surah.first, surah.first + surah.count - 1];
  },

  lastAyahIndex() { return data.ayahKey ? data.ayahKey.length - 1 : 6235; },

  onAyahChange(idx) {
    state.ayah = idx;
    const page = data.ayahPage[idx];
    if (state.follow && page && page !== state.page && mushaf) {
      mushaf.render(page).then(() => mushaf.highlight(idx));
    } else if (mushaf) {
      mushaf.highlight(idx);
    }
    updateMeta();
    updateNow();
    persist();
  },

  onProgress({ ratio, now, total }) {
    els.seek.value = String(Math.round(ratio * 1000));
    els.timeNow.textContent = fmtTime(now);
    els.timeTotal.textContent = fmtTime(total);
  },

  onPlayState(playing) {
    els.playIcon.innerHTML = playing
      ? '<path d="M8 5h3.4v14H8zM12.6 5H16v14h-3.4z" fill="currentColor"/>'
      : '<path d="M8 5.5v13l11-6.5z" fill="currentColor"/>';
    els.btnPlay.setAttribute('aria-label', playing ? 'إيقاف' : 'تشغيل');
    els.btnPlay.title = playing ? 'إيقاف' : 'تشغيل';
    if (!playing) { /* لا شيء */ }
  },

  onBuffering(on) {
    if (on) els.nowLabel.dataset.buffering = '1';
    else delete els.nowLabel.dataset.buffering;
  },

  onAudioError(idx) {
    const name = data.ayahKey && idx != null ? data.surahs[data.ayahSurah[idx] - 1].name : '';
    toast(`تعذّر تحميل تلاوة${name ? ` سورة ${name}` : ''}. تحقّق من الاتصال ثم أعد المحاولة.`);
  },

  onModeChange(mode, range) {
    els.btnRepeat.classList.toggle('is-on', mode === 'ayah');
    els.btnRange.classList.toggle('is-on', mode === 'range');
    if (mode === 'range' && range) {
      const from = range.from;
      const to = range.to;
      els.rangeNote.hidden = false;
      els.rangeNote.textContent = `تكرار المقطع: ${labelOf(from)} ← ${labelOf(to)}`;
      els.rangeClear.hidden = false;
    } else if (mode === 'surah') {
      els.rangeNote.hidden = false;
      els.rangeNote.textContent = 'تشغيل السورة كاملة';
      els.rangeClear.hidden = true;
    } else {
      els.rangeNote.hidden = true;
      els.rangeClear.hidden = true;
    }
  },

  notifyUnavailable(idx) {
    const s = data.ayahSurah ? data.ayahSurah[idx] : 1;
    const name = data.surahs[s - 1].name;
    toast(`تلاوة سورة ${name} غير متاحة لهذا الشيخ. اختر شيخًا آخر.`);
  },

  toast,
};

function labelOf(idx) {
  const s = data.ayahSurah[idx];
  return `الآية ${toAr(data.ayahInSurah[idx])} من ${data.surahs[s - 1].name}`;
}

function isSurahAvailable(reciter, s) {
  if (!reciter.surahs || reciter.surahs === 'all') return true;
  return reciter.surahs.some(([a, b]) => s >= a && s <= b);
}

/* ---------------- ربط عناصر المشغل ---------------- */
function bindPlayer() {
  els.btnPlay.addEventListener('click', () => {
    state.follow = true;
    if (player.audio.paused) {
      if (player.idx == null || player.idx !== state.ayah) player.jumpTo(state.ayah ?? 0, { play: true });
      else player.play();
    } else {
      player.pause();
    }
  });

  el('btnNextAyah').addEventListener('click', () => { state.follow = true; player.next(); });
  el('btnPrevAyah').addEventListener('click', () => { state.follow = true; player.prev(); });

  els.btnRepeat.addEventListener('click', () => {
    player.setRepeatAyah(player.mode !== 'ayah');
    toast(player.mode === 'ayah' ? 'تكرار الآية مُفعّل' : 'تكرار الآية مُوقف');
  });

  els.btnRange.addEventListener('click', () => {
    if (player.mode === 'range') { player.clearRange(); return; }
    const from = state.ayah;
    openRangeDialog(from);
  });

  els.rangeClear.addEventListener('click', () => player.clearRange());

  el('btnWholeSurah').addEventListener('click', () => {
    state.follow = true;
    player.playWholeSurah();
  });

  els.seek.addEventListener('input', () => player.seekTo(Number(els.seek.value) / 1000));

  els.volume.addEventListener('input', () => {
    const v = Number(els.volume.value) / 100;
    state.settings.volume = v;
    player.setVolume(v);
    player.setMuted(v === 0);
    store.set('settings', state.settings);
  });

  els.speed.addEventListener('change', () => {
    const v = Number(els.speed.value);
    state.settings.speed = v;
    player.setSpeed(v);
    store.set('settings', state.settings);
  });

  el('btnMute').addEventListener('click', () => {
    const muted = !player.audio.muted;
    player.setMuted(muted);
    toast(muted ? 'تم كتم الصوت' : 'تم تشغيل الصوت');
  });

  player.setVolume(state.settings.volume);
  player.setSpeed(state.settings.speed);
  els.volume.value = String(Math.round(state.settings.volume * 100));
  els.speed.value = String(state.settings.speed);
}

function openRangeDialog(from) {
  const body = document.createElement('div');
  body.innerHTML = `
    <p class="modal-note">اختر آخر آية في المقطع، وسيكرر المشغل من <b>${labelOf(from)}</b> إلى آخر آية تختارها.</p>
    <div class="field-row">
      <label for="rangeTo">آخر آية (رقمها في السورة)</label>
      <input id="rangeTo" type="number" min="1" value="${data.ayahInSurah[from]}" inputmode="numeric">
    </div>
    <div class="field-row">
      <button class="btn btn-gold" id="rangeApply" type="button">تفعيل التكرار</button>
    </div>`;
  openModal('تكرار مقطع', body);
  body.querySelector('#rangeApply').addEventListener('click', () => {
    const s = data.ayahSurah[from];
    const surah = data.surahs[s - 1];
    const n = Math.max(1, Math.min(surah.count, Number(body.querySelector('#rangeTo').value) || 1));
    const to = surah.first + n - 1;
    player.setRange(from, to);
    closeModal();
    toast('تم تفعيل تكرار المقطع');
  });
}

/* ---------------- النوافذ ---------------- */
function openModal(title, content, opts = {}) {
  els.modalTitle.textContent = title;
  els.modalBody.replaceChildren(content);
  els.modal.hidden = false;
  document.body.classList.add('modal-open');
  if (opts.onClose) els.modal._onClose = opts.onClose;
}

function closeModal() {
  els.modal.hidden = true;
  document.body.classList.remove('modal-open');
  const cb = els.modal._onClose;
  els.modal._onClose = null;
  if (cb) cb();
}

function openSurahList() {
  const wrap = document.createElement('div');
  wrap.className = 'list-grid';
  data.surahs.forEach((s) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'list-item' + (state.ayah != null && data.ayahSurah[state.ayah] === s.n ? ' is-current' : '');
    b.innerHTML = `<span class="num">${toAr(s.n)}</span>
      <span><span class="label">${s.name}</span><br><span class="sub">${toAr(s.count)} آية · صفحة ${toAr(s.page)}</span></span>`;
    b.addEventListener('click', () => {
      closeModal();
      goToAyah(s.first, { play: player.playing });
    });
    wrap.appendChild(b);
  });
  openModal('السور', wrap);
}

function openJuzList() {
  const wrap = document.createElement('div');
  wrap.className = 'list-grid';
  data.juzs.forEach((j) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'list-item';
    b.innerHTML = `<span class="num">${toAr(j.n)}</span>
      <span><span class="label">الجزء ${toAr(j.n)}</span><br><span class="sub">يبدأ من صفحة ${toAr(j.page)}</span></span>`;
    b.addEventListener('click', () => {
      closeModal();
      goToAyah(j.first, { play: player.playing });
    });
    wrap.appendChild(b);
  });
  openModal('الأجزاء الثلاثون', wrap);
}

function openPageJump() {
  const body = document.createElement('div');
  body.innerHTML = `
    <p class="modal-note">المصحف ٦٠٤ صفحات. اكتب رقم الصفحة للانتقال إليها مباشرة.</p>
    <div class="field-row">
      <label for="pageInput">رقم الصفحة</label>
      <input id="pageInput" type="number" min="1" max="604" value="${state.page}" inputmode="numeric">
      <button class="btn btn-gold" id="pageGo" type="button">انتقال</button>
    </div>`;
  openModal('الانتقال إلى صفحة', body);
  const go = () => {
    const p = Math.max(1, Math.min(604, Number(body.querySelector('#pageInput').value) || 1));
    closeModal();
    state.follow = false;
    mushaf.render(p).then(() => {
      const first = data.pageFirstAyah[p];
      if (first != null) { state.ayah = first; mushaf.highlight(first); updateMeta(); updateNow(); persist(); }
    });
  };
  body.querySelector('#pageGo').addEventListener('click', go);
  body.querySelector('#pageInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
}

function openSettings() {
  const s = state.settings;
  const body = document.createElement('div');
  body.innerHTML = `
    <div class="setting-row">
      <span class="setting-label">حجم خط المصحف
        <span class="setting-hint">يكبّر الصفحة أو يصغّرها</span></span>
      <input id="setScale" type="range" min="80" max="130" step="5" value="${Math.round(s.scale * 100)}">
    </div>
    <div class="setting-row">
      <span class="setting-label">وضع القراءة الليلي
        <span class="setting-hint">خلفية داكنة وخط فاتح</span></span>
      <label class="switch"><input id="setTheme" type="checkbox" ${s.theme === 'dark' ? 'checked' : ''}> داكن</label>
    </div>
    <div class="setting-row">
      <span class="setting-label">سرعة التلاوة</span>
      <select id="setSpeed">
        ${[0.75, 1, 1.25, 1.5, 2].map((v) => `<option value="${v}" ${s.speed === v ? 'selected' : ''}>${v}×</option>`).join('')}
      </select>
    </div>
    <div class="setting-row">
      <span class="setting-label">الشيخ الحالي</span>
      <button class="btn btn-ghost btn-small" id="setReciter" type="button">تغيير الشيخ</button>
    </div>`;
  openModal('إعدادات القراءة والصوت', body);

  body.querySelector('#setScale').addEventListener('input', (e) => {
    state.settings.scale = Number(e.target.value) / 100;
    mushaf && mushaf.setScale(state.settings.scale);
    store.set('settings', state.settings);
  });
  body.querySelector('#setTheme').addEventListener('change', (e) => {
    state.settings.theme = e.target.checked ? 'dark' : 'light';
    applySettings();
    store.set('settings', state.settings);
  });
  body.querySelector('#setSpeed').addEventListener('change', (e) => {
    state.settings.speed = Number(e.target.value);
    player.setSpeed(state.settings.speed);
    els.speed.value = String(state.settings.speed);
    store.set('settings', state.settings);
  });
  body.querySelector('#setReciter').addEventListener('click', () => { closeModal(); openReciterPicker(); });
}

function openReciterPicker() {
  const wrap = document.createElement('div');
  wrap.className = 'list-grid';
  state.reciters.forEach((r) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'list-item' + (state.reciter && state.reciter.id === r.id ? ' is-current' : '');
    b.innerHTML = `<span class="num" style="background-image:url('${r.photo}');background-size:cover"></span>
      <span><span class="label">${r.short}</span><br><span class="sub">${r.style || ''}</span></span>`;
    b.addEventListener('click', () => {
      closeModal();
      switchReciter(r.id);
    });
    wrap.appendChild(b);
  });
  openModal('اختيار الشيخ', wrap);
}

function switchReciter(id) {
  const r = state.reciters.find((x) => x.id === id);
  if (!r || !state.reciter || r.id === state.reciter.id) return;
  const keepPage = state.page;
  const keepAyah = state.ayah;
  const wasPlaying = player.playing;
  state.reciter = r;
  updateReciterChip();
  persist();
  const surahNum = data.ayahSurah ? data.ayahSurah[keepAyah] : 1;
  if (!isSurahAvailable(r, surahNum)) {
    toast(`الشيخ ${r.short} لا تتوفر له تلاوة سورة ${data.surahs[surahNum - 1].name}. ستبقى على الصفحة نفسها.`);
    player.pause();
    return;
  }
  player.load(keepAyah, { play: wasPlaying });
  mushaf && mushaf.render(keepPage).then(() => mushaf.highlight(keepAyah));
  toast(`الشيخ ${r.name}`);
}

function openCredits() {
  const body = document.createElement('div');
  body.innerHTML = `
    <p class="modal-note">نص المصحف وترتيب صفحاته من خطوط مجمع الملك فهد لطباعة المصحف الشريف (KFGQPC V4) المتاحة عبر Quranic Universal Library، وتُعرض الصفحات بالرسم العثماني بترتيب المصحف المدني (٦٠٤ صفحة).</p>
    <p class="modal-note">التلاوات آية بآية من موقع everyayah.com، وهي ملفات صوتية متاحة للاستخدام العام.</p>
    <p class="modal-note">صور القراء من ويكيميديا كومنز، وهذه تفاصيل كل صورة ورخصتها:</p>
    <ul class="credits-list" id="creditsList"></ul>`;
  openModal('المصادر وحقوق الصور', body);
  loadJson('assets/reciters/credits.json').then((credits) => {
    const list = body.querySelector('#creditsList');
    if (!list) return;
    Object.values(credits).forEach((c) => {
      const li = document.createElement('li');
      const a = document.createElement('a');
      a.href = c.page;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.textContent = c.file.replace(/^File:/, '');
      li.append(a, document.createTextNode(` — ${c.license}`));
      list.appendChild(li);
    });
  }).catch(() => { /* تجاهل */ });
}

function goToAyah(idx, { play = false } = {}) {
  if (idx == null) return;
  state.follow = true;
  const page = data.ayahPage[idx];
  state.ayah = idx;
  if (mushaf && page !== state.page) {
    mushaf.render(page).then(() => { mushaf.highlight(idx); updateMeta(); updateNow(); });
  } else if (mushaf) {
    mushaf.highlight(idx);
    updateMeta();
    updateNow();
  }
  if (play) player.jumpTo(idx, { play: true });
  else if (player.idx != null) player.load(idx, { play: false });
  persist();
}

/* ---------------- عناصر عامة ---------------- */
function bindChrome() {
  document.querySelectorAll('[data-close]').forEach((n) => n.addEventListener('click', closeModal));
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !els.modal.hidden) closeModal();
  });

  document.querySelectorAll('[data-open]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const what = btn.dataset.open;
      document.querySelector('.main-nav').classList.remove('is-open');
      if (what === 'credits') { openCredits(); return; }
      if (state.view !== 'mushaf') {
        await openMushaf(state.reciter ? state.reciter.id : null);
      }
      if (!data.pages) return;
      if (what === 'surahs') openSurahList();
      if (what === 'juzs') openJuzList();
      if (what === 'pages') openPageJump();
      if (what === 'settings') openSettings();
    });
  });

  els.search.addEventListener('input', renderReciters);
  els.sort.addEventListener('change', renderReciters);

  el('continueBtn').addEventListener('click', () => {
    const b = el('continueBtn');
    openMushaf(b.dataset.reciter || (state.reciter && state.reciter.id));
  });

  el('backToReciters').addEventListener('click', () => { location.hash = '#/reciters'; });
  el('reciterChip').addEventListener('click', openReciterPicker);
  el('jumpBtn').addEventListener('click', openJumpDialog);
  el('prevJuz').addEventListener('click', () => goJuz(-1));
  el('nextJuz').addEventListener('click', () => goJuz(1));
  el('jumpForm').addEventListener('submit', (e) => {
    e.preventDefault();
    goJump(el('jumpType').value, el('jumpNum').value);
    el('jumpNum').value = '';
    el('jumpNum').blur();
  });
  el('prevPage').addEventListener('click', () => turnPage(-1));
  el('nextPage').addEventListener('click', () => turnPage(1));
  el('pageRetry').addEventListener('click', () => mushaf && mushaf.render(state.page));

  const navToggle = el('navToggle');
  navToggle.addEventListener('click', () => {
    const nav = document.querySelector('.main-nav');
    const open = nav.classList.toggle('is-open');
    navToggle.setAttribute('aria-expanded', String(open));
  });

  window.addEventListener('hashchange', route);

  document.addEventListener('keydown', (e) => {
    if (state.view !== 'mushaf' || !els.modal.hidden) return;
    const tag = (e.target.tagName || '').toLowerCase();
    if (tag === 'input' || tag === 'select' || tag === 'textarea') return;
    if (e.key === 'ArrowLeft') { e.preventDefault(); turnPage(1); }
    if (e.key === 'ArrowRight') { e.preventDefault(); turnPage(-1); }
    if (e.key === ' ') { e.preventDefault(); els.btnPlay.click(); }
  });

  // السحب على الهاتف
  let touchX = null;
  let touchY = null;
  const stage = el('mushafStage');
  stage.addEventListener('touchstart', (e) => {
    if (e.touches.length !== 1) return;
    touchX = e.touches[0].clientX;
    touchY = e.touches[0].clientY;
  }, { passive: true });
  stage.addEventListener('touchend', (e) => {
    if (touchX == null) return;
    const dx = e.changedTouches[0].clientX - touchX;
    const dy = e.changedTouches[0].clientY - touchY;
    touchX = null;
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.6) {
      turnPage(dx > 0 ? -1 : 1);
    }
  }, { passive: true });
}

function currentJuz() {
  if (!data.ayahJuz) return 1;
  const idx = state.ayah != null ? state.ayah : data.pageFirstAyah[state.page];
  return data.ayahJuz[idx] || 1;
}

function goJuz(delta) {
  if (!data.juzs) return;
  const cur = currentJuz();
  const target = Math.min(30, Math.max(1, cur + delta));
  if (target === cur) return;
  const j = data.juzs[target - 1];
  state.follow = false;
  goToAyah(j.first, { play: player.playing });
  toast(`الجزء ${toAr(target)} — صفحة ${toAr(j.page)}`);
}

function openJumpDialog() {
  const body = document.createElement('div');
  body.innerHTML = `
    <p class="modal-note">اكتب رقم الصفحة (١–٦٠٤) أو رقم الجزء (١–٣٠).</p>
    <div class="field-row">
      <select id="dlgType" aria-label="نوع الانتقال">
        <option value="page">صفحة</option>
        <option value="juz">جزء</option>
      </select>
      <input id="dlgNum" type="number" min="1" inputmode="numeric" placeholder="الرقم" aria-label="الرقم">
      <button class="btn btn-gold" id="dlgGo" type="button">انتقال</button>
    </div>`;
  openModal('انتقال سريع', body);
  const go = () => {
    const t = body.querySelector('#dlgType').value;
    const n = body.querySelector('#dlgNum').value;
    closeModal();
    goJump(t, n);
  };
  body.querySelector('#dlgGo').addEventListener('click', go);
  body.querySelector('#dlgNum').addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
  setTimeout(() => body.querySelector('#dlgNum').focus(), 60);
}

function goJump(type, value) {
  if (!data.pages) return;
  const n = Number(value);
  if (!n || n < 1) { toast('اكتب رقمًا صحيحًا'); return; }
  if (type === 'juz') {
    if (n > 30) { toast('عدد الأجزاء ٣٠'); return; }
    const j = data.juzs[n - 1];
    state.follow = false;
    goToAyah(j.first, { play: player.playing });
    toast(`الجزء ${toAr(n)} — صفحة ${toAr(j.page)}`);
  } else {
    if (n > 604) { toast('عدد الصفحات ٦٠٤'); return; }
    state.follow = false;
    mushaf.render(n).then(() => {
      const first = data.pageFirstAyah[n];
      if (first != null) { state.ayah = first; mushaf.highlight(first); updateMeta(); updateNow(); persist(); }
    });
  }
}

function turnPage(dir) {
  const next = state.page + dir;
  if (next < 1 || next > 604) return;
  state.follow = false;
  mushaf.render(next).then(() => {
    const first = data.pageFirstAyah[next];
    if (first != null) {
      state.ayah = first;
      mushaf.highlight(first);
      updateMeta();
      updateNow();
      persist();
    }
  });
}

function applySettings() {
  document.body.classList.toggle('theme-dark', state.settings.theme === 'dark');
  if (mushaf) mushaf.setInk(state.settings.theme === 'dark' ? '#efe6d0' : '#16130f');
}

/* ---------------- تنبيهات ---------------- */
let toastTimer = null;
function toast(msg) {
  els.toast.textContent = msg;
  els.toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { els.toast.hidden = true; }, 3200);
}

/* ---------------- انطلاق ---------------- */
boot();
