/* UDYOG – built-in Bangla phonetic typing (Avro-style rules, written from scratch).
 * ami = আমি, bangladesh = বাংলাদেশ, kormo = কর্ম, shikkha = শিক্ষা.
 * Case matters for: T Th D Dh N R Rh Sh Ng NG O OI OU I U (same as Avro). */
(function (root) {
  'use strict';
  const V = (i, k) => ({ t: 'V', i, k });
  const C = (v) => ({ t: 'C', v });
  const S = (v) => ({ t: 'S', v });
  const P = {
    // vowels: independent form, kar form
    o: V('অ', ''), a: V('আ', 'া'), i: V('ই', 'ি'), I: V('ঈ', 'ী'), ee: V('ঈ', 'ী'),
    u: V('উ', 'ু'), oo: V('উ', 'ু'), U: V('ঊ', 'ূ'), e: V('এ', 'ে'), OI: V('ঐ', 'ৈ'),
    O: V('ও', 'ো'), OU: V('ঔ', 'ৌ'), rri: V('ঋ', 'ৃ'),
    // consonants
    k: C('ক'), kh: C('খ'), g: C('গ'), gh: C('ঘ'), Ng: C('ঙ'),
    c: C('চ'), ch: C('ছ'), chh: C('ছ'), j: C('জ'), jh: C('ঝ'), NG: C('ঞ'),
    T: C('ট'), Th: C('ঠ'), D: C('ড'), Dh: C('ঢ'), N: C('ণ'),
    t: C('ত'), th: C('থ'), d: C('দ'), dh: C('ধ'), n: C('ন'),
    p: C('প'), ph: C('ফ'), f: C('ফ'), b: C('ব'), bh: C('ভ'), v: C('ভ'), m: C('ম'),
    z: C('য'), r: C('র'), l: C('ল'), sh: C('শ'), S: C('শ'), Sh: C('ষ'), s: C('স'), h: C('হ'),
    R: C('ড়'), Rh: C('ঢ়'), Y: C('য়'), q: C('ক'), x: C('ক্স'),
    kkh: C('ক্ষ'), kSh: C('ক্ষ'), gg: C('জ্ঞ'),
    ngk: C('ঙ্ক'), ngkh: C('ঙ্খ'), ngg: C('ঙ্গ'), nggh: C('ঙ্ঘ'),
    // specials
    ng: S('ং'), '^': S('ঁ'), 't``': S('ৎ'), ',,': { t: 'H' }, '`': { t: 'B' },
    y: { t: 'Y' }, w: { t: 'W' }, Z: { t: 'Z' }
  };
  const KEYS = Object.keys(P).sort((a, b) => b.length - a.length);
  const MAXLEN = KEYS[0].length;
  const BN_DIGITS = '০১২৩৪৫৬৭৮৯';

  // consonant pairs that join automatically (first + second) – ra-phala and reph are handled separately
  const JOIN = new Set((
    'কক কত কন কম কল কস গগ গধ গন গম গল ঘন ঙক ঙখ ঙগ ঙঘ চচ চছ জজ জঝ জঞ জব ঞচ ঞছ ঞজ ঞঝ টট ডড ' +
    'ণট ণঠ ণড ণঢ ণণ ণম তত তথ তন তম তব থব দদ দধ দব দভ দম ধন ধব নত নথ নদ নধ নন নম নস নট নড ' +
    'পট পত পন পপ পল পস ফল বজ বদ বধ বব বল মন মপ মফ মব মভ মম মল লক লগ লট লড লপ লফ লব লম লল ' +
    'শচ শছ শন শম শল শব ষক ষট ষঠ ষণ ষপ ষফ ষম সক সখ সট সত সথ সন সপ সফ সম সল সব হন হম হল'
  ).split(' ').filter(Boolean));
  const RAPHALA = new Set('ক খ গ ঘ জ ট ঠ ড ঢ ত থ দ ধ প ফ ব ভ শ স হ'.split(' '));
  const NO_REPH = new Set(['র', 'য়', 'ড়', 'ঢ়', 'হ']);

  function canJoin(p, c) {
    const c0 = c[0];
    if (p === 'র') return !NO_REPH.has(c0);                 // reph: r + consonant = র্ক
    if (c0 === 'র') return RAPHALA.has(p);                   // ra-phala: k + r = ক্র
    return JOIN.has(p + c0);
  }

  function tokenize(s) {
    const out = [];
    let i = 0;
    while (i < s.length) {
      let m = null;
      for (let len = Math.min(MAXLEN, s.length - i); len >= 1 && !m; len--) {
        const sub = s.substr(i, len);
        if (Object.prototype.hasOwnProperty.call(P, sub)) m = [sub, P[sub]];
      }
      if (!m && s[i].toLowerCase() !== s[i]) {
        // a capital letter with no special meaning works like the small letter (A = a, Ch = ch)
        const low = s[i].toLowerCase() + s.substr(i + 1, MAXLEN - 1);
        for (let len = Math.min(MAXLEN, low.length); len >= 1 && !m; len--) {
          const sub = low.substr(0, len);
          if (Object.prototype.hasOwnProperty.call(P, sub)) m = [s.substr(i, len), P[sub]];
        }
      }
      if (!m) {
        const ch = s[i];
        out.push(/[0-9]/.test(ch) ? { t: 'X', v: BN_DIGITS[+ch] } : { t: 'X', v: ch });
        i++; continue;
      }
      out.push(Object.assign({ src: m[0] }, m[1]));
      i += m[0].length;
    }
    // "ng" before a vowel is ঙ (bangali = বাঙালি)
    for (let k = 0; k < out.length - 1; k++) {
      if (out[k].src === 'ng' && out[k + 1].t === 'V') out[k] = { t: 'C', v: 'ঙ', src: 'ng' };
    }
    return out;
  }

  function convert(s) {
    let out = '', prev = null;   // prev: {t:'C', v, bare} | {t:'V'} | {t:'S'} | {t:'H'} | null
    for (const tk of tokenize(s)) {
      switch (tk.t) {
        case 'V':
          out += (prev && prev.t === 'C') ? tk.k : tk.i;
          prev = { t: 'V' };
          break;
        case 'C': {
          const c = tk.v;
          if (prev && prev.t === 'C' && prev.bare && canJoin(prev.v, c)) out += '্' + c;
          else out += c;
          prev = { t: 'C', v: c[c.length - 1], bare: true };
          break;
        }
        case 'Y':   // y: য-ফলা after a consonant, otherwise য়
          if (prev && prev.t === 'C') { out += '্য'; prev = { t: 'C', v: 'য', bare: false }; }
          else { out += 'য়'; prev = { t: 'C', v: 'য়', bare: true }; }
          break;
        case 'Z':
          if (prev && prev.t === 'C') { out += '্য'; prev = { t: 'C', v: 'য', bare: false }; }
          else { out += 'য'; prev = { t: 'C', v: 'য', bare: true }; }
          break;
        case 'W':   // w: ব-ফলা after a consonant, otherwise ও
          if (prev && prev.t === 'C') { out += '্ব'; prev = { t: 'C', v: 'ব', bare: false }; }
          else { out += 'ও'; prev = { t: 'V' }; }
          break;
        case 'H': out += '্'; prev = { t: 'H' }; break;
        case 'B': prev = { t: 'B' }; break;
        case 'S': out += tk.v; prev = { t: 'S' }; break;
        default: out += tk.v; prev = null;
      }
    }
    return out;
  }

  const api = { convert, tokenize };
  root.BanglaPhonetic = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;

  /* ---------------- typing integration (browser only) ---------------- */
  if (typeof document === 'undefined') return;
  document.addEventListener('udyog:ready', () => {
    const U = window.UDYOG;
    const btn = document.getElementById('phonToggle');
    let st = null;   // current word: {el, start, caret, buf}

    function paint() {
      const on = !!U.settings.phonetic;
      btn.classList.toggle('on', on);
      btn.setAttribute('aria-pressed', String(on));
      btn.innerHTML = '<span class="sw-text">' + U.icon('keyboard') + ' বাংলা টাইপিং <small>Ctrl+M</small></span>' +
        '<span class="sw' + (on ? ' on' : '') + '" aria-hidden="true"></span>';
      document.body.classList.toggle('phonetic-on', on);
      const chip = document.getElementById('esPhon');   // the same switch inside the mobile editor sheet
      if (chip) { chip.classList.toggle('on', on); chip.setAttribute('aria-pressed', String(on)); }
    }
    function toggle() {
      U.settings.phonetic = !U.settings.phonetic; U.saveSettings(); st = null; paint();
      U.toast(U.settings.phonetic ? 'বাংলা টাইপিং চালু — ইংরেজি অক্ষরে লিখুন, যেমন ami লিখলে আমি (বন্ধ করতে Ctrl+M)' : 'বাংলা টাইপিং বন্ধ — এখন সাধারণভাবে টাইপ হবে', 4000, 'info');
    }
    btn.addEventListener('click', toggle);
    paint();

    const target = (el) => {
      if (!el || !el.classList || !(el.classList.contains('f') || el.classList.contains('es-in'))) return null;
      const f = U.byId[el.dataset.field];
      return (f && !f.latin && f.kind !== 'char') ? f : null;
    };
    function apply(el) {
      const out = convert(st.buf);
      el.setRangeText(out, st.start, st.caret, 'end');
      st.caret = st.start + out.length;
      el.dispatchEvent(new Event('input', { bubbles: true }));
    }
    function insert(el, text) {
      el.setRangeText(text, el.selectionStart, el.selectionEnd, 'end');
      el.dispatchEvent(new Event('input', { bubbles: true }));
    }

    document.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'm') { e.preventDefault(); toggle(); return; }
      if (!U.settings.phonetic) return;
      const el = e.target;
      if (!target(el)) return;
      if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing || e.key === 'Process') { st = null; return; }
      const k = e.key;
      const fresh = !st || st.el !== el || el.selectionStart !== st.caret || el.selectionEnd !== st.caret;
      if (k === 'Backspace') {
        if (!fresh && st.buf.length) { e.preventDefault(); st.buf = st.buf.slice(0, -1); apply(el); if (!st.buf) st = null; }
        else st = null;
        return;
      }
      if (k.length === 1 && /[A-Za-z^`]/.test(k)) {
        e.preventDefault();
        if (fresh) {
          if (el.selectionEnd > el.selectionStart) el.setRangeText('', el.selectionStart, el.selectionEnd, 'start');
          st = { el, start: el.selectionStart, caret: el.selectionStart, buf: '' };
        }
        st.buf += k; apply(el);
        return;
      }
      if (k === '.') {   // দাঁড়ি, except inside numbers (২.৫)
        const before = el.value[el.selectionStart - 1] || '';
        if (!/[0-9০-৯]/.test(before)) { e.preventDefault(); insert(el, '।'); }
        st = null; return;
      }
      st = null;   // space, punctuation, arrows… end the current word
    }, true);
    document.addEventListener('mousedown', () => { st = null; }, true);
    document.addEventListener('focusout', () => { st = null; }, true);

    /* Phone keyboards send no usable key codes (key = "Unidentified"), so there the English word is
     * converted when it is finished: after a space or punctuation, or when the box is left. */
    function convertTail(el, sepLen) {
      const caret = el.selectionStart; if (caret == null) return false;
      const before = el.value.slice(0, caret - sepLen);
      const m = /[A-Za-z^`]+$/.exec(before); if (!m) return false;
      const out = convert(m[0]), start = before.length - m[0].length;
      el.setRangeText(out, start, before.length, 'preserve');
      const nc = caret - m[0].length + out.length;
      try { el.setSelectionRange(nc, nc); } catch (_) { /* not supported */ }
      return true;
    }
    document.addEventListener('input', (e) => {
      if (!U.settings.phonetic || e.isComposing || !target(e.target)) return;
      const d = e.data || '';
      if (!/[\s.,;:!?।)\-]$/.test(d)) return;
      const el = e.target;
      convertTail(el, 1);
      if (d.endsWith('.')) {   // দাঁড়ি, except inside numbers (২.৫)
        const c = el.selectionStart, prev = el.value[c - 2] || '';
        if (el.value[c - 1] === '.' && !/[0-9০-৯]/.test(prev)) { el.setRangeText('।', c - 1, c, 'end'); }
      }
    }, true);   // capture: runs before the field's own input handler reads the value

    U.phonetic = {
      toggle,
      /** convert an unfinished English word before the caret; true if the text changed */
      flush: (el) => !!(U.settings.phonetic && target(el) && convertTail(el, 0))
    };
  });
})(typeof window !== 'undefined' ? window : globalThis);
