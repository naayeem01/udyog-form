/* UDYOG – many applicants (profiles): switch, new, rename, copy, delete, backup / restore */
(function () {
  'use strict';
  document.addEventListener('udyog:ready', () => {
    const U = window.UDYOG, ST = window.UDYOG_STORE;
    const $ = (id) => document.getElementById(id);
    const sel = $('profileSel');
    let list = [];

    const blobToB64 = (blob) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1]); r.onerror = rej; r.readAsDataURL(blob); });
    const b64ToBlob = (b64, type) => { const bin = atob(b64); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return new Blob([u], { type }); };
    const when = (t) => { if (!t) return ''; const d = new Date(t); return U.toBn(String(d.getDate()).padStart(2, '0') + '/' + String(d.getMonth() + 1).padStart(2, '0') + ' ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0')); };

    async function reload() {
      list = await ST.list();
      const cur = U.currentId();
      sel.textContent = '';
      list.forEach((m, i) => {
        const o = document.createElement('option'); o.value = m.id;
        o.textContent = (m.name || 'আবেদনকারী ' + U.toBn(i + 1)) + (m.progress != null ? ' — ' + U.toBn(m.progress) + '%' : '');
        if (m.id === cur) o.selected = true;
        sel.appendChild(o);
      });
      $('profCount').textContent = U.toBn(list.length);
      if (U.drawer.isOpen('profiles')) U.drawer.refresh();
    }
    const reloadSoon = U.debounce(reload, 600);
    U.on('saved', reloadSoon);
    U.on('profile', reload);

    sel.onchange = () => U.switchProfile(sel.value);

    async function newProfile() {
      await U.saveNow();
      const id = await ST.create('', {}, {});
      await U.switchProfile(id);
      U.toast('নতুন আবেদনকারীর জন্য খালি ফরম খোলা হয়েছে', 0, 'ok');
      setTimeout(() => U.focusField('p1_01bn'), 300);
    }
    async function rename(id) {
      id = id || U.currentId();
      const m = list.find((x) => x.id === id);
      const name = prompt('প্রোফাইলের নাম লিখুন (খালি রাখলে আবেদনকারীর নাম থেকে নেবে):', m ? m.name : '');
      if (name === null) return;
      await ST.rename(id, name.trim());
      if (!name.trim()) await U.saveNow();
      reload();
    }
    async function duplicate(id) {
      id = id || U.currentId();
      await U.saveNow();
      const nid = await ST.duplicate(id);
      if (nid) { await U.switchProfile(nid); U.toast('প্রোফাইলের কপি তৈরি হয়েছে — এখন কপিটি খোলা আছে'); }
    }
    async function remove(id) {
      id = id || U.currentId();
      const m = list.find((x) => x.id === id);
      if (!confirm('“' + (m ? m.name : '') + '” প্রোফাইল ও এর সংযুক্তি স্থায়ীভাবে মুছে ফেলবেন? এটি ফেরত আনা যাবে না।')) return;
      if (list.length <= 1) { await ST.create('', {}, {}); }
      await ST.remove(id);
      list = await ST.list();
      if (id === U.currentId() || !list.some((x) => x.id === U.currentId())) {
        // switch without saving the deleted one again
        const next = list[0].id; const p = await ST.get(next);
        ST.setCurrent(next);
        U.__setCurrent(next);
        U.setAll(p.data, p.auto);
        U.emit('profile', next);
      }
      reload(); U.toast('প্রোফাইল মুছে ফেলা হয়েছে');
    }

    /* ---- one-profile file (data + attachments) ---- */
    async function packProfile(id) {
      const p = id === U.currentId() ? { id, name: (list.find((x) => x.id === id) || {}).name, data: U.getData(), auto: U.getAuto() } : await ST.get(id);
      const files = [];
      for (const f of await ST.listFiles(id)) files.push({ slot: f.slot, name: f.name, type: f.type, order: f.order, w: f.w, h: f.h, b64: await blobToB64(f.blob) });
      return { name: p.name, data: p.data, auto: p.auto, files };
    }
    async function unpackProfile(o) {
      const id = await ST.create(o.name || '', o.data || {}, o.auto || {});
      for (const f of o.files || []) await ST.addFile({ profileId: id, slot: f.slot, name: f.name, type: f.type, order: f.order, w: f.w, h: f.h, blob: b64ToBlob(f.b64, f.type) });
      return id;
    }
    async function saveJson() {
      U.flushActive(); await U.saveNow();
      const pack = await packProfile(U.currentId());
      const blob = new Blob([JSON.stringify(Object.assign({ app: 'udyog-form', version: 2, saved: new Date().toISOString() }, pack))], { type: 'application/json' });
      U.download(blob, U.fileBase() + '-data.json');
      U.toast('তথ্য ফাইল ডাউনলোড হয়েছে — পরে “তথ্য খুলুন” দিয়ে আবার আনতে পারবেন');
    }
    async function backupAll() {
      await U.saveNow();
      const all = [];
      for (const m of await ST.list()) { const p = await packProfile(m.id); p.name = m.name; all.push(p); }
      const d = new Date(), stamp = d.getFullYear() + String(d.getMonth() + 1).padStart(2, '0') + String(d.getDate()).padStart(2, '0');
      U.download(new Blob([JSON.stringify({ app: 'udyog-form', version: 2, kind: 'backup', saved: d.toISOString(), profiles: all })], { type: 'application/json' }), 'UDYOG-backup-' + stamp + '.json');
      U.toast(U.toBn(all.length) + 'টি প্রোফাইলের ব্যাকআপ ডাউনলোড হয়েছে');
    }
    async function openFile(file) {
      try {
        const o = JSON.parse(await file.text());
        if (!o || o.app !== 'udyog-form') throw new Error('bad');
        await U.saveNow();
        let first = null, n = 0;
        const packs = o.kind === 'backup' ? o.profiles : [o];
        for (const p of packs) { const id = await unpackProfile(p); first = first || id; n++; }
        await reload();
        if (first) await U.switchProfile(first);
        U.toast(n > 1 ? U.toBn(n) + 'টি প্রোফাইল যোগ হয়েছে' : 'তথ্য নতুন প্রোফাইল হিসেবে খোলা হয়েছে', 4000, 'ok');
      } catch (e) { console.error(e); U.toast('এই ফাইলটি সঠিক উদ্যোগ ফরম তথ্য/ব্যাকআপ ফাইল নয়'); }
    }

    /* ---- manage drawer ---- */
    function render(body) {
      const tools = document.createElement('div'); tools.className = 'dr-tools';
      tools.innerHTML = '<input type="search" id="profSearch" placeholder="নাম খুঁজুন…" aria-label="প্রোফাইল খুঁজুন">' +
        '<button type="button" class="btn" id="dNew">' + U.icon('plus') + ' নতুন</button>';
      body.appendChild(tools);
      const ul = document.createElement('div'); ul.className = 'prof-list'; body.appendChild(ul);
      const draw = (q) => {
        ul.textContent = '';
        list.filter((m) => !q || (m.name || '').toLowerCase().includes(q.toLowerCase())).forEach((m) => {
          const row = document.createElement('div'); row.className = 'prof-row' + (m.id === U.currentId() ? ' cur' : '');
          row.innerHTML = `<button type="button" class="pr-open"><b></b><small>${m.progress != null ? U.toBn(m.progress) + '% পূরণ · ' : ''}${when(m.updated)}</small></button>
            <button type="button" class="pr-i" data-a="ren" title="নাম পরিবর্তন">${U.icon('pencil')}</button>
            <button type="button" class="pr-i" data-a="dup" title="কপি তৈরি">${U.icon('copy')}</button>
            <button type="button" class="pr-i danger" data-a="del" title="মুছুন">${U.icon('trash-2')}</button>`;
          row.querySelector('b').textContent = m.name || '(নাম নেই)';
          row.querySelector('.pr-open').onclick = () => U.switchProfile(m.id);
          row.querySelectorAll('.pr-i').forEach((b) => (b.onclick = () => ({ ren: rename, dup: duplicate, del: remove })[b.dataset.a](m.id)));
          ul.appendChild(row);
        });
      };
      draw('');
      body.querySelector('#profSearch').oninput = (e) => draw(e.target.value);
      body.querySelector('#dNew').onclick = newProfile;
      const bk = document.createElement('div'); bk.className = 'dr-foot';
      bk.innerHTML = '<p>সব আবেদনকারীর তথ্য ও সংযুক্তি একটি ফাইলে রেখে দিন — কম্পিউটার বদলালে বা ব্রাউজার মুছে গেলে কাজে লাগবে।</p>' +
        '<button type="button" class="btn" id="dBackup">' + U.icon('download') + ' সব প্রোফাইলের ব্যাকআপ</button> <button type="button" class="btn" id="dRestore">' + U.icon('upload') + ' ব্যাকআপ / তথ্য ফাইল খুলুন</button>';
      body.appendChild(bk);
      bk.querySelector('#dBackup').onclick = backupAll;
      bk.querySelector('#dRestore').onclick = () => $('jsonFile').click();
      if (ST.usingFallback()) {
        const w = document.createElement('p'); w.className = 'dr-warn';
        w.textContent = 'এই ব্রাউজারে IndexedDB চালু নেই — সংযুক্তি ফাইল পেজ বন্ধ করলে মুছে যাবে। নিয়মিত ব্যাকআপ নিন।';
        body.appendChild(w);
      }
    }

    $('profNew').onclick = newProfile;
    $('profManage').onclick = () => U.drawer.toggle('profiles', 'আবেদনকারী (প্রোফাইল)', render, 'users');
    $('saveJson').onclick = saveJson;
    $('loadJson').onclick = () => $('jsonFile').click();
    $('jsonFile').onchange = (e) => { if (e.target.files[0]) openFile(e.target.files[0]); e.target.value = ''; };
    U.profiles = { reload, rename, duplicate, remove, newProfile };
    reload();
  });
})();
