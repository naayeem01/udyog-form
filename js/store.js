/* UDYOG – storage for many applicants (profiles) and their attachment files.
 * IndexedDB is used (works from file:// in Chrome/Edge); if it is unavailable the data
 * falls back to localStorage (attachments then live only until the page is closed). */
(function () {
  'use strict';
  const DB_NAME = 'udyog-db', DB_VER = 1;
  const CUR_KEY = 'udyog-current', OLD_KEY = 'udyog-form-v1', LS_PROFILES = 'udyog-profiles-fallback';
  let db = null, mem = null;   // mem = fallback store

  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const reqP = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  const txDone = (t) => new Promise((res, rej) => { t.oncomplete = () => res(); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error); });

  function openDb() {
    return new Promise((res, rej) => {
      if (!window.indexedDB) return rej(new Error('no indexedDB'));
      let r;
      try { r = indexedDB.open(DB_NAME, DB_VER); } catch (e) { return rej(e); }
      r.onupgradeneeded = () => {
        const d = r.result;
        if (!d.objectStoreNames.contains('meta')) d.createObjectStore('meta', { keyPath: 'id' });
        if (!d.objectStoreNames.contains('profiles')) d.createObjectStore('profiles', { keyPath: 'id' });
        if (!d.objectStoreNames.contains('files')) {
          const s = d.createObjectStore('files', { keyPath: 'id' });
          s.createIndex('profileId', 'profileId');
        }
      };
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
      r.onblocked = () => rej(new Error('blocked'));
    });
  }

  /* ---------- fallback (localStorage) ---------- */
  function memLoad() {
    try { mem = JSON.parse(localStorage.getItem(LS_PROFILES) || 'null'); } catch (_) { mem = null; }
    mem = mem || { meta: {}, profiles: {} };
    mem.files = {};
  }
  function memSave() {
    try { localStorage.setItem(LS_PROFILES, JSON.stringify({ meta: mem.meta, profiles: mem.profiles })); } catch (e) { throw new Error('storage full'); }
  }

  const autoName = (d) => (d && (d.p1_01bn || d.p1_01en) || '').trim();

  const S = {
    usingFallback: () => !db,
    /** attachments that live only in memory (no IndexedDB) and are lost when the page is closed */
    hasVolatileFiles: () => !db && !!mem && Object.keys(mem.files || {}).length > 0,
    getCurrent() { try { return localStorage.getItem(CUR_KEY); } catch (_) { return null; } },
    setCurrent(id) { try { localStorage.setItem(CUR_KEY, id); } catch (_) { /* ignore */ } },

    /** open storage, migrate old single-form data, return the current profile {id,name,data,auto} */
    async init() {
      try { db = await openDb(); } catch (e) { console.warn('IndexedDB unavailable, using localStorage', e); db = null; memLoad(); }
      let list = await S.list();
      if (!list.length) {
        let old = null;
        try { old = JSON.parse(localStorage.getItem(OLD_KEY) || 'null'); } catch (_) { old = null; }
        const id = await S.create(autoName(old && old.data) || 'আবেদনকারী ১', (old && old.data) || {}, (old && old.auto) || {});
        S.setCurrent(id);
        list = await S.list();
      }
      let cur = S.getCurrent();
      if (!list.some((m) => m.id === cur)) { cur = list[0].id; S.setCurrent(cur); }
      return S.get(cur);
    },

    /** profile summaries, newest first: {id,name,customName,updated,created,progress} */
    async list() {
      let all;
      if (db) all = await reqP(db.transaction('meta').objectStore('meta').getAll());
      else all = Object.values(mem.meta);
      return all.sort((a, b) => (b.updated || 0) - (a.updated || 0));
    },
    async get(id) {
      let p, m;
      if (db) {
        const t = db.transaction(['profiles', 'meta']);
        p = await reqP(t.objectStore('profiles').get(id)); m = await reqP(t.objectStore('meta').get(id));
      } else { p = mem.profiles[id]; m = mem.meta[id]; }
      if (!p) return null;
      return { id, name: m ? m.name : '', data: p.data || {}, auto: p.auto || {}, meta: m };
    },
    async getMeta(id) { return db ? reqP(db.transaction('meta').objectStore('meta').get(id)) : mem.meta[id]; },

    async create(name, data, auto, extra) {
      const id = uid(), now = Date.now();
      const meta = Object.assign({ id, name: name || autoName(data) || 'নতুন আবেদনকারী', customName: false, created: now, updated: now, progress: null }, extra || {});
      const rec = { id, data: data || {}, auto: auto || {} };
      if (db) {
        const t = db.transaction(['profiles', 'meta'], 'readwrite');
        t.objectStore('profiles').put(rec); t.objectStore('meta').put(meta);
        await txDone(t);
      } else { mem.profiles[id] = rec; mem.meta[id] = meta; memSave(); }
      return id;
    },

    /** save form data; the name follows the applicant's name unless the user renamed the profile */
    async save(id, data, auto, progress) {
      if (!id) return;
      const meta = (await S.getMeta(id)) || { id, name: '', customName: false, created: Date.now() };
      if (!meta.customName) meta.name = autoName(data) || meta.name || 'নতুন আবেদনকারী';
      meta.updated = Date.now();
      if (progress != null) meta.progress = progress;
      const rec = { id, data, auto };
      if (db) {
        const t = db.transaction(['profiles', 'meta'], 'readwrite');
        t.objectStore('profiles').put(rec); t.objectStore('meta').put(meta);
        await txDone(t);
      } else { mem.profiles[id] = rec; mem.meta[id] = meta; memSave(); }
    },
    async rename(id, name) {
      const meta = await S.getMeta(id); if (!meta) return;
      meta.name = name; meta.customName = !!name; meta.updated = Date.now();
      if (db) { const t = db.transaction('meta', 'readwrite'); t.objectStore('meta').put(meta); await txDone(t); }
      else { mem.meta[id] = meta; memSave(); }
    },
    async remove(id) {
      if (db) {
        const files = await S.listFiles(id);
        const t = db.transaction(['profiles', 'meta', 'files'], 'readwrite');
        t.objectStore('profiles').delete(id); t.objectStore('meta').delete(id);
        files.forEach((f) => t.objectStore('files').delete(f.id));
        await txDone(t);
      } else {
        delete mem.profiles[id]; delete mem.meta[id];
        Object.keys(mem.files).forEach((k) => { if (mem.files[k].profileId === id) delete mem.files[k]; });
        memSave();
      }
    },
    async duplicate(id) {
      const p = await S.get(id); if (!p) return null;
      const nid = await S.create((p.name || '') + ' (কপি)', JSON.parse(JSON.stringify(p.data)), JSON.parse(JSON.stringify(p.auto)), { customName: true });
      for (const f of await S.listFiles(id)) await S.addFile(Object.assign({}, f, { id: undefined, profileId: nid }));
      return nid;
    },

    /* ---------- attachment files ---------- */
    async addFile(rec) {
      const r = Object.assign({}, rec, { id: uid(), added: Date.now() });
      if (db) { const t = db.transaction('files', 'readwrite'); t.objectStore('files').put(r); await txDone(t); }
      else mem.files[r.id] = r;
      return r.id;
    },
    async updateFile(rec) {
      if (db) { const t = db.transaction('files', 'readwrite'); t.objectStore('files').put(rec); await txDone(t); }
      else mem.files[rec.id] = rec;
    },
    async removeFile(id) {
      if (db) { const t = db.transaction('files', 'readwrite'); t.objectStore('files').delete(id); await txDone(t); }
      else delete mem.files[id];
    },
    async listFiles(profileId) {
      let all;
      if (db) all = await reqP(db.transaction('files').objectStore('files').index('profileId').getAll(profileId));
      else all = Object.values(mem.files).filter((f) => f.profileId === profileId);
      return all.sort((a, b) => (a.order || 0) - (b.order || 0) || (a.added || 0) - (b.added || 0));
    }
  };
  window.UDYOG_STORE = S;
})();
