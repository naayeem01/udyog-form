/* UDYOG – passport photo editor: move, zoom, rotate, brightness, contrast (exact photo-box ratio) */
(function () {
  'use strict';
  document.addEventListener('udyog:ready', () => {
    const U = window.UDYOG;
    const box = U.byId.photo.rect;
    const RATIO = (box[2] - box[0] - 2) / (box[3] - box[1] - 2);
    const OW = 600, OH = Math.round(OW / RATIO);           // output size
    const PW = 280, PH = Math.round(PW / RATIO);           // preview size (CSS px)

    const m = document.createElement('div');
    m.className = 'modal'; m.id = 'photoModal'; m.hidden = true;
    m.setAttribute('role', 'dialog'); m.setAttribute('aria-modal', 'true'); m.setAttribute('aria-label', 'ছবি ঠিক করুন');
    m.innerHTML = `
      <div class="modal-card pe">
        <div class="pop-title">${U.icon('camera')} পাসপোর্ট ছবি ঠিক করুন</div>
        <div class="pe-body">
          <div class="pe-frame"><canvas id="peCanvas" width="${PW * 2}" height="${PH * 2}" style="width:${PW}px;height:${PH}px"></canvas>
            <div class="pe-hint">টেনে সরান · মাউস হুইলে জুম</div></div>
          <div class="pe-ctrl">
            <label>জুম <input type="range" id="peZoom" min="1" max="4" step="0.01" value="1"></label>
            <label class="pe-f">উজ্জ্বলতা <input type="range" id="peBright" min="50" max="160" step="1" value="100"></label>
            <label class="pe-f">কনট্রাস্ট <input type="range" id="peContrast" min="50" max="160" step="1" value="100"></label>
            <div class="pe-btns">
              <button type="button" class="btn" id="peRotate">${U.icon('rotate-cw')} ঘোরান</button>
              <button type="button" class="btn" id="peReset">${U.icon('rotate-ccw')} শুরুর মতো</button>
              <label class="btn">${U.icon('folder-open')} অন্য ছবি<input type="file" id="peFile" accept="image/*" hidden></label>
            </div>
          </div>
        </div>
        <div class="pop-actions">
          <button type="button" id="peCancel" class="secondary">বাতিল</button>
          <button type="button" id="peOk" class="primary">${U.icon('check')} ছবি বসান</button>
        </div>
      </div>`;
    document.body.appendChild(m);
    const $ = (id) => document.getElementById(id);
    const cv = $('peCanvas'), ctx = cv.getContext('2d');
    const hasFilter = 'filter' in ctx;
    if (!hasFilter) m.querySelectorAll('.pe-f').forEach((x) => (x.hidden = true));

    let img = null, src = '', S = null;
    const fresh = () => ({ z: 1, x: 0, y: 0, r: 0, b: 100, c: 100 });

    function draw(c, W, H) {
      const g = c.getContext('2d');
      g.save(); g.fillStyle = '#fff'; g.fillRect(0, 0, W, H);
      if (hasFilter) g.filter = `brightness(${S.b}%) contrast(${S.c}%)`;
      const k = W / OW;
      g.translate(W / 2 + S.x * k, H / 2 + S.y * k);
      g.rotate(S.r * Math.PI / 2);
      const iw = img.naturalWidth, ih = img.naturalHeight;
      const rw = S.r % 2 ? ih : iw, rh = S.r % 2 ? iw : ih;
      const s = Math.max(W / rw, H / rh) * S.z;
      g.drawImage(img, -iw * s / 2, -ih * s / 2, iw * s, ih * s);
      g.restore();
    }
    const paint = () => { if (img) draw(cv, cv.width, cv.height); };
    const sync = () => { $('peZoom').value = S.z; $('peBright').value = S.b; $('peContrast').value = S.c; paint(); };

    function show(image, source, state) {
      img = image; src = source;
      try { S = Object.assign(fresh(), state ? JSON.parse(state) : {}); } catch (_) { S = fresh(); }
      m.hidden = false; sync(); $('peOk').focus();
    }
    async function openFile(file) {
      try {
        const im = await U.fileToImage(file);
        const r = Math.min(1, 1600 / Math.max(im.width, im.height));
        const c = document.createElement('canvas'); c.width = Math.round(im.width * r); c.height = Math.round(im.height * r);
        const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(im, 0, 0, c.width, c.height);
        const url = c.toDataURL('image/jpeg', 0.9);
        const im2 = new Image(); im2.onload = () => show(im2, url, null); im2.src = url;
      } catch (e) { U.toast(e.message || 'ছবিটি খোলা যায়নি'); }
    }
    function openSrc(source, state) {
      const im = new Image(); im.onload = () => show(im, source, state); im.onerror = () => U.toast('ছবিটি খোলা যায়নি'); im.src = source;
    }
    function close() { m.hidden = true; img = null; }
    function save() {
      const c = document.createElement('canvas'); c.width = OW; c.height = OH; draw(c, OW, OH);
      const d = U.getData();
      d._photoSrc = src; d._photoCrop = JSON.stringify(S);
      U.setVal('photo', c.toDataURL('image/jpeg', 0.92));
      close(); U.toast('ছবি বসানো হয়েছে (আবার ঠিক করতে ছবির উপরের পেন্সিল বাটনে চাপুন)', 4000, 'ok');
    }

    // drag to move
    let drag = null;
    cv.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY, sx: S.x, sy: S.y }; cv.setPointerCapture(e.pointerId); });
    cv.addEventListener('pointermove', (e) => {
      if (!drag) return;
      const k = OW / cv.getBoundingClientRect().width;
      S.x = drag.sx + (e.clientX - drag.x) * k; S.y = drag.sy + (e.clientY - drag.y) * k; paint();
    });
    const end = () => { drag = null; };
    cv.addEventListener('pointerup', end); cv.addEventListener('pointercancel', end);
    cv.addEventListener('wheel', (e) => { e.preventDefault(); S.z = Math.min(4, Math.max(1, S.z * (e.deltaY < 0 ? 1.06 : 1 / 1.06))); sync(); }, { passive: false });
    $('peZoom').oninput = (e) => { S.z = +e.target.value; paint(); };
    $('peBright').oninput = (e) => { S.b = +e.target.value; paint(); };
    $('peContrast').oninput = (e) => { S.c = +e.target.value; paint(); };
    $('peRotate').onclick = () => { S.r = (S.r + 1) % 4; S.x = 0; S.y = 0; paint(); };
    $('peReset').onclick = () => { S = fresh(); sync(); };
    $('peFile').onchange = (e) => { if (e.target.files[0]) openFile(e.target.files[0]); e.target.value = ''; };
    $('peCancel').onclick = close;
    $('peOk').onclick = save;
    m.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); if (e.key === 'Enter' && e.target.tagName !== 'INPUT') save(); });
    m.addEventListener('click', (e) => { if (e.target === m) close(); });

    U.photoEditor = { openFile, openSrc };
  });
})();
