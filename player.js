/* ============================================================
   مشغل التلاوة — الصوت والتزامن مع الآيات
   ============================================================ */

export class Player {
  constructor(app) {
    this.app = app;
    this.audio = new Audio();
    this.audio.preload = 'auto';
    this.audio.crossOrigin = 'anonymous';

    this.idx = null;          // فهرس الآية الحالية
    this.mode = 'none';       // none | ayah | range | surah
    this.range = null;        // { from, to }
    this.wantPlay = false;
    this.loading = false;

    this.audio.addEventListener('timeupdate', () => this.app.onProgress(this.progress()));
    this.audio.addEventListener('durationchange', () => this.app.onProgress(this.progress()));
    this.audio.addEventListener('ended', () => this.handleEnded());
    this.audio.addEventListener('error', () => this.app.onAudioError(this.idx));
    this.audio.addEventListener('play', () => this.app.onPlayState(true));
    this.audio.addEventListener('pause', () => this.app.onPlayState(false));
    this.audio.addEventListener('waiting', () => this.app.onBuffering(true));
    this.audio.addEventListener('playing', () => this.app.onBuffering(false));
  }

  /* ---------- التحميل ---------- */

  urlFor(idx) {
    return this.app.ayahUrl(idx);
  }

  load(idx, { play = false } = {}) {
    if (idx == null || idx < 0) return;
    const url = this.urlFor(idx);
    this.idx = idx;
    this.app.onAyahChange(idx);
    if (!url) return;
    this.audio.src = url;
    this.audio.playbackRate = this.app.settings.speed;
    if (play) this.play();
  }

  play() {
    if (this.idx == null) return;
    if (!this.audio.src) this.load(this.idx, { play: false });
    this.wantPlay = true;
    const p = this.audio.play();
    if (p && typeof p.catch === 'function') {
      p.catch((err) => {
        // التشغيل التلقائي قد يُمنع من المتصفح قبل تفاعل المستخدم
        if (err && err.name === 'NotAllowedError') {
          this.app.toast('اضغط زر التشغيل لبدء التلاوة');
        } else {
          this.app.onAudioError(this.idx);
        }
        this.app.onPlayState(false);
      });
    }
  }

  pause() {
    this.wantPlay = false;
    this.audio.pause();
  }

  toggle() {
    if (this.audio.paused) this.play();
    else this.pause();
  }

  stop() {
    this.wantPlay = false;
    this.audio.pause();
    this.audio.removeAttribute('src');
    this.audio.load();
  }

  /* ---------- التنقل ---------- */

  next({ auto = false } = {}) {
    if (this.idx == null) return;
    const end = this.boundEnd();
    let next = this.idx + 1;
    if (this.mode === 'range' && this.range && this.idx >= this.range.to) next = this.range.from;
    if (next > end) {
      if (this.mode === 'range' && this.range) next = this.range.from;
      else {
        this.pause();
        this.app.toast('انتهت السورة');
        return;
      }
    }
    if (!this.app.canPlay(next)) {
      this.pause();
      this.app.notifyUnavailable(next);
      return;
    }
    this.load(next, { play: this.wantPlay || !auto });
  }

  prev() {
    if (this.idx == null) return;
    const start = this.boundStart();
    let prev = this.idx - 1;
    if (prev < start) prev = start;
    if (!this.app.canPlay(prev)) {
      this.app.notifyUnavailable(prev);
      return;
    }
    this.load(prev, { play: this.wantPlay });
  }

  jumpTo(idx, { play = true } = {}) {
    if (idx == null || idx < 0) return;
    if (!this.app.canPlay(idx)) {
      this.app.notifyUnavailable(idx);
      return;
    }
    this.load(idx, { play });
  }

  /* ---------- حدود التشغيل ---------- */

  boundStart() {
    if (this.mode === 'range' && this.range) return this.range.from;
    if (this.mode === 'surah' && this.app.surahRangeOf(this.idx)) return this.app.surahRangeOf(this.idx)[0];
    return 0;
  }

  boundEnd() {
    if (this.mode === 'range' && this.range) return this.range.to;
    const r = this.app.surahRangeOf(this.idx);
    if (r) return r[1];
    return this.app.lastAyahIndex();
  }

  handleEnded() {
    if (this.mode === 'ayah') {
      this.audio.currentTime = 0;
      this.play();
      return;
    }
    this.next({ auto: true });
  }

  /* ---------- الأوضاع ---------- */

  setMode(mode, range = null) {
    this.mode = mode;
    this.range = range;
    this.app.onModeChange(mode, range);
  }

  setRepeatAyah(on) {
    this.setMode(on ? 'ayah' : 'none');
  }

  setRange(from, to) {
    const a = Math.min(from, to);
    const b = Math.max(from, to);
    this.range = { from: a, to: b };
    this.setMode('range', this.range);
  }

  clearRange() {
    if (this.mode === 'range') this.setMode('none');
    this.range = null;
    this.app.onModeChange('none', null);
  }

  playWholeSurah() {
    const range = this.app.surahRangeOf(this.idx);
    if (!range) return;
    this.mode = 'surah';
    this.app.onModeChange('surah', null);
    const start = this.idx != null && this.idx >= range[0] && this.idx <= range[1] ? this.idx : range[0];
    this.jumpTo(start, { play: true });
  }

  /* ---------- الصوت ---------- */

  setSpeed(v) {
    this.audio.playbackRate = v;
  }

  setVolume(v) {
    this.audio.volume = v;
  }

  setMuted(m) {
    this.audio.muted = m;
  }

  seekTo(ratio) {
    const d = this.audio.duration;
    if (!d || !isFinite(d)) return;
    this.audio.currentTime = Math.max(0, Math.min(0.999, ratio)) * d;
  }

  progress() {
    const d = this.audio.duration;
    const t = this.audio.currentTime;
    return {
      ratio: d && isFinite(d) ? t / d : 0,
      now: t || 0,
      total: d && isFinite(d) ? d : 0,
    };
  }

  get playing() {
    return !this.audio.paused && !!this.audio.src;
  }
}
