(() => {
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const TZ = 'Asia/Jakarta';
  const fmtUtc = (s) => new Date(s.replace(' ', 'T') + 'Z').toLocaleString('id-ID', { timeZone: TZ, dateStyle: 'medium', timeStyle: 'short' });
  const fmtIso = (s) => new Date(s).toLocaleString('id-ID', { timeZone: TZ, day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  const STATUS_LABEL = { pending: '⏳ Menunggu', verified: '✅ Terverifikasi', rejected: '❌ Ditolak' };
  const STATE_LABEL = { open: 'Dibuka', upcoming: 'Belum dibuka', ended: 'Sudah berakhir', closed: 'Ditutup' };

  let ME = null;
  let current = null;

  function periodText(k) {
    if (k.mulai && k.selesai) return `${fmtIso(k.mulai)} — ${fmtIso(k.selesai)} WIB`;
    if (k.selesai) return `Berakhir ${fmtIso(k.selesai)} WIB`;
    if (k.mulai) return `Mulai ${fmtIso(k.mulai)} WIB`;
    return 'Tanpa batas waktu';
  }
  function remaining(k) {
    if (k.state !== 'open' || !k.selesai) return '';
    const ms = Date.parse(k.selesai) - Date.now();
    const d = Math.floor(ms / 864e5), h = Math.floor((ms % 864e5) / 36e5), m = Math.floor((ms % 36e5) / 6e4);
    return `Sisa waktu: ${d ? d + ' hari ' : ''}${h} jam ${m} menit`;
  }
  const stateChip = (k) => `<span class="chip ${k.state}">${STATE_LABEL[k.state]}</span>`;

  async function init() {
    ME = await fetch('/api/me').then((r) => r.json());
    document.title = ME.appName;
    $$('[data-appname]').forEach((el) => (el.textContent = ME.appName));
    const params = new URLSearchParams(location.search);

    if (!ME.user) {
      $('#loginView').classList.remove('hidden');
      if (ME.devLogin) $('#devLoginBtn').classList.remove('hidden');
      if (params.get('error')) {
        $('#loginError').textContent = params.get('error');
        $('#loginError').classList.remove('hidden');
        history.replaceState(null, '', '/');
      }
      return;
    }

    $('#appView').classList.remove('hidden');
    $('#uAvatar').src = ME.user.avatarUrl;
    $('#uName').textContent = ME.user.name;
    $('#uUser').textContent = '@' + ME.user.username;
    if (ME.isAdmin) $('#adminLink').classList.remove('hidden');

    renderCards();
    const first = ME.kategori.find((k) => k.state === 'open') || ME.kategori[0];
    if (first) openForm(first.key, false);
    loadHistory();
  }

  function renderCards() {
    $('#katGrid').innerHTML = ME.kategori.map((k) => `
      <button class="kat-card ${current === k.key ? 'active' : ''}" data-kat="${k.key}">
        <div class="kat-top"><span class="kat-icon">${k.icon}</span>${stateChip(k)}</div>
        <div class="kat-name">${esc(k.label)}</div>
        <div class="kat-meta">${esc(k.periode)}</div>
        <div class="kat-meta">${esc(periodText(k))}</div>
      </button>`).join('');
  }

  // ───────── Form dinamis ─────────
  function fieldHtml(f, full) {
    const cls = full ? ' class="full"' : '';
    if (f.options) {
      const groups = {};
      f.options.forEach((o) => { const g = o.split(' ')[0]; (groups[g] ||= []).push(o); });
      const opts = Object.entries(groups).map(([g, items]) => items.length === 1
        ? `<option>${esc(items[0])}</option>`
        : `<optgroup label="${esc(g)}">${items.map((i) => `<option>${esc(i)}</option>`).join('')}</optgroup>`).join('');
      return `<div${cls}><label>${esc(f.label)} <span class="req">*</span></label>
        <select name="${f.key}" data-tpl="${esc(f.label)}"><option value="">— Pilih ${esc(f.label.toLowerCase())} —</option>${opts}</select></div>`;
    }
    return `<div${cls}><label>${esc(f.label)} <span class="req">*</span></label>
      <input type="text" name="${f.key}" maxlength="${f.max || 64}" placeholder="${esc(f.placeholder || '')}" data-tpl="${esc(f.label)}" /></div>`;
  }

  function photoHtml(p) {
    return `<div class="full photo-field">
      <label>${esc(p.label)} <span class="req">*</span></label>
      <div class="photo-row">
        <label class="drop" data-drop="${p.key}">
          <input type="file" name="${p.key}" accept="image/png,image/jpeg,image/webp,image/gif" />
          <img class="hidden" alt="Preview" />
          <div class="ph">📷 Klik, seret, atau <b>Ctrl+V</b> screenshot di sini</div>
        </label>
        ${p.example ? `<div class="example">
          <div class="example-label">Contoh foto yang benar:</div>
          <img src="${esc(p.example)}" data-zoom="${esc(p.example)}" alt="Contoh ${esc(p.label)}" />
        </div>` : ''}
      </div>
      <div class="hint">${esc(p.hint || '')} Format JPG/PNG/WEBP, maks ${ME.maxUploadMb} MB.</div>
    </div>`;
  }

  function openForm(key, scroll = true) {
    const k = ME.kategori.find((x) => x.key === key);
    if (!k) return;
    current = key;
    renderCards();
    const card = $('#formCard');
    card.classList.remove('hidden');
    $('#formTitle').textContent = `${k.icon} ${k.label}`;
    $('#formPeriod').textContent = `Periode ${k.periode} · ${periodText(k)}${remaining(k) ? ' · ' + remaining(k) : ''}`;
    $('#formState').innerHTML = stateChip(k);
    $('#formAnnouncement').innerHTML = k.pengumuman ? esc(k.pengumuman).replace(/\n/g, '<br>') : '';
    $('#formAnnouncement').classList.toggle('hidden', !k.pengumuman);
    hideAlert();

    const f = k.fields;
    const fieldsHtml = f.map((x, i) => fieldHtml(x, f.length % 2 === 1 && i === f.length - 1)).join('');
    const open = k.state === 'open';
    $('#form').innerHTML = `
      <div><label>Citizen ID <span class="req">*</span></label>
        <input type="text" name="citizen_id" maxlength="32" placeholder="Contoh: JKO62549" data-tpl="Citizen ID" /></div>
      <div><label>Nama IC <span class="req">*</span></label>
        <input type="text" name="nama_ic" maxlength="64" placeholder="Contoh: Bobby G Walker" data-tpl="Nama IC" /></div>
      ${fieldsHtml}
      ${k.photos.map(photoHtml).join('')}
      <div class="full template">
        <div class="example-label">Preview laporan kamu:</div>
        <pre id="tplPreview"></pre>
      </div>
      <div class="full">
        ${open
          ? `<button class="btn block lg" type="submit">Kirim ${esc(k.short)}</button>`
          : `<div class="alert err" style="margin:0">Pendataan ${esc(k.label)} ${STATE_LABEL[k.state].toLowerCase()}. Form tidak dapat diisi saat ini.</div>`}
      </div>`;
    if (!open) $$('#form input, #form select').forEach((el) => (el.disabled = true));

    setupPhotos();
    updatePreview();
    if (scroll) card.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function updatePreview() {
    const k = ME.kategori.find((x) => x.key === current);
    const lines = $$('#form [data-tpl]').map((el) => [el.dataset.tpl, el.value.trim()]);
    k.photos.forEach((p) => {
      const has = $(`#form input[name="${p.key}"]`)?.files.length;
      lines.push([p.key === 'foto_playtime' ? 'Foto Keaktifan' : p.label.replace(/\s*\(.*\)$/, ''), has ? '✔ terlampir' : '']);
    });
    const w = Math.max(...lines.map(([l]) => l.length));
    $('#tplPreview').textContent = lines.map(([l, v]) => `${l.padEnd(w)} : ${v}`).join('\n');
  }

  function setupPhotos() {
    $$('#form [data-drop]').forEach((drop) => {
      const input = $('input', drop);
      const show = (file) => {
        if (!file) return;
        if (!file.type.startsWith('image/')) return showAlert('err', 'File harus berupa gambar.');
        if (file.size > ME.maxUploadMb * 1024 * 1024) { input.value = ''; return showAlert('err', `Ukuran foto maksimal ${ME.maxUploadMb} MB.`); }
        const img = $('img', drop);
        img.src = URL.createObjectURL(file);
        img.classList.remove('hidden');
        $('.ph', drop).innerHTML = `✅ ${esc(file.name || 'screenshot.png')} — klik untuk ganti`;
        drop.classList.add('filled');
        updatePreview();
      };
      drop._set = (file) => { const dt = new DataTransfer(); dt.items.add(file); input.files = dt.files; show(file); };
      input.addEventListener('change', () => show(input.files[0]));
      ['dragenter', 'dragover'].forEach((e) => drop.addEventListener(e, (ev) => { ev.preventDefault(); drop.classList.add('drag'); }));
      ['dragleave', 'drop'].forEach((e) => drop.addEventListener(e, (ev) => { ev.preventDefault(); drop.classList.remove('drag'); }));
      drop.addEventListener('drop', (ev) => { const f = ev.dataTransfer.files[0]; if (f) drop._set(f); });
      drop.addEventListener('mouseenter', () => (lastHover = drop));
    });
  }
  let lastHover = null;
  document.addEventListener('paste', (ev) => {
    const f = [...(ev.clipboardData?.files || [])].find((x) => x.type.startsWith('image/'));
    if (!f) return;
    const drops = $$('#form [data-drop]');
    if (!drops.length || $('#form input:disabled')) return;
    const target = (lastHover && drops.includes(lastHover)) ? lastHover : (drops.find((d) => !d.classList.contains('filled')) || drops[0]);
    ev.preventDefault();
    target._set(f);
  });

  function showAlert(type, msg) {
    const a = $('#formCard [data-alert]');
    a.className = `alert ${type}`;
    a.textContent = msg;
    a.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
  function hideAlert() { $('#formCard [data-alert]').className = 'alert hidden'; }

  $('#form').addEventListener('input', updatePreview);
  $('#form').addEventListener('change', updatePreview);
  $('#form').addEventListener('submit', async (e) => {
    e.preventDefault();
    hideAlert();
    const k = ME.kategori.find((x) => x.key === current);
    const fd = new FormData(e.target);
    const required = [['citizen_id', 'Citizen ID'], ['nama_ic', 'Nama IC'], ...k.fields.map((f) => [f.key, f.label])];
    for (const [key, label] of required) if (!String(fd.get(key) || '').trim()) return showAlert('err', `${label} wajib diisi.`);
    for (const p of k.photos) if (!$(`#form input[name="${p.key}"]`).files.length) return showAlert('err', `${p.label} wajib diupload.`);

    const btn = $('#form button[type=submit]');
    const old = btn.textContent;
    btn.disabled = true; btn.textContent = 'Mengirim...';
    try {
      const r = await fetch(`/api/submit/${k.key}`, { method: 'POST', body: fd });
      const j = await r.json().catch(() => ({}));
      if (r.status === 401) return location.reload();
      if (!r.ok) throw new Error(j.error || 'Gagal mengirim data.');
      openForm(k.key, false);
      showAlert('ok', `✅ Data berhasil dikirim (#${j.id})! Silakan cek kembali statusnya di Riwayat Pendataan.`);
      loadHistory();
    } catch (err) {
      showAlert('err', err.message);
    } finally {
      if (btn.isConnected) { btn.disabled = false; btn.textContent = old; }
    }
  });

  // ───────── Riwayat ─────────
  async function loadHistory() {
    const r = await fetch('/api/my');
    if (!r.ok) return;
    const items = await r.json();
    const ul = $('#history');
    if (!items.length) { ul.innerHTML = '<li class="empty">Belum ada data yang dikirim.</li>'; return; }
    ul.innerHTML = items.map((x) => {
      const k = ME.kategori.find((c) => c.key === x.kategori) || { icon: '📄', label: x.kategori, fields: [], photos: [], state: 'closed' };
      const detail = k.fields.map((f) => esc(x.data[f.key])).join(' · ');
      const fotos = k.photos.filter((p) => x.fotos[p.key])
        .map((p) => `<a href="#" data-zoom="/foto/${esc(x.fotos[p.key])}">${p.key === 'foto_playtime' ? 'foto keaktifan' : 'foto rumah'}</a>`).join(' · ');
      const canCancel = x.status === 'pending' && k.state === 'open';
      return `<li>
        <div>
          <div class="t">${k.icon} ${esc(k.label)} <span class="m">#${x.id}</span></div>
          <div class="m">CID ${esc(x.citizen_id)} · ${esc(x.nama_ic)}${detail ? ' · ' + detail : ''}</div>
          <div class="m">Periode ${esc(x.periode)} · ${fmtUtc(x.created_at)}${fotos ? ' · ' + fotos : ''}</div>
          ${x.catatan ? `<div class="m note">📝 Catatan admin: ${esc(x.catatan)}</div>` : ''}
        </div>
        <div class="hist-side">
          <span class="badge ${esc(x.status)}">${STATUS_LABEL[x.status] || esc(x.status)}</span>
          ${canCancel ? `<button class="btn ghost sm" data-cancel="${x.id}">Batalkan</button>` : ''}
        </div>
      </li>`;
    }).join('');
  }

  // ───────── Event global ─────────
  document.addEventListener('click', async (e) => {
    const card = e.target.closest('[data-kat]');
    if (card) return openForm(card.dataset.kat);

    const z = e.target.closest('[data-zoom]');
    if (z) { e.preventDefault(); $('#modalImg').src = z.dataset.zoom; $('#modal').classList.remove('hidden'); return; }
    if (e.target.closest('#modal')) { $('#modal').classList.add('hidden'); return; }

    const c = e.target.closest('[data-cancel]');
    if (c) {
      if (!confirm('Batalkan data ini? Kamu bisa mengirim ulang selama masa pendataan masih dibuka.')) return;
      const r = await fetch(`/api/my/${c.dataset.cancel}`, { method: 'DELETE' });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) alert(j.error || 'Gagal membatalkan.');
      loadHistory();
    }
  });
  document.addEventListener('keydown', (e) => e.key === 'Escape' && $('#modal').classList.add('hidden'));

  init();
})();
