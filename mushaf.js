/* ============================================================
   عرض صفحات المصحف بالرسم العثماني (خطوط مجمع الملك فهد)
   ============================================================ */

const BASMALA_GLYPHS = {
  default: 'ﲪﲫﲮﲴ',
  2: 'ﲚﲛﲞﲤ',
  95: 'ﭗﲫﲮﲴ',
  97: 'ﭗﲫﲮﲴ',
};

const IMAGE_CDNS = [
  (p) => `https://cdn.jsdelivr.net/gh/SakinaDevGroup/mushaf-madani-cdn@main/light/p${p}.png`,
  (p) => `https://raw.githubusercontent.com/SakinaDevGroup/mushaf-madani-cdn/main/light/p${p}.png`,
];

export class Mushaf {
  constructor({ pageEl, paperEl, loadingEl, errorEl, errorTextEl, data, onWordClick, onPageChange }) {
    this.pageEl = pageEl;
    this.paperEl = paperEl;
    this.loadingEl = loadingEl;
    this.errorEl = errorEl;
    this.errorTextEl = errorTextEl;
    this.data = data;
    this.onWordClick = onWordClick;
    this.onPageChange = onPageChange;

    this.current = 0;
    this.fonts = new Map();
    this.maxFonts = 12;
    this.scale = 1;
    this.ink = '#16130f';
    this.rendering = 0;
    this.highlighted = null;

    this.pageEl.addEventListener('click', (e) => {
      const w = e.target.closest('.word');
      if (w && this.onWordClick) this.onWordClick(Number(w.dataset.a));
    });

    window.addEventListener('resize', () => {
      clearTimeout(this._rz);
      this._rz = setTimeout(() => this.fit(), 120);
    });
  }

  /* ---------------- الخطوط ---------------- */

  async ensureFont(pageNum) {
    const family = `QPC${pageNum}`;
    if (this.fonts.has(pageNum)) {
      // تحديث ترتيب الاستخدام
      const face = this.fonts.get(pageNum);
      this.fonts.delete(pageNum);
      this.fonts.set(pageNum, face);
      return family;
    }
    const face = new FontFace(family, `url('fonts/p${pageNum}.woff2') format('woff2')`);
    await face.load();
    document.fonts.add(face);
    this.fonts.set(pageNum, face);
    while (this.fonts.size > this.maxFonts) {
      const oldest = this.fonts.keys().next().value;
      const f = this.fonts.get(oldest);
      try { document.fonts.delete(f); } catch (e) { /* تجاهل */ }
      this.fonts.delete(oldest);
    }
    return family;
  }

  paletteName(pageNum, ink) {
    const slug = ink.replace('#', '');
    const name = `ink-${pageNum}-${slug}`;
    if (!document.getElementById(`pal-${name}`)) {
      const style = document.createElement('style');
      style.id = `pal-${name}`;
      style.textContent =
        `@font-palette-values --${name} { font-family: QPC${pageNum}; ` +
        `override-colors: 0 ${ink}, 1 ${ink}, 2 ${ink}, 3 ${ink}, 4 ${ink}, 5 ${ink}, ` +
        `6 ${ink}, 7 ${ink}, 8 ${ink}, 9 ${ink}, 13 ${ink}, 14 ${ink}, 15 ${ink}; }`;
      document.head.appendChild(style);
    }
    return `--${name}`;
  }

  setInk(color) {
    this.ink = color;
    if (this.current) {
      this.pageEl.style.fontPalette = this.paletteName(this.current, color);
    }
  }

  setScale(scale) {
    this.scale = scale;
    this.fit();
  }

  /* ---------------- العرض ---------------- */

  showLoading(on) { if (this.loadingEl) this.loadingEl.hidden = !on; }
  showError(msg) {
    if (!this.errorEl) return;
    this.errorEl.hidden = !msg;
    if (msg && this.errorTextEl) this.errorTextEl.textContent = msg;
  }

  async render(pageNum) {
    if (pageNum < 1 || pageNum > 604) return;
    const token = ++this.rendering;
    const page = this.data.pages[pageNum - 1];
    if (!page) return;

    this.showError(null);
    this.showLoading(true);
    this.pageEl.style.visibility = 'hidden';

    let family;
    try {
      family = await this.ensureFont(pageNum);
    } catch (e) {
      if (token !== this.rendering) return;
      this.showLoading(false);
      this.pageEl.style.visibility = '';
      this.renderImageFallback(pageNum);
      return;
    }
    if (token !== this.rendering) return;

    const frag = document.createDocumentFragment();
    let activeSurah = this.surahOfPage(pageNum);

    for (const line of page.lines) {
      if (line.t === 's') {
        const el = document.createElement('div');
        el.className = 'line line-surah-name';
        const glyph = this.data.surahNames[(line.s || 1) - 1];
        el.textContent = glyph || this.data.surahs[(line.s || 1) - 1].name;
        frag.appendChild(el);
        activeSurah = line.s || activeSurah;
        continue;
      }
      if (line.t === 'b') {
        const el = document.createElement('div');
        el.className = 'line line-basmallah';
        el.textContent = BASMALA_GLYPHS[activeSurah] || BASMALA_GLYPHS.default;
        frag.appendChild(el);
        continue;
      }
      const el = document.createElement('div');
      el.className = 'line line-ayah ' + (line.c ? 'centered' : 'justified');
      el.style.fontFamily = `'${family}'`;
      const words = line.w;
      const spans = new Array(words.length);
      for (let i = 0; i < words.length; i++) {
        const span = document.createElement('span');
        span.className = 'word';
        span.dataset.a = words[i][1];
        span.textContent = words[i][0];
        spans[i] = span;
      }
      el.append(...spans);
      frag.appendChild(el);
    }

    this.pageEl.replaceChildren(frag);
    this.pageEl.style.fontPalette = this.paletteName(pageNum, this.ink);
    this.pageEl.style.visibility = '';
    this.current = pageNum;
    this.showLoading(false);
    this.fit();
    if (this.highlighted != null) this.highlight(this.highlighted, false);
    if (this.onPageChange) this.onPageChange(pageNum);
  }

  renderImageFallback(pageNum) {
    const wrap = document.createElement('div');
    wrap.className = 'page-image-fallback';
    const img = document.createElement('img');
    img.alt = `صفحة ${pageNum} من المصحف`;
    img.loading = 'eager';
    let attempt = 0;
    const tryNext = () => {
      if (attempt >= IMAGE_CDNS.length) {
        this.showError('تعذّر تحميل الصفحة. تحقّق من الاتصال ثم أعد المحاولة.');
        return;
      }
      img.src = IMAGE_CDNS[attempt](pageNum);
      attempt++;
    };
    img.addEventListener('error', tryNext);
    tryNext();
    wrap.appendChild(img);
    const note = document.createElement('p');
    note.className = 'fallback-note';
    note.textContent = 'تُعرض الصفحة كصورة لأن خط المصحف لم يُحمّل.';
    wrap.appendChild(note);
    this.pageEl.replaceChildren(wrap);
    this.pageEl.style.visibility = '';
    this.current = pageNum;
    this.showLoading(false);
    if (this.onPageChange) this.onPageChange(pageNum);
  }

  /* ---------------- الملاءمة ---------------- */

  availableHeight() {
    const vh = window.innerHeight;
    const header = document.querySelector('.site-header');
    const bar = document.querySelector('.mushaf-bar');
    const player = document.querySelector('.player');
    const h = (header ? header.offsetHeight : 0) + (bar ? bar.offsetHeight : 0) + (player ? player.offsetHeight : 0);
    return Math.max(220, vh - h - 92);
  }

  fit() {
    if (!this.current) return;
    const lines = Array.from(this.pageEl.querySelectorAll('.line'));
    if (!lines.length) return;

    const stage = this.paperEl.parentElement;
    const cs = getComputedStyle(stage);
    const availW = stage.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    if (!availW || availW < 120) return;

    const targetW = Math.min(availW, 620);
    this.paperEl.style.width = `${Math.round(targetW)}px`;

    const innerW = this.pageEl.clientWidth;
    if (!innerW) return;

    const extent = (l) => {
      let minX = Infinity;
      let maxX = -Infinity;
      const words = l.querySelectorAll('.word');
      if (words.length) {
        for (const w of words) {
          const r = w.getBoundingClientRect();
          if (r.width === 0) continue;
          minX = Math.min(minX, r.left);
          maxX = Math.max(maxX, r.right);
        }
      } else {
        const r = l.getBoundingClientRect();
        minX = r.left; maxX = r.right;
      }
      return maxX - minX;
    };

    const headers = lines.filter((l) => l.classList.contains('line-surah-name'));
    const bodyLines = lines.filter((l) => !l.classList.contains('line-surah-name'));

    let size = Math.max(12, (innerW / 19) * this.scale);
    this.pageEl.style.fontSize = `${size}px`;

    for (let pass = 0; pass < 3; pass++) {
      let widest = 0;
      for (const l of bodyLines) widest = Math.max(widest, extent(l));
      if (!widest) break;
      const ratio = innerW / widest;
      if (Math.abs(ratio - 1) < 0.01) break;
      size = Math.max(11, Math.min(size * ratio, size * 2.2));
      this.pageEl.style.fontSize = `${size}px`;
    }

    // اسم السورة: اجعله بعرض الصفحة تقريبًا
    for (const h of headers) {
      h.style.fontSize = '100px';
      const w = h.scrollWidth || h.getBoundingClientRect().width;
      if (w > 0) {
        const target = Math.min(innerW * 0.92, 100 * (innerW * 0.92) / w);
        h.style.fontSize = `${Math.max(14, (100 * innerW * 0.92) / w)}px`;
        void target;
      }
    }
  }

  /* ---------------- التمييز ---------------- */

  highlight(ayahIdx, scroll = true) {
    this.highlighted = ayahIdx;
    const words = this.pageEl.querySelectorAll('.word.reciting');
    words.forEach((w) => w.classList.remove('reciting'));
    if (ayahIdx == null) return;
    const matches = this.pageEl.querySelectorAll(`.word[data-a="${ayahIdx}"]`);
    matches.forEach((w) => w.classList.add('reciting'));
    if (scroll && matches.length) {
      const first = matches[0];
      const rect = first.getBoundingClientRect();
      const vh = window.innerHeight;
      if (rect.top < 90 || rect.bottom > vh - 190) {
        first.scrollIntoView({ block: 'center', behavior: 'smooth' });
      }
    }
  }

  /* ---------------- مساعدات ---------------- */

  surahOfPage(pageNum) {
    const page = this.data.pages[pageNum - 1];
    if (!page) return 1;
    for (const line of page.lines) {
      if (line.t === 'a' && line.w.length) {
        return this.data.ayahSurah[line.w[0][1]] || 1;
      }
    }
    return 1;
  }
}
