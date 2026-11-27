(() => {
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const TZ = 'Asia/Jakarta';
  const fmtUtc = (s) => new Date(s.replace(' ', 'T') + 'Z').toLocaleString('id-ID', { timeZone: TZ, dateStyle: 'short', timeStyle: 'short' });
  const fmtIso = (s) => new Date(s).toLocaleString('id-ID', { timeZone: TZ, day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  const isoToInput = (iso) => (iso ? new Date(Date.parse(iso) + 7 * 36e5).toISOString().slice(0, 16) : '');
  const inputToIso = (v) => (v ? new Date(v + ':00+07:00').toISOString() : null);
  const STATE_LABEL = { open: 'Dibuka', upcoming: 'Belum dibuka', ended: 'Sudah berakhir', closed: 'Ditutup' };

  let KAT = [];
  let tab = null;
  let rows = [];
  const kat = () => KAT.find((k) => k.key === tab);

  function toast(msg, ms = 2200) {
    const t = document.createElement('div');
    t.className = 'toast'; t.textContent = msg;
    document.body.appendChild(t);
    setTimeout(() => t.remove(), ms);
  }
  function notifToast(prefix, n) {
    if (!n) return toast(prefix);
    if (n.sent && n.via === 'dm') return toast(`${prefix} · DM notifikasi terkirim ke user`, 3500);
    if (n.sent) return toast(`${prefix} · DM user tertutup, notifikasi dikirim ke channel`, 4500);
    toast(`${prefix} · Notifikasi Discord GAGAL: ${n.reason}`, 6000);
  }
  async function api(url, opts = {}) {
    if (opts.json !== undefined) {
      opts = { ...opts, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(opts.json) };
      delete opts.json;
    }
    const r = await fetch(url, opts);
    if (r.status === 401 || r.status === 403) { location.href = '/'; throw new Error('auth'); }
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || 'Gagal');
    return j;
  }

  function periodText(k) {
    if (k.mulai && k.selesai) return `${fmtIso(k.mulai)} — ${fmtIso(k.selesai)} WIB`;
    if (k.selesai) return `Berakhir ${fmtIso(k.selesai)} WIB`;
    if (k.mulai) return `Mulai ${fmtIso(k.mulai)} WIB`;
    return 'Tanpa batas waktu';
  }

  // ───────── Render ─────────
  let STATS = null;
  function renderTabs() {
    $('#tabs').innerHTML = KAT.map((k) => {
      const p = STATS?.kategori[k.key]?.pending || 0;
      return `<button class="tab ${k.key === tab ? 'active' : ''}" data-tab="${k.key}">${k.icon} ${esc(k.short)}${p ? `<span class="count">${p}</span>` : ''}</button>`;
    }).join('');
  }
  function renderInfo() {
    const k = kat();
    $('#katInfo').innerHTML = `
      <div>
        <b>${k.icon} ${esc(k.label)}</b> &nbsp;<span class="chip ${k.state}">${STATE_LABEL[k.state]}</span>
        <div class="m">Periode aktif: <b>${esc(k.periode)}</b> · ${esc(periodText(k))}</div>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        <button class="btn sm" id="openSettings">⚙ Atur Periode & Pengumuman</button>
        <a class="btn ok sm" id="exportKat" href="#">⬇ Excel ${esc(k.short)}</a>
      </div>`;
    $('#exportKat').href = `/admin/export.xlsx?${new URLSearchParams({ kategori: k.key, periode: $('#periode').value })}`;
  }

  async function loadStats() {
    STATS = await api('/api/admin/stats');
    const card = (n, l) => `<div class="stat"><div class="n">${n}</div><div class="l">${l}</div></div>`;
    $('#stats').innerHTML = KAT.map((k) => {
      const s = STATS.kategori[k.key];
      return card(s.total, `${k.icon} ${esc(k.short)} <br><small>⏳ ${s.pending} menunggu · ✅ ${s.verified} · ❌ ${s.rejected}</small>`);
    }).join('') + card(STATS.users, '👥 User Discord unik');
    renderTabs();
  }

  function dupMap(list) {
    // Rumah: tandai jika jenis + nomor rumah yang sama diklaim lebih dari 1 data pada periode yang sama
    const m = {};
    if (tab !== 'rumah') return m;
    const count = {};
    list.forEach((r) => {
      if (r.status === 'rejected') return;
      const key = `${r.periode}|${r.data.jenis_rumah}|${String(r.data.nomor_rumah).toUpperCase()}`;
      (count[key] ||= []).push(r.id);
    });
    Object.values(count).forEach((ids) => ids.length > 1 && ids.forEach((id) => (m[id] = ids.filter((x) => x !== id))));
    return m;
  }

  async function loadTable() {
    const k = kat();
    const params = new URLSearchParams({ q: $('#q').value.trim(), status: $('#status').value, periode: $('#periode').value });
    const res = await api(`/api/admin/list/${k.key}?${params}`);
    rows = res.rows;

    const selP = $('#periode');
    const cur = selP.value;
    selP.innerHTML = '<option value="">Semua periode</option>' + res.periodes.map((p) => `<option ${p === cur ? 'selected' : ''}>${esc(p)}</option>`).join('');
    renderInfo();

    const dups = dupMap(rows);
    const cols = [
      ['#', (r) => `${r.id}${dups[r.id] ? `<span class="dup" title="Nomor rumah sama dengan data #${dups[r.id].join(', #')}">⚠ dobel #${dups[r.id].join(', #')}</span>` : ''}`],
      ...k.photos.map((p) => [p.key === 'foto_playtime' ? 'Keaktifan' : 'Foto Rumah', (r) => r.fotos[p.key]
        ? `<img class="thumb" loading="lazy" src="/foto/${esc(r.fotos[p.key])}" data-zoom="/foto/${esc(r.fotos[p.key])}" alt="">` : '-']),
      ['Citizen ID', (r) => `<b>${esc(r.citizen_id)}</b>`],
      ['Nama IC', (r) => esc(r.nama_ic)],
      ...k.fields.map((f) => [f.label, (r) => esc(r.data[f.key])]),
      ['Periode', (r) => esc(r.periode)],
      ['Discord', (r) => `<div class="dc"><div>${esc(r.discord_name || r.discord_username)}<small>@${esc(r.discord_username)} · ${esc(r.discord_id)}</small></div></div>`],
      ['Waktu (WIB)', (r) => fmtUtc(r.created_at)],
      ['Status', (r) => `<select data-status="${r.id}">${['pending', 'verified', 'rejected'].map((s) =>
        `<option value="${s}" ${r.status === s ? 'selected' : ''}>${{ pending: '⏳ Menunggu', verified: '✅ Verified', rejected: '❌ Ditolak' }[s]}</option>`).join('')}</select>`],
      ['Catatan', (r) => `<span class="hint">${esc(r.catatan || '')}</span>`],
      ['', (r) => `<div class="actions">
        <button class="btn ghost sm" data-note="${r.id}" title="Review: keputusan & catatan untuk user">📝</button>
        ${r.status !== 'pending' ? `<button class="btn ghost sm" data-notify="${r.id}" title="Kirim ulang notifikasi status ke Discord user">🔔</button>` : ''}
        <button class="btn ghost sm" data-copy="${r.id}" title="Salin format laporan">📋</button>
        <button class="btn danger sm" data-del="${r.id}" title="Hapus">🗑</button></div>`],
    ];
    $('#thead').innerHTML = `<tr>${cols.map(([h]) => `<th>${esc(h)}</th>`).join('')}</tr>`;
    $('#tbody').innerHTML = rows.length
      ? rows.map((r) => `<tr>${cols.map(([, f]) => `<td>${f(r)}</td>`).join('')}</tr>`).join('')
      : `<tr><td colspan="${cols.length}" class="empty">Tidak ada data.</td></tr>`;
    $('#lastUpdate').textContent = 'Update: ' + new Date().toLocaleTimeString('id-ID');
  }

  async function reloadKat() {
    const me = await api('/api/me');
    KAT = me.kategori;
  }
  const refresh = () => Promise.all([loadStats(), loadTable()]).catch((e) => e.message !== 'auth' && toast(e.message));

  // ───────── Pengaturan periode ─────────
  function openSettings() {
    const k = kat();
    const f = $('#setForm');
    $('#setTitle').textContent = `⚙ ${k.icon} ${k.label}`;
    f.aktif.checked = k.aktif;
    f.periode.value = k.periode;
    f.mulai.value = isoToInput(k.mulai);
    f.selesai.value = isoToInput(k.selesai);
    f.pengumuman.value = k.pengumuman;
    $('#setModal').classList.remove('hidden');
  }
  $('#setCancel').addEventListener('click', () => $('#setModal').classList.add('hidden'));
  $('#setModal').addEventListener('click', (e) => e.target.id === 'setModal' && $('#setModal').classList.add('hidden'));
  $('#setForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    try {
      const res = await api(`/api/admin/settings/${tab}`, {
        method: 'PUT',
        json: {
          aktif: f.aktif.checked, periode: f.periode.value, pengumuman: f.pengumuman.value,
          mulai: inputToIso(f.mulai.value), selesai: inputToIso(f.selesai.value),
        },
      });
      KAT = KAT.map((k) => (k.key === tab ? res.kategori : k));
      $('#setModal').classList.add('hidden');
      renderInfo();
      toast('Pengaturan disimpan');
    } catch (err) { toast(err.message); }
  });

  // ───────── Events ─────────
  let debounce;
  $('#q').addEventListener('input', () => { clearTimeout(debounce); debounce = setTimeout(loadTable, 300); });
  $('#status').addEventListener('change', loadTable);
  $('#periode').addEventListener('change', loadTable);
  $('#refresh').addEventListener('click', refresh);

  // ───────── Form review: keputusan (diterima / ditolak) + catatan untuk user ─────────
  const STATUS_TXT = { pending: '⏳ Menunggu', verified: '✅ Diterima', rejected: '❌ Ditolak' };
  const PRESET_TOLAK = [
    'Foto tidak jelas / tidak terbaca.',
    'Foto tidak sesuai dengan contoh.',
    'Citizen ID tidak sesuai.',
    'Nama IC tidak sesuai.',
    'Data tidak sesuai dengan yang ada di kota.',
    'Data dobel / sudah pernah dikirim.',
  ];
  const revForm = $('#revForm');
  const revNote = $('#revNote');
  let revRow = null;

  function revError(msg) {
    $('#revErr').textContent = msg;
    $('#revErr').classList.toggle('hidden', !msg);
    revNote.classList.toggle('invalid', !!msg && revForm.status.value === 'rejected');
  }
  const revCount = () => { $('#revCount').textContent = `${revNote.value.length}/300`; };

  function revUpdate() {
    const st = revForm.status.value;
    const tolak = st === 'rejected';
    const terima = st === 'verified';
    const changed = st !== revRow.status;
    $('#revPresetsWrap').classList.toggle('hidden', !tolak);
    $('#revNoteLabel').textContent = tolak ? 'Alasan penolakan' : 'Catatan untuk user';
    $('#revNoteReq').classList.toggle('hidden', !tolak);
    revNote.placeholder = tolak
      ? 'Jelaskan kenapa data ditolak dan apa yang harus diperbaiki...'
      : terima ? 'Opsional, contoh: Data sudah sesuai, terima kasih.' : 'Opsional';
    let hint = tolak ? 'Wajib diisi. Dikirim ke DM user & tampil di riwayatnya.'
      : terima ? 'Opsional. Tampil di riwayat user & ikut dikirim di DM.' : 'Opsional. Tampil di riwayat user.';
    if (!changed && (tolak || terima)) hint += ' Status tidak berubah, jadi DM tidak dikirim ulang (pakai 🔔 untuk kirim ulang).';
    $('#revNoteHint').textContent = hint;
    $('#revNotifyWrap').classList.toggle('hidden', !(changed && (tolak || terima)));
    $('#revNotifyHint').textContent = tolak ? 'Jika DM user tertutup, notifikasi dialihkan ke channel cadangan (jika diatur).' : '';
    const btn = $('#revSubmit');
    btn.textContent = terima ? '✅ Simpan & Terima' : tolak ? '❌ Simpan & Tolak' : 'Simpan';
    btn.className = 'btn' + (terima ? ' ok' : tolak ? ' danger' : '');
    revError('');
  }

  function openReview(r, status) {
    if (!r) return;
    revRow = r;
    const k = kat();
    const items = [
      ['Data', `#${r.id} · ${k.icon} ${k.short} · ${r.periode}`],
      ['Citizen ID', r.citizen_id],
      ['Nama IC', r.nama_ic],
      ...k.fields.map((f) => [f.label, r.data[f.key]]),
      ['Discord', `${r.discord_name || r.discord_username} (@${r.discord_username})`],
      ['Status saat ini', STATUS_TXT[r.status]],
    ];
    $('#revSummary').innerHTML = items.map(([a, b]) => `<dt>${esc(a)}</dt><dd>${esc(b || '-')}</dd>`).join('');
    $('#revTitle').textContent = `📝 Review Data #${r.id}`;
    $('#revPresets').innerHTML = PRESET_TOLAK.map((p) => `<button type="button" data-preset="${esc(p)}">${esc(p)}</button>`).join('');
    revForm.reset();
    revForm.status.value = status;
    // Catatan lama hanya diisi ulang jika status tidak berubah (agar alasan tolak lama tidak terbawa saat diterima)
    revNote.value = status === r.status ? (r.catatan || '') : '';
    revCount();
    revUpdate();
    $('#revModal').classList.remove('hidden');
    setTimeout(() => revNote.focus(), 50);
  }
  function closeReview() { $('#revModal').classList.add('hidden'); revRow = null; }

  revForm.addEventListener('change', (e) => { if (e.target.name === 'status') revUpdate(); });
  revNote.addEventListener('input', () => { revCount(); revError(''); });
  $('#revPresets').addEventListener('click', (e) => {
    const b = e.target.closest('[data-preset]');
    if (!b) return;
    const cur = revNote.value.trim();
    if (!cur.includes(b.dataset.preset)) revNote.value = ((cur ? cur + ' ' : '') + b.dataset.preset).slice(0, 300);
    revCount(); revError(''); revNote.focus();
  });
  $('#revCancel').addEventListener('click', closeReview);
  $('#revModal').addEventListener('click', (e) => e.target.id === 'revModal' && closeReview());
  revForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const st = revForm.status.value;
    const catatan = revNote.value.trim();
    if (!st) return revError('Pilih keputusan terlebih dahulu.');
    if (st === 'rejected' && !catatan) { revNote.focus(); return revError('Alasan penolakan wajib diisi.'); }
    const changed = st !== revRow.status;
    const btn = $('#revSubmit');
    btn.disabled = true;
    try {
      const res = await api(`/api/admin/item/${revRow.id}`, { method: 'PATCH', json: { status: st, catatan, notify: revForm.notify.checked } });
      closeReview();
      notifToast(changed ? `Status diubah ke ${STATUS_TXT[st]}` : 'Catatan disimpan', res.notif);
      refresh();
    } catch (err) { if (err.message !== 'auth') revError(err.message); }
    finally { btn.disabled = false; }
  });

  // Dropdown status di tabel: Diterima / Ditolak wajib lewat form review
  document.addEventListener('change', async (e) => {
    const sel = e.target.closest('[data-status]');
    if (!sel) return;
    const r = rows.find((x) => String(x.id) === sel.dataset.status);
    const target = sel.value;
    if (r) sel.value = r.status; // status baru baru tersimpan setelah form disimpan
    if (target === 'verified' || target === 'rejected') return openReview(r, target);
    sel.disabled = true;
    try {
      await api(`/api/admin/item/${sel.dataset.status}`, { method: 'PATCH', json: { status: target } });
      toast(`Status diubah ke ${STATUS_TXT[target]}`);
      refresh();
    } catch (err) { toast(err.message); loadTable(); }
  });

  document.addEventListener('click', async (e) => {
    const t = e.target;
    const tb = t.closest('[data-tab]');
    if (tb) {
      tab = tb.dataset.tab;
      $('#periode').value = '';
      renderTabs();
      loadTable().catch((err) => toast(err.message));
      return;
    }
    if (t.closest('#openSettings')) return openSettings();

    const z = t.closest('[data-zoom]');
    if (z) { $('#modalImg').src = z.dataset.zoom; $('#modal').classList.remove('hidden'); return; }
    if (t.closest('#modal')) { $('#modal').classList.add('hidden'); return; }

    const del = t.closest('[data-del]');
    if (del) {
      if (!confirm(`Hapus data #${del.dataset.del} beserta fotonya? Tindakan ini tidak bisa dibatalkan.`)) return;
      try { await api(`/api/admin/item/${del.dataset.del}`, { method: 'DELETE' }); toast('Data dihapus'); refresh(); }
      catch (err) { toast(err.message); }
      return;
    }

    const note = t.closest('[data-note]');
    if (note) {
      const r = rows.find((x) => String(x.id) === note.dataset.note);
      return openReview(r, r.status);
    }

    const ntf = t.closest('[data-notify]');
    if (ntf) {
      if (!confirm(`Kirim ulang notifikasi status data #${ntf.dataset.notify} ke Discord user?`)) return;
      ntf.disabled = true;
      try { const res = await api(`/api/admin/item/${ntf.dataset.notify}/notify`, { method: 'POST' }); notifToast('Selesai', res.notif); }
      catch (err) { toast(err.message); }
      finally { ntf.disabled = false; }
      return;
    }

    const copy = t.closest('[data-copy]');
    if (copy) {
      const k = kat();
      const r = rows.find((x) => String(x.id) === copy.dataset.copy);
      const lines = [['Citizen ID', r.citizen_id], ['Nama IC', r.nama_ic], ...k.fields.map((f) => [f.label, r.data[f.key]]),
        ['Discord', `${r.discord_username} (${r.discord_id})`]];
      const w = Math.max(...lines.map(([l]) => l.length));
      navigator.clipboard.writeText(lines.map(([l, v]) => `${l.padEnd(w)} : ${v}`).join('\n')).then(() => toast('Disalin ke clipboard'));
    }
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { $('#modal').classList.add('hidden'); $('#setModal').classList.add('hidden'); closeReview(); }
  });

  (async () => {
    const me = await fetch('/api/me').then((r) => r.json());
    if (!me.isAdmin) { location.href = '/'; return; }
    document.title = `Admin — ${me.appName}`;
    $('#appName').textContent = `Admin ${me.appName}`;
    $('#uAvatar').src = me.user.avatarUrl;
    $('#uName').textContent = me.user.name;
    $('#uUser').textContent = '@' + me.user.username;
    KAT = me.kategori;
    tab = KAT[0].key;
    renderTabs();
    await refresh();
    setInterval(() => { if (!document.hidden && $('#setModal').classList.contains('hidden') && $('#revModal').classList.contains('hidden')) { reloadKat().then(refresh); } }, 30000);
  })();
})();
