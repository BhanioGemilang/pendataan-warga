(() => {
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const TZ = 'Asia/Jakarta';
  const fmtUtc = (s) => new Date(s.replace(' ', 'T') + 'Z').toLocaleString('id-ID', { timeZone: TZ, dateStyle: 'medium', timeStyle: 'short' });
  const fmtIso = (s) => new Date(s).toLocaleString('id-ID', { timeZone: TZ, day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  const STATUS_LABEL = { pending: '⏳ Menunggu', verified: '✅ Terverifikasi', rejected: '❌ Ditolak' };
  const STATE_LABEL = { open: 'Dibuka', upcoming: 'Segera', ended: 'Berakhir', closed: 'Ditutup' };
  const STATE_TEXT = { open: 'dibuka', upcoming: 'belum dibuka', ended: 'sudah berakhir', closed: 'sedang ditutup' };

  // Ikon garis per kategori (kategori baru tanpa ikon di sini memakai emoji dari server)
  const ICONS = {
    rumah: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V21h14V9.5"/><path d="M9.5 21v-6h5v6"/>',
    kendaraan: '<path d="M5 17H4a1 1 0 0 1-1-1v-4l2.2-5.1A2 2 0 0 1 7 5.7h10a2 2 0 0 1 1.8 1.2L21 12v4a1 1 0 0 1-1 1h-1"/><path d="M3 12h18"/><circle cx="7.5" cy="17" r="2"/><circle cx="16.5" cy="17" r="2"/><path d="M9.5 17h5"/>',
    ped: '<circle cx="12" cy="7.5" r="3.5"/><path d="M5 21a7 7 0 0 1 14 0"/>',
    halfped: '<circle cx="12" cy="10" r="7"/><path d="M9.5 9h.01M14.5 9h.01"/><path d="M9.3 12.8a3.8 3.8 0 0 0 5.4 0"/><path d="M8 21h8"/>',
  };
  const SVG = (inner, sw = 1.8) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`;
  const icon = (k) => (ICONS[k.key] ? SVG(ICONS[k.key]) : `<span>${esc(k.icon)}</span>`);
  const ARROW = SVG('<path d="M5 12h14"/><path d="m13 6 6 6-6 6"/>', 2.2);
  const CHEVRON = SVG('<path d="m9 18 6-6-6-6"/>', 2.2);
  const CHECK = SVG('<path d="M20 6 9 17l-5-5"/>', 2.4);

  let ME = null;
  let MY = [];
  let current = null;

  const kat = (key) => ME.kategori.find((x) => x.key === key);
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
    return `Sisa ${d ? d + ' hari ' : ''}${h} jam ${m} menit`;
  }
  const stateChip = (k) => `<span class="chip ${k.state}">${STATE_LABEL[k.state]}</span>`;
  function isiText(k) {
    const parts = ['Citizen ID', 'Nama IC', ...k.fields.map((f) => f.label)];
    let t = parts.join(', ');
    if (k.photos.length) t += ` + ${k.photos.length} foto`;
    return t;
  }

  // ───────── Init & routing ─────────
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
    $('#helloName').textContent = ME.user.name;
    if (ME.isAdmin) $('#adminLink').classList.remove('hidden');

    route();
    window.addEventListener('hashchange', route);
  }

  function route() {
    const [view, key] = location.hash.replace(/^#\/?/, '').split('/');
    if (view === 'form' && kat(key)) show('form', key);
    else if (view === 'riwayat') show('riwayat');
    else show('pilih');
  }

  function show(view, key) {
    $('#viewPick').classList.toggle('hidden', view !== 'pilih');
    $('#viewForm').classList.toggle('hidden', view !== 'form');
    $('#viewHist').classList.toggle('hidden', view !== 'riwayat');
    $$('[data-nav]').forEach((a) => a.classList.toggle('active', a.dataset.nav === (view === 'form' ? 'pilih' : view)));
    if (view === 'pilih') renderPicker();
    if (view === 'form') openForm(key);
    if (view === 'riwayat') renderHistory();
    window.scrollTo({ top: 0 });
    // Tampilkan dulu dari cache, lalu ambil status terbaru dari server
    loadMy().then(() => { if (view === 'pilih') renderPicker(); else if (view === 'riwayat') renderHistory(); });
  }

  async function loadMy() {
    const r = await fetch('/api/my');
    if (r.status === 401) return location.reload();
    MY = r.ok ? await r.json() : [];
    const rejected = MY.filter((x) => x.status === 'rejected').length;
    $('#histBadge').textContent = rejected;
    $('#histBadge').classList.toggle('hidden', !rejected);
  }

  // ───────── Layar pilih pendataan ─────────
  function renderPicker() {
    const order = { open: 0, upcoming: 1, ended: 2, closed: 3 };
    const list = [...ME.kategori].sort((a, b) => order[a.state] - order[b.state]);
    $('#pickGrid').innerHTML = list.map((k) => {
      const mine = MY.filter((x) => x.kategori === k.key);
      const last = mine[0];
      const open = k.state === 'open';
      return `<a class="pick-card ${k.state}" href="#/form/${k.key}" style="--c:${esc(k.color)}">
        <div class="pick-top"><span class="pick-icon" style="--c:${esc(k.color)}">${icon(k)}</span>${stateChip(k)}</div>
        <div>
          <div class="pick-name">${esc(k.label)}</div>
          <div class="pick-desc">Isi: ${esc(isiText(k))}</div>
        </div>
        <div class="pick-meta">
          <span>Periode <b>${esc(k.periode)}</b></span>
          <span>${esc(remaining(k) || periodText(k))}</span>
        </div>
        ${last ? `<div class="pick-mine">Kamu sudah kirim ${mine.length} data · terakhir <span class="badge ${esc(last.status)}">${STATUS_LABEL[last.status]}</span></div>` : ''}
        <div class="pick-cta">${open ? 'Isi pendataan' : 'Lihat detail'} ${ARROW}</div>
      </a>`;
    }).join('');
  }

  // ───────── Layar form ─────────
  function renderSide() {
    $('#sideMenu').innerHTML = '<div class="side-title">Kategori Pendataan</div>' + ME.kategori.map((k) => `
      <a class="side-item ${k.key === current ? 'active' : ''}" href="#/form/${k.key}" style="--c:${esc(k.color)}">
        ${ICONS[k.key] ? SVG(ICONS[k.key], 2) : `<span>${esc(k.icon)}</span>`}
        <span class="si-label">${esc(k.short)}</span>
        <span class="si-end">${k.key === current ? CHEVRON : `<span class="dot ${k.state === 'open' ? 'open' : ''}" title="${STATE_LABEL[k.state]}"></span>`}</span>
      </a>`).join('');
  }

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

  function openForm(key) {
    const k = kat(key);
    if (!k) return;
    current = key;
    renderSide();
    $('#formIcon').innerHTML = icon(k);
    $('#formIcon').style.setProperty('--c', k.color);
    $('#formTitle').textContent = k.label;
    $('#formPeriod').textContent = `Periode ${k.periode} · ${periodText(k)}${remaining(k) ? ' · ' + remaining(k) : ''}`;
    $('#formState').innerHTML = stateChip(k);
    $('#formAnnouncement').innerHTML = k.pengumuman ? esc(k.pengumuman).replace(/\n/g, '<br>') : '';
    $('#formAnnouncement').classList.toggle('hidden', !k.pengumuman);
    $('#formDone').classList.add('hidden');
    $('#form').classList.remove('hidden');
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
          ? `<button class="btn cta block lg" type="submit">Kirim Pendataan ${esc(k.short)}</button>`
          : `<div class="alert err" style="margin:0">Pendataan ${esc(k.label)} ${STATE_TEXT[k.state]}. Form tidak dapat diisi saat ini.</div>`}
      </div>`;
    if (!open) $$('#form input, #form select').forEach((el) => (el.disabled = true));

    setupPhotos();
    updatePreview();
  }

  function showDone(k, id) {
    $('#form').classList.add('hidden');
    $('#formAnnouncement').classList.add('hidden');
    hideAlert();
    $('#formDone').innerHTML = `
      <div class="done-icon">${CHECK}</div>
      <h3>Data berhasil dikirim!</h3>
      <p>Pendataan <b>${esc(k.label)}</b> kamu tercatat dengan nomor <b>#${id}</b> dan sedang menunggu pemeriksaan admin.
        ${ME.dmNotif ? 'Kamu akan mendapat <b>DM Discord</b> saat datamu diterima atau ditolak.' : 'Cek statusnya secara berkala di Riwayat Saya.'}</p>
      <div class="done-actions">
        <a class="btn cta" href="#/riwayat">Lihat Riwayat Saya</a>
        <a class="btn ghost" href="#/">Pendataan lain</a>
        <button class="btn ghost" type="button" data-again>Kirim data ${esc(k.short)} lagi</button>
      </div>`;
    $('#formDone').classList.remove('hidden');
    $('#formCard').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function updatePreview() {
    const k = kat(current);
    if (!k || !$('#tplPreview')) return;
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
    if ($('#viewForm').classList.contains('hidden') || $('#form').classList.contains('hidden')) return;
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
    const k = kat(current);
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
      await loadMy();
      showDone(k, j.id);
    } catch (err) {
      showAlert('err', err.message);
    } finally {
      if (btn.isConnected) { btn.disabled = false; btn.textContent = old; }
    }
  });

  // ───────── Riwayat ─────────
  function renderHistory() {
    const ul = $('#history');
    if (!MY.length) {
      ul.innerHTML = `<li class="empty-card" style="display:block"><p>Kamu belum mengirim data pendataan apa pun.</p><a class="btn cta" href="#/">Mulai pendataan</a></li>`;
      return;
    }
    ul.innerHTML = MY.map((x) => {
      const k = kat(x.kategori) || { key: x.kategori, icon: '📄', label: x.kategori, color: '#22c3f3', fields: [], photos: [], state: 'closed' };
      const detail = k.fields.map((f) => esc(x.data[f.key])).join(' · ');
      const fotos = k.photos.filter((p) => x.fotos[p.key])
        .map((p) => `<a href="#" data-zoom="/foto/${esc(x.fotos[p.key])}">${p.key === 'foto_playtime' ? 'foto keaktifan' : 'foto rumah'}</a>`).join(' · ');
      const canCancel = x.status === 'pending' && k.state === 'open';
      const canResend = x.status === 'rejected' && k.state === 'open';
      return `<li class="${esc(x.status)}">
        <div class="h-main">
          <span class="pick-icon" style="--c:${esc(k.color)}">${icon(k)}</span>
          <div style="min-width:0">
            <div class="t">${esc(k.label)} <span class="m">#${x.id}</span></div>
            <div class="m">CID ${esc(x.citizen_id)} · ${esc(x.nama_ic)}${detail ? ' · ' + detail : ''}</div>
            <div class="m">Periode ${esc(x.periode)} · ${fmtUtc(x.created_at)}${fotos ? ' · ' + fotos : ''}</div>
            ${x.catatan ? `<div class="note">📝 ${x.status === 'rejected' ? 'Alasan ditolak' : 'Catatan admin'}: ${esc(x.catatan)}</div>` : ''}
          </div>
        </div>
        <div class="hist-side">
          <span class="badge ${esc(x.status)}">${STATUS_LABEL[x.status] || esc(x.status)}</span>
          ${canResend ? `<a class="btn sm" href="#/form/${esc(k.key)}">Perbaiki &amp; kirim ulang</a>` : ''}
          ${canCancel ? `<button class="btn ghost sm" data-cancel="${x.id}">Batalkan</button>` : ''}
        </div>
      </li>`;
    }).join('');
  }

  // ───────── Event global ─────────
  document.addEventListener('click', async (e) => {
    if (e.target.closest('[data-again]')) { openForm(current); return; }
    const si = e.target.closest('.side-item');
    if (si && si.getAttribute('href') === location.hash) { e.preventDefault(); openForm(current); return; }

    const z = e.target.closest('[data-zoom]');
    if (z) { e.preventDefault(); $('#modalImg').src = z.dataset.zoom; $('#modal').classList.remove('hidden'); return; }
    if (e.target.closest('#modal')) { $('#modal').classList.add('hidden'); return; }

    const c = e.target.closest('[data-cancel]');
    if (c) {
      if (!confirm('Batalkan data ini? Kamu bisa mengirim ulang selama masa pendataan masih dibuka.')) return;
      const r = await fetch(`/api/my/${c.dataset.cancel}`, { method: 'DELETE' });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) alert(j.error || 'Gagal membatalkan.');
      await loadMy();
      renderHistory();
    }
  });
  document.addEventListener('keydown', (e) => e.key === 'Escape' && $('#modal').classList.add('hidden'));

  init();
})();
