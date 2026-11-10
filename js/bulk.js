/* UDYOG – many applicants from Excel/CSV: template, import, one PDF per person (ZIP), export */
(function () {
  'use strict';
  document.addEventListener('udyog:ready', () => {
    const U = window.UDYOG, ST = window.UDYOG_STORE, GEO = window.UDYOG_GEO;
    const $ = (id) => document.getElementById(id);
    const AUTO_SKIP = /^(p2_09[qy]|p2_10[qy]|p3_06[qy]|p3_07[qy]|p4_total|p4_k3)$/;
    const TEXT_COLS = new Set(['trk', 'rd', 'dob', 'p1_04', 'p1_07nid', 'p1_09', 'p1_13', 'pa_post', 'pm_post', 'p3_03', 'signDate']);

    /* ---------- column list: applicant fields first, bank-use fields last ---------- */
    const COLS = [];
    const isBank = (f) => /^(trk|rd|bank|b[A-Z])/.test(f.id);
    U.FIELDS.filter((f) => !isBank(f)).forEach((f) => {
      if (f.id === 'p1_05') { COLS.push({ key: 'dob', label: '০৫ জন্ম তারিখ (দিন/মাস/বছর, যেমন 15/03/2000)' }); return; }
      if (f.id === 'photo') { COLS.push({ key: 'photo', label: 'পাসপোর্ট ছবির ফাইলের নাম (যেমন rahim.jpg)' }); return; }
      if (AUTO_SKIP.test(f.id)) return;
      COLS.push({ key: f.id, label: f.label });
    });
    COLS.push({ key: 'trk', label: 'ব্যাংক: ট্র্যাকিং নম্বর (৮ অক্ষর)' });
    COLS.push({ key: 'rd', label: 'ব্যাংক: গ্রহণের তারিখ – দিন ও মাস (যেমন 15/11)' });
    U.FIELDS.filter((f) => isBank(f) && f.kind !== 'char' && f.kind !== 'image').forEach((f) => COLS.push({ key: f.id, label: 'ব্যাংক: ' + f.label }));
    const header = (c) => c.label + ' {' + c.key + '}';

    /* ---------- template ---------- */
    function sheetWithText(aoa, rows) {
      const ws = XLSX.utils.aoa_to_sheet(aoa);
      ws['!cols'] = COLS.map((c) => ({ wch: Math.min(40, Math.max(14, c.label.length * 0.9)) }));
      // NID / phone / dates as Text so Excel does not damage long numbers
      COLS.forEach((c, i) => {
        if (!TEXT_COLS.has(c.key)) return;
        for (let r = 1; r <= rows; r++) {
          const ref = XLSX.utils.encode_cell({ r, c: i });
          if (!ws[ref]) ws[ref] = { t: 's', v: '' };
          ws[ref].z = '@';
        }
      });
      ws['!ref'] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: rows, c: COLS.length - 1 } });
      return ws;
    }
    async function template() {
      await U.need('xlsx');
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, sheetWithText([COLS.map(header)], 300), 'আবেদনকারী');
      const ex = {
        p1_01bn: 'মোঃ করিম উদ্দিন', p1_01en: 'MD. KARIM UDDIN', p1_02: 'মোঃ রহিম উদ্দিন', p1_03: 'মোসাঃ জমিলা খাতুন', p1_04: '1234567890',
        dob: '15/03/2000', p1_06: 'অবিবাহিত', p1_08: 'এইচএসসি, ঢাকা বোর্ড, ২০১৮', p1_09: '01712345678', pa_house: 'বাড়ি ১২', pa_road: 'গ্রাম: চরপাড়া',
        pa_post: 'চরপাড়া-২২০০', pa_thana: 'ময়মনসিংহ সদর', pa_district: 'ময়মনসিংহ', pa_division: 'ময়মনসিংহ', p2_01: 'স্থানীয় বাজারে মৌসুমি সবজি সংরক্ষণ ও বিক্রি …',
        p2_09m: '50000', p2_10m: '12000', p4_k1: '300000', p4_k2: '50000', p4_t01: '150000', p4_t02: '150000', p5_01: 'না', p5_02: 'না', photo: 'karim.jpg'
      };
      XLSX.utils.book_append_sheet(wb, sheetWithText([COLS.map(header), COLS.map((c) => ex[c.key] || '')], 1), 'উদাহরণ');
      const help = [
        ['উদ্যোগ (UDYOG) – একসাথে অনেক আবেদনকারী'],
        [''],
        ['১. “আবেদনকারী” শিটে প্রতিটি সারিতে একজন আবেদনকারীর তথ্য লিখুন (উদাহরণ দেখতে “উদাহরণ” শিট দেখুন)।'],
        ['২. শিরোনামের সারি বদলাবেন না — {…} চিহ্নের ভেতরের কোড দেখে ঘর চেনা হয়। কলামের ক্রম বদলালে সমস্যা নেই, দরকার না হলে কলাম মুছেও দিতে পারেন।'],
        ['৩. জন্ম তারিখ দিন/মাস/বছর (15/03/2000) লিখুন — বয়স (৩০/১১/২০২৬ তারিখে) নিজে থেকে হিসাব হবে।'],
        ['৪. মাসিক বিক্রয়/মুনাফা দিলে ত্রৈমাসিক ও বার্ষিক, খাতভিত্তিক খরচ দিলে সর্বমোট, এবং মোট মূলধন ও নিজস্ব বিনিয়োগ দিলে আবেদনকৃত অর্থ নিজে থেকে বসবে।'],
        ['৫. পাসপোর্ট ছবি: ফাইলের নাম লিখুন, তারপর “ছবির ফাইল নির্বাচন” বাটনে সব ছবি একসাথে বেছে নিন। স্বাক্ষর প্রিন্টের পর নিজ হাতে দিতে হবে।'],
        ['৬. এনআইডি ও মোবাইল নম্বরের কলাম “Text” ফরম্যাটে রাখা আছে — নম্বর যেন 1.23E+16 এর মতো না হয়ে যায়।'],
        ['৭. CSV ফাইলও চলবে (UTF-8 এ সংরক্ষণ করুন)।']
      ];
      const hs = XLSX.utils.aoa_to_sheet(help); hs['!cols'] = [{ wch: 110 }];
      XLSX.utils.book_append_sheet(wb, hs, 'নির্দেশনা');
      const out = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
      U.download(new Blob([out], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), 'UDYOG-bulk-template.xlsx');
      U.toast('Excel টেমপ্লেট ডাউনলোড হয়েছে', 0, 'ok');
    }

    /* ---------- import ---------- */
    let rows = [], images = {}, lastFile = null;
    const ymd = (y, m, d) => (y > 1900 && m >= 1 && m <= 12 && d >= 1 && d <= 31) ? y + '-' + String(m).padStart(2, '0') + '-' + String(d).padStart(2, '0') : '';
    function parseDate(v) {
      if (v instanceof Date) { const t = new Date(Math.round(v.getTime() / 864e5) * 864e5); return ymd(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate()); }
      if (typeof v === 'number') { const p = XLSX.SSF.parse_date_code(v); return p ? ymd(p.y, p.m, p.d) : ''; }
      const s = U.toEn(String(v)).trim();
      let m = /^(\d{1,2})[\/\-. ](\d{1,2})[\/\-. ](\d{4})$/.exec(s); if (m) return ymd(+m[3], +m[2], +m[1]);
      m = /^(\d{4})[\/\-.](\d{1,2})[\/\-.](\d{1,2})/.exec(s); if (m) return ymd(+m[1], +m[2], +m[3]);
      return '';
    }
    function cellStr(v) {
      if (v == null) return '';
      if (v instanceof Date) { const iso = parseDate(v); return iso ? iso.split('-').reverse().join('/') : ''; }
      if (typeof v === 'number') return Number.isInteger(v) ? v.toFixed(0) : String(v);
      return String(v).trim();
    }
    async function readFile(file) {
      await U.need('xlsx');
      let wb;
      if (/\.csv$/i.test(file.name)) wb = XLSX.read(await file.text(), { type: 'string', cellDates: true, raw: false });
      else wb = XLSX.read(new Uint8Array(await file.arrayBuffer()), { type: 'array', cellDates: true });
      const keyRe = /\{([A-Za-z0-9_]+)\}/;
      for (const name of wb.SheetNames) {
        if (name === 'উদাহরণ' || name === 'নির্দেশনা') continue;
        const aoa = XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, raw: true, defval: '' });
        const hi = aoa.findIndex((r) => r.some((c) => keyRe.test(String(c))));
        if (hi < 0) continue;
        const map = aoa[hi].map((c) => { const m = keyRe.exec(String(c)); return m ? m[1] : null; });
        const out = [];
        aoa.slice(hi + 1).forEach((r, i) => {
          if (!r.some((c) => cellStr(c) !== '')) return;
          const raw = {}; map.forEach((k, ci) => { if (k) raw[k] = r[ci]; });
          out.push({ line: hi + i + 2, raw });
        });
        return out;
      }
      throw new Error('ফাইলে {…} কোডসহ শিরোনামের সারি পাওয়া যায়নি — আগে “Excel টেমপ্লেট” ডাউনলোড করে সেটিতে তথ্য দিন');
    }
    async function toRecord(r) {
      const bn = U.settings.bnDigits, d = {}, a = {}, problems = [];
      for (const k in r.raw) {
        const v = r.raw[k]; const s = cellStr(v);
        if (!s) continue;
        if (k === 'dob') {
          const iso = parseDate(v);
          if (iso) { d._dobIso = iso; d.p1_05 = U.dobText(iso, bn); } else { d.p1_05 = U.digits(s, bn); problems.push('জন্ম তারিখ বোঝা যায়নি: ' + s); }
        } else if (k === 'trk') {
          U.graphemes(s.replace(/\s/g, '')).slice(0, 8).forEach((g, i) => { d['trk' + (i + 1)] = U.digits(g, bn); });
        } else if (k === 'rd') {
          U.toEn(s).replace(/\D/g, '').slice(0, 4).split('').forEach((g, i) => { d['rd' + (i + 1)] = U.digits(g, bn); });
        } else if (k === 'photo') {
          const file = images[s.toLowerCase()] || images[s.toLowerCase().replace(/\.[a-z0-9]+$/, '')];
          if (!file) { problems.push('ছবি ফাইল “' + s + '” পাওয়া যায়নি'); continue; }
          try { d[k] = await U.processImage(k, file); } catch (e) { problems.push(file.name + ': ' + e.message); }
        } else {
          const f = U.byId[k]; if (!f || f.kind === 'image') continue;
          if (typeof v === 'number' && Number.isInteger(v) && Math.abs(v) >= 1e15) problems.push(f.label + ': নম্বরটি Excel-এ নষ্ট হয়ে থাকতে পারে (কলামটি Text করুন)');
          let t = s;
          if (f.upper) t = t.toUpperCase();
          if (f.num) t = U.fmtMoney(t, bn);
          else t = f.latin ? U.toEn(t) : U.digits(t, bn);
          d[k] = t;
        }
      }
      U.computeAuto(d, a, undefined, bn);
      if (GEO) {
        [['pa_district', 'pa_division'], ['pm_district', 'pm_division']].forEach(([ds, dv]) => {
          const dist = GEO.findDistrict(d[ds]); if (dist && !d[dv]) { d[dv] = GEO.DIST_DIV[dist]; a[dv] = true; }
        });
      }
      U.FIELDS.forEach((f) => { const msg = d[f.id] && U.validate(f, d[f.id]); if (msg) problems.push(f.label + ': ' + msg); });
      const missing = U.checklist ? U.checklist.missing(d).filter((f) => f.id !== 'photo') : [];
      return { line: r.line, data: d, auto: a, problems, missing };
    }
    async function importFile(file) {
      lastFile = file;
      try {
        busy('ফাইল পড়া হচ্ছে…');
        const raw = await readFile(file);
        rows = [];
        for (const r of raw) rows.push(await toRecord(r));
        busy(null);
        U.toast(U.toBn(rows.length) + 'জন আবেদনকারীর তথ্য পাওয়া গেছে', 4000, 'ok');
      } catch (e) { busy(null); console.error(e); U.toast(e.message || 'ফাইলটি পড়া যায়নি', 6000, 'err'); }
      U.drawer.refresh();
    }
    async function reprocessImages() {
      if (lastFile) { await importFile(lastFile); U.toast('ছবিগুলো আবেদনকারীদের সাথে মিলিয়ে নেওয়া হয়েছে', 0, 'ok'); }
    }

    /* ---------- outputs ---------- */
    let cancel = false;
    const nameOf = (d, i) => d.p1_01bn || d.p1_01en || 'আবেদনকারী ' + U.toBn(i + 1);
    async function toProfiles() {
      let n = 0;
      for (let i = 0; i < rows.length; i++) { await ST.create(nameOf(rows[i].data, i), rows[i].data, rows[i].auto, { progress: U.checklist ? U.checklist.progress(rows[i].data) : null }); n++; }
      if (U.profiles) await U.profiles.reload();
      U.toast(U.toBn(n) + 'টি প্রোফাইল যোগ হয়েছে — উপরের তালিকা থেকে যেকোনো একজন খুলুন', 5000, 'ok');
    }
    async function zipOf(items, zipName) {
      await U.need('xlsx');
      cancel = false;
      const zip = new JSZip(); let done = 0;
      for (let i = 0; i < items.length; i++) {
        if (cancel) { busy(null); U.toast('বাতিল করা হয়েছে'); return; }
        busy(`পিডিএফ তৈরি হচ্ছে… ${U.toBn(i + 1)}/${U.toBn(items.length)}`, (i / items.length) * 100, true);
        const it = items[i];
        const bytes = await U.buildPdfBytes(it.data, it.opts);
        const base = U.fileBase(it.data).replace(/^UDYOG-Form-?/, '') || ('applicant');
        zip.file(String(i + 1).padStart(3, '0') + '-' + base + '.pdf', bytes);
        done++;
        await new Promise((r) => setTimeout(r, 0));
      }
      busy('ZIP তৈরি হচ্ছে…', 100);
      const blob = await zip.generateAsync({ type: 'blob', compression: 'STORE' });
      busy(null);
      const d = new Date(), stamp = d.getFullYear() + String(d.getMonth() + 1).padStart(2, '0') + String(d.getDate()).padStart(2, '0');
      U.download(blob, zipName + '-' + stamp + '.zip');
      U.toast(U.toBn(done) + 'টি পিডিএফ ZIP ফাইলে ডাউনলোড হয়েছে', 5000, 'ok');
    }
    const zipRows = () => zipOf(rows.map((r) => ({ data: r.data, opts: { extras: false } })), 'UDYOG-Forms');
    async function zipProfiles() {
      await U.saveNow();
      const items = [];
      for (const m of await ST.list()) { const p = await ST.get(m.id); if (p && Object.keys(p.data).length) items.push({ data: p.data, opts: { profileId: m.id } }); }
      if (!items.length) { U.toast('কোনো পূরণকৃত প্রোফাইল নেই'); return; }
      zipOf(items, 'UDYOG-Profiles');
    }
    async function exportExcel() {
      await U.need('xlsx');
      await U.saveNow();
      const aoa = [COLS.map(header)];
      for (const m of await ST.list()) {
        const p = await ST.get(m.id); if (!p) continue; const d = p.data;
        aoa.push(COLS.map((c) => {
          if (c.key === 'dob') return d._dobIso ? d._dobIso.split('-').reverse().join('/') : (d.p1_05 || '');
          if (c.key === 'trk') return [1, 2, 3, 4, 5, 6, 7, 8].map((i) => d['trk' + i] || '').join('');
          if (c.key === 'rd') { const s = [1, 2, 3, 4].map((i) => d['rd' + i] || '').join(''); return s ? s.slice(0, 2) + '/' + s.slice(2) : ''; }
          if (c.key === 'photo') return '';
          return d[c.key] || '';
        }));
      }
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, sheetWithText(aoa, aoa.length - 1), 'আবেদনকারী');
      U.download(new Blob([XLSX.write(wb, { type: 'array', bookType: 'xlsx' })], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), 'UDYOG-applicants.xlsx');
      U.toast(U.toBn(aoa.length - 1) + 'জন আবেদনকারীর তথ্য Excel-এ রপ্তানি হয়েছে');
    }
    async function openRow(i) {
      const r = rows[i];
      const id = await ST.create(nameOf(r.data, i), r.data, r.auto);
      if (U.profiles) await U.profiles.reload();
      await U.switchProfile(id);
      U.toast('প্রোফাইল হিসেবে খোলা হয়েছে — এখন ফরমে দেখে নিন');
    }

    /* ---------- drawer ---------- */
    let busyState = null;
    function busy(text, pct, canCancel) { busyState = text ? { text, pct, canCancel } : null; const b = document.getElementById('bulkBusy'); if (b) paintBusy(b); }
    function paintBusy(b) {
      if (!busyState) { b.hidden = true; return; }
      b.hidden = false;
      b.querySelector('span').textContent = busyState.text;
      b.querySelector('i').style.width = (busyState.pct || 0) + '%';
      b.querySelector('button').hidden = !busyState.canCancel;
    }
    function render(body) {
      body.innerHTML = `
        <ol class="bulk-steps">
          <li><b>টেমপ্লেট নিন:</b> <button type="button" class="btn" id="bTpl">${U.icon('download')} Excel টেমপ্লেট</button></li>
          <li><b>ছবি (ঐচ্ছিক):</b> <label class="btn">${U.icon('image')} ছবির ফাইল নির্বাচন<input type="file" id="bImgs" multiple accept="image/*" hidden></label> <small id="bImgCount"></small></li>
          <li><b>পূরণ করা ফাইল দিন:</b> <label class="btn primary">${U.icon('folder-open')} Excel / CSV খুলুন<input type="file" id="bFile" accept=".xlsx,.xls,.csv" hidden></label></li>
        </ol>
        <div class="bulk-busy" id="bulkBusy" hidden><span></span><div class="bar"><i></i></div><button type="button" class="btn" id="bCancel">বাতিল</button></div>
        <div id="bRows"></div>
        <div class="dr-foot">
          <p>সংরক্ষিত সব প্রোফাইল নিয়ে কাজ:</p>
          <button type="button" class="btn" id="bZipProf">${U.icon('download')} সব প্রোফাইলের পিডিএফ (ZIP)</button>
          <button type="button" class="btn" id="bExport">${U.icon('file-spreadsheet')} সব প্রোফাইল Excel-এ</button>
        </div>`;
      body.querySelector('#bTpl').onclick = template;
      body.querySelector('#bImgs').onchange = (e) => {
        Array.from(e.target.files).forEach((f) => { const n = f.name.toLowerCase(); images[n] = f; images[n.replace(/\.[a-z0-9]+$/, '')] = f; });
        e.target.value = ''; paintImgCount(); if (rows.length) reprocessImages();
      };
      body.querySelector('#bFile').onchange = (e) => { if (e.target.files[0]) importFile(e.target.files[0]); e.target.value = ''; };
      body.querySelector('#bCancel').onclick = () => { cancel = true; };
      body.querySelector('#bZipProf').onclick = zipProfiles;
      body.querySelector('#bExport').onclick = exportExcel;
      paintImgCount(); paintBusy(body.querySelector('#bulkBusy'));
      const host = body.querySelector('#bRows');
      if (!rows.length) { host.innerHTML = '<p class="dr-note">এখনও কোনো ফাইল খোলা হয়নি।</p>'; return; }
      const okN = rows.filter((r) => !r.problems.length).length;
      host.innerHTML = `<div class="bulk-sum"><b>${U.toBn(rows.length)}</b> জন আবেদনকারী · <span class="ok">${U.toBn(okN)} জন ঠিক আছে</span>${rows.length - okN ? ` · <span class="bad">${U.toBn(rows.length - okN)} জনের তথ্যে ভুল</span>` : ''}</div>
        <div class="bulk-acts"><button type="button" class="btn primary" id="bZip">${U.icon('download')} সব পিডিএফ (ZIP)</button><button type="button" class="btn" id="bProf">${U.icon('users')} সব প্রোফাইলে যোগ করুন</button></div>
        <table class="bulk-tbl"><thead><tr><th>সারি</th><th>নাম</th><th>এনআইডি</th><th>অবস্থা</th><th></th></tr></thead><tbody></tbody></table>`;
      const tb = host.querySelector('tbody');
      rows.forEach((r, i) => {
        const tr = document.createElement('tr');
        const st = r.problems.length ? `<span class="bad">${U.icon('triangle-alert')} ${U.toBn(r.problems.length)}টি ভুল</span>` : (r.missing.length ? `<span class="warn">${U.toBn(r.missing.length)}টি ঘর খালি</span>` : '<span class="ok">' + U.icon('circle-check') + ' সম্পূর্ণ</span>');
        tr.innerHTML = `<td>${U.toBn(r.line)}</td><td class="nm"></td><td class="nid"></td><td>${st}</td><td><button type="button" class="btn sm">খুলুন</button></td>`;
        tr.querySelector('.nm').textContent = nameOf(r.data, i);
        tr.querySelector('.nid').textContent = r.data.p1_04 || '';
        const tip = r.problems.concat(r.missing.length ? ['খালি: ' + r.missing.map((f) => f.label).join(', ')] : []).join('\n');
        tr.title = tip;
        tr.querySelector('button').onclick = () => openRow(i);
        tb.appendChild(tr);
      });
      host.querySelector('#bZip').onclick = zipRows;
      host.querySelector('#bProf').onclick = toProfiles;
    }
    function paintImgCount() {
      const el = document.getElementById('bImgCount'); if (!el) return;
      const n = new Set(Object.values(images)).size;
      el.textContent = n ? U.toBn(n) + 'টি ছবি নির্বাচিত' : '';
    }
    $('openBulk').onclick = () => { U.need('xlsx').catch((e) => U.toast(e.message, 5000, 'err')); U.drawer.toggle('bulk', 'একাধিক আবেদনকারী (Excel/CSV)', render, 'file-spreadsheet'); };
    U.bulk = { template, importFile, rows: () => rows };
  });
})();
