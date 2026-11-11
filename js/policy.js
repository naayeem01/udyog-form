/* UDYOG – policy landing page, eligibility self-check, loan/grant calculator,
 * notice after the policy, and the "sign by hand" reminder. Works before the form app loads. */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const BN = '০১২৩৪৫৬৭৮৯';
  const toBn = (s) => String(s).replace(/[0-9]/g, (d) => BN[d]);
  const toEn = (s) => String(s).replace(/[০-৯]/g, (d) => BN.indexOf(d));
  const SKEY = 'udyog-settings';
  const DL = { y: 2026, m: 11, d: 30 };              // last date of application
  const MAX_AGE = 28, MAX_FIN = 2000000;
  const money = (n) => toBn(Math.round(n).toLocaleString('en-IN')) + ' টাকা';
  const lakh = (n) => toBn((n / 100000).toLocaleString('en-IN', { maximumFractionDigits: 2 })) + ' লাখ';

  function getS() { try { return JSON.parse(localStorage.getItem(SKEY) || '{}') || {}; } catch (e) { return {}; } }
  function setS(patch) {
    if (window.UDYOG && window.UDYOG.settings) { Object.assign(window.UDYOG.settings, patch); window.UDYOG.saveSettings(); }
    else { try { localStorage.setItem(SKEY, JSON.stringify(Object.assign(getS(), patch))); } catch (e) { /* ignore */ } }
  }
  function mode(m) {
    document.documentElement.className = m === 'policy' ? 'mode-policy' : 'mode-form';
    window.scrollTo(0, 0);
    if (m === 'form') window.dispatchEvent(new Event('resize'));
  }

  /* ---------- modals ---------- */
  let lastFocus = null;
  function openModal(id) { lastFocus = document.activeElement; const m = $(id); m.hidden = false; const b = m.querySelector('.primary'); if (b) b.focus(); }
  function closeModal(id) { $(id).hidden = true; if (lastFocus && lastFocus.focus) lastFocus.focus(); }

  /* ---------- age ---------- */
  function ageOn(iso) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || ''); if (!m) return null;
    const y = +m[1], mo = +m[2], d = +m[3];
    let ay = DL.y - y, am = DL.m - mo, ad = DL.d - d;
    if (ad < 0) { am--; ad += new Date(DL.y, DL.m - 1, 0).getDate(); }
    if (am < 0) { ay--; am += 12; }
    return { y: ay, m: am, d: ad };
  }

  /* ---------- eligibility self-check ---------- */
  const QS = [
    ['q1', 'yes', 'যে উপজেলায় আবেদন করবেন, সেখানকার স্থায়ী বাসিন্দা হতে হবে (৫.২)'],
    ['q2', 'no', 'আগে ব্যবসার জন্য ব্যাংক/আর্থিক প্রতিষ্ঠান থেকে ঋণ নিয়ে থাকলে আবেদন বিবেচিত হবে না (৫.৫)'],
    ['q3', 'no', 'ঋণখেলাপি ব্যক্তি আবেদন করতে পারবেন না (৫.৬)'],
    ['q4', 'no', 'সরকারি, আধা-সরকারি বা স্বায়ত্তশাসিত প্রতিষ্ঠানে চাকরিরতরা অর্থায়নের যোগ্য নন (৫.৭)'],
    ['q5', 'yes', 'নিজের ব্যবসা বা নতুন ব্যবসার বাস্তবসম্মত পরিকল্পনা থাকতে হবে (৫.৩)']
  ];
  const ic = (n) => (window.UDYOG_ICON ? window.UDYOG_ICON(n) : '');
  function checkElig() {
    const iso = $('elDob').value, a = ageOn(iso), fails = [], notes = [];
    let qMissing = 0;
    const ageBox = $('elAge');
    if (a) {
      ageBox.innerHTML = ic('calendar') + ' ৩০/১১/২০২৬ তারিখে বয়স: <b>' + toBn(a.y) + ' বছর ' + toBn(a.m) + ' মাস ' + toBn(a.d) + ' দিন</b>';
      if (a.y > MAX_AGE) fails.push('আবেদনের শেষ তারিখে বয়স সর্বোচ্চ ২৮ বছর হতে হবে — আপনার বয়স ' + toBn(a.y) + ' বছর (৫.১)');
      else if (a.y < 18) fails.push('শুধু প্রাপ্তবয়স্ক (১৮ বছর বা তার বেশি) নাগরিক আবেদন করতে পারবেন (৫.১)');
      else if (a.y === MAX_AGE && (a.m || a.d)) notes.push('আপনার বয়স ২৮ বছরের সামান্য বেশি (' + toBn(a.m) + ' মাস ' + toBn(a.d) + ' দিন) — ব্যাংক শাখায় বয়সসীমা নিশ্চিত হয়ে নিন।');
    } else ageBox.textContent = '';
    QS.forEach(([q, ok, msg]) => {
      const v = (document.querySelector('input[name="' + q + '"]:checked') || {}).value;
      if (!v) qMissing++; else if (v !== ok) fails.push(msg);
    });
    const pending = !a || qMissing;
    const r = $('elResult');
    if (fails.length) {
      r.className = 'pv-result bad';
      r.innerHTML = '<h3>' + ic('circle-x') + ' এই অবস্থায় আবেদন বিবেচিত হবে না</h3><ul>' + fails.map((f) => '<li>' + f + '</li>').join('') + '</ul>';
    } else if (pending) {
      r.className = 'pv-result wait';
      const parts = [];
      if (!a) parts.push('জন্ম তারিখ দিন');
      if (qMissing) parts.push('বাকি ' + toBn(qMissing) + 'টি প্রশ্নের উত্তর দিন');
      r.innerHTML = ic('circle-help') + ' ' + parts.join(' এবং ') + '।';
    } else {
      r.className = 'pv-result good';
      r.innerHTML = '<h3>' + ic('circle-check') + ' প্রাথমিকভাবে আপনি আবেদনের যোগ্য মনে হচ্ছে</h3><p>চূড়ান্ত যোগ্যতা ব্যাংক যাচাই (সিআইবি, কাগজপত্র) ও বাছাই কমিটির মূল্যায়নের পর ঠিক হবে।</p>';
    }
    if (notes.length) r.innerHTML += '<p class="pv-small">' + notes.join(' ') + '</p>';
  }

  /* ---------- loan / grant calculator ---------- */
  const num = (v) => { const s = toEn(v || '').replace(/[,\s৳]/g, '').replace(/টাকা/g, ''); return /^\d+(\.\d+)?$/.test(s) ? parseFloat(s) : null; };
  function calc() {
    const need = num($('calcNeed').value), own = num($('calcOwn').value) || 0, out = $('calcOut');
    if (need === null) { out.innerHTML = '<p class="pv-small">মোট প্রয়োজনীয় টাকার পরিমাণ লিখুন (বাংলা বা ইংরেজি সংখ্যায়)।</p>'; return null; }
    if (own > need) { out.innerHTML = '<p class="pv-result bad">' + ic('triangle-alert') + ' নিজস্ব বিনিয়োগ মোট প্রয়োজনের চেয়ে বেশি হতে পারে না।</p>'; return null; }
    const want = need - own, fin = Math.min(want, MAX_FIN), half = fin / 2;
    let html = '<div class="pv-calc-grid">' +
      '<div><span>আবেদনযোগ্য অর্থায়ন</span><b>' + money(fin) + '</b><small>' + lakh(fin) + '</small></div>' +
      '<div class="loan"><span>ব্যাংক ঋণ (৫০%)</span><b>' + money(half) + '</b><small>ফেরত দিতে হবে</small></div>' +
      '<div class="grant"><span>অনুদান (৫০%)</span><b>' + money(half) + '</b><small>শর্ত মানলে ফেরত দিতে হবে না</small></div></div>';
    if (want > MAX_FIN) html += '<p class="pv-note warn">' + ic('triangle-alert') + '<span>সর্বোচ্চ ২০ লাখ টাকা পর্যন্ত অর্থায়ন পাওয়া যায়। বাকি ' + money(want - MAX_FIN) + ' নিজস্ব বা অন্য বৈধ উৎস থেকে জোগাড় করতে হবে।</span></p>';
    html += '<p class="pv-small">এটি সর্বোচ্চ সম্ভাব্য হিসাব — প্রকৃত পরিমাণ ব্যাংকের মূল্যায়নে ঠিক হবে। ঋণ সময়মতো শোধ না করলে অনুদানও ঋণে পরিণত হবে।</p>';
    out.innerHTML = html;
    return { need, own };
  }

  /* ---------- carry what the visitor entered on the policy page into an empty form ---------- */
  function carryToForm() {
    const U = window.UDYOG; if (!U || !U.getData) return;
    const d = U.getData(); let n = 0;
    const iso = $('elDob').value;
    if (iso && !d.p1_05) { d._dobIso = iso; U.setVal('p1_05', U.dobText(iso)); n++; }
    const c = calc();
    if (c && !d.p4_k1) {
      U.setVal('p4_k1', U.fmtMoney(String(c.need)));
      if (c.own && !d.p4_k2) U.setVal('p4_k2', U.fmtMoney(String(c.own)));
      if (U.applyAuto) U.applyAuto();
      n++;
    }
    if (n) U.toast('নীতিমালা পাতায় দেওয়া জন্ম তারিখ/টাকার হিসাব ফরমে বসানো হয়েছে', 4000, 'ok');
  }

  /* ---------- date of birth as দিন / মাস / বছর (the browser's date box shows mm/dd/yyyy in English) ---------- */
  const MONTHS = ['জানুয়ারি', 'ফেব্রুয়ারি', 'মার্চ', 'এপ্রিল', 'মে', 'জুন', 'জুলাই', 'আগস্ট', 'সেপ্টেম্বর', 'অক্টোবর', 'নভেম্বর', 'ডিসেম্বর'];
  function dobSelects() {
    const dS = $('elDobD'), mS = $('elDobM'), yS = $('elDobY'), hid = $('elDob');
    const opt = (sel, v, t) => { const o = document.createElement('option'); o.value = v; o.textContent = t; sel.appendChild(o); };
    opt(dS, '', 'দিন'); opt(mS, '', 'মাস'); opt(yS, '', 'বছর');
    MONTHS.forEach((n, i) => opt(mS, i + 1, n));
    for (let y = DL.y - 14; y >= 1960; y--) opt(yS, y, toBn(y));
    const fillDays = () => {
      const n = new Date(+yS.value || 2000, +mS.value || 1, 0).getDate(), keep = dS.value;
      while (dS.options.length > 1) dS.remove(1);
      for (let d = 1; d <= (mS.value ? n : 31); d++) opt(dS, d, toBn(d));
      dS.value = keep && +keep <= n ? keep : '';
    };
    fillDays();
    const sync = () => {
      const y = yS.value, m = mS.value, d = dS.value;
      hid.value = y && m && d ? y + '-' + String(m).padStart(2, '0') + '-' + String(d).padStart(2, '0') : '';
      hid.dispatchEvent(new Event('change'));
    };
    [yS, mS].forEach((s) => s.addEventListener('change', () => { fillDays(); sync(); }));
    dS.addEventListener('change', sync);
  }

  /* ---------- flow ---------- */
  function start() { $('skipNext').checked = !!getS().skipPolicy; openModal('noticeModal'); }
  function wire() {
    document.querySelectorAll('.js-start').forEach((b) => b.addEventListener('click', start));
    $('noticeOk').onclick = () => {
      setS({ skipPolicy: $('skipNext').checked });
      closeModal('noticeModal'); mode('form');
      if (window.UDYOG && window.UDYOG.getData) carryToForm();
      else document.addEventListener('udyog:ready', carryToForm, { once: true });
    };
    $('noticeBack').onclick = () => closeModal('noticeModal');
    $('openPolicy').onclick = () => mode('policy');
    $('pvToggleAll').onclick = () => {
      const secs = document.querySelectorAll('.pv-sec');
      const open = Array.from(secs).some((s) => !s.open);
      secs.forEach((s) => (s.open = open));
      const lbl = $('pvToggleAll').querySelector('span');
      if (lbl) lbl.textContent = open ? 'সব বন্ধ করুন' : 'সব খুলুন';
      $('pvToggleAll').classList.toggle('open', open);
    };
    // tools tabs: যোগ্যতা যাচাই | টাকার হিসাব (click + arrow keys)
    const tabs = Array.from(document.querySelectorAll('.pv-tabs [role="tab"]'));
    const selectTab = (t) => {
      tabs.forEach((x) => {
        const on = x === t;
        x.setAttribute('aria-selected', String(on)); x.tabIndex = on ? 0 : -1;
        const panel = $(x.getAttribute('aria-controls')); if (panel) panel.hidden = !on;
      });
    };
    tabs.forEach((t, i) => {
      t.addEventListener('click', () => selectTab(t));
      t.addEventListener('keydown', (e) => {
        if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
        e.preventDefault();
        const n = tabs[(i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length];
        selectTab(n); n.focus();
      });
    });
    dobSelects();
    $('elDob').addEventListener('change', checkElig);
    document.querySelectorAll('.pv-qs input').forEach((i) => i.addEventListener('change', checkElig));
    $('calcNeed').addEventListener('input', calc); $('calcOwn').addEventListener('input', calc);
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      if (!$('noticeModal').hidden) closeModal('noticeModal');
      if (!$('signModal').hidden) $('signCancel').click();
    });
    checkElig(); calc();
  }

  /* ---------- "sign by hand" reminder (after PDF download, before printing) ---------- */
  function signReminder(kind) {
    return new Promise((resolve) => {
      const ok = $('signOk'), cancel = $('signCancel');
      ok.innerHTML = ic('check') + (kind === 'print' ? ' বুঝেছি, প্রিন্ট করুন' : ' বুঝেছি');
      cancel.hidden = kind !== 'print';
      $('signTitle').textContent = kind === 'print' ? 'প্রিন্টের পর নিজ হাতে স্বাক্ষর করুন' : 'পিডিএফ ডাউনলোড হয়েছে — এবার প্রিন্ট করে নিজ হাতে স্বাক্ষর করুন';
      const done = (v) => { ok.onclick = cancel.onclick = null; closeModal('signModal'); resolve(v); };
      ok.onclick = () => done(true);
      cancel.onclick = () => done(false);
      openModal('signModal');
    });
  }
  document.addEventListener('udyog:ready', () => { window.UDYOG.signReminder = signReminder; });

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', wire); else wire();
})();
