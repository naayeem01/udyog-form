/* UDYOG fillable form – core (works offline from file://).
 * Feature modules (profiles, checklist, attachments, photo editor, bulk, phonetic, geo)
 * talk to this core only through window.UDYOG and wait for the "udyog:ready" event. */
(function () {
  'use strict';

  const FIELDS = window.UDYOG_FIELDS, PG = window.UDYOG_PAGE, TOOLS = window.UDYOG_TOOLS || [];
  const FONT = 'UdyogBangla';
  const FONT_CSS = (px) => `${px}px "${FONT}", "Nirmala UI", sans-serif`;
  const OLD_STORE = 'udyog-form-v1', SETTINGS_KEY = 'udyog-settings';
  const PADX = 3, PADY = 2.5, LHF = 1.42, MINFS = 6;
  const DEADLINE = { y: 2026, m: 11, d: 30 };          // আবেদনের শেষ তারিখ ৩০ নভেম্বর ২০২৬
  const PDF_SCALE = 4;                                   // text layer resolution in PDF (about 288 dpi); phones use less, see pdfScale()

  const byId = {}; FIELDS.forEach((f) => (byId[f.id] = f));
  let data = {}, auto = {}, currentId = null;
  const settings = { bnDigits: true, zoom: 1, phonetic: false };
  const els = {}, renderLayers = {};
  const $ = (id) => document.getElementById(id);

  /* ---------------- small event bus ---------------- */
  const handlers = {};
  const on = (ev, fn) => (handlers[ev] = handlers[ev] || []).push(fn);
  const emit = (ev, ...a) => (handlers[ev] || []).forEach((fn) => { try { fn(...a); } catch (e) { console.error(ev, e); } });

  /* ---------------- helpers ---------------- */
  const BN = '০১২৩৪৫৬৭৮৯';
  const toBn = (s) => String(s).replace(/[0-9]/g, (d) => BN[d]);
  const toEn = (s) => String(s).replace(/[০-৯]/g, (d) => BN.indexOf(d));
  const digits = (s, bn) => ((bn === undefined ? settings.bnDigits : bn) ? toBn(s) : toEn(s));
  const b64ToBytes = (b64) => { const bin = atob(b64); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; };
  const keepsLatin = (f) => !!(f && f.latin);
  const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
  const seg = (typeof Intl !== 'undefined' && Intl.Segmenter) ? new Intl.Segmenter('bn', { granularity: 'grapheme' }) : null;
  const graphemes = (s) => (seg ? Array.from(seg.segment(s), (x) => x.segment) : Array.from(s));
  const pt = (n) => `calc(var(--s) * ${n}px)`;
  const isDataKey = (k) => !!byId[k] || /^_[A-Za-z0-9]+$/.test(k);

  const icon = (n, c) => (window.UDYOG_ICON ? window.UDYOG_ICON(n, c) : '');
  /** type: 'ok' | 'warn' | 'err' | 'info' */
  function toast(msg, ms, type) {
    const t = $('toast');
    type = type || 'info';
    t.className = 'toast t-' + type;
    t.innerHTML = icon({ ok: 'circle-check', warn: 'triangle-alert', err: 'circle-x', info: 'info' }[type] || 'info');
    const sp = document.createElement('span'); sp.textContent = msg; t.appendChild(sp);
    void t.offsetWidth; t.classList.add('show');
    clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('show'), ms || 3200);
  }
  function setStatus(msg) { $('status').textContent = msg; }

  /* ---------------- lazy-loaded libraries (keeps the first page fast) ---------------- */
  const LIBS = { pdf: ['lib/pdf-lib.min.js', 'js/form-data.js'], xlsx: ['lib/xlsx.full.min.js', 'lib/jszip.min.js'] };
  const loadingLibs = {};
  function loadScript(src) {
    return new Promise((res, rej) => {
      const sc = document.createElement('script'); sc.src = src;
      sc.onload = res; sc.onerror = () => rej(new Error('ফাইল লোড করা যায়নি: ' + src));
      document.head.appendChild(sc);
    });
  }
  function need(name) {
    if (!loadingLibs[name]) {
      loadingLibs[name] = LIBS[name].reduce((p, src) => p.then(() => loadScript(src)), Promise.resolve())
        .catch((e) => { delete loadingLibs[name]; throw e; });
    }
    return loadingLibs[name];
  }

  /* ---------------- font ---------------- */
  async function loadFont() {
    try {
      const ff = new FontFace(FONT, b64ToBytes(window.UDYOG_FONT_B64).buffer);
      await ff.load(); document.fonts.add(ff);
    } catch (e) { console.warn('Font load failed, using system Bangla font', e); }
  }

  /* ---------------- text measuring & layout (shared by screen, print and PDF) ---------------- */
  const mctx = document.createElement('canvas').getContext('2d');
  const K = 20;  // measure at 20x for precision
  let mFs = 0;
  function measure(text, fs) {
    if (mFs !== fs) { mctx.font = FONT_CSS(fs * K); mFs = fs; }
    return mctx.measureText(text).width / K;
  }
  function wrap(text, maxW, fs) {
    const out = [];
    for (const para of text.split('\n')) {
      if (para.trim() === '') { out.push(''); continue; }
      const words = para.split(/ +/);
      let line = '';
      for (const w of words) {
        const cand = line ? line + ' ' + w : w;
        if (measure(cand, fs) <= maxW) { line = cand; continue; }
        if (line) { out.push(line); line = ''; }
        if (measure(w, fs) <= maxW) { line = w; continue; }
        let chunk = '';
        for (const g of graphemes(w)) {
          if (!chunk || measure(chunk + g, fs) <= maxW) chunk += g;
          else { out.push(chunk); chunk = g; }
        }
        line = chunk;
      }
      out.push(line);
    }
    while (out.length > 1 && out[out.length - 1] === '') out.pop();
    return out;
  }
  function displayText(f, v) {
    let t = String(v == null ? '' : v);
    if (f.upper) t = t.toUpperCase();
    if (f.kind === 'line' || f.kind === 'char') t = t.replace(/\s*\n\s*/g, ' ');
    return t.replace(/\t/g, ' ');
  }
  function layout(f, v) {
    const [x0, y0, x1, y1] = f.rect;
    const isChar = f.kind === 'char';
    const padX = isChar ? 0 : PADX, padY = isChar ? 0 : PADY;
    const iw = x1 - x0 - 2 * padX - 1, ih = y1 - y0 - 2 * padY;
    const text = displayText(f, v);
    const max = f.fs || 11;
    let fs = max, lh = fs * LHF, lines = [text], ok = false;
    if (text) {
      for (fs = max; fs >= MINFS - 1e-9; fs = Math.round((fs - 0.25) * 100) / 100) {
        lh = fs * LHF; lines = wrap(text, iw, fs);
        // one line only needs the glyph height (about 1.2em); several lines need full line spacing
        const need = lines.length === 1 ? fs * 1.2 : lines.length * lh;
        if (need <= ih + 0.6) { ok = true; break; }
      }
      if (!ok) { fs = MINFS; lh = fs * LHF; lines = wrap(text, iw, fs); }
    } else ok = true;
    const blockH = lines.length * lh;
    const valign = f.valign || (f.kind === 'area' ? 'top' : 'middle');
    const top = valign === 'top' ? Math.min(padY, (y1 - y0 - lh) / 2) : (y1 - y0 - blockH) / 2;
    return { fs, lh, lines, top, padX, ok, align: f.align || (isChar ? 'center' : 'left') };
  }

  /* ---------------- build the pages ---------------- */
  function build() {
    const host = $('pages');
    for (let p = 1; p <= PG.count; p++) {
      const page = document.createElement('section');
      page.className = 'page'; page.dataset.page = p; page.setAttribute('aria-label', 'পৃষ্ঠা ' + p);
      const img = document.createElement('img');
      img.className = 'bg'; img.src = `assets/pages/p${p}.png`; img.alt = ''; img.draggable = false;
      const fl = document.createElement('div'); fl.className = 'layer fields';
      const hl = document.createElement('div'); hl.className = 'layer helpers';
      const rl = document.createElement('div'); rl.className = 'layer render';
      const no = document.createElement('div'); no.className = 'pg-no'; no.textContent = 'পৃষ্ঠা ' + toBn(p) + '/' + toBn(PG.count);
      page.append(img, rl, fl, hl, no);
      host.appendChild(page);
      renderLayers[p] = rl;
      page._fields = fl; page._helpers = hl;
    }
    const pages = host.querySelectorAll('.page');
    const dlHost = document.createElement('div'); dlHost.hidden = true; dlHost.id = 'datalists'; document.body.appendChild(dlHost);

    FIELDS.forEach((f) => {
      const page = pages[f.page - 1];
      const [x0, y0, x1, y1] = f.rect;
      let el;
      if (f.kind === 'image') {
        el = document.createElement('label');
        el.className = 'imgbox' + (f.contain ? ' contain' : '');
        const inset = 1;
        Object.assign(el.style, { left: pt(x0 + inset), top: pt(y0 + inset), width: pt(x1 - x0 - 2 * inset), height: pt(y1 - y0 - 2 * inset) });
        el.title = f.label + ' – ক্লিক করে ছবি নির্বাচন করুন';
        const im = document.createElement('img'); im.alt = f.label;
        const ph = document.createElement('div'); ph.className = 'ph'; ph.innerHTML = icon('camera', 'ic-lg') + '<br>' + (f.ph || 'ছবি যুক্ত করুন');
        const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/*'; inp.setAttribute('aria-label', f.label);
        const rm = document.createElement('button'); rm.type = 'button'; rm.className = 'rm'; rm.innerHTML = icon('x'); rm.title = 'ছবি সরান';
        inp.addEventListener('change', () => { if (inp.files[0]) onImage(f, inp.files[0]); inp.value = ''; });
        rm.addEventListener('click', (e) => {
          e.preventDefault(); e.stopPropagation();
          delete data[f.id]; if (f.id === 'photo') { delete data._photoSrc; delete data._photoCrop; }
          refresh(f); changed();
        });
        el.append(im, ph, inp, rm);
        if (f.id === 'photo') {
          const ed = document.createElement('button'); ed.type = 'button'; ed.className = 'rm ed'; ed.innerHTML = icon('pencil'); ed.title = 'ছবি ঠিক করুন (ক্রপ, জুম, উজ্জ্বলতা)';
          ed.addEventListener('click', (e) => {
            e.preventDefault(); e.stopPropagation();
            if (UDYOG.photoEditor && data.photo) UDYOG.photoEditor.openSrc(data._photoSrc || data.photo, data._photoCrop);
          });
          el.appendChild(ed);
        }
        el._img = im;
        page._fields.appendChild(el);
        els[f.id] = el;
        return;
      }
      if (f.kind === 'char' || f.list) {
        el = document.createElement('input'); el.type = 'text';
        if (f.kind === 'char') { el.maxLength = 2; el.inputMode = f.digits ? 'numeric' : 'text'; }
        if (f.list) {
          const dl = document.createElement('datalist'); dl.id = 'dl-' + f.id;
          f.list.forEach((o) => { const op = document.createElement('option'); op.value = o; dl.appendChild(op); });
          dlHost.appendChild(dl);   // data only: the list is shown by our own dropdown
        }
      } else {
        el = document.createElement('textarea'); el.rows = 1; el.wrap = 'soft';
      }
      el.className = 'f ' + f.kind + (f.upper ? ' upper' : '') + ((f.align === 'center') ? ' center' : '') + (f.noBorder ? ' no-border' : '');
      el.id = 'f-' + f.id; el.name = f.id;
      el.spellcheck = false; el.autocomplete = 'off';
      el.setAttribute('aria-label', f.label);
      el.title = f.label;
      el.dataset.field = f.id;
      if (f.ph) el.placeholder = f.ph;
      if (f.latin) el.lang = 'en';
      Object.assign(el.style, { left: pt(x0 + 0.6), top: pt(y0 + 0.6), width: pt(x1 - x0 - 1.2), height: pt(y1 - y0 - 1.2) });
      el.addEventListener('input', () => onInput(f, el));
      el.addEventListener('blur', () => onBlur(f, el));
      el.addEventListener('keydown', (e) => onKey(f, el, e));
      if (f.kind === 'char') el.addEventListener('focus', () => el.select());
      page._fields.appendChild(el);
      els[f.id] = el;

      // helper buttons in the right margin (screen only)
      if (f.helper) {
        const b = document.createElement('button'); b.type = 'button'; b.className = 'hbtn';
        const H = { dob: ['calendar', 'জন্ম তারিখ বাছাই করুন – বয়স স্বয়ংক্রিয়ভাবে হিসাব হবে'], staff: ['pencil', 'মোট ও নারী কর্মীর সংখ্যা লিখুন'], today: ['calendar', 'আজকের তারিখ বসান'] }[f.helper];
        b.innerHTML = icon(H[0]); b.title = H[1]; b.setAttribute('aria-label', H[1]);
        Object.assign(b.style, { left: pt(Math.min(x1 + 3, PG.w - 22)), top: pt(y0 + 2) });
        b.addEventListener('click', () => helper(f));
        page._helpers.appendChild(b);
      }
      if (f.words) {
        const bd = document.createElement('div'); bd.className = 'badge'; bd.id = 'wc-' + f.id;
        Object.assign(bd.style, { right: pt(PG.w - x1 + 4), top: pt(y1 - 16) });
        page._helpers.appendChild(bd);
      }
    });

    TOOLS.forEach((t) => {
      const page = pages[t.page - 1]; const [x0, y0, x1, y1] = t.rect;
      const b = document.createElement('button'); b.type = 'button'; b.className = 'tool-btn'; b.innerHTML = (t.icon ? icon(t.icon) + ' ' : ''); b.appendChild(document.createTextNode(t.text)); b.title = t.title;
      Object.assign(b.style, { left: pt(x0), top: pt(y0), width: pt(x1 - x0), height: pt(y1 - y0) });
      b.addEventListener('click', () => tool(t.id));
      page._helpers.appendChild(b);
    });
  }

  /* ---------------- field updates ---------------- */
  function refresh(f) {
    const el = els[f.id]; if (!el) return;
    const v = data[f.id] || '';
    if (f.kind === 'image') {
      el.classList.toggle('has', !!v);
      if (v) el._img.src = v; else el._img.removeAttribute('src');
      return;
    }
    if (el.value !== v) el.value = v;
    const L = layout(f, v);
    el.style.setProperty('--fs', L.fs);
    el.style.setProperty('--lh', L.lh);
    el.style.setProperty('--pt', Math.max(0, L.top));
    el.classList.toggle('overflow', !L.ok);
    if (!L.ok) el.title = f.label + ' — লেখা ঘরের চেয়ে বড়, সংক্ষেপ করুন';
    const msg = validate(f, v);
    el.classList.toggle('invalid', !!msg);
    if (msg) el.title = msg; else if (L.ok) el.title = f.label;
    if (f.words) {
      const n = v.trim() ? v.trim().split(/\s+/).length : 0;
      const bd = $('wc-' + f.id);
      bd.textContent = toBn(n) + '/' + toBn(f.words) + ' শব্দ';
      bd.classList.toggle('over', n > f.words);
    }
  }

  function setVal(f, v, isAuto) {
    if (typeof f === 'string') f = byId[f];
    data[f.id] = v;
    if (!v) delete data[f.id];
    if (isAuto) auto[f.id] = true;
    refresh(f);
  }

  function convertDigitsLive(f, el) {
    if (keepsLatin(f)) {
      if (/[০-৯]/.test(el.value)) keepCaret(el, toEn(el.value));
    } else if (settings.bnDigits && /[0-9]/.test(el.value)) keepCaret(el, toBn(el.value));
  }
  function keepCaret(el, nv) {
    const s = el.selectionStart, e = el.selectionEnd;
    el.value = nv;
    try { el.setSelectionRange(s, e); } catch (_) { /* not supported */ }
  }

  function onInput(f, el) {
    if (f.kind === 'char') {
      const gs = graphemes(el.value.replace(/\s/g, ''));
      if (gs.length > 1) { distribute(f, gs); return; }
    }
    if (f.kind === 'line' && /\n/.test(el.value)) keepCaret(el, el.value.replace(/\n/g, ' '));
    if (f.upper && el.value !== el.value.toUpperCase()) keepCaret(el, el.value.toUpperCase());
    convertDigitsLive(f, el);
    data[f.id] = el.value;
    if (!el.value) { delete data[f.id]; delete auto[f.id]; } else auto[f.id] = false;
    refresh(f);
    recalc(f.id);
    emit('input', f.id);
    if (f.kind === 'char' && el.value) focusNext(f);
    changed();
  }
  function onBlur(f, el) {
    let v = el.value.trim() === '' ? '' : el.value.replace(/[ \t]+$/gm, '');
    if (f.num) v = fmtMoney(v);
    if (f.helper === 'dob') {
      const iso = parseDob(v);
      if (iso) { data._dobIso = iso; v = dobText(iso); }
      else if (!v) delete data._dobIso;
    }
    if (v !== (data[f.id] || '')) { setVal(f, v); recalc(f.id); changed(); }
  }
  function onKey(f, el, e) {
    if (e.key === 'Enter' && f.kind !== 'area' && !e.defaultPrevented) {
      e.preventDefault();
      const order = FIELDS.filter((x) => x.kind !== 'image');
      const i = order.indexOf(f); if (order[i + 1]) els[order[i + 1].id].focus();
    }
    if (f.kind === 'char' && e.key === 'Backspace' && !el.value) {
      const grp = FIELDS.filter((x) => x.group === f.group); const i = grp.indexOf(f);
      if (i > 0) { e.preventDefault(); const p = grp[i - 1]; setVal(p, ''); els[p.id].focus(); changed(); }
    }
  }
  function focusNext(f) {
    const grp = FIELDS.filter((x) => x.group === f.group); const i = grp.indexOf(f);
    if (grp[i + 1]) els[grp[i + 1].id].focus();
  }
  function distribute(f, gs) {
    const grp = FIELDS.filter((x) => x.group === f.group); let i = grp.indexOf(f);
    for (const g of gs) { if (!grp[i]) break; let c = g; if (!keepsLatin(grp[i]) && settings.bnDigits) c = toBn(c); setVal(grp[i], c); i++; }
    (els[(grp[Math.min(i, grp.length - 1)]).id]).focus();
    changed();
  }

  /* ---------------- numbers & calculations (pure – also used by bulk import) ---------------- */
  function parseNum(v) {
    if (v == null || v === '') return null;
    const s = toEn(v).replace(/[,\s]/g, '').replace(/টাকা|tk\.?|৳/gi, '');
    if (!/^-?\d+(\.\d+)?$/.test(s)) return null;
    return parseFloat(s);
  }
  function fmtMoney(v, bn) {
    const n = parseNum(v);
    if (n === null) return v;
    return digits(n.toLocaleString('en-IN', { maximumFractionDigits: 2 }), bn);
  }
  /** Fill automatic values into d (mutates d and a). src = the field that changed (undefined = all). Returns changed ids. */
  function computeAuto(d, a, src, bn) {
    const ch = [];
    const elig = (id) => !d[id] || a[id] === true;
    const set = (id, v) => {
      if (!elig(id)) return;
      if ((d[id] || '') === (v || '')) { if (v) a[id] = true; return; }
      if (v) { d[id] = v; a[id] = true; } else { delete d[id]; delete a[id]; }
      ch.push(id);
    };
    ['p2_09', 'p2_10', 'p3_06', 'p3_07'].forEach((g) => {
      if (src && src !== g + 'm') return;
      const n = parseNum(d[g + 'm']);
      set(g + 'q', n === null ? '' : fmtMoney(String(n * 3), bn));
      set(g + 'y', n === null ? '' : fmtMoney(String(n * 12), bn));
    });
    if (!src || (byId[src] && byId[src].sum)) {
      let sum = 0, any = false;
      FIELDS.filter((x) => x.sum === 'p4_total').forEach((x) => { const n = parseNum(d[x.id]); if (n !== null) { sum += n; any = true; } });
      set('p4_total', any ? fmtMoney(String(sum), bn) : '');
    }
    if (!src || src === 'p4_k1' || src === 'p4_k2') {
      const x = parseNum(d.p4_k1), y = parseNum(d.p4_k2) || 0;
      set('p4_k3', x !== null && x - y >= 0 ? fmtMoney(String(x - y), bn) : '');
    }
    return ch;
  }
  function recalc(src) {
    computeAuto(data, auto, src).forEach((id) => refresh(byId[id]));
    checkTotals();
  }
  function checkTotals() {
    const x = parseNum(data.p4_k1), t = parseNum(data.p4_total);
    const el = els.p4_total; if (!el) return;
    if (x !== null && t !== null && Math.abs(x - t) > 0.5) {
      el.title = 'লক্ষ্য করুন: সর্বমোট (' + data.p4_total + ') এবং (ক) ০১ মোট মূলধন (' + data.p4_k1 + ') সমান নয়';
      el.classList.add('overflow'); el.dataset.mismatch = '1';
    } else if (el.dataset.mismatch) {
      delete el.dataset.mismatch; refresh(byId.p4_total);   // totals agree again: drop the warning
    }
  }
  /** "DD/MM/YYYY; ৩০/১১/২০২৬ তারিখে বয়স: …" from an ISO date (YYYY-MM-DD) */
  function dobText(iso, bn) {
    const m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(iso || ''); if (!m) return '';
    const y = +m[1], mo = +m[2], d = +m[3];
    let ay = DEADLINE.y - y, am = DEADLINE.m - mo, ad = DEADLINE.d - d;
    if (ad < 0) { am--; ad += new Date(DEADLINE.y, DEADLINE.m - 1, 0).getDate(); }
    if (am < 0) { ay--; am += 12; }
    const txt = String(d).padStart(2, '0') + '/' + String(mo).padStart(2, '0') + '/' + y +
      '; ৩০/১১/২০২৬ তারিখে বয়স: ' + ay + ' বছর ' + am + ' মাস ' + ad + ' দিন';
    return digits(txt, bn);
  }
  function ageYears(iso) {
    const m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(iso || ''); if (!m) return null;
    let a = DEADLINE.y - +m[1];
    if (DEADLINE.m < +m[2] || (DEADLINE.m === +m[2] && DEADLINE.d < +m[3])) a--;
    return a;
  }

  /* ---------------- validation (screen hints only) ---------------- */
  function validate(f, v) {
    if (typeof f === 'string') f = byId[f];
    const e = toEn(v || '').trim();
    if (!e || !f || !f.validate) return '';
    if (f.validate === 'nid') {
      const d = e.replace(/[\s-]/g, '');
      if (!/^\d+$/.test(d) || ![10, 13, 17].includes(d.length)) return 'জাতীয় পরিচয়পত্র নম্বর ১০, ১৩ বা ১৭ অঙ্কের হতে হবে';
    }
    if (f.validate === 'phone') {
      const parts = e.split(/[\/,;]|\bor\b|অথবা/).map((s) => s.replace(/[\s-]/g, '').replace(/^\+?88/, '')).filter(Boolean);
      if (!parts.length || parts.some((p) => !/^01[3-9]\d{8}$/.test(p))) return 'সঠিক মোবাইল নম্বর দিন (১১ অঙ্ক, ০১ দিয়ে শুরু); দুটি নম্বর হলে / দিয়ে আলাদা করুন';
    }
    if (f.validate === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e)) return 'সঠিক ই-মেইল ঠিকানা দিন';
    return '';
  }

  /* ---------------- helpers: DOB, staff, today, copy address ---------------- */
  function helper(f) {
    if (f.helper === 'dob') {
      openDob(f);
    } else if (f.helper === 'today') {
      const d = new Date();
      setVal(f, digits(String(d.getDate()).padStart(2, '0') + '/' + String(d.getMonth() + 1).padStart(2, '0') + '/' + d.getFullYear()));
      changed();
    } else if (f.helper === 'staff') {
      openStaff(f);
    }
  }
  /* ----- date of birth: own day / month / year picker (works the same on every browser and phone),
   *       with the age on the deadline and the 18–28 limit shown while choosing ----- */
  const DOB_MONTHS = ['জানুয়ারি', 'ফেব্রুয়ারি', 'মার্চ', 'এপ্রিল', 'মে', 'জুন', 'জুলাই', 'আগস্ট', 'সেপ্টেম্বর', 'অক্টোবর', 'নভেম্বর', 'ডিসেম্বর'];
  const MIN_AGE = 18, MAX_AGE = 28;
  const isoOf = (y, m, d) => y + '-' + String(m).padStart(2, '0') + '-' + String(d).padStart(2, '0');
  const daysIn = (y, m) => new Date(y || 2000, m || 1, 0).getDate();
  /** "15/03/2000", "১৫-০৩-২০০০", "15.3.2000" or "2000-03-15" → ISO date, else null */
  function parseDob(v) {
    const t = toEn(v || '').trim();
    let m = /^(\d{1,2})\s*[\/\-.]\s*(\d{1,2})\s*[\/\-.]\s*(\d{4})$/.exec(t), y, mo, d;
    if (m) { d = +m[1]; mo = +m[2]; y = +m[3]; }
    else if ((m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(t))) { y = +m[1]; mo = +m[2]; d = +m[3]; }
    else return null;
    if (mo < 1 || mo > 12 || d < 1 || d > daysIn(y, mo) || y < 1900 || y > DEADLINE.y) return null;
    return isoOf(y, mo, d);
  }
  let pickFor = null;
  function openDob(f) {
    pickFor = f;
    const ySel = $('dobY'), mSel = $('dobM'), dSel = $('dobD');
    if (!ySel.options.length) {
      const opt = (sel, v, t) => { const o = document.createElement('option'); o.value = v; o.textContent = t; sel.appendChild(o); };
      opt(dSel, '', 'দিন'); opt(mSel, '', 'মাস'); opt(ySel, '', 'বছর');
      DOB_MONTHS.forEach((n, i) => opt(mSel, i + 1, toBn(i + 1) + ' – ' + n));
      for (let y = DEADLINE.y - 14; y >= 1960; y--) opt(ySel, y, toBn(y));
    }
    const cur = /^(\d{4})-(\d{2})-(\d{2})$/.exec(data._dobIso || parseDob(data[f.id]) || '');
    ySel.value = cur ? +cur[1] : ''; mSel.value = cur ? +cur[2] : '';
    fillDays(cur ? +cur[3] : '');
    $('dobClear').hidden = !data[f.id];
    $('dobPop').hidden = false;
    dobPreview();
    (cur ? $('dobOk') : dSel).focus();
  }
  function fillDays(keep) {
    const dSel = $('dobD'), y = +$('dobY').value, m = +$('dobM').value, n = daysIn(y, m || 1);
    const prev = keep !== undefined ? String(keep) : dSel.value;
    while (dSel.options.length > 1) dSel.remove(1);
    for (let d = 1; d <= (m ? n : 31); d++) { const o = document.createElement('option'); o.value = d; o.textContent = toBn(d); dSel.appendChild(o); }
    dSel.value = prev && +prev <= dSel.options.length - 1 ? prev : '';
  }
  function dobChosen() {
    const y = +$('dobY').value, m = +$('dobM').value, d = +$('dobD').value;
    return y && m && d ? isoOf(y, m, d) : null;
  }
  function dobPreview() {
    const iso = dobChosen(), box = $('dobAge');
    $('dobOk').disabled = !iso;
    if (!iso) { box.className = 'dob-age'; box.textContent = 'দিন, মাস ও বছর বাছাই করুন'; return; }
    const age = ageYears(iso);
    const ok = age >= MIN_AGE && age <= MAX_AGE;
    box.className = 'dob-age ' + (ok ? 'ok' : 'bad');
    box.innerHTML = icon(ok ? 'circle-check' : 'triangle-alert');
    const t = document.createElement('span');
    t.textContent = dobText(iso, true).split('; ')[1] + ' — ' + (ok ? 'বয়সসীমার মধ্যে (১৮–২৮ বছর)'
      : age > MAX_AGE ? 'বয়স ২৮ বছরের বেশি, এই কর্মসূচিতে আবেদন করা যাবে না' : 'বয়স ১৮ বছরের কম, আবেদন করা যাবে না');
    box.appendChild(t);
  }
  function closeDob(action) {
    const f = pickFor;
    if (f && action === 'ok') {
      const iso = dobChosen();
      if (iso) { data._dobIso = iso; setVal(f, dobText(iso)); changed(); }
    } else if (f && action === 'clear') {
      delete data._dobIso; setVal(f, ''); changed();
    }
    $('dobPop').hidden = true; pickFor = null;
    if (f && !sheet.f && els[f.id]) els[f.id].focus({ preventScroll: true });
  }
  let staffFor = null;
  function openStaff(f) {
    staffFor = f;
    const m = toEn(data[f.id] || '').match(/(\d+)\D+(\d+)/);
    $('staffTotal').value = m ? m[1] : ''; $('staffFemale').value = m ? m[2] : '';
    $('staffPop').hidden = false; $('staffTotal').focus();
  }
  function closeStaff(ok) {
    if (ok && staffFor) {
      const t = $('staffTotal').value, w = $('staffFemale').value;
      if (t !== '') { setVal(staffFor, digits('মোট ' + t + ' জন, তন্মধ্যে নারী ' + (w || 0) + ' জন')); changed(); }
    }
    $('staffPop').hidden = true;
    if (sheet.f) esIn().focus(); else if (staffFor) els[staffFor.id].focus();
    staffFor = null;
  }
  function tool(id) {
    if (id === 'copyAddr') {
      ['house', 'road', 'post', 'thana', 'district', 'division'].forEach((k) => setVal(byId['pm_' + k], data['pa_' + k] || ''));
      emit('input', 'pm_district');
      changed(); toast('বর্তমান ঠিকানা স্থায়ী ঠিকানায় কপি হয়েছে', 0, 'ok');
    }
  }

  /* ---------------- images (photo / signature) ---------------- */
  function fileToImage(file) {
    return new Promise((res, rej) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => { res(img); setTimeout(() => URL.revokeObjectURL(url), 1000); };
      img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('ছবিটি খোলা যায়নি')); };
      img.src = url;
    });
  }
  /** signature: transparent PNG data URL; photo: plain centre-cropped JPEG data URL */
  async function processImage(kind, file) {
    if (!/^image\//.test(file.type)) throw new Error('শুধু ছবি ফাইল (JPG/PNG) দিন');
    const img = await fileToImage(file);
    const isSign = kind === 'sign';
    const c = document.createElement('canvas');
    const ctx = c.getContext('2d');
    if (isSign) {
      const r = Math.min(1, 1200 / Math.max(img.width, img.height));
      c.width = Math.round(img.width * r); c.height = Math.round(img.height * r);
      ctx.drawImage(img, 0, 0, c.width, c.height);
      // make the paper background transparent so the signature sits on the dotted line
      const id = ctx.getImageData(0, 0, c.width, c.height), p = id.data;
      for (let i = 0; i < p.length; i += 4) {
        const l = 0.299 * p[i] + 0.587 * p[i + 1] + 0.114 * p[i + 2];
        if (l > 200) p[i + 3] = 0; else if (l > 150) p[i + 3] = Math.round(p[i + 3] * (200 - l) / 50);
      }
      ctx.putImageData(id, 0, 0);
      return c.toDataURL('image/png');
    }
    // passport photo: centre crop to the photo box ratio
    const box = byId.photo.rect, ratio = (box[2] - box[0] - 2) / (box[3] - box[1] - 2);
    c.width = 600; c.height = Math.round(600 / ratio);
    let sw = img.width, sh = img.height, sx = 0, sy = 0;
    if (sw / sh > ratio) { sw = sh * ratio; sx = (img.width - sw) / 2; } else { sh = sw / ratio; sy = (img.height - sh) / 2; }
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.92);
  }
  async function onImage(f, file) {
    try {
      if (f.id === 'photo' && UDYOG.photoEditor) { UDYOG.photoEditor.openFile(file); return; }
      setVal(f, await processImage(f.id, file)); changed();
    } catch (e) { toast(e.message || 'ছবিটি খোলা যায়নি'); }
  }

  /* ---------------- render layer for print / preview (vector text) ---------------- */
  function buildRender() {
    for (let p = 1; p <= PG.count; p++) renderLayers[p].textContent = '';
    FIELDS.forEach((f) => {
      const v = data[f.id]; if (!v) return;
      const layer = renderLayers[f.page]; const [x0, y0, x1, y1] = f.rect;
      if (f.kind === 'image') {
        const im = document.createElement('img'); im.className = 'rimg' + (f.contain ? ' contain' : ''); im.src = v; im.alt = '';
        Object.assign(im.style, { left: pt(x0 + 1), top: pt(y0 + 1), width: pt(x1 - x0 - 2), height: pt(y1 - y0 - 2) });
        layer.appendChild(im); return;
      }
      const L = layout(f, v);
      const box = document.createElement('div'); box.className = 'rf';
      Object.assign(box.style, { left: pt(x0), top: pt(y0), width: pt(x1 - x0), height: pt(y1 - y0) });
      L.lines.forEach((ln, i) => {
        const d = document.createElement('div'); d.className = 'rl'; d.textContent = ln;
        Object.assign(d.style, {
          top: pt(L.top + i * L.lh), height: pt(L.lh), lineHeight: pt(L.lh), fontSize: pt(L.fs),
          paddingLeft: pt(L.padX), paddingRight: pt(L.padX), textAlign: L.align
        });
        box.appendChild(d);
      });
      layer.appendChild(box);
    });
  }

  /* ---------------- PDF export: original vector PDF + transparent text layer ---------------- */
  function loadImg(src) { return new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; }); }
  async function drawPage(p, S, d) {
    const c = document.createElement('canvas');
    c.width = Math.round(PG.w * S); c.height = Math.round(PG.h * S);
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#000'; ctx.textBaseline = 'alphabetic';
    for (const f of FIELDS) {
      if (f.page !== p) continue;
      const v = d[f.id]; if (!v) continue;
      const [x0, y0, x1, y1] = f.rect;
      if (f.kind === 'image') {
        const img = await loadImg(v);
        const x = (x0 + 1) * S, y = (y0 + 1) * S, w = (x1 - x0 - 2) * S, h = (y1 - y0 - 2) * S;
        const ir = img.naturalWidth / img.naturalHeight, br = w / h;
        if (f.contain) {
          let dw = w, dh = h; if (ir > br) dh = w / ir; else dw = h * ir;
          ctx.drawImage(img, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
        } else {
          let sx = 0, sy = 0, sw = img.naturalWidth, sh = img.naturalHeight;
          if (ir > br) { sw = sh * br; sx = (img.naturalWidth - sw) / 2; } else { sh = sw / br; sy = (img.naturalHeight - sh) / 2; }
          ctx.drawImage(img, sx, sy, sw, sh, x, y, w, h);
        }
        continue;
      }
      const L = layout(f, v);
      ctx.font = FONT_CSS(L.fs * S);
      const m = ctx.measureText('অগ্যযyg');
      const asc = m.fontBoundingBoxAscent != null ? m.fontBoundingBoxAscent : L.fs * S * 0.9;
      const desc = m.fontBoundingBoxDescent != null ? m.fontBoundingBoxDescent : L.fs * S * 0.3;
      ctx.textAlign = L.align;
      const tx = L.align === 'center' ? (x0 + x1) / 2 : L.align === 'right' ? x1 - L.padX : x0 + L.padX;
      L.lines.forEach((ln, i) => {
        const top = (y0 + L.top + i * L.lh) * S;
        const base = top + (L.lh * S - (asc + desc)) / 2 + asc;
        ctx.fillText(ln, tx * S, base);
      });
    }
    return c;
  }
  const pageHasData = (p, d) => FIELDS.some((f) => f.page === p && d[f.id]);
  function canvasBytes(c, type, q) {
    return new Promise((res, rej) => c.toBlob((b) => {
      if (!b) { rej(new Error('canvas memory')); return; }   // the browser could not encode: usually out of memory
      b.arrayBuffer().then((ab) => res(new Uint8Array(ab)), rej);
    }, type || 'image/png', q));
  }
  function fileBase(d) {
    d = d || data;
    const n = (d.p1_01en || '').trim().replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '');
    return 'UDYOG-Form' + (n ? '-' + n : '');
  }
  function download(blob, name) {
    if (inApp()) { openFileSheet(blob, name); return; }   // Facebook & co. ignore <a download>
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  }
  /** Build the filled PDF. d = data object (default: current form). opts.extras=false skips attachments. */
  /** text-layer resolution: lower on phones (less memory, faster), lowest on low-memory phones */
  function pdfScale() {
    if (!isPhoneLike()) return PDF_SCALE;
    return navigator.deviceMemory && navigator.deviceMemory <= 2 ? 2.5 : 3;
  }
  const breath = () => new Promise((r) => setTimeout(r, 16));   // let the progress bar repaint between heavy steps
  async function buildPdfBytes(d, opts) {
    d = d || data; opts = opts || {};
    const prog = opts.onProgress || (() => {});
    const scale = opts.scale || pdfScale();
    prog('লাইব্রেরি লোড হচ্ছে…', 0.03);
    await need('pdf');
    await document.fonts.ready;
    prog('মূল ফরম খোলা হচ্ছে…', 0.1); await breath();
    const doc = await PDFLib.PDFDocument.load(b64ToBytes(window.UDYOG_PDF_B64));
    const pages = doc.getPages();
    const todo = []; for (let p = 1; p <= PG.count; p++) if (pageHasData(p, d)) todo.push(p);
    for (let k = 0; k < todo.length; k++) {
      const p = todo[k];
      prog('পৃষ্ঠা ' + toBn(k + 1) + '/' + toBn(todo.length) + ' তৈরি হচ্ছে…', 0.15 + 0.6 * k / Math.max(1, todo.length)); await breath();
      const c = await drawPage(p, scale, d);
      const png = await doc.embedPng(await canvasBytes(c));
      const pg = pages[p - 1]; const { width, height } = pg.getSize();
      pg.drawImage(png, { x: 0, y: 0, width, height });
      c.width = c.height = 0;
    }
    const warnings = [];
    if (opts.extras !== false && UDYOG.pdfExtras.length) {
      prog('সংযুক্তি যোগ হচ্ছে…', 0.8); await breath();
      for (const fn of UDYOG.pdfExtras) await fn(doc, { profileId: opts.profileId || currentId, data: d, warnings });
    }
    prog('ফাইল তৈরি হচ্ছে…', 0.92); await breath();
    doc.setTitle('উদ্যোগ (UDYOG) আবেদন ফরম' + (d.p1_01bn ? ' – ' + d.p1_01bn : ''));
    doc.setSubject('UDYOG Application Form');
    doc.setModificationDate(new Date());
    const bytes = await doc.save();
    bytes.warnings = warnings;
    return bytes;
  }
  function missingFields() {
    return UDYOG.checklist ? UDYOG.checklist.missing(data) : FIELDS.filter((f) => f.req && !data[f.id]);
  }
  function markMissing() {
    const miss = missingFields();
    miss.forEach((f) => els[f.id] && els[f.id].classList.add('missing'));
    setTimeout(() => miss.forEach((f) => els[f.id] && els[f.id].classList.remove('missing')), 8000);
    return miss.length;
  }
  /** a message people can act on, instead of a technical error */
  function friendlyError(e) {
    const m = String((e && (e.message || e.name)) || e || '');
    if (/memory|allocation|RangeError|canvas|out of/i.test(m) || (e && e.name === 'RangeError'))
      return 'ফোনের মেমরি কম পড়েছে — অন্য অ্যাপ ও ট্যাব বন্ধ করে আবার চেষ্টা করুন, বা সংযুক্তি কমিয়ে দিন।';
    if (/লোড করা যায়নি|load|network|fetch/i.test(m)) return 'ফাইল লোড হয়নি — ইন্টারনেট সংযোগ দেখে পেজটি রিলোড করে আবার চেষ্টা করুন।';
    return m;
  }
  async function exportPdf() {
    const btn = $('pdfBtn');
    if (btn.disabled) return;
    btn.disabled = true; const old = btn.innerHTML; btn.innerHTML = icon('loader-circle', 'spin') + ' তৈরি হচ্ছে…';
    const phone = isPhoneLike();
    try {
      flushActive();
      const miss = markMissing();
      const onProgress = (t, f) => busy(t, f);
      let out, lowRes = false;
      try { out = await buildPdfBytes(null, { onProgress }); }
      catch (e1) {   // most often memory on small phones: try once more at a lower resolution
        console.warn('PDF: retrying at lower resolution', e1);
        lowRes = true;
        out = await buildPdfBytes(null, { onProgress, scale: 2 });
      }
      busy('তৈরি হয়ে গেছে', 1);
      const name = fileBase() + '.pdf', blob = new Blob([out], { type: 'application/pdf' });
      const notes = [];
      if (miss) notes.push(`লক্ষ্য করুন: ${toBn(miss)}টি প্রয়োজনীয় ঘর খালি (চেকলিস্ট দেখুন)।`);
      if (out.warnings.length) notes.push(out.warnings.join(' '));
      if (lowRes) notes.push('ফোনের মেমরি কম, তাই একটু কম রেজোলিউশনে তৈরি হয়েছে।');
      busyEnd();
      if (!phone) {
        download(blob, name);
        toast(['পিডিএফ ডাউনলোড হয়েছে।'].concat(notes).join(' '), 6000, notes.length ? 'warn' : 'ok');
        if (UDYOG.signReminder) UDYOG.signReminder('pdf');
      } else {
        openFileSheet(blob, name, { title: 'পিডিএফ তৈরি হয়েছে', warn: notes.join(' '), onDone: () => UDYOG.signReminder && UDYOG.signReminder('pdf') });
      }
    } catch (e) {
      busyEnd();
      console.error(e); toast('পিডিএফ তৈরি করা যায়নি: ' + friendlyError(e), 9000, 'err');
    } finally { btn.disabled = false; btn.innerHTML = old; }
  }

  /* ---------------- phones & in-app browsers (Facebook, Messenger, Instagram …) ----------------
   * In-app browsers ignore <a download>, blob links and window.print(); phones also refuse a download that
   * starts seconds after the tap. So on phones the finished file is offered in a sheet: share / download / open,
   * each started by its own tap, and in-app visitors get a one-tap way to Chrome (Android) or clear steps (iOS). */
  const UA = navigator.userAgent || '';
  const FAKE_UA = (/[?&]ua=(fb|fbios)(&|$)/.exec(location.search) || [])[1];   // test hook: ?ua=fb / ?ua=fbios
  const inApp = () => !!FAKE_UA || /FBAN|FBAV|FB_IAB|FB4A|FBIOS|Messenger|Instagram|Line\/|; wv\)/i.test(UA);
  const isIOS = () => FAKE_UA === 'fbios' || (!FAKE_UA && (/iPad|iPhone|iPod/.test(UA) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)));
  const isAndroid = () => FAKE_UA === 'fb' || (!FAKE_UA && /Android/i.test(UA));
  const isPhoneLike = () => inApp() || isTouch() || !!(window.matchMedia && matchMedia('(pointer: coarse)').matches);
  function cleanUrl() {
    try { const u = new URL(location.href); u.searchParams.delete('ua'); u.hash = ''; return u.href; } catch (_) { return location.href; }
  }
  function chromeIntent() {
    try {
      const u = new URL(cleanUrl());
      if (!/^https?:$/.test(u.protocol)) return '';
      return 'intent://' + u.host + u.pathname + u.search + '#Intent;scheme=' + u.protocol.slice(0, -1) +
        ';package=com.android.chrome;S.browser_fallback_url=' + encodeURIComponent(u.href) + ';end';
    } catch (_) { return ''; }
  }
  function copyLink() {
    const url = cleanUrl();
    const ok = () => toast('লিংক কপি হয়েছে — Chrome বা Safari খুলে ঠিকানার ঘরে পেস্ট করুন', 5000, 'ok');
    const fallback = () => {
      const t = document.createElement('textarea'); t.value = url; t.setAttribute('readonly', '');
      Object.assign(t.style, { position: 'fixed', top: '0', left: '0', opacity: '0' });
      document.body.appendChild(t); t.select(); t.setSelectionRange(0, url.length);
      let done = false; try { done = document.execCommand('copy'); } catch (_) { done = false; }
      t.remove();
      if (done) ok(); else window.prompt('এই লিংকটি কপি করুন:', url);
    };
    if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(url).then(ok, fallback); else fallback();
  }
  /** fill every "how to leave the in-app browser" block for this phone */
  function setupInappGuides() {
    const intent = chromeIntent(), android = isAndroid() && !!intent, ios = isIOS();
    document.querySelectorAll('.js-ia-chrome').forEach((a) => { a.hidden = !android; if (android) a.href = intent; });
    document.querySelectorAll('.js-ia-ios').forEach((x) => { x.hidden = !ios; });
    document.querySelectorAll('.js-ia-other').forEach((x) => { x.hidden = ios || android; });
    document.querySelectorAll('.js-ia-copy').forEach((b) => { b.onclick = copyLink; });
  }
  function showInappBar() {
    if (!inApp()) return;
    setupInappGuides();
    $('inappBar').hidden = false;
    $('iaClose').onclick = () => { $('inappBar').hidden = true; };
  }
  const sizeText = (n) => (n >= 1048576 ? digits((n / 1048576).toFixed(1), true) + ' MB' : digits(String(Math.max(1, Math.round(n / 1024))), true) + ' KB');
  let fileUrl = null, fileDone = null;
  function openFileSheet(blob, name, o) {
    o = o || {};
    closeFileSheet(true);
    fileUrl = URL.createObjectURL(blob);
    fileDone = o.onDone || null;
    $('fsTitle').textContent = o.title || 'ফাইল তৈরি হয়েছে';
    $('fsMeta').textContent = name + ' · ' + sizeText(blob.size);
    const warn = [o.warn || ''];
    if (blob.size > 15 * 1048576) warn.push('ফাইলটি বড় (' + sizeText(blob.size) + ') — “শেয়ার / সেভ” দিয়ে সেভ করলে সহজ হবে।');
    const w = warn.filter(Boolean).join(' ');
    $('fsWarn').textContent = w; $('fsWarn').hidden = !w;
    let file = null;
    try { file = new File([blob], name, { type: blob.type || 'application/octet-stream' }); } catch (_) { file = null; }
    let canShare = false;
    try { canShare = !!(file && navigator.canShare && navigator.share && navigator.canShare({ files: [file] })); } catch (_) { canShare = false; }
    const share = $('fsShare'), dl = $('fsDownload'), op = $('fsOpen');
    share.hidden = !canShare;
    dl.href = fileUrl; dl.download = name;
    op.href = fileUrl; op.hidden = !/pdf/.test(blob.type) || inApp();
    // the most reliable button goes first and is highlighted
    [share, dl, op].forEach((b) => b.classList.remove('primary'));
    (canShare ? share : dl).classList.add('primary');
    $('fsInapp').hidden = !inApp();
    if (inApp()) setupInappGuides();
    share.onclick = async () => {
      try { await navigator.share({ files: [file], title: name }); finishFileSheet(); }
      catch (e) { if (e && e.name !== 'AbortError') toast('শেয়ার করা যায়নি — “ডাউনলোড করুন” চেষ্টা করুন', 4000, 'warn'); }
    };
    dl.onclick = () => { setTimeout(finishFileSheet, 800); };
    $('fsClose').onclick = () => closeFileSheet();
    $('fileSheet').hidden = false;
    (canShare ? share : dl).focus({ preventScroll: true });
  }
  function finishFileSheet() {
    const cb = fileDone; closeFileSheet();
    if (cb) cb();
  }
  function closeFileSheet(silent) {
    if (!silent) fileDone = null;
    $('fileSheet').hidden = true;
    if (fileUrl) { const u = fileUrl; setTimeout(() => URL.revokeObjectURL(u), 120000); fileUrl = null; }   // late, so a running download can finish
  }
  /* ----- progress overlay for long jobs ----- */
  function busy(text, frac) {
    $('busy').hidden = false;
    $('busyText').textContent = text;
    $('busyBar').style.width = Math.round(Math.max(0.03, Math.min(1, frac || 0)) * 100) + '%';
  }
  function busyEnd() { $('busy').hidden = true; }
  async function doPrint() {
    if (inApp()) {   // window.print() does nothing inside Facebook / Messenger
      showInappBar(); window.scrollTo({ top: 0, behavior: 'smooth' });
      toast('Facebook/Messenger-এর ভেতরে প্রিন্ট হয় না — “পিডিএফ” বাটন দিয়ে ফাইল নিন, অথবা Chrome/Safari-এ খুলুন', 7000, 'warn');
      return;
    }
    flushActive();
    const miss = markMissing();
    if (miss) toast(`লক্ষ্য করুন: ${toBn(miss)}টি প্রয়োজনীয় ঘর খালি।`, 4000, 'warn');
    if (UDYOG.signReminder && !(await UDYOG.signReminder('print'))) return;
    buildRender();
    emit('beforeprint');
    setTimeout(() => window.print(), 80);
  }
  function flushActive() {
    if (sheet.f) closeEditor();
    const a = document.activeElement; if (a && a.classList && a.classList.contains('f')) a.blur();
  }
  function focusField(id) {
    const el = els[id]; if (!el) return;
    if (isTouch() && byId[id].kind !== 'image') { openEditor(id); return; }
    if (document.body.classList.contains('preview')) { $('preview').checked = false; document.body.classList.remove('preview'); }
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setTimeout(() => {
      const target = el.matches('label') ? el.querySelector('input') : el;
      try { target.focus({ preventScroll: true }); } catch (_) { target.focus(); }
      el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash');
      setTimeout(() => el.classList.remove('flash'), 1800);
    }, 350);
  }

  /* ---------------- searchable suggestion lists (desktop dropdown + phone sheet) ----------------
   * Options live in the hidden <datalist id="dl-…"> elements (bd-geo.js narrows the upazila list there);
   * the browser's own datalist popup is never used. Matching forgives spelling: Bangla letters that sound
   * alike are treated as equal, and English spelling works too ("dhaka" → ঢাকা, "comilla" → কুমিল্লা). */
  const GEO = window.UDYOG_GEO;
  const fixNukta = (s) => String(s || '').replace(/ড়/g, 'ড়').replace(/ঢ়/g, 'ঢ়').replace(/য়/g, 'য়');
  const BN_C = { 'ক': 'k', 'খ': 'kh', 'গ': 'g', 'ঘ': 'gh', 'ঙ': 'ng', 'চ': 'ch', 'ছ': 'chh', 'জ': 'j', 'ঝ': 'jh', 'ঞ': 'n', 'ট': 't', 'ঠ': 'th',
    'ড': 'd', 'ঢ': 'dh', 'ণ': 'n', 'ত': 't', 'থ': 'th', 'দ': 'd', 'ধ': 'dh', 'ন': 'n', 'প': 'p', 'ফ': 'ph', 'ব': 'b', 'ভ': 'bh', 'ম': 'm',
    'য': 'j', 'র': 'r', 'ল': 'l', 'শ': 'sh', 'ষ': 'sh', 'স': 's', 'হ': 'h', 'ড়': 'r', 'ঢ়': 'r', 'য়': '', 'ৎ': 't' };
  const BN_V = { 'অ': 'o', 'আ': 'a', 'ই': 'i', 'ঈ': 'i', 'উ': 'u', 'ঊ': 'u', 'ঋ': 'ri', 'এ': 'e', 'ঐ': 'oi', 'ও': 'o', 'ঔ': 'ou',
    'া': 'a', 'ি': 'i', 'ী': 'i', 'ু': 'u', 'ূ': 'u', 'ৃ': 'ri', 'ে': 'e', 'ৈ': 'oi', 'ো': 'o', 'ৌ': 'ou', 'ং': 'ng', 'ঃ': 'h' };
  const BN_SIGN = /[া-ৌৗ্]/;
  /** rough Bangla → Latin spelling (with the inherent vowel), only used for matching */
  function translit(s, nasal) {
    const a = Array.from(fixNukta(s)); let out = '';
    for (let i = 0; i < a.length; i++) {
      const ch = a[i];
      if (BN_C[ch]) {
        out += BN_C[ch];
        const nx = a[i + 1];
        if (nx && nx !== 'য়' && (BN_C[nx] || nx === 'ং' || nx === 'ঃ')) out += 'o';   // inherent vowel before the next letter
      } else if (BN_V[ch]) out += BN_V[ch];
      else if (ch === 'ঁ') out += nasal ? 'n' : '';   // চাঁদপুর is spelt both "chandpur" and "chadpur"
      else if (!BN_SIGN.test(ch)) out += ch;
    }
    return out;
  }
  /** one canonical spelling for both the query and the options: kh→k, ch→c, ph→f, v→b, z→j, o→a, no h, no doubles … */
  const latinKey = (s) => String(s).toLowerCase().replace(/[^a-z]/g, '').replace(/(.)\1+/g, '$1')
    .replace(/ch/g, 'C').replace(/c/g, 'k').replace(/C/g, 'c')
    .replace(/ph/g, 'f').replace(/[bv]h/g, 'b').replace(/v/g, 'b').replace(/z/g, 'j').replace(/q/g, 'k').replace(/x/g, 'ks')
    .replace(/([kgjtdsr])h/g, '$1').replace(/ng/g, 'n').replace(/ee/g, 'i').replace(/oo/g, 'u')
    .replace(/w/g, 'o').replace(/y/g, 'i').replace(/h/g, '').replace(/o/g, 'a').replace(/(.)\1+/g, '$1');
  const latinCons = (s) => s.replace(/[aeiu]/g, '').replace(/(.)\1+/g, '$1');
  /** Bangla "sound skeleton": letters that sound alike become one letter */
  const bnKey = (s) => fixNukta(s).replace(/[ড়ঢ়]/g, 'র').replace(/[ঢধড]/g, 'দ').replace(/ট/g, 'ত').replace(/ঠ/g, 'থ')
    .replace(/ণ/g, 'ন').replace(/[শষ]/g, 'স').replace(/য/g, 'জ').replace(/ঈ/g, 'ই').replace(/ঊ/g, 'উ').replace(/ী/g, 'ি').replace(/ূ/g, 'ু')
    .replace(/[্‌‍ঁ\s\-–.]/g, '');
  const bnCons = (s) => bnKey(s).replace(/[া-ৌৗ]/g, '');
  // well-known English names that do not sound like the Bangla name
  const ALIAS = { 'চট্টগ্রাম': ['chittagong', 'ctg'], 'বগুড়া': ['bogra'], 'যশোর': ['jessore'], 'কুমিল্লা': ['comilla'], 'বরিশাল': ['barisal'] };
  const ALIAS_N = {}; Object.keys(ALIAS).forEach((k) => { ALIAS_N[fixNukta(k)] = ALIAS[k]; });
  const optKeys = new Map();
  function keysOf(o) {
    let k = optKeys.get(o);
    if (!k) {
      const ls = Array.from(new Set([translit(o, false), translit(o, true)].concat(ALIAS_N[fixNukta(o.trim())] || []).map(latinKey)));
      k = { b: bnKey(o), bc: bnCons(o), ls, lcs: ls.map(latinCons) };
      optKeys.set(o, k);
    }
    return k;
  }
  const commonPrefix = (a, b) => { let i = 0; while (i < a.length && i < b.length && a[i] === b[i]) i++; return i; };
  /** 0 = no match, smaller = better */
  function rankOpt(o, q) {
    if (o.trim() === q) return 1;
    const k = keysOf(o);
    if (!/[ঀ-৿]/.test(q)) {
      const l = latinKey(q), c = latinCons(l);
      if (!l) return 0;
      if (k.ls.some((x) => x.startsWith(l))) return 2;
      if (c && k.lcs.some((x) => x.startsWith(c))) return 3;
      if (l.length >= 3 && k.ls.some((x) => x.includes(l))) return 4;
      if (c.length >= 2 && k.lcs.some((x) => x.includes(c))) return 5;
      if (c.length >= 3 && k.lcs.some((x) => commonPrefix(x, c) >= 3)) return 6;
      return 0;
    }
    if (o.startsWith(q)) return 2;
    const b = bnKey(q), bc = bnCons(q);
    if (!b) return 0;
    if (k.b.startsWith(b)) return 3;
    if (k.b.includes(b)) return 4;
    if (bc && k.bc.startsWith(bc)) return 5;
    return 0;
  }
  /** {title, items} for a list field; query '' = the whole list */
  function listOptions(f, query) {
    const dl = f && f.list ? document.getElementById('dl-' + f.id) : null;
    if (!dl) return null;
    const all = Array.from(dl.options, (o) => o.value).filter(Boolean);
    let title = '';
    const owner = FIELDS.find((x) => x.geo && x.geo.up === f.id);
    if (owner && GEO) {
      const ds = GEO.findDistrict(data[owner.id]);
      title = ds ? ds + ' জেলার উপজেলা / থানা' : 'আগে জেলা লিখলে শুধু সেই জেলার উপজেলা দেখাবে';
    }
    const q = String(query || '').trim();
    if (!q) return { title, items: all };
    const scored = [];
    all.forEach((o, i) => { const r = rankOpt(o, q); if (r) scored.push([r, i, o]); });
    scored.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    return { title, items: scored.map((x) => x[2]) };
  }
  const sameOpt = (a, b) => String(a || '').trim() === String(b || '').trim();

  /* ----- desktop dropdown under the focused box ----- */
  const combo = { f: null, el: null, items: [], hi: -1, typed: false };
  function comboOpen(f, el) {
    if (el.readOnly || sheet.f) return;
    combo.f = f; combo.el = el; combo.typed = false;
    el.setAttribute('aria-expanded', 'true');
    comboRender();
  }
  function comboClose() {
    if (!combo.el) return;
    combo.el.setAttribute('aria-expanded', 'false'); combo.el.removeAttribute('aria-activedescendant');
    $('combo').hidden = true; $('combo').textContent = '';
    combo.f = combo.el = null; combo.items = []; combo.hi = -1;
  }
  function comboRender() {
    const f = combo.f, el = combo.el, box = $('combo');
    const res = listOptions(f, combo.typed ? el.value : '');
    if (!res || !res.items.length) { box.hidden = true; box.textContent = ''; combo.items = []; combo.hi = -1; return; }
    combo.items = res.items;
    const cur = res.items.findIndex((o) => sameOpt(o, el.value));
    combo.hi = combo.typed ? 0 : cur;
    box.textContent = '';
    if (res.title) { const h = document.createElement('li'); h.className = 'cb-title'; h.setAttribute('role', 'presentation'); h.textContent = res.title; box.appendChild(h); }
    res.items.forEach((o, i) => {
      const li = document.createElement('li'); li.id = 'cb-' + i; li.className = 'cb-opt'; li.setAttribute('role', 'option');
      li.dataset.i = i;
      if (i === cur) { li.classList.add('cur'); li.innerHTML = icon('check'); }
      li.appendChild(document.createTextNode(o.trim() || o));
      box.appendChild(li);
    });
    box.hidden = false;
    comboPlace(); comboHi();
  }
  function comboHi() {
    const box = $('combo');
    box.querySelectorAll('.cb-opt.hi').forEach((x) => { x.classList.remove('hi'); x.setAttribute('aria-selected', 'false'); });
    const li = combo.hi >= 0 ? $('cb-' + combo.hi) : null;
    if (li) { li.classList.add('hi'); li.setAttribute('aria-selected', 'true'); combo.el.setAttribute('aria-activedescendant', li.id); li.scrollIntoView({ block: 'nearest' }); }
    else combo.el.removeAttribute('aria-activedescendant');
  }
  function comboPlace() {
    const box = $('combo'); if (box.hidden || !combo.el) return;
    const r = combo.el.getBoundingClientRect();
    if (r.bottom < 0 || r.top > window.innerHeight) { comboClose(); return; }
    const w = Math.max(r.width, 220), left = Math.max(8, Math.min(r.left, window.innerWidth - w - 8));
    const below = window.innerHeight - r.bottom - 10, above = r.top - $('toolbar').getBoundingClientRect().bottom - 10;
    const up = below < 180 && above > below;
    Object.assign(box.style, { left: left + 'px', width: w + 'px', maxHeight: Math.max(120, Math.min(280, up ? above : below)) + 'px' });
    if (up) { box.style.top = ''; box.style.bottom = (window.innerHeight - r.top + 2) + 'px'; }
    else { box.style.bottom = ''; box.style.top = (r.bottom + 2) + 'px'; }
  }
  function comboPick(i) {
    const f = combo.f, el = combo.el, o = combo.items[i];
    if (!f || o == null) return;
    el.value = o;
    onInput(f, el);
    el.dispatchEvent(new Event('change', { bubbles: true }));
    try { el.setSelectionRange(el.value.length, el.value.length); } catch (_) { /* not supported */ }
    comboClose();
  }
  function comboKey(e) {
    if (!combo.el || e.target !== combo.el || $('combo').hidden) return;
    const n = combo.items.length;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      combo.hi = e.key === 'ArrowDown' ? (combo.hi + 1) % n : (combo.hi <= 0 ? n - 1 : combo.hi - 1);
      comboHi();
    } else if (e.key === 'Enter' && combo.hi >= 0) {
      e.preventDefault(); e.stopPropagation(); comboPick(combo.hi);
    } else if (e.key === 'Tab' && combo.hi >= 0 && combo.typed) {
      comboPick(combo.hi);
    } else if (e.key === 'Escape') {
      e.preventDefault(); e.stopPropagation(); comboClose();
    }
  }
  function wireCombo() {
    const box = $('combo');
    box.addEventListener('pointerdown', (e) => e.preventDefault());   // keep the focus in the box
    box.addEventListener('click', (e) => { const li = e.target.closest('.cb-opt'); if (li) comboPick(+li.dataset.i); });
    document.addEventListener('keydown', comboKey, true);
    window.addEventListener('scroll', () => { if (combo.el) comboPlace(); }, { passive: true });
    window.addEventListener('resize', () => { if (combo.el) comboPlace(); });
    FIELDS.forEach((f) => {
      if (!f.list || !els[f.id]) return;
      const el = els[f.id];
      el.removeAttribute('list');
      el.setAttribute('role', 'combobox'); el.setAttribute('aria-autocomplete', 'list');
      el.setAttribute('aria-controls', 'combo'); el.setAttribute('aria-expanded', 'false');
      el.addEventListener('focus', () => comboOpen(f, el));
      el.addEventListener('click', () => { if (combo.el !== el) comboOpen(f, el); });
      el.addEventListener('input', () => { if (combo.el !== el) comboOpen(f, el); if (combo.el === el) { combo.typed = true; comboRender(); } });
      el.addEventListener('blur', () => { if (combo.el === el) comboClose(); });
    });
  }

  /* ---------------- touch screens: tap → nearest box → big bottom-sheet editor ----------------
   * On a phone the page is drawn at ~60% size, so the real boxes are only ~13px tall and iOS zooms
   * whenever a tiny input gets focus. On touch-only devices the boxes on the page are display-only; a tap
   * is mapped to PDF points and the box under (or nearest to) it opens in a large editor at the bottom.
   * On touch-screen laptops a finger tap does the same, while the mouse keeps typing directly in the box. */
  const touchMq = window.matchMedia ? window.matchMedia('(any-pointer: coarse) and (hover: none)') : null;
  const forceTouch = /[?&]touch=1(&|$)/.test(location.search);
  const isTouch = () => forceTouch || !!(touchMq && touchMq.matches);
  const TAP_SLOP = 10;   // PDF points (~6px on a phone) around a box that still count as a tap on that box
  const BANK_RX = /^(trk|rd|bank|b[A-Z])/;   // filled by the bank, not by the applicant
  const groupOf = (f) => (f.group ? FIELDS.filter((x) => x.group === f.group) : [f]);
  const STEPS = FIELDS.filter((f) => f.kind !== 'image' && !BANK_RX.test(f.id) && (!f.group || groupOf(f)[0] === f));
  const H_LABEL = { dob: ['calendar', 'জন্ম তারিখ বাছাই'], staff: ['pencil', 'কর্মীর সংখ্যা'], today: ['calendar', 'আজকের তারিখ'] };
  const sheet = { f: null, composing: false, showErr: false, listTyped: false };
  let lastPointer = { type: '', t: 0 };

  /** the field at a screen point on a page: inside a box wins (smallest box if several), else the nearest box within TAP_SLOP */
  function fieldAt(pageEl, cx, cy) {
    const r = pageEl.getBoundingClientRect(), s = r.width / PG.w, p = +pageEl.dataset.page;
    const x = (cx - r.left) / s, y = (cy - r.top) / s;
    let best = null, bestD = Infinity, bestA = Infinity;
    for (const f of FIELDS) {
      if (f.page !== p || f.kind === 'image') continue;
      const [x0, y0, x1, y1] = f.rect;
      const d = Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(y0 - y, 0, y - y1));
      if (d > TAP_SLOP) continue;
      const a = (x1 - x0) * (y1 - y0);
      if (d < bestD - 1e-6 || (Math.abs(d - bestD) <= 1e-6 && a < bestA)) { best = f; bestD = d; bestA = a; }
    }
    return best;
  }
  function pageAt(cx, cy) {
    for (const pg of document.querySelectorAll('#pages .page')) {
      const r = pg.getBoundingClientRect();
      if (cx >= r.left && cx <= r.right && cy >= r.top && cy <= r.bottom) return pg;
    }
    return null;
  }
  const fingerTap = () => (lastPointer.type === 'touch' || lastPointer.type === 'pen') && Date.now() - lastPointer.t < 1500;
  function onPagesPointerDown(e) {
    lastPointer = { type: e.pointerType || '', t: Date.now() };
    // touch-screen laptop: a finger on a tiny box must not open the keyboard / zoom on it — the sheet takes over
    const el = e.target.closest && e.target.closest('.f');
    if (el && !isTouch() && (e.pointerType === 'touch' || e.pointerType === 'pen')) {
      el.readOnly = true;
      setTimeout(() => { el.readOnly = false; }, 700);
    }
  }
  function onPagesTap(e) {
    if (!isTouch() && !fingerTap()) return;
    if (e.target.closest('button, a, select, .imgbox') || (e.target.matches('input, textarea') && !e.target.classList.contains('f'))) return;
    const pg = e.target.closest('.page'); if (!pg) return;
    const f = fieldAt(pg, e.clientX, e.clientY);
    if (f) { e.preventDefault(); openEditor(f); }
  }

  const esIn = () => (sheet.f && sheet.f.kind === 'area' ? $('esArea') : $('esLine'));
  const sheetValue = (f) => groupOf(f).map((x) => data[x.id] || '').join('');
  function markEditing(f, onOff) { groupOf(f).forEach((x) => els[x.id] && els[x.id].classList.toggle('editing', onOff)); }

  function openEditor(id) {
    let f = typeof id === 'string' ? byId[id] : id;
    if (!f || f.kind === 'image') return;
    f = groupOf(f)[0];
    if (sheet.f) commitSheet();
    if (document.body.classList.contains('preview')) { $('preview').checked = false; document.body.classList.remove('preview'); }
    if (isNarrow() && !$('drawer').hidden) drawer.close();   // the drawer covers the whole page on phones
    if (document.body.classList.contains('sb-open')) openSidebar(false);
    sheet.f = f;
    const area = f.kind === 'area', inp = area ? $('esArea') : $('esLine'), idx = STEPS.indexOf(f);
    $('esArea').hidden = !area; $('esLine').hidden = area;
    $('esArea').removeAttribute('data-field'); $('esLine').removeAttribute('data-field');
    inp.dataset.field = f.id;   // lets the Bangla phonetic keyboard work in the sheet
    $('esLabel').textContent = f.group ? f.label.replace(/\s*[০-৯0-9]+$/, '') : f.label;
    $('esMeta').textContent = 'পৃষ্ঠা ' + toBn(f.page) + '/' + toBn(PG.count) +
      (idx >= 0 ? ' · ঘর ' + toBn(idx + 1) + '/' + toBn(STEPS.length) : ' · ব্যাংকের অংশ');
    inp.placeholder = f.group ? toBn(groupOf(f).length) + 'টি অক্ষর একসাথে লিখুন' : (f.ph || '');
    inp.lang = keepsLatin(f) ? 'en' : 'bn';
    inp.setAttribute('autocapitalize', f.upper ? 'characters' : 'off');
    const numeric = !area && (f.num || f.validate === 'nid' || f.digits);
    inp.inputMode = f.validate === 'phone' ? 'tel' : f.validate === 'email' ? 'email' : numeric ? 'numeric' : 'text';
    const hb = $('esHelper');
    if (f.helper && H_LABEL[f.helper]) {
      hb.hidden = false; hb.innerHTML = icon(H_LABEL[f.helper][0]);
      hb.appendChild(document.createTextNode(' ' + H_LABEL[f.helper][1]));
    } else hb.hidden = true;
    $('esPhon').hidden = keepsLatin(f) || f.kind === 'char' || !!f.num || !!f.validate;
    $('esPrev').disabled = idx === 0;
    $('esNext').disabled = idx >= STEPS.length - 1;
    inp.value = sheetValue(f);
    sheet.showErr = !!inp.value;   // a box that already has text shows its problem at once
    sheet.listTyped = false;
    rememberField(f.id);
    markEditing(f, true);
    $('editSheet').hidden = false; document.body.classList.add('es-open');
    placeSheet();
    updateSheetInfo();
    // focus inside the tap itself so phones open the keyboard
    try { inp.focus({ preventScroll: true }); } catch (_) { inp.focus(); }
    try { inp.setSelectionRange(inp.value.length, inp.value.length); } catch (_) { /* not supported */ }
    revealField();
    setTimeout(revealField, 350);   // again once the on-screen keyboard has opened
  }
  function commitSheet() {
    const f = sheet.f; if (!f) return;
    const inp = esIn();
    if (UDYOG.phonetic && UDYOG.phonetic.flush(inp)) onSheetInput();   // convert the last typed word too
    if (!f.group) onBlur(f, els[f.id]);
    markEditing(f, false);
    sheet.f = null; sheet.composing = false;
  }
  function closeEditor() {
    if (!sheet.f) return;
    const inp = esIn();
    commitSheet();
    $('editSheet').hidden = true; document.body.classList.remove('es-open');
    inp.blur();
  }
  function stepEditor(d) {
    const i = STEPS.indexOf(sheet.f);
    const nx = i < 0 ? STEPS[0] : STEPS[i + d];
    if (nx) openEditor(nx); else closeEditor();
  }
  /** jump to the next required box that is still empty (wraps around); the photo is handled last */
  function nextEmpty() {
    const miss = missingFields().filter(Boolean);
    const ids = new Set(miss.map((f) => groupOf(f)[0].id));
    const i = STEPS.indexOf(sheet.f);
    for (let k = 1; k <= STEPS.length; k++) {
      const s = STEPS[(Math.max(i, -1) + k) % STEPS.length];
      if (s !== sheet.f && ids.has(s.id)) { openEditor(s); return; }
    }
    if (miss.some((f) => f.kind === 'image')) {
      closeEditor(); focusField(miss.find((f) => f.kind === 'image').id);
      toast('শুধু ছবি বাকি — ছবির ঘরে ট্যাপ করে ছবি যুক্ত করুন', 4000, 'info');
      return;
    }
    toast('সব প্রয়োজনীয় ঘর পূরণ হয়েছে', 3000, 'ok');
  }
  function onSheetInput(e) {
    const f = sheet.f; if (!f) return;
    const inp = esIn();
    if (e && e.isComposing) sheet.composing = true;
    if (e) sheet.listTyped = true;
    if (f.group) {
      const grp = groupOf(f);
      const gs = graphemes(inp.value.replace(/\s/g, '')).slice(0, grp.length);
      grp.forEach((x, i) => { let c = gs[i] || ''; if (c && !keepsLatin(x) && settings.bnDigits) c = toBn(c); setVal(x, c); });
      changed();
    } else {
      const el = els[f.id];
      el.value = inp.value;
      onInput(f, el);
    }
    if (!sheet.composing) { const v = sheetValue(f); if (v !== inp.value) keepCaret(inp, v); }
    updateSheetInfo();
  }
  /** keep the editor in step when the value is changed from elsewhere (date picker, staff pop-up, auto fill) */
  function syncSheet() {
    if (!sheet.f || sheet.composing) return;
    const inp = esIn(), v = sheetValue(sheet.f);
    if (inp.value !== v) { keepCaret(inp, v); updateSheetInfo(); }
  }
  /** has the person finished typing this value? (so a half-typed phone number is not shown as an error) */
  function looksComplete(f, v) {
    const dg = toEn(v).replace(/\D/g, '');
    if (f.validate === 'phone') return dg.length >= 11;
    if (f.validate === 'nid') return dg.length >= 17;
    return false;
  }
  function updateSheetInfo() {
    const f = sheet.f; if (!f) return;
    const v = sheetValue(f), hint = $('esHint'), cnt = $('esCount');
    let msg = '', cls = '';
    if (!f.group && v) {
      const err = (sheet.showErr || looksComplete(f, v)) ? validate(f, v) : '';
      const L = layout(f, v), max = f.fs || 11;
      if (err) { msg = err; cls = 'err'; }
      else if (!L.ok) { msg = 'লেখা ঘরের চেয়ে বড় — একটু সংক্ষেপ করুন'; cls = 'warn'; }
      else if (L.fs < max - 0.01) {
        const sz = digits(String(Math.round(L.fs * 2) / 2), true);
        if (L.fs < 7) { msg = 'ছাপায় অক্ষর ছোট হয়ে যাচ্ছে (' + sz + 'pt) — সংক্ষেপ করলে পড়তে সুবিধা হবে'; cls = 'warn'; }
        else msg = 'ঘরে ফিট করতে ছাপায় অক্ষরের আকার ' + sz + 'pt';
      }
    }
    hint.textContent = msg; hint.className = cls;
    if (f.words) {
      const n = v.trim() ? v.trim().split(/\s+/).length : 0;
      cnt.textContent = toBn(n) + '/' + toBn(f.words) + ' শব্দ'; cnt.className = n > f.words ? 'err' : '';
    } else if (f.group) {
      cnt.textContent = toBn(graphemes(v).length) + '/' + toBn(groupOf(f).length); cnt.className = '';
    } else { cnt.textContent = ''; cnt.className = ''; }
    renderList();
  }
  /** the suggestion list inside the sheet: big rows, the whole list while the box is untouched,
   *  filtered (spelling-tolerant) once the person types */
  function renderList() {
    const box = $('esList'), f = sheet.f;
    box.textContent = '';
    const res = f && !f.group ? listOptions(f, sheet.listTyped ? esIn().value : '') : null;
    if (!res || !res.items.length) { box.hidden = true; return; }
    const v = esIn().value;
    if (res.title) { const h = document.createElement('div'); h.className = 'es-ltitle'; h.textContent = res.title; box.appendChild(h); }
    res.items.forEach((o) => {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'es-opt'; b.setAttribute('role', 'option');
      const cur = sameOpt(o, v);
      b.setAttribute('aria-selected', String(cur));
      if (cur) { b.classList.add('cur'); b.innerHTML = icon('check'); }
      b.appendChild(document.createTextNode(o.trim() || o));
      b.onclick = () => {
        const inp = esIn(); inp.value = o; onSheetInput(); sheet.listTyped = false; renderList();
        try { inp.setSelectionRange(inp.value.length, inp.value.length); } catch (_) { /* not supported */ }
      };
      box.appendChild(b);
    });
    box.hidden = false;
    const c = box.querySelector('.es-opt.cur');
    if (c && !sheet.listTyped) c.scrollIntoView({ block: 'nearest' }); else box.scrollTop = 0;
  }
  /** lift the sheet above the on-screen keyboard (iOS / Chrome keep fixed elements behind it) */
  function placeSheet() {
    const vv = window.visualViewport;
    const kb = vv ? Math.max(0, window.innerHeight - vv.height - vv.offsetTop) : 0;
    $('editSheet').style.setProperty('--kb', Math.round(kb) + 'px');
    $('editSheet').style.setProperty('--vvh', Math.round(vv ? vv.height : window.innerHeight) + 'px');
  }
  /** scroll so the box being edited sits in the free space between the toolbar and the sheet */
  function revealField() {
    const f = sheet.f; if (!f) return;
    const r = groupOf(f).map((x) => els[x.id].getBoundingClientRect())
      .reduce((a, b) => ({ top: Math.min(a.top, b.top), bottom: Math.max(a.bottom, b.bottom) }));
    const top = $('toolbar').getBoundingClientRect().bottom + 8;
    const bottom = document.querySelector('#editSheet .es-card').getBoundingClientRect().top - 8;
    if (bottom - top < 40) return;
    const h = r.bottom - r.top;
    const dy = h > bottom - top ? r.top - top : (r.top + h / 2) - (top + bottom) / 2;
    if (Math.abs(dy) > 4) window.scrollBy({ top: dy, behavior: 'smooth' });
  }
  function wireTouch() {
    const apply = () => {
      document.body.classList.toggle('touch-edit', isTouch());
    };
    apply();
    if (touchMq) { if (touchMq.addEventListener) touchMq.addEventListener('change', apply); else if (touchMq.addListener) touchMq.addListener(apply); }
    $('pages').addEventListener('pointerdown', onPagesPointerDown, true);
    $('pages').addEventListener('click', onPagesTap);
    ['esLine', 'esArea'].forEach((id) => {
      const inp = $(id);
      inp.addEventListener('input', onSheetInput);
      inp.addEventListener('compositionstart', () => { sheet.composing = true; });
      inp.addEventListener('compositionend', () => { sheet.composing = false; onSheetInput(); });
      inp.addEventListener('blur', () => { if (sheet.f && !sheet.showErr) { sheet.showErr = true; updateSheetInfo(); } });
    });
    $('esLine').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); stepEditor(1); } });
    // buttons and chips inside the sheet must not steal focus — that would close the phone keyboard
    document.querySelector('#editSheet .es-card').addEventListener('pointerdown', (e) => {
      if (e.target.closest('.es-opt, #esPhon, #esPrev, #esNext, #esEmpty')) e.preventDefault();
    });
    $('esPrev').onclick = () => stepEditor(-1);
    $('esNext').onclick = () => stepEditor(1);
    $('esEmpty').onclick = nextEmpty;
    $('esDone').onclick = closeEditor;
    $('esClose').onclick = closeEditor;
    $('esHelper').onclick = () => { if (sheet.f) helper(sheet.f); };
    $('esPhon').onclick = () => { if (UDYOG.phonetic) UDYOG.phonetic.toggle(); };
    // tapping the page behind the sheet jumps straight to that box (or closes the sheet on empty space)
    $('esBack').addEventListener('click', (e) => {
      const pg = pageAt(e.clientX, e.clientY);
      const f = pg && fieldAt(pg, e.clientX, e.clientY);
      if (f) openEditor(f); else closeEditor();
    });
    on('change', syncSheet);
    if (window.visualViewport) {
      const vvChange = () => { if (sheet.f) placeSheet(); };
      window.visualViewport.addEventListener('resize', vvChange);
      window.visualViewport.addEventListener('scroll', vvChange);
      window.visualViewport.addEventListener('resize', debounce(revealField, 120));
    }
  }

  /* ---------------- persistence (profiles live in js/store.js) ---------------- */
  const STORE = window.UDYOG_STORE;
  function saveSettings() { try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch (_) { /* ignore */ } }
  function loadSettings() {
    try {
      const s = JSON.parse(localStorage.getItem(SETTINGS_KEY) || 'null') || (JSON.parse(localStorage.getItem(OLD_STORE) || 'null') || {}).settings;
      if (s) Object.assign(settings, s);
    } catch (_) { /* ignore */ }
  }
  let saving = Promise.resolve();
  let editGen = 0, savedGen = 0;   // unsaved changes exist while editGen > savedGen
  const hasUnsaved = () => editGen > savedGen || !!(STORE.hasVolatileFiles && STORE.hasVolatileFiles());
  function saveNow() {
    const id = currentId, d = data, a = auto, gen = editGen;
    saving = saving.then(() => STORE.save(id, d, a, UDYOG.checklist ? UDYOG.checklist.progress(d) : null))
      .then(() => {
        savedGen = Math.max(savedGen, gen);
        if (editGen > savedGen) return;   // more typing since: the next save will report
        const t = new Date();
        let msg = 'স্বয়ংক্রিয়ভাবে সংরক্ষিত ' + toBn(t.getHours().toString().padStart(2, '0') + ':' + t.getMinutes().toString().padStart(2, '0'));
        if (STORE.hasVolatileFiles && STORE.hasVolatileFiles()) msg += ' · সংযুক্তি শুধু এই ট্যাবে আছে, ব্রাউজার বন্ধ করলে মুছে যাবে';
        setStatus(msg);
        emit('saved', id);
      })
      .catch((e) => { console.error(e); setStatus('ব্রাউজারে সংরক্ষণ করা যায়নি — “তথ্য সংরক্ষণ” বাটন দিয়ে ফাইল রাখুন'); });
    return saving;
  }
  const saveSoon = debounce(saveNow, 400);
  const renderSoon = debounce(() => { if (document.body.classList.contains('preview')) buildRender(); }, 150);
  function changed() {
    if (editGen === savedGen) setStatus('সংরক্ষণ হচ্ছে…');
    editGen++;
    saveSoon(); renderSoon(); emit('change');
  }

  /* ---------------- after a reload: where was I? ---------------- */
  const LAST_KEY = 'udyog-last-field';
  function rememberField(id) {
    try {
      const m = JSON.parse(localStorage.getItem(LAST_KEY) || '{}') || {};
      if (m[currentId] === id) return;
      m[currentId] = id; localStorage.setItem(LAST_KEY, JSON.stringify(m));
    } catch (_) { /* ignore */ }
  }
  function lastField() {
    try { const id = (JSON.parse(localStorage.getItem(LAST_KEY) || '{}') || {})[currentId]; return byId[id] ? id : null; } catch (_) { return null; }
  }
  const BN_MONTHS = ['জানুয়ারি', 'ফেব্রুয়ারি', 'মার্চ', 'এপ্রিল', 'মে', 'জুন', 'জুলাই', 'আগস্ট', 'সেপ্টেম্বর', 'অক্টোবর', 'নভেম্বর', 'ডিসেম্বর'];
  function whenText(ts) {
    const d = new Date(ts), now = new Date();
    const hm = toBn(String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'));
    if (d.toDateString() === now.toDateString()) return 'আজ ' + hm;
    return toBn(d.getDate()) + ' ' + BN_MONTHS[d.getMonth()] + ', ' + hm;
  }
  function showRestore(meta) {
    const bar = $('restoreBar');
    const parts = [];
    if (meta && meta.updated) parts.push('সর্বশেষ সংরক্ষণ ' + whenText(meta.updated));
    if (UDYOG.checklist) parts.push(toBn(UDYOG.checklist.progress(data)) + '% পূরণ');
    $('rbMeta').textContent = parts.join(' · ');
    const last = lastField(), go = $('rbGo');
    go.innerHTML = icon(last ? 'arrow-right' : 'list-checks');
    go.appendChild(document.createTextNode(last ? ' যেখানে ছিলেন সেখানে যান' : ' পরের খালি ঘর'));
    go.onclick = () => {
      hide();
      const id = last || (missingFields().filter(Boolean)[0] || {}).id;
      if (id) focusField(id); else toast('সব প্রয়োজনীয় ঘর পূরণ হয়েছে', 3000, 'ok');
    };
    bar.hidden = false;
    let timer = null;
    function hide() { bar.hidden = true; clearTimeout(timer); }
    $('rbClose').onclick = hide;
    on('input', hide);
    on('profile', hide);
    // the 15 s countdown starts only once the form is on screen (it may open on the policy page)
    const startTimer = () => { if (!timer && document.documentElement.classList.contains('mode-form')) timer = setTimeout(hide, 15000); };
    startTimer();
    if (!timer) new MutationObserver((_, mo) => { startTimer(); if (timer || bar.hidden) mo.disconnect(); })
      .observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
  }

  function sanitize(obj) {
    const d = {}, a = {};
    const isImg = (k) => k === '_photoSrc' || (byId[k] && byId[k].kind === 'image');
    if (obj && obj.data) for (const k in obj.data) {
      const v = obj.data[k];
      if (!isDataKey(k) || typeof v !== 'string') continue;
      if (isImg(k) && !/^data:image\/(png|jpe?g|webp|gif);base64,/i.test(v)) continue;   // only embedded pictures, never outside links
      d[k] = v;
    }
    if (obj && obj.auto) for (const k in obj.auto) if (byId[k]) a[k] = !!obj.auto[k];
    return { data: d, auto: a };
  }
  /** Replace the whole form with another data set (does not save by itself) */
  function setAll(d, a) {
    const s = sanitize({ data: d, auto: a });
    data = s.data; auto = s.auto;
    FIELDS.forEach(refresh); checkTotals(); renderSoon(); emit('change');
  }
  async function switchProfile(id) {
    if (id === currentId) return;
    flushActive();
    await saveNow();
    const p = await STORE.get(id);
    if (!p) { toast('প্রোফাইল পাওয়া যায়নি'); return; }
    currentId = id; STORE.setCurrent(id);
    setAll(p.data, p.auto);
    emit('profile', id);
    setStatus('প্রোফাইল খোলা হয়েছে: ' + (p.name || ''));
  }

  /* ---------------- zoom ---------------- */
  /** fit the page to the real width of the pages column (beside the sidebar / drawer) */
  function fitScale() {
    const p = $('pages');
    let w = 0;
    if (p && p.offsetParent !== null) {
      const cs = getComputedStyle(p);
      w = p.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    }
    if (!w || w < 100) w = document.documentElement.clientWidth - (window.innerWidth >= 1024 ? 264 + 32 : 16);
    return Math.min(1.6, Math.max(0.3, w / PG.w));
  }
  function applyZoom() {
    const s = fitScale() * settings.zoom;
    document.documentElement.style.setProperty('--s', s.toFixed(4));
    $('zoomFit').textContent = toBn(Math.round(settings.zoom * 100)) + '%';
  }
  function zoom(d) { settings.zoom = d === 0 ? 1 : Math.min(2.5, Math.max(0.5, Math.round((settings.zoom + d) * 10) / 10)); applyZoom(); saveSettings(); }

  /* ---------------- side drawer (shared by feature modules) ---------------- */
  const drawer = {
    owner: null, render: null,
    open(owner, title, render, ic) {
      this.owner = owner; this.render = render;
      $('drawerTitle').innerHTML = ic ? icon(ic) : '';
      $('drawerTitle').appendChild(document.createTextNode(' ' + title));
      $('drawer').style.top = $('toolbar').offsetHeight + 'px';   // keep the toolbar (Print / PDF) visible
      $('drawer').hidden = false; document.body.classList.add('drawer-open');
      this.refresh();
      requestAnimationFrame(applyZoom);
    },
    refresh() { if (this.render && !$('drawer').hidden) { const b = $('drawerBody'); b.textContent = ''; this.render(b); } },
    close() { $('drawer').hidden = true; document.body.classList.remove('drawer-open'); this.owner = null; this.render = null; requestAnimationFrame(applyZoom); },
    isOpen(owner) { return !$('drawer').hidden && this.owner === owner; },
    toggle(owner, title, render, ic) { if (this.isOpen(owner)) this.close(); else this.open(owner, title, render, ic); }
  };

  /* ---------------- sidebar: off-canvas on small screens, page navigation, applicant name ---------------- */
  const PAGE_NAMES = ['ব্যক্তিগত তথ্য', 'প্রশিক্ষণ ও ঠিকানা', 'ব্যবসায়িক পরিকল্পনা', 'পরিকল্পনা ও বর্তমান ব্যবসা', 'বর্তমান ব্যবসা', 'অর্থায়ন পরিকল্পনা', 'অন্যান্য ও ঘোষণা'];
  const isNarrow = () => window.matchMedia('(max-width: 1023px)').matches;
  function openSidebar(open) {
    document.body.classList.toggle('sb-open', open);
    $('menuBtn').setAttribute('aria-expanded', String(open));
    if (open) { const f = $('sidebar').querySelector('select'); if (f) f.focus({ preventScroll: true }); }
    else if ($('sidebar').contains(document.activeElement)) $('menuBtn').focus({ preventScroll: true });
  }
  function sidebarUI() {
    $('menuBtn').onclick = () => openSidebar(!document.body.classList.contains('sb-open'));
    $('sbClose').onclick = () => openSidebar(false);
    $('sbOverlay').onclick = () => openSidebar(false);
    // on phones/tablets, close the menu after choosing a page or a tool
    $('sidebar').addEventListener('click', (e) => {
      if (isNarrow() && e.target.closest('.sb-item, .sb-nav a, #progressBtn, #profNew, #profManage')) openSidebar(false);
    });
    window.addEventListener('resize', debounce(() => { if (!isNarrow() && document.body.classList.contains('sb-open')) openSidebar(false); }, 150));

    const pages = Array.from(document.querySelectorAll('#pages .page'));
    const nav = $('pageNav');
    const links = PAGE_NAMES.map((name, i) => {
      const a = document.createElement('a'); a.href = '#'; a.dataset.p = i + 1;
      a.innerHTML = '<span class="pn">' + toBn(i + 1) + '</span><span class="pt"></span>';
      a.querySelector('.pt').textContent = name;
      a.onclick = (e) => { e.preventDefault(); pages[i].scrollIntoView({ behavior: 'smooth', block: 'start' }); };
      nav.appendChild(a);
      return a;
    });
    let ticking = false;
    const markActive = () => {
      ticking = false;
      if (!pages[0] || pages[0].offsetParent === null) return;   // form hidden (policy page open)
      const line = $('toolbar').getBoundingClientRect().bottom + 120;
      let cur = 0;
      pages.forEach((pg, i) => { if (pg.getBoundingClientRect().top <= line) cur = i; });
      links.forEach((a, i) => { a.classList.toggle('active', i === cur); if (i === cur) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
    };
    const queue = () => { if (!ticking) { ticking = true; requestAnimationFrame(markActive); } };
    window.addEventListener('scroll', queue, { passive: true });
    window.addEventListener('resize', queue);   // also fires when switching from the policy page to the form
    markActive();
    const markMissing = debounce(() => {
      const pagesMissing = {};
      missingFields().forEach((f) => { if (f) pagesMissing[f.page] = (pagesMissing[f.page] || 0) + 1; });
      links.forEach((a, i) => {
        const n = pagesMissing[i + 1] || 0;
        a.classList.toggle('miss', n > 0);
        a.title = n ? 'এই পৃষ্ঠায় ' + toBn(n) + 'টি প্রয়োজনীয় ঘর খালি' : 'পৃষ্ঠা ' + toBn(i + 1);
      });
      const opt = $('profileSel').selectedOptions[0];
      const profName = opt ? opt.textContent.replace(/\s+—\s+[০-৯0-9]+%$/, '') : '';
      $('tbName').textContent = (data.p1_01bn || data.p1_01en || '').trim() || profName || 'নতুন আবেদনকারী';
    }, 300);
    on('change', markMissing);
    on('profile', markMissing);
    on('saved', markMissing);
  }

  /* ---------------- wire up ---------------- */
  function wire() {
    sidebarUI();
    wireTouch();
    wireCombo();
    $('fileSheet').addEventListener('click', (e) => { if (e.target.id === 'fileSheet') closeFileSheet(); });
    $('zoomIn').onclick = () => zoom(0.1);
    $('zoomOut').onclick = () => zoom(-0.1);
    $('zoomFit').onclick = () => zoom(0);
    window.addEventListener('resize', debounce(applyZoom, 100));
    $('bnDigits').checked = settings.bnDigits;
    $('bnDigits').onchange = (e) => {
      settings.bnDigits = e.target.checked; saveSettings();
      FIELDS.forEach((f) => {
        if (f.kind === 'image' || keepsLatin(f) || !data[f.id]) return;
        setVal(f, settings.bnDigits ? toBn(data[f.id]) : toEn(data[f.id]), auto[f.id] === true);
      });
      changed(); toast(settings.bnDigits ? 'সংখ্যা এখন বাংলায় (০-৯)' : 'সংখ্যা এখন ইংরেজিতে (0-9)', 0, 'ok');
    };
    $('preview').onchange = (e) => { comboClose(); document.body.classList.toggle('preview', e.target.checked); if (e.target.checked) buildRender(); };
    $('clearAll').onclick = () => {
      if (!confirm('এই প্রোফাইলের ফরমের সব তথ্য মুছে ফেলবেন? (এটি ফেরত আনা যাবে না, আগে “তথ্য সংরক্ষণ” করে রাখতে পারেন)')) return;
      setAll({}, {}); saveNow(); toast('ফরম খালি করা হয়েছে', 0, 'ok');
    };
    $('printBtn').onclick = doPrint;
    $('pdfBtn').onclick = exportPdf;
    window.addEventListener('beforeprint', () => { flushActive(); buildRender(); emit('beforeprint'); });
    ['dobY', 'dobM'].forEach((id) => $(id).addEventListener('change', () => { fillDays(); dobPreview(); }));
    $('dobD').addEventListener('change', dobPreview);
    $('dobOk').onclick = () => closeDob('ok');
    $('dobCancel').onclick = () => closeDob();
    $('dobClear').onclick = () => closeDob('clear');
    $('dobPop').addEventListener('click', (e) => { if (e.target.id === 'dobPop') closeDob(); });
    $('dobPop').addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); closeDob(); }
      if (e.key === 'Enter' && dobChosen()) { e.preventDefault(); closeDob('ok'); }
    });
    $('staffOk').onclick = () => closeStaff(true);
    $('staffCancel').onclick = () => closeStaff(false);
    $('staffPop').addEventListener('keydown', (e) => { if (e.key === 'Enter') closeStaff(true); if (e.key === 'Escape') { e.stopPropagation(); closeStaff(false); } });
    $('staffPop').addEventListener('click', (e) => { if (e.target.id === 'staffPop') closeStaff(false); });
    $('drawerClose').onclick = () => drawer.close();
    document.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); saveNow(); const b = $('saveJson'); if (b) b.click(); }
      if (e.key === 'Escape' && !$('fileSheet').hidden) { closeFileSheet(); return; }
      if (e.key === 'Escape' && sheet.f && $('staffPop').hidden && $('dobPop').hidden) { closeEditor(); return; }
      if (e.key === 'Escape' && document.body.classList.contains('sb-open')) { openSidebar(false); return; }
      if (e.key === 'Escape' && !$('drawer').hidden && !document.querySelector('.modal:not([hidden])')) drawer.close();
    });
    window.addEventListener('beforeunload', (e) => {
      flushActive();
      const unsaved = hasUnsaved();
      saveNow();
      if (unsaved) { e.preventDefault(); e.returnValue = ''; return ''; }   // browser shows “Leave site?”
    });
    on('input', (id) => rememberField(id));
  }

  /* ---------------- public core API ---------------- */
  const UDYOG = window.UDYOG = {
    FIELDS, byId, PG, settings, els,
    on, emit, toast, setStatus, download, debounce,
    toBn, toEn, digits, parseNum, fmtMoney, computeAuto, dobText, ageYears, validate, layout, keepsLatin, graphemes,
    getData: () => data, getAuto: () => auto, currentId: () => currentId,
    __setCurrent: (id) => { currentId = id; },
    setVal: (id, v, isAuto) => { setVal(id, v, isAuto); changed(); },
    setAll, switchProfile, saveNow, saveSettings, changed, refreshField: (id) => refresh(byId[id]),
    applyAuto: () => { computeAuto(data, auto).forEach((id) => refresh(byId[id])); checkTotals(); changed(); },
    processImage, fileToImage, canvasBytes, buildPdfBytes, fileBase, focusField, flushActive, need, icon,
    pdfExtras: [], drawer, missingFields, openEditor, closeEditor, isTouch, inApp, openFileSheet, busy, busyEnd, friendlyError,
    photoEditor: null, checklist: null
  };

  async function init() {
    try { showInappBar(); } catch (e) { console.warn(e); }   // warn Facebook/Messenger visitors before they start filling
    loadSettings();
    await loadFont();
    let cur;
    try { cur = await STORE.init(); } catch (e) { console.error(e); cur = { id: 'local', data: {}, auto: {} }; }
    currentId = cur.id;
    const s = sanitize(cur); data = s.data; auto = s.auto;
    build();
    wire();
    applyZoom();
    FIELDS.forEach(refresh);
    checkTotals();
    const restored = Object.keys(data).length > 0;
    document.dispatchEvent(new CustomEvent('udyog:ready'));
    emit('profile', currentId);
    emit('change');
    if (restored) showRestore(cur.meta);
    // warm up the PDF library in the background so the first download is quick
    const idle = window.requestIdleCallback || ((fn) => setTimeout(fn, 2500));
    idle(() => need('pdf').catch(() => {}));
  }
  init();
})();
