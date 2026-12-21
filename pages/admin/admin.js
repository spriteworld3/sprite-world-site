(function () {
  const DB = window.SW_DB;
  const logoutBtn = document.getElementById('topLogoutBtn');
  const authBtn = document.getElementById('topAuthBtn');
  const deniedCard = document.getElementById('deniedCard');
  const adminCard = document.getElementById('adminCard');
  const listEl = document.getElementById('adminList');
  const countEl = document.getElementById('adminCount');
  const filterEl = document.getElementById('adminFilter');
  const modalEl = document.getElementById('admModal');
  const modalBodyEl = document.getElementById('admModalBody');

  const me = DB.getCurrentUser();
  if (me) {
    authBtn.style.display = 'none';
    logoutBtn.style.display = 'inline-block';
    logoutBtn.addEventListener('click', function () {
      DB.logoutUser();
      location.href = '../../index.html';
    });
  }

  if (!DB.isAdmin()) {
    deniedCard.style.display = 'flex';
    return;
  }
  adminCard.style.display = 'flex';

  // Состояние открытого профиля игрока
  let openId = null;        // id игрока, чей профиль открыт
  let flash = null;         // сообщение внутри окна профиля
  let showEmail = false;    // показана ли почта
  let showPass = false;     // показан ли текущий пароль
  let showOldPass = false;  // показан ли старый пароль (после смены)
  let balMode = '';         // выбранный режим удаления баланса: '' | all | amount
  let oldPass = null;       // старый пароль, который был до последней смены
  const MASK = '••••••••';

  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  }

  function getUsers() {
    const res = DB.adminListUsers();
    return res.ok ? res : null;
  }

  function statusNote() {
    const st = DB.getRemoteStatus();
    if (st === 'ok') return '';
    if (st === 'expired') return ' — access expired, showing only accounts from this browser. Use "Load all players" below.';
    if (st === 'error') return ' — server error (' + DB.getRemoteError() + '), showing only accounts from this browser. Check that the Vercel functions are deployed.';
    return ' — showing only accounts from this browser. Use "Load all players" below.';
  }

  function refreshRemote() {
    return DB.adminRefreshRemote().then(function () {
      renderList();
      renderUnlock();
    });
  }

  // ---------- Загрузка ВСЕХ игроков: подтверждение кодом на почте админа ----------
  const unlockBox = el('div', 'adm-unlock');
  unlockBox.style.cssText = 'display:none;flex-direction:column;gap:8px;padding:12px;border:1px solid #35415e;border-radius:10px;background:#10131b;';
  adminCard.insertBefore(unlockBox, filterEl);
  let unlockStep = 'idle';   // idle | code
  let unlockToken = '';
  let unlockMsg = null;
  let unlockBusy = false;

  function postJson(url, body) {
    return fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body)
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (data) {
        return { ok: r.ok && data.ok, data: data };
      });
    });
  }

  function renderUnlock() {
    unlockBox.innerHTML = '';
    if (DB.getRemoteStatus() === 'ok') {
      unlockBox.style.display = 'none';
      return;
    }
    unlockBox.style.display = 'flex';
    unlockBox.appendChild(el('div', 'adm-secret-label',
      'Only accounts from this browser are shown. To load ALL players, confirm with a code sent to your email.'));

    if (unlockStep === 'idle') {
      const btn = el('button', 'sw-small-btn yellow', unlockBusy ? 'Sending…' : 'Load all players');
      btn.type = 'button';
      btn.disabled = unlockBusy;
      btn.addEventListener('click', sendUnlockCode);
      unlockBox.appendChild(btn);
    } else {
      const line = el('div', 'adm-line');
      const input = el('input', 'sw-nick-input');
      input.type = 'text';
      input.inputMode = 'numeric';
      input.maxLength = 6;
      input.placeholder = '6-digit code';
      input.autocomplete = 'one-time-code';
      input.addEventListener('input', function () {
        input.value = input.value.replace(/\D/g, '');
      });
      const ok = el('button', 'sw-small-btn yellow', unlockBusy ? 'Checking…' : 'Confirm');
      ok.type = 'button';
      ok.disabled = unlockBusy;
      ok.addEventListener('click', function () { confirmUnlockCode(input.value); });
      line.appendChild(input);
      line.appendChild(ok);
      unlockBox.appendChild(line);
    }
    if (unlockMsg) unlockBox.appendChild(el('div', 'adm-msg ' + (unlockMsg.ok ? 'ok' : 'err'), unlockMsg.text));
  }

  function sendUnlockCode() {
    const user = DB.getCurrentUser();
    if (!user || !user.email) return;
    unlockBusy = true;
    unlockMsg = null;
    renderUnlock();
    postJson('/api/send-code', { name: user.name, email: user.email })
      .then(function (res) {
        unlockBusy = false;
        if (!res.ok) {
          unlockMsg = { ok: false, text: (res.data && res.data.error) || 'Could not send the code.' };
        } else {
          unlockToken = res.data.token;
          unlockStep = 'code';
          unlockMsg = { ok: true, text: 'Code sent to your email. Check Spam too.' };
        }
        renderUnlock();
      })
      .catch(function () {
        unlockBusy = false;
        unlockMsg = { ok: false, text: 'Could not reach the server.' };
        renderUnlock();
      });
  }

  function confirmUnlockCode(code) {
    const user = DB.getCurrentUser();
    if (!user) return;
    if (!/^\d{6}$/.test(String(code || ''))) {
      unlockMsg = { ok: false, text: 'Enter the 6-digit code.' };
      renderUnlock();
      return;
    }
    unlockBusy = true;
    unlockMsg = null;
    renderUnlock();
    postJson('/api/verify-code', {
      email: String(user.email).toLowerCase(),
      code: String(code),
      token: unlockToken
    }).then(function (res) {
      unlockBusy = false;
      if (!res.ok) {
        unlockMsg = { ok: false, text: (res.data && res.data.error) || 'Wrong code.' };
        renderUnlock();
        return;
      }
      if (!res.data.adminToken) {
        unlockMsg = { ok: false, text: 'Server did not return admin access. Re-deploy the site so the updated verify-code function is live.' };
        renderUnlock();
        return;
      }
      DB.setAdminToken(res.data.adminToken);
      unlockStep = 'idle';
      unlockMsg = null;
      refreshRemote().then(function () {
        if (DB.getRemoteStatus() !== 'ok') {
          unlockMsg = { ok: false, text: 'Access granted, but the server could not load players. Check that Upstash Redis is connected in Vercel (Storage → Upstash Redis → Connect Project) and then press Redeploy.' };
          renderUnlock();
        }
      });
    }).catch(function () {
      unlockBusy = false;
      unlockMsg = { ok: false, text: 'Could not reach the server.' };
      renderUnlock();
    });
  }

  // ---------- Список игроков ----------
  function renderList() {
    const res = DB.adminListUsers();
    if (!res.ok) {
      listEl.textContent = res.error;
      return;
    }
    const q = filterEl.value.trim().toLowerCase();
    const all = res.users;
    const shown = all.filter(function (u) {
      return !q || u.name.toLowerCase().includes(q);
    });
    countEl.textContent = 'Accounts: ' + all.length + (q ? ' (showing ' + shown.length + ')' : '') + statusNote();

    listEl.innerHTML = '';
    if (shown.length === 0) {
      listEl.appendChild(el('div', 'sw-card-sub', 'No accounts found.'));
      return;
    }

    shown.forEach(function (u) {
      const row = el('div', 'adm-row adm-row-compact');

      // Ник — кнопка, по клику открывается профиль
      const nickBtn = el('button', 'adm-nick-btn', u.name);
      nickBtn.type = 'button';
      nickBtn.title = 'Open player profile';
      nickBtn.addEventListener('click', function () {
        openProfile(u.id);
      });
      row.appendChild(nickBtn);

      const meta = el('div', 'adm-meta');
      [['Items', u.inventoryCount], ['Spins', u.spinsCount], ['Wins', u.winsCount]].forEach(function (p) {
        const s = el('span', '', p[0] + ': ');
        s.appendChild(el('b', '', String(p[1])));
        meta.appendChild(s);
      });
      if (u.isOwner) meta.appendChild(el('span', 'adm-owner', 'Owner'));
      row.appendChild(meta);

      listEl.appendChild(row);
    });
  }

  // ---------- Окно профиля ----------
  function openProfile(id) {
    openId = id;
    flash = null;
    showEmail = false;
    showPass = false;
    showOldPass = false;
    oldPass = null;
    balMode = '';
    renderModal();
  }

  function closeProfile() {
    openId = null;
    modalEl.style.display = 'none';
    modalBodyEl.innerHTML = '';
  }

  // Строка «подпись + значение + глазок»
  function secretRow(label, value, visible, onToggle) {
    const wrap = el('div', 'adm-secret');
    wrap.appendChild(el('div', 'adm-secret-label', label));
    const line = el('div', 'adm-secret-line');
    line.appendChild(el('span', 'adm-secret-val', visible ? (value || '—') : MASK));
    const eye = el('button', 'sw-small-btn', visible ? '🙈' : '👁');
    eye.type = 'button';
    eye.title = visible ? 'Hide' : 'Show';
    eye.addEventListener('click', onToggle);
    line.appendChild(eye);
    wrap.appendChild(line);
    return wrap;
  }

  function renderModal() {
    const res = getUsers();
    const u = res && res.users.find(function (x) { return x.id === openId; });
    if (!u) {
      closeProfile();
      return;
    }

    modalEl.style.display = 'flex';
    modalBodyEl.innerHTML = '';

    // Заголовок
    const head = el('div', 'adm-modal-head');
    head.appendChild(el('h2', 'adm-modal-title', u.name));
    if (u.isOwner) head.appendChild(el('span', 'adm-owner', 'Owner'));
    const closeBtn = el('button', 'sw-small-btn', '✕');
    closeBtn.type = 'button';
    closeBtn.addEventListener('click', closeProfile);
    head.appendChild(closeBtn);
    modalBodyEl.appendChild(head);

    // Статистика
    const stats = el('div', 'adm-stats');
    [
      ['Inventory items', u.inventoryCount],
      ['Upgrade spins', u.spinsCount],
      ['Wins', u.winsCount],
      ['Win rate', u.winRate],
      ['Rating', u.rating + ' (#' + u.ratingPlace + ')'],
      ['Registered', u.createdAt ? new Date(u.createdAt).toLocaleDateString() : '—']
    ].forEach(function (p) {
      const box = el('div', 'adm-stat');
      box.appendChild(el('div', 'adm-stat-label', p[0]));
      box.appendChild(el('div', 'adm-stat-val', String(p[1])));
      stats.appendChild(box);
    });
    // Баланс — такая же плитка, как статистика; кнопка удаления под ним
    const balBlock = el('div', 'adm-stat adm-stat-wide');
    balBlock.style.cssText = 'grid-column:1/-1;display:flex;flex-direction:column;gap:8px;';
    const balHead = el('div');
    balHead.appendChild(el('div', 'adm-stat-label', 'Balance'));
    balHead.appendChild(el('div', 'adm-stat-val', u.balanceText));
    balBlock.appendChild(balHead);
    stats.appendChild(balBlock);
    modalBodyEl.appendChild(stats);

    // Почта и пароль — закрыты, открываются по значку
    modalBodyEl.appendChild(secretRow('Email', u.email, showEmail, function () {
      showEmail = !showEmail;
      renderModal();
    }));
    modalBodyEl.appendChild(secretRow('Password', u.password, showPass, function () {
      showPass = !showPass;
      renderModal();
    }));

    // Смена ника
    const nickBlock = el('div', 'adm-block');
    nickBlock.appendChild(el('div', 'adm-secret-label', 'Change nickname'));
    const nickLine = el('div', 'adm-line');
    const nickInput = el('input', 'sw-nick-input');
    nickInput.type = 'text';
    nickInput.maxLength = 20;
    nickInput.value = u.name;
    nickInput.addEventListener('input', function () {
      const cleaned = nickInput.value.replace(/[^A-Za-z0-9_-]/g, '');
      if (nickInput.value !== cleaned) nickInput.value = cleaned;
    });
    const nickBtn = el('button', 'sw-small-btn yellow', 'Set nickname');
    nickBtn.type = 'button';
    nickBtn.addEventListener('click', function () {
      const r = DB.adminSetNickname(u.id, nickInput.value);
      flash = { text: r.ok ? 'Nickname updated.' : r.error, ok: r.ok };
      renderModal();
      renderList();
    });
    nickLine.appendChild(nickInput);
    nickLine.appendChild(nickBtn);
    nickBlock.appendChild(nickLine);
    modalBodyEl.appendChild(nickBlock);

    // Смена пароля: сверху виден старый (тоже под глазком)
    const passBlock = el('div', 'adm-block');
    passBlock.appendChild(el('div', 'adm-secret-label', 'Change password'));
    const oldValue = oldPass !== null ? oldPass : u.password;
    passBlock.appendChild(secretRow(
      oldPass !== null ? 'Old password (before last change)' : 'Old password (current)',
      oldValue,
      showOldPass,
      function () {
        showOldPass = !showOldPass;
        renderModal();
      }
    ));
    const passLine = el('div', 'adm-line');
    const passInput = el('input', 'sw-nick-input');
    passInput.type = 'text';
    passInput.maxLength = 64;
    passInput.placeholder = 'New password';
    passInput.autocomplete = 'off';
    const passBtn = el('button', 'sw-small-btn yellow', 'Set password');
    passBtn.type = 'button';
    passBtn.addEventListener('click', function () {
      const before = u.password;
      const r = DB.adminSetPassword(u.id, passInput.value);
      if (r.ok) {
        oldPass = before;   // запоминаем старый, чтобы его можно было посмотреть
        showOldPass = false;
        showPass = false;
      }
      flash = { text: r.ok ? 'Password updated.' : r.error, ok: r.ok };
      renderModal();
    });
    passLine.appendChild(passInput);
    passLine.appendChild(passBtn);
    passBlock.appendChild(passLine);
    modalBodyEl.appendChild(passBlock);

    // Зменшення балансу: All або Amount (при Amount з'являється рядок для суми)
    const modeLine = el('div', 'adm-line');
    const modeSel = el('select', 'sw-nick-input');
    modeSel.style.cssText = 'min-width:120px;flex:0 0 auto;';
    [['', 'Choose…'], ['all', 'All'], ['amount', 'Amount']].forEach(function (o) {
      const opt = el('option', '', o[1]);
      opt.value = o[0];
      modeSel.appendChild(opt);
    });
    modeSel.value = balMode;
    const amtInput = el('input', 'sw-nick-input');
    amtInput.type = 'text';
    amtInput.inputMode = 'decimal';
    amtInput.maxLength = 12;
    amtInput.placeholder = 'How much to take (' + u.balanceCurrency + ')';
    amtInput.style.display = balMode === 'amount' ? '' : 'none';
    amtInput.addEventListener('input', function () {
      const cleaned = amtInput.value.replace(/[^0-9.,]/g, '');
      if (cleaned !== amtInput.value) amtInput.value = cleaned;
    });
    modeSel.addEventListener('change', function () {
      balMode = modeSel.value;
      amtInput.style.display = balMode === 'amount' ? '' : 'none';
      if (balMode === 'amount') amtInput.focus();
    });
    const balBtn = el('button', 'sw-small-btn yellow', 'Delete balance');
    balBtn.type = 'button';
    balBtn.addEventListener('click', function () {
      const r = DB.adminReduceBalance(u.id, modeSel.value, amtInput.value);
      flash = { text: r.ok ? 'Balance updated.' : r.error, ok: r.ok };
      if (r.ok) balMode = '';
      renderModal();
      renderList();
    });
    modeLine.appendChild(modeSel);
    modeLine.appendChild(amtInput);
    modeLine.appendChild(balBtn);
    balBlock.appendChild(modeLine);

    // Сообщение
    if (flash) {
      modalBodyEl.appendChild(el('div', 'adm-msg ' + (flash.ok ? 'ok' : 'err'), flash.text));
    }

    // Удаление аккаунта
    const delBtn = el('button', 'adm-del', 'Delete account');
    delBtn.type = 'button';
    delBtn.addEventListener('click', function () {
      const r = DB.adminDeleteUser(u.id);
      if (r.ok) {
        closeProfile();
        renderList();
      } else {
        flash = { text: r.error, ok: false };
        renderModal();
      }
    });
    modalBodyEl.appendChild(delBtn);
  }

  // Закрытие: клик по фону и Esc
  modalEl.addEventListener('click', function (e) {
    if (e.target === modalEl) closeProfile();
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && openId) closeProfile();
  });

  // Поиск в верхней панели (только админка): выбрал игрока — сразу открывается вся его информация
  if (typeof window.SW_mountSearch === 'function') {
    window.SW_mountSearch({
      placeholder: 'Search player by nickname',
      maxLength: 20,
      source: function (query) {
        const res = DB.adminListUsers();
        const q = String(query || '').trim().toLowerCase();
        if (!res.ok || !q) return [];
        const scored = [];
        res.users.forEach(function (u) {
          const m = u.name.toLowerCase();
          if (!m.includes(q)) return;
          scored.push({ rank: m === q ? 0 : m.startsWith(q) ? 1 : 2, u: u });
        });
        scored.sort(function (a, b) { return a.rank - b.rank || a.u.name.toLowerCase().localeCompare(b.u.name.toLowerCase()); });
        return scored.slice(0, 8).map(function (x) {
          return { id: x.u.id, name: x.u.name };
        });
      },
      onPick: function (item) { openProfile(item.id); }
    });
  }

  filterEl.addEventListener('input', renderList);
  window.addEventListener('pageshow', function (e) { if (e.persisted) renderList(); });
  renderList();
  renderUnlock();
  refreshRemote();
  setInterval(function () { if (!openId) refreshRemote(); }, 20000);
  window.addEventListener('focus', function () { if (!openId) refreshRemote(); });
})();
