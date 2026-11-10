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
  const PDF_SCALE = 4;                                   // text layer resolution in PDF (about 288 dpi)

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
          dlHost.appendChild(dl); el.setAttribute('list', dl.id);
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
    const el = els.p4_total;
    if (x !== null && t !== null && Math.abs(x - t) > 0.5) {
      el.title = 'লক্ষ্য করুন: সর্বমোট (' + data.p4_total + ') এবং (ক) ০১ মোট মূলধন (' + data.p4_k1 + ') সমান নয়';
      el.classList.add('overflow');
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
  let pickFor = null;
  function helper(f) {
    if (f.helper === 'dob') {
      pickFor = f;
      const dp = $('datePick');
      dp.value = data._dobIso || '2000-01-01';
      dp.max = '2026-11-30';
      try { dp.showPicker(); } catch (_) { dp.focus(); dp.click(); }
    } else if (f.helper === 'today') {
      const d = new Date();
      setVal(f, digits(String(d.getDate()).padStart(2, '0') + '/' + String(d.getMonth() + 1).padStart(2, '0') + '/' + d.getFullYear()));
      changed();
    } else if (f.helper === 'staff') {
      openStaff(f);
    }
  }
  function onDatePicked() {
    const v = $('datePick').value; if (!v || !pickFor) return;
    data._dobIso = v;
    setVal(pickFor, dobText(v));
    changed();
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
    $('staffPop').hidden = true; if (staffFor) els[staffFor.id].focus(); staffFor = null;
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
    return new Promise((res) => c.toBlob((b) => b.arrayBuffer().then((ab) => res(new Uint8Array(ab))), type || 'image/png', q));
  }
  function fileBase(d) {
    d = d || data;
    const n = (d.p1_01en || '').trim().replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '');
    return 'UDYOG-Form' + (n ? '-' + n : '');
  }
  function download(blob, name) {
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  }
  /** Build the filled PDF. d = data object (default: current form). opts.extras=false skips attachments. */
  async function buildPdfBytes(d, opts) {
    d = d || data; opts = opts || {};
    await need('pdf');
    await document.fonts.ready;
    const doc = await PDFLib.PDFDocument.load(b64ToBytes(window.UDYOG_PDF_B64));
    const pages = doc.getPages();
    for (let p = 1; p <= PG.count; p++) {
      if (!pageHasData(p, d)) continue;
      const c = await drawPage(p, PDF_SCALE, d);
      const png = await doc.embedPng(await canvasBytes(c));
      const pg = pages[p - 1]; const { width, height } = pg.getSize();
      pg.drawImage(png, { x: 0, y: 0, width, height });
      c.width = c.height = 0;
    }
    const warnings = [];
    if (opts.extras !== false) {
      for (const fn of UDYOG.pdfExtras) await fn(doc, { profileId: opts.profileId || currentId, data: d, warnings });
    }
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
  async function exportPdf() {
    const btn = $('pdfBtn'); btn.disabled = true; const old = btn.innerHTML; btn.innerHTML = icon('loader-circle', 'spin') + ' তৈরি হচ্ছে…';
    try {
      flushActive();
      const miss = markMissing();
      const out = await buildPdfBytes();
      download(new Blob([out], { type: 'application/pdf' }), fileBase() + '.pdf');
      let msg = miss ? `পিডিএফ ডাউনলোড হয়েছে। লক্ষ্য করুন: ${toBn(miss)}টি প্রয়োজনীয় ঘর খালি (চেকলিস্ট দেখুন)।` : 'পিডিএফ ডাউনলোড হয়েছে';
      if (out.warnings.length) msg += ' ' + out.warnings.join(' ');
      toast(msg, 6000, miss || out.warnings.length ? 'warn' : 'ok');
      if (UDYOG.signReminder) UDYOG.signReminder('pdf');
    } catch (e) {
      console.error(e); toast('পিডিএফ তৈরি করা যায়নি: ' + e.message, 6000, 'err');
    } finally { btn.disabled = false; btn.innerHTML = old; }
  }
  async function doPrint() {
    flushActive();
    const miss = markMissing();
    if (miss) toast(`লক্ষ্য করুন: ${toBn(miss)}টি প্রয়োজনীয় ঘর খালি।`, 4000, 'warn');
    if (UDYOG.signReminder && !(await UDYOG.signReminder('print'))) return;
    buildRender();
    emit('beforeprint');
    setTimeout(() => window.print(), 80);
  }
  function flushActive() { const a = document.activeElement; if (a && a.classList && a.classList.contains('f')) a.blur(); }
  function focusField(id) {
    const el = els[id]; if (!el) return;
    if (document.body.classList.contains('preview')) { $('preview').checked = false; document.body.classList.remove('preview'); }
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setTimeout(() => {
      const target = el.matches('label') ? el.querySelector('input') : el;
      try { target.focus({ preventScroll: true }); } catch (_) { target.focus(); }
      el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash');
      setTimeout(() => el.classList.remove('flash'), 1800);
    }, 350);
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
  function saveNow() {
    const id = currentId, d = data, a = auto;
    saving = saving.then(() => STORE.save(id, d, a, UDYOG.checklist ? UDYOG.checklist.progress(d) : null))
      .then(() => {
        const t = new Date();
        setStatus('স্বয়ংক্রিয়ভাবে সংরক্ষিত ' + toBn(t.getHours().toString().padStart(2, '0') + ':' + t.getMinutes().toString().padStart(2, '0')));
        emit('saved', id);
      })
      .catch((e) => { console.error(e); setStatus('ব্রাউজারে সংরক্ষণ করা যায়নি — “তথ্য সংরক্ষণ” বাটন দিয়ে ফাইল রাখুন'); });
    return saving;
  }
  const saveSoon = debounce(saveNow, 400);
  const renderSoon = debounce(() => { if (document.body.classList.contains('preview')) buildRender(); }, 150);
  function changed() { saveSoon(); renderSoon(); emit('change'); }

  function sanitize(obj) {
    const d = {}, a = {};
    if (obj && obj.data) for (const k in obj.data) if (isDataKey(k) && typeof obj.data[k] === 'string') d[k] = obj.data[k];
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
    $('preview').onchange = (e) => { document.body.classList.toggle('preview', e.target.checked); if (e.target.checked) buildRender(); };
    $('clearAll').onclick = () => {
      if (!confirm('এই প্রোফাইলের ফরমের সব তথ্য মুছে ফেলবেন? (এটি ফেরত আনা যাবে না, আগে “তথ্য সংরক্ষণ” করে রাখতে পারেন)')) return;
      setAll({}, {}); saveNow(); toast('ফরম খালি করা হয়েছে', 0, 'ok');
    };
    $('printBtn').onclick = doPrint;
    $('pdfBtn').onclick = exportPdf;
    window.addEventListener('beforeprint', () => { flushActive(); buildRender(); emit('beforeprint'); });
    $('datePick').addEventListener('change', onDatePicked);
    $('staffOk').onclick = () => closeStaff(true);
    $('staffCancel').onclick = () => closeStaff(false);
    $('staffPop').addEventListener('keydown', (e) => { if (e.key === 'Enter') closeStaff(true); if (e.key === 'Escape') closeStaff(false); });
    $('staffPop').addEventListener('click', (e) => { if (e.target.id === 'staffPop') closeStaff(false); });
    $('drawerClose').onclick = () => drawer.close();
    document.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); saveNow(); const b = $('saveJson'); if (b) b.click(); }
      if (e.key === 'Escape' && document.body.classList.contains('sb-open')) { openSidebar(false); return; }
      if (e.key === 'Escape' && !$('drawer').hidden && !document.querySelector('.modal:not([hidden])')) drawer.close();
    });
    window.addEventListener('beforeunload', () => { flushActive(); saveNow(); });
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
    pdfExtras: [], drawer, missingFields,
    photoEditor: null, checklist: null
  };

  async function init() {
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
    if (Object.keys(data).length) setStatus('আগের পূরণকৃত তথ্য ফিরিয়ে আনা হয়েছে');
    document.dispatchEvent(new CustomEvent('udyog:ready'));
    emit('profile', currentId);
    emit('change');
    // warm up the PDF library in the background so the first download is quick
    const idle = window.requestIdleCallback || ((fn) => setTimeout(fn, 2500));
    idle(() => need('pdf').catch(() => {}));
  }
  init();
})();
