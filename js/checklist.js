/* UDYOG – progress bar + checklist of missing / wrong entries (screen only, never printed).
 * Rules follow Bangladesh Bank SMESPD circular no. 05 (13 Sep 2026). */
(function () {
  'use strict';
  const MAX_AGE = 28, MAX_FIN = 2000000;   // circular 5.1 and 6.1
  const REQ_BASE = ['p1_01bn', 'p1_01en', 'p1_02', 'p1_03', 'p1_04', 'p1_05', 'p1_06', 'p1_08', 'p1_09',
    'pa_house', 'pa_road', 'pa_post', 'pa_thana', 'pa_district', 'pa_division', 'photo',
    'p4_k1', 'p4_k3', 'p5_01', 'p5_02'];
  // Part-2 = business plan (no business yet); Part-3 = existing business
  const REQ_P2 = ['p2_01', 'p2_02', 'p2_03', 'p2_04', 'p2_05', 'p2_06', 'p2_08', 'p2_09m', 'p2_10m', 'p2_11', 'p2_12', 'p2_13'];
  const REQ_P3 = ['p3_01', 'p3_02', 'p3_03', 'p3_04', 'p3_05', 'p3_06m', 'p3_07m', 'p3_08', 'p3_09', 'p3_10', 'p3_12', 'p3_13', 'p3_14', 'p3_15'];
  const GROUPS = [
    ['bank', 'ব্যাংকের অংশ', /^(trk|rd|bank|b[A-Z])/],
    ['p1', 'পার্ট-১: ব্যক্তিগত তথ্য', /^(p1_|pa_|pm_|photo)/],
    ['p2', 'পার্ট-২: ব্যবসায়িক পরিকল্পনা', /^p2_/],
    ['p3', 'পার্ট-৩: বর্তমান ব্যবসা', /^p3_/],
    ['p4', 'পার্ট-৪: অর্থায়ন', /^p4_/],
    ['p5', 'পার্ট-৫ ও ঘোষণা', /^(p5_|sign)/]
  ];

  const hasBusiness = (d) => Object.keys(d).some((k) => /^p3_/.test(k) && d[k]);
  function requiredIds(d) { return REQ_BASE.concat(hasBusiness(d) ? REQ_P3 : REQ_P2); }

  function api(U) {
    const F = (id) => U.byId[id];
    const lakh = (n) => U.digits((n / 100000).toLocaleString('en-IN', { maximumFractionDigits: 2 })) + ' লাখ';
    return {
      hasBusiness,
      requiredIds,
      missing(d) { return requiredIds(d).filter((id) => !d[id]).map(F); },
      progress(d) { const r = requiredIds(d); return Math.round(100 * r.filter((id) => d[id]).length / r.length); },
      /** all problems: [{level:'miss'|'error'|'warn'|'info', id, text}] */
      issues(d, extra) {
        const out = [];
        this.missing(d).forEach((f) => out.push({ level: 'miss', id: f.id, text: f.label }));
        U.FIELDS.forEach((f) => {
          const v = d[f.id]; if (!v || f.kind === 'image') return;
          const msg = U.validate(f, v);
          if (msg) out.push({ level: 'error', id: f.id, text: f.label + ' — ' + msg });
          else if (!U.layout(f, v).ok) out.push({ level: 'warn', id: f.id, text: f.label + ' — লেখা ঘরের চেয়ে অনেক বড়, একটু ছোট করে লিখুন' });
        });

        // ---- eligibility rules from the circular ----
        const age = U.ageYears(d._dobIso);
        if (age !== null && age > MAX_AGE) out.push({ level: 'error', id: 'p1_05', text: '০৫ বয়স ' + U.toBn(age) + ' বছর — নীতিমালা ৫.১ অনুযায়ী আবেদনের শেষ তারিখে বয়স সর্বোচ্চ ২৮ বছর হতে হবে' });
        else if (age !== null && age < 18) out.push({ level: 'error', id: 'p1_05', text: '০৫ বয়স ' + U.toBn(age) + ' বছর — শুধু প্রাপ্তবয়স্ক (১৮+) নাগরিক আবেদন করতে পারবেন (নীতিমালা ৫.১)' });
        if (/^\s*(হ্যাঁ|হ্যা|হাঁ|yes)/i.test(d.p1_14 || '')) out.push({ level: 'warn', id: 'p1_14', text: '১৪ আগে ব্যবসার জন্য ব্যাংক/আর্থিক প্রতিষ্ঠান থেকে ঋণ নিয়ে থাকলে বা ঋণখেলাপি হলে আবেদন বিবেচিত হবে না (নীতিমালা ৫.৫ ও ৫.৬)' });
        if (!['pm_house', 'pm_road', 'pm_thana', 'pm_district'].some((k) => d[k])) out.push({ level: 'warn', id: 'pm_house', text: '১৬ স্থায়ী ঠিকানা দিন — যে উপজেলায় আবেদন করছেন সেখানকার স্থায়ী বাসিন্দা হতে হবে (নীতিমালা ৫.২)' });

        // ---- financing (circular section 6) ----
        const k1 = U.parseNum(d.p4_k1), k2 = U.parseNum(d.p4_k2), k3 = U.parseNum(d.p4_k3), tot = U.parseNum(d.p4_total);
        if (k3 !== null && k3 > MAX_FIN) out.push({ level: 'error', id: 'p4_k3', text: 'পার্ট-৪ (ক) ০৩: আবেদনকৃত অর্থায়ন ' + lakh(k3) + ' — সর্বোচ্চ ২০ লাখ টাকা পর্যন্ত আবেদন করা যায় (নীতিমালা ৬.১)' });
        else if (k3 !== null && k3 > 0) out.push({ level: 'info', id: 'p4_k3', text: 'আবেদনকৃত ' + lakh(k3) + ' পাস হলে: ঋণ ' + lakh(k3 / 2) + ' + অনুদান ' + lakh(k3 / 2) + ' (৫০:৫০, নীতিমালা ৬.২)' });
        if (k1 !== null && tot !== null && Math.abs(k1 - tot) > 0.5) out.push({ level: 'warn', id: 'p4_total', text: 'পার্ট-৪: খাতভিত্তিক সর্বমোট (' + d.p4_total + ') আর প্রয়োজনীয় মোট মূলধন (' + d.p4_k1 + ') সমান নয়' });
        if (k1 !== null && k3 !== null && Math.abs(k1 - (k2 || 0) - k3) > 0.5) out.push({ level: 'warn', id: 'p4_k3', text: 'পার্ট-৪ (ক): আবেদনকৃত অর্থ = মোট মূলধন - নিজস্ব বিনিয়োগ হওয়া উচিত' });

        if (/বিবাহিত/.test(d.p1_06 || '') && !/অবিবাহিত/.test(d.p1_06) && !d.p1_07) out.push({ level: 'warn', id: 'p1_07', text: '০৭ বিবাহিত হলে স্বামী/স্ত্রীর নাম দিন' });
        if (d.p2_01) {
          const n = d.p2_01.trim().split(/\s+/).length;
          if (n > 200) out.push({ level: 'warn', id: 'p2_01', text: 'পার্ট-২ ০১: ২০০ শব্দের মধ্যে লিখতে হবে (এখন ' + U.toBn(n) + ' শব্দ)' });
        }
        const geo = window.UDYOG_GEO;
        if (geo) {
          const dist = geo.findDistrict(d.pa_district);
          if (dist && geo.SPECIAL.includes(dist)) out.push({ level: 'warn', id: 'pa_district', text: dist + ' জেলার জন্য ফরমে লেখা আছে যে ৩০ নভেম্বর ২০২৬ শেষ তারিখটি প্রযোজ্য নয় — ব্যাংক শাখা থেকে তারিখ জেনে নিন' });
        }
        out.push({ level: 'info', id: 'signDate', text: 'স্বাক্ষর: প্রিন্ট করার পর পৃষ্ঠা ৭-এর ঘোষণার নিচে নিজ হাতে স্বাক্ষর ও তারিখ দিন' });
        (extra || []).forEach((x) => out.push(x));
        return out;
      }
    };
  }

  document.addEventListener('udyog:ready', () => {
    const U = window.UDYOG;
    const C = U.checklist = api(U);
    const bar = document.getElementById('progressBar'), lbl = document.getElementById('progressText');

    function update() {
      const d = U.getData(), p = C.progress(d);
      bar.style.width = p + '%';
      document.getElementById('progressBtn').classList.toggle('done', p === 100);
      lbl.textContent = U.toBn(p) + '% পূরণ';
      const n = C.missing(d).length;
      document.getElementById('progressBtn').title = n ? U.toBn(n) + 'টি প্রয়োজনীয় ঘর খালি — ক্লিক করে তালিকা দেখুন' : 'সব প্রয়োজনীয় ঘর পূরণ হয়েছে';
      if (U.drawer.isOpen('checklist')) U.drawer.refresh();
    }
    const updateSoon = U.debounce(update, 250);
    U.on('change', updateSoon);
    U.on('profile', updateSoon);
    U.on('attachments', updateSoon);

    function render(body) {
      const d = U.getData();
      const extra = U.attachments ? U.attachments.issues() : [];
      const issues = C.issues(d, extra);
      const p = C.progress(d);
      const head = document.createElement('div'); head.className = 'cl-head';
      head.innerHTML = `<div class="cl-big">${U.toBn(p)}%</div><div>প্রয়োজনীয় ঘর পূরণ হয়েছে<br><small>${C.hasBusiness(d) ? 'বর্তমান ব্যবসা আছে ধরে পার্ট-৩ প্রয়োজনীয় ধরা হয়েছে' : 'নতুন ব্যবসা ধরে পার্ট-২ প্রয়োজনীয় ধরা হয়েছে (পার্ট-৩ পূরণ করলে পার্ট-৩ ধরা হবে)'}</small></div>`;
      body.appendChild(head);
      const problems = issues.filter((x) => x.level !== 'info');
      if (!problems.length) {
        const ok = document.createElement('p'); ok.className = 'cl-ok';
        ok.innerHTML = U.icon('circle-check') + ' কোনো সমস্যা নেই — এখন পিডিএফ ডাউনলোড বা প্রিন্ট করতে পারেন।';
        body.appendChild(ok);
      }
      const sections = [['miss', 'খালি প্রয়োজনীয় ঘর', 'circle-x'], ['error', 'ভুল / নীতিমালার সাথে মেলে না', 'triangle-alert'], ['warn', 'লক্ষ্য করুন', 'info'], ['info', 'জেনে রাখুন', 'info']];
      sections.forEach(([lv, title, ic]) => {
        const items = issues.filter((x) => x.level === lv); if (!items.length) return;
        const h = document.createElement('h3'); h.className = 'cl-sec ' + lv;
        h.innerHTML = U.icon(ic); h.appendChild(document.createTextNode(' ' + title + ' (' + U.toBn(items.length) + ')'));
        body.appendChild(h);
        if (lv === 'miss') {
          GROUPS.forEach(([, gname, re]) => {
            const g = items.filter((x) => re.test(x.id)); if (!g.length) return;
            const gh = document.createElement('div'); gh.className = 'cl-group'; gh.textContent = gname; body.appendChild(gh);
            g.forEach((x) => body.appendChild(item(x)));
          });
        } else items.forEach((x) => body.appendChild(item(x)));
      });
    }
    function item(x) {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'cl-item ' + x.level;
      b.textContent = x.text;
      b.onclick = () => { if (x.action) x.action(); else U.focusField(x.id); };
      return b;
    }
    const open = () => U.drawer.toggle('checklist', 'চেকলিস্ট', render, 'list-checks');
    document.getElementById('openChecklist').onclick = open;
    document.getElementById('progressBtn').onclick = open;
    update();
  });
})();
