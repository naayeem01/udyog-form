/* UDYOG – attachments (NID, certificates …) added as extra pages after the 7 form pages */
(function () {
  'use strict';
  const SLOTS = [
    ['nid', 'জাতীয় পরিচয়পত্র / জন্মনিবন্ধন সনদ', 'সামনে ও পেছনের ছবি'],
    ['edu', 'সর্বশেষ শিক্ষাগত যোগ্যতার সনদ', 'যদি থাকে'],
    ['training', 'দক্ষতা উন্নয়ন / উদ্যোক্তা উন্নয়ন প্রশিক্ষণ সনদ', 'যদি থাকে'],
    ['citizen', 'নাগরিক সনদ (ওয়ার্ড কমিশনার/কাউন্সিলর)', ''],
    ['other', 'অন্যান্য কাগজপত্র', 'যেমন ট্রেড লাইসেন্স']
  ];
  const SLOT_NAME = Object.fromEntries(SLOTS.map((s) => [s[0], s[1]]));
  const PW = 595.32, PH = 841.92, M = 36, CAP = 20, GAP = 14;

  document.addEventListener('udyog:ready', () => {
    const U = window.UDYOG, ST = window.UDYOG_STORE;
    const $ = (id) => document.getElementById(id);
    if (U.settings.attachInPdf === undefined) U.settings.attachInPdf = true;
    let files = [], urls = {};

    async function load() {
      Object.values(urls).forEach((u) => URL.revokeObjectURL(u)); urls = {};
      files = await ST.listFiles(U.currentId());
      files.forEach((f) => { urls[f.id] = URL.createObjectURL(f.blob); });
      paint();
    }
    function paint() {
      const n = files.length;
      $('attachCount').textContent = n ? U.toBn(n) : '';
      buildPrint();
      if (U.drawer.isOpen('attach')) U.drawer.refresh();
      U.emit('attachments');
    }
    U.on('profile', load);

    /* ---------- adding files ---------- */
    async function addFiles(slot, list) {
      let added = 0;
      for (const file of list) {
        try {
          let rec;
          if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) {
            await U.need('pdf');
            const bytes = new Uint8Array(await file.arrayBuffer());
            let pages = null;
            try { pages = (await PDFLib.PDFDocument.load(bytes)).getPageCount(); }
            catch (e) { U.toast('“' + file.name + '” পিডিএফটি খোলা যায়নি (পাসওয়ার্ড দেওয়া বা নষ্ট) — এটি যোগ করা হলো না', 5000); continue; }
            rec = { type: 'application/pdf', blob: new Blob([bytes], { type: 'application/pdf' }), pages };
          } else if (/^image\//.test(file.type)) {
            const img = await U.fileToImage(file);
            const r = Math.min(1, 2000 / Math.max(img.width, img.height));
            const c = document.createElement('canvas'); c.width = Math.round(img.width * r); c.height = Math.round(img.height * r);
            const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height); ctx.drawImage(img, 0, 0, c.width, c.height);
            const blob = await new Promise((res) => c.toBlob(res, 'image/jpeg', 0.85));
            rec = { type: 'image/jpeg', blob, w: c.width, h: c.height };
          } else { U.toast('শুধু ছবি (JPG/PNG) বা পিডিএফ ফাইল দিন'); continue; }
          const order = files.filter((f) => f.slot === slot).length;
          await ST.addFile(Object.assign(rec, { profileId: U.currentId(), slot, name: file.name, order }));
          added++;
        } catch (e) { console.error(e); U.toast('“' + file.name + '” যোগ করা যায়নি'); }
      }
      await load();
      if (added) U.toast(U.toBn(added) + 'টি ফাইল যুক্ত হয়েছে', 0, 'ok');
    }
    async function move(f, dir) {
      const same = files.filter((x) => x.slot === f.slot);
      const i = same.indexOf(f), j = i + dir; if (j < 0 || j >= same.length) return;
      [same[i], same[j]] = [same[j], same[i]];
      for (let k = 0; k < same.length; k++) { same[k].order = k; await ST.updateFile(same[k]); }
      await load();
    }
    async function rotate(f) {
      if (!/^image/.test(f.type)) return;
      const img = await U.fileToImage(f.blob);
      const c = document.createElement('canvas'); c.width = img.height; c.height = img.width;
      const ctx = c.getContext('2d'); ctx.translate(c.width, 0); ctx.rotate(Math.PI / 2); ctx.drawImage(img, 0, 0);
      f.blob = await new Promise((res) => c.toBlob(res, 'image/jpeg', 0.9)); f.w = c.width; f.h = c.height;
      await ST.updateFile(f); await load();
    }
    async function del(f) {
      if (!confirm('“' + f.name + '” সংযুক্তি থেকে সরাবেন?')) return;
      await ST.removeFile(f.id); await load();
    }

    /* ---------- drawer ---------- */
    function render(body) {
      const top = document.createElement('label'); top.className = 'dr-check';
      top.innerHTML = '<input type="checkbox" id="attInPdf"> ডাউনলোড করা পিডিএফ-এর শেষে সংযুক্তি যোগ করুন';
      body.appendChild(top);
      top.querySelector('input').checked = !!U.settings.attachInPdf;
      top.querySelector('input').onchange = (e) => { U.settings.attachInPdf = e.target.checked; U.saveSettings(); };
      const note = document.createElement('p'); note.className = 'dr-note';
      note.textContent = 'ছবি (JPG/PNG) বা পিডিএফ দিন। আড়াআড়ি ছবি (যেমন এনআইডির দুই পাশ) একটি পাতায় দুটি করে বসবে।';
      body.appendChild(note);
      SLOTS.forEach(([slot, name, hint]) => {
        const sec = document.createElement('section'); sec.className = 'att-slot';
        const mine = files.filter((f) => f.slot === slot);
        sec.innerHTML = `<div class="att-h"><b></b><small></small></div><div class="att-list"></div>
          <label class="btn att-add">${U.icon('plus')} ফাইল যোগ করুন<input type="file" multiple accept="image/*,application/pdf" hidden></label>`;
        sec.querySelector('b').textContent = name + (mine.length ? ' (' + U.toBn(mine.length) + ')' : '');
        sec.querySelector('small').textContent = hint;
        const ls = sec.querySelector('.att-list');
        mine.forEach((f, i) => {
          const row = document.createElement('div'); row.className = 'att-item';
          const thumb = /^image/.test(f.type) ? `<img src="${urls[f.id]}" alt="">` : '<span class="att-pdf">PDF</span>';
          row.innerHTML = `${thumb}<span class="att-name"></span>
            <button type="button" title="উপরে" ${i === 0 ? 'disabled' : ''}>${U.icon('arrow-up')}</button>
            <button type="button" title="নিচে" ${i === mine.length - 1 ? 'disabled' : ''}>${U.icon('arrow-down')}</button>
            ${/^image/.test(f.type) ? '<button type="button" title="ঘোরান">' + U.icon('rotate-cw') + '</button>' : ''}
            <button type="button" class="danger" title="সরান">${U.icon('x')}</button>`;
          row.querySelector('.att-name').textContent = f.name + (f.pages ? ' (' + U.toBn(f.pages) + ' পাতা)' : '');
          const bs = row.querySelectorAll('button');
          bs[0].onclick = () => move(f, -1); bs[1].onclick = () => move(f, 1);
          if (bs.length === 4) { bs[2].onclick = () => rotate(f); bs[3].onclick = () => del(f); } else bs[2].onclick = () => del(f);
          ls.appendChild(row);
        });
        const inp = sec.querySelector('input[type=file]');
        inp.onchange = () => { if (inp.files.length) addFiles(slot, Array.from(inp.files)); inp.value = ''; };
        sec.addEventListener('dragover', (e) => { e.preventDefault(); sec.classList.add('drag'); });
        sec.addEventListener('dragleave', () => sec.classList.remove('drag'));
        sec.addEventListener('drop', (e) => { e.preventDefault(); sec.classList.remove('drag'); if (e.dataTransfer.files.length) addFiles(slot, Array.from(e.dataTransfer.files)); });
        body.appendChild(sec);
      });
    }
    const openDrawer = () => U.drawer.open('attach', 'সংযুক্তি', render, 'paperclip');
    $('openAttach').onclick = () => (U.drawer.isOpen('attach') ? U.drawer.close() : openDrawer());

    /* ---------- page layout shared by PDF and print ---------- */
    function plan(list) {
      const pages = []; let half = null;
      const ordered = [];
      SLOTS.forEach(([slot]) => list.filter((f) => f.slot === slot).forEach((f) => ordered.push(f)));
      ordered.forEach((f) => {
        if (f.type === 'application/pdf') { half = null; pages.push({ pdf: f }); return; }
        const landscape = f.w >= f.h;
        const full = { x: M, y: M, w: PW - 2 * M, h: PH - 2 * M };
        if (landscape) {
          const hh = (full.h - GAP) / 2;
          if (half) { half.items.push({ f, box: { x: M, y: M + hh + GAP, w: full.w, h: hh } }); half = null; }
          else { half = { items: [{ f, box: { x: M, y: M, w: full.w, h: hh } }] }; pages.push(half); }
        } else { half = null; pages.push({ items: [{ f, box: full }] }); }
      });
      return pages;
    }
    function fit(f, box) {
      const ih = box.h - CAP, r = Math.min(box.w / f.w, ih / f.h);
      const w = f.w * r, h = f.h * r;
      return { x: box.x + (box.w - w) / 2, y: box.y + CAP, w, h };
    }
    const caption = (f) => 'সংযুক্তি: ' + SLOT_NAME[f.slot] + ' — ' + f.name;
    async function captionPng(text, w) {
      const S = 3, c = document.createElement('canvas'); c.width = Math.round(w * S); c.height = Math.round((CAP - 4) * S);
      const ctx = c.getContext('2d'); ctx.fillStyle = '#333'; ctx.font = `${10 * S}px "UdyogBangla", "Nirmala UI", sans-serif`; ctx.textBaseline = 'middle';
      let t = text; while (ctx.measureText(t).width > c.width && t.length > 4) t = t.slice(0, -2);
      ctx.fillText(t === text ? t : t + '…', 0, c.height / 2);
      return U.canvasBytes(c);
    }

    /* PDF hook */
    U.pdfExtras.push(async (doc, ctx) => {
      if (!U.settings.attachInPdf) return;
      const list = ctx.profileId === U.currentId() ? files : await ST.listFiles(ctx.profileId);
      if (!list.length) return;
      for (const pg of plan(list)) {
        if (pg.pdf) {
          try {
            const src = await PDFLib.PDFDocument.load(new Uint8Array(await pg.pdf.blob.arrayBuffer()));
            const copied = await doc.copyPages(src, src.getPageIndices());
            copied.forEach((p) => doc.addPage(p));
          } catch (e) { ctx.warnings.push('“' + pg.pdf.name + '” পিডিএফ যোগ করা যায়নি।'); }
          continue;
        }
        const page = doc.addPage([PW, PH]);
        for (const it of pg.items) {
          const r = fit(it.f, it.box);
          const jpg = await doc.embedJpg(new Uint8Array(await it.f.blob.arrayBuffer()));
          page.drawImage(jpg, { x: r.x, y: PH - r.y - r.h, width: r.w, height: r.h });
          const cap = await doc.embedPng(await captionPng(caption(it.f), it.box.w));
          page.drawImage(cap, { x: it.box.x, y: PH - it.box.y - (CAP - 4), width: it.box.w, height: CAP - 4 });
        }
      }
    });

    /* print pages (image attachments only) */
    function buildPrint() {
      const host = $('printExtras'); host.textContent = '';
      if (!U.settings.attachInPdf) return;
      const pt = (n) => `calc(var(--s) * ${n}px)`;
      plan(files).forEach((pg) => {
        if (pg.pdf) return;
        const page = document.createElement('section'); page.className = 'page attach-page';
        pg.items.forEach((it) => {
          const r = fit(it.f, it.box);
          const cap = document.createElement('div'); cap.className = 'att-cap'; cap.textContent = caption(it.f);
          Object.assign(cap.style, { left: pt(it.box.x), top: pt(it.box.y), width: pt(it.box.w) });
          const im = document.createElement('img'); im.src = urls[it.f.id]; im.alt = '';
          Object.assign(im.style, { position: 'absolute', left: pt(r.x), top: pt(r.y), width: pt(r.w), height: pt(r.h) });
          page.append(cap, im);
        });
        host.appendChild(page);
      });
    }
    U.on('beforeprint', () => {
      buildPrint();
      if (U.settings.attachInPdf && files.some((f) => f.type === 'application/pdf')) U.toast('পিডিএফ সংযুক্তি সরাসরি প্রিন্টে আসে না — সব একসাথে প্রিন্ট করতে “পিডিএফ ডাউনলোড” করে সেটি প্রিন্ট করুন', 7000);
    });

    U.attachments = {
      count: () => files.length,
      issues() {
        const out = [];
        if (!files.some((f) => f.slot === 'nid')) out.push({ level: 'warn', id: 'attach', text: 'সংযুক্তি: জাতীয় পরিচয়পত্রের কপি যুক্ত করা হয়নি — আবেদনের সাথে জমা দিতে হবে (নীতিমালা ১০.৪)', action: openDrawer });
        if (!files.some((f) => f.slot === 'citizen')) out.push({ level: 'warn', id: 'attach', text: 'সংযুক্তি: ওয়ার্ড কমিশনার/কাউন্সিলরের নাগরিক সনদ যুক্ত করা হয়নি — স্থায়ী বাসিন্দার প্রমাণ (নীতিমালা ১০.২)', action: openDrawer });
        return out;
      }
    };
    load();
  });
})();
