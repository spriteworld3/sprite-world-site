(function () {
  const USERS_KEY = 'sw_db_users_v1';
  const SESSION_KEY = 'sw_db_session_v1';
  const VALID_EMAIL_RE = /^[A-Za-z0-9._%+-]+@(gmail\.com|spriteworld\.local)$/;

  // Новые аккаунты начинают с пустого инвентаря
  // (раньше тут были Sprite + Elite — из-за них счётчик показывал на 2 больше)
  const DEFAULT_INVENTORY = [];

  function readUsers() {
    try {
      const raw = localStorage.getItem(USERS_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch (_) {
      return [];
    }
  }

  function writeUsers(users) {
    localStorage.setItem(USERS_KEY, JSON.stringify(users));
    scheduleSync();
  }

  // ---------- Общее серверное хранилище аккаунтов ----------
  // Аккаунты лежат в браузере каждого игрока, поэтому каждый браузер отправляет свои аккаунты
  // на сервер (Upstash Redis), а админ-панель читает оттуда ВСЕ аккаунты.
  const SYNC_URL = '/api/accounts-sync';
  const ADMIN_URL = '/api/accounts-admin';
  const ADMIN_TOKEN_KEY = 'sw_admin_token_v1';
  let remoteUsers = [];
  let remoteStatus = 'none'; // none | ok | expired | error
  let remoteError = '';
  let syncTimer = null;

  function canUseServer() {
    return typeof fetch === 'function' && /^https?:$/.test(location.protocol);
  }

  function scheduleSync() {
    if (!canUseServer()) return;
    clearTimeout(syncTimer);
    syncTimer = setTimeout(pushSync, 700);
  }

  function applyServerResults(results) {
    const ids = Object.keys(results || {});
    if (!ids.length) return;
    const users = readUsers();
    let changed = false;
    let kickCurrent = false;
    const sid = getSessionId();
    ids.forEach((id) => {
      const r = results[id] || {};
      const idx = users.findIndex((u) => u.id === id);
      if (idx === -1) return;
      if (r.deleted) {
        if (id === sid) kickCurrent = true;
        users.splice(idx, 1);
        changed = true;
      } else if (r.override) {
        if (r.override.name) users[idx].name = r.override.name;
        if (r.override.password) users[idx].password = r.override.password;
        const op = r.override.walletOp;
        if (op && op.id) {
          const w = normalizeWallet(users[idx].wallet);
          if (w.lastOp !== op.id) {
            w.usd = op.mode === 'all' ? 0 : Math.max(0, w.usd - (Number(op.usd) || 0));
            w.lastOp = op.id;
            users[idx].wallet = { currency: w.currency, usd: w.usd, lastOp: w.lastOp };
          }
        }
        changed = true;
      }
    });
    if (changed) localStorage.setItem(USERS_KEY, JSON.stringify(users));
    if (kickCurrent) {
      setSessionId(null);
      try { location.reload(); } catch (_) {}
    }
  }

  function pushSync() {
    const users = readUsers().slice(0, 20);
    if (!users.length) return Promise.resolve();
    return fetch(SYNC_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ users: users }),
      keepalive: true
    })
      .then((r) => r.json())
      .then((d) => { if (d && d.results) applyServerResults(d.results); })
      .catch(() => {});
  }

  function getAdminToken() {
    try { return localStorage.getItem(ADMIN_TOKEN_KEY) || ''; } catch (_) { return ''; }
  }
  function setAdminToken(t) {
    try {
      if (t) localStorage.setItem(ADMIN_TOKEN_KEY, t);
      else localStorage.removeItem(ADMIN_TOKEN_KEY);
    } catch (_) {}
  }

  function adminCall(payload) {
    const token = getAdminToken();
    if (!token) return Promise.resolve({ ok: false, status: 401, data: {} });
    return fetch(ADMIN_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(Object.assign({ token: token }, payload))
    }).then((r) => r.json().catch(() => ({})).then((data) => ({ ok: r.ok && data.ok, status: r.status, data: data })));
  }

  // Загрузить всех игроков с сервера (только для админа)
  function adminRefreshRemote() {
    if (!isAdmin()) return Promise.resolve({ ok: false, status: 'denied' });
    if (!getAdminToken()) { remoteStatus = 'none'; return Promise.resolve({ ok: false, status: 'none' }); }
    return adminCall({ action: 'list' }).then((res) => {
      if (res.ok && Array.isArray(res.data.users)) {
        remoteUsers = res.data.users;
        remoteStatus = 'ok';
        return { ok: true, status: 'ok' };
      }
      if (res.status === 401) { setAdminToken(''); remoteStatus = 'expired'; }
      else { remoteStatus = 'error'; remoteError = 'HTTP ' + res.status + (res.data && res.data.error ? ' ' + res.data.error : ''); }
      return { ok: false, status: remoteStatus };
    }).catch(() => { remoteStatus = 'error'; remoteError = 'network'; return { ok: false, status: 'error' }; });
  }

  function getRemoteStatus() { return remoteStatus; }
  function getRemoteError() { return remoteError; }

  // Локальные + серверные аккаунты без дублей (по id)
  function allUsers() {
    const local = readUsers();
    const ids = {};
    local.forEach((u) => { ids[u.id] = true; });
    return local.concat(remoteUsers.filter((u) => u && !ids[u.id]));
  }

  function getSessionId() {
    try {
      return localStorage.getItem(SESSION_KEY) || null;
    } catch (_) {
      return null;
    }
  }

  function setSessionId(userId) {
    if (userId) {
      localStorage.setItem(SESSION_KEY, userId);
    } else {
      localStorage.removeItem(SESSION_KEY);
    }
  }

  function normalizeNick(nick) {
    return String(nick || '').trim().toLowerCase();
  }

  function isNickTaken(nick, excludeUserId) {
    const target = normalizeNick(nick);
    if (!target) return false;
    return allUsers().some(
      (u) => normalizeNick(u.name) === target && u.id !== excludeUserId
    );
  }

  function registerUser({ name, email, password }) {
    const cleanName = String(name || '').trim();
    const cleanEmail = String(email || '').trim().toLowerCase();
    const cleanPass = String(password || '');

    if (!/^[A-Za-z0-9_-]{3,20}$/.test(cleanName)) {
      return {
        ok: false,
        error: 'Nickname: 3-20 English characters (letters, numbers, _, -).'
      };
    }
    if (isNickTaken(cleanName)) {
      return { ok: false, error: 'This nickname is already taken.' };
    }
    if (!VALID_EMAIL_RE.test(cleanEmail)) {
      return { ok: false, error: 'Not found address' };
    }
    if (cleanPass.length < 4) {
      return { ok: false, error: 'Password must be at least 4 characters.' };
    }

    const users = readUsers();
    const emailExists = users.some((u) => String(u.email || '').toLowerCase() === cleanEmail);
    if (emailExists) {
      return { ok: false, error: 'An account with this email already exists.' };
    }

    const newUser = {
      id: 'usr_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7),
      name: cleanName,
      email: cleanEmail,
      password: cleanPass,
      createdAt: new Date().toISOString(),
      upgrader: {
        inventory: DEFAULT_INVENTORY.slice(),
        spinsCount: 0,
        winsCount: 0
      }
    };

    users.push(newUser);
    writeUsers(users);
    setSessionId(newUser.id);
    return { ok: true, user: newUser };
  }

  function loginUser({ login, password }) {
    const cleanLogin = String(login || '').trim();
    const cleanPass = String(password || '');
    const lowerLogin = cleanLogin.toLowerCase();

    if (!cleanLogin || !cleanPass) {
      return { ok: false, error: 'Enter nickname/email and password.' };
    }

    const users = readUsers();
    const found = users.find(
      (u) =>
        normalizeNick(u.name) === lowerLogin ||
        String(u.email || '').toLowerCase() === lowerLogin
    );

    if (!found || found.password !== cleanPass) {
      return { ok: false, error: 'Invalid nickname/email or password.' };
    }

    if (!found.upgrader) {
      found.upgrader = {
        inventory: DEFAULT_INVENTORY.slice(),
        spinsCount: 0,
        winsCount: 0
      };
      writeUsers(users);
    }

    setSessionId(found.id);
    return { ok: true, user: found };
  }

  // Проверка ник/email + пароль БЕЗ входа (сессия не создаётся) — для шага с кодом
  function checkCredentials({ login, password }) {
    const lowerLogin = String(login || '').trim().toLowerCase();
    const cleanPass = String(password || '');
    if (!lowerLogin || !cleanPass) {
      return { ok: false, error: 'Enter nickname/email and password.' };
    }
    const found = readUsers().find(
      (u) =>
        normalizeNick(u.name) === lowerLogin ||
        String(u.email || '').toLowerCase() === lowerLogin
    );
    if (!found || found.password !== cleanPass) {
      return { ok: false, error: 'Invalid nickname/email or password.' };
    }
    return { ok: true, user: found };
  }

  // Вход админа после проверки Google на сервере (есть админ-токен): пароль не нужен
  function loginAdminVerified(email) {
    const e = String(email || '').trim().toLowerCase();
    if (!isAdminEmail(e) || !getAdminToken()) return { ok: false, error: 'Access denied.' };
    const found = readUsers().find((u) => String(u.email || '').toLowerCase() === e);
    if (!found) return { ok: false, error: 'Account not found.' };
    setSessionId(found.id);
    return { ok: true, user: found };
  }

  // Вход после проверки почты на сервере (GitHub)
  function loginVerified(email) {
    const found = readUsers().find((u) => String(u.email || '').toLowerCase() === email);
    if (!found) return { ok: false, error: 'Account not found.' };
    setSessionId(found.id);
    return { ok: true, user: found };
  }

  function logoutUser() {
    setSessionId(null);
  }

  function getCurrentUser() {
    const id = getSessionId();
    if (!id) return null;
    const users = readUsers();
    return users.find((u) => u.id === id) || null;
  }

  function updateUserNickname(newNick) {
    const id = getSessionId();
    if (!id) return { ok: false, error: 'You are not logged in.' };

    const cleanName = String(newNick || '').trim();
    if (!/^[A-Za-z0-9_-]{3,20}$/.test(cleanName)) {
      return {
        ok: false,
        error: 'Nickname must use English letters, numbers, _ or - (3-20 chars).'
      };
    }
    if (isNickTaken(cleanName, id)) {
      return { ok: false, error: 'This nickname is already taken.' };
    }

    const users = readUsers();
    const idx = users.findIndex((u) => u.id === id);
    if (idx === -1) return { ok: false, error: 'Account not found.' };

    users[idx].name = cleanName;
    writeUsers(users);
    return { ok: true, user: users[idx] };
  }

  function updateUserPassword(oldPass, newPass) {
    const id = getSessionId();
    if (!id) return { ok: false, error: 'You are not logged in.' };

    const users = readUsers();
    const idx = users.findIndex((u) => u.id === id);
    if (idx === -1) return { ok: false, error: 'Account not found.' };

    if (String(users[idx].password || '') !== String(oldPass || '')) {
      return { ok: false, error: 'Old password is incorrect.' };
    }

    if (!/^[A-Za-z0-9!@#$%^&*()_+\-=\[\]{};':"|,.<>/?~`]{4,64}$/.test(String(newPass || ''))) {
      return {
        ok: false,
        error: 'New password must use English characters only (at least 4 chars).'
      };
    }

    users[idx].password = String(newPass);
    writeUsers(users);
    return { ok: true, user: users[idx] };
  }

  function updateUserUpgraderData(updaterFn) {
    const id = getSessionId();
    if (!id) return null;
    const users = readUsers();
    const idx = users.findIndex((u) => u.id === id);
    if (idx === -1) return null;

    const currentData = users[idx].upgrader || {
      inventory: DEFAULT_INVENTORY.slice(),
      spinsCount: 0,
      winsCount: 0
    };
    const nextData = updaterFn(currentData) || currentData;
    users[idx].upgrader = nextData;
    writeUsers(users);
    return users[idx];
  }


  // ---------- Гаманець (баланс) ----------
  // Один баланс. Зберігається в USD (wallet.usd), показується у вибраній валюті (wallet.currency).
  // Курси фіксовані (скільки одиниць валюти за 1 USD) — міняй тут.
  const RATES = { USD: 1, HRN: 41.5, RUB: 80 };
  const CURRENCIES = {
    USD: { code: 'USD', symbol: '$' },
    HRN: { code: 'HRN', symbol: '₴' },
    RUB: { code: 'RUB', symbol: '₽' }
  };
  const r2 = (n) => Math.round(n * 100) / 100;

  function normalizeWallet(w) {
    const out = { currency: 'USD', usd: 0, lastOp: '' };
    if (!w || typeof w !== 'object') return out;
    out.lastOp = typeof w.lastOp === 'string' ? w.lastOp.slice(0, 60) : '';
    let cur = w.currency === 'UAH' ? 'HRN' : w.currency;
    if (CURRENCIES[cur]) out.currency = cur;
    if (Number.isFinite(Number(w.usd))) {
      out.usd = Math.max(0, Number(w.usd));
    } else if (w.balances && typeof w.balances === 'object') {
      // старий формат: окремі баланси — зводимо в USD
      let sum = 0;
      Object.keys(w.balances).forEach((k) => {
        const code = k === 'UAH' ? 'HRN' : k;
        const n = Number(w.balances[k]);
        if (RATES[code] && Number.isFinite(n) && n > 0) sum += n / RATES[code];
      });
      out.usd = sum;
    }
    return out;
  }

  function walletAmount(w) {
    return r2(w.usd * RATES[w.currency]);
  }

  function getWallet() {
    const u = getCurrentUser();
    if (!u) return null;
    const w = normalizeWallet(u.wallet);
    return { currency: w.currency, usd: w.usd, amount: walletAmount(w) };
  }

  function saveWallet(mutator) {
    const id = getSessionId();
    if (!id) return { ok: false, error: 'Log in to use your balance.' };
    const users = readUsers();
    const idx = users.findIndex((u) => u.id === id);
    if (idx === -1) return { ok: false, error: 'Account not found.' };
    const w = normalizeWallet(users[idx].wallet);
    const err = mutator(w);
    if (err) return { ok: false, error: err };
    users[idx].wallet = { currency: w.currency, usd: w.usd, lastOp: w.lastOp };
    writeUsers(users);
    return { ok: true, wallet: getWallet(), user: users[idx] };
  }

  // Поповнення: сума вводиться у вибраній валюті, баланс переходить у цю валюту
  function topUp(currency, amount) {
    const cur = String(currency || '').toUpperCase();
    const n = r2(Number(String(amount).replace(',', '.')));
    return saveWallet((w) => {
      if (!CURRENCIES[cur]) return 'Choose a currency.';
      if (!Number.isFinite(n) || n <= 0) return 'Enter a valid amount.';
      if (n > 1000000) return 'Maximum top-up is 1,000,000.';
      w.usd += n / RATES[cur];
      w.currency = cur;
    });
  }

  // Зміна валюти: баланс перераховується (USD → HRN тощо)
  function setWalletCurrency(currency) {
    const cur = String(currency || '').toUpperCase();
    return saveWallet((w) => {
      if (!CURRENCIES[cur]) return 'Unknown currency.';
      w.currency = cur;
    });
  }

  // Гравець сам стирає баланс: mode 'all' або 'amount' (сума у вибраній валюті)
  function reduceOwnBalance(mode, amount) {
    return saveWallet((w) => {
      if (mode === 'all') {
        if (w.usd <= 0) return 'Balance is already 0.';
        w.usd = 0;
        return;
      }
      if (mode !== 'amount') return 'Choose All or Amount.';
      const n = r2(Number(String(amount).replace(',', '.')));
      if (!Number.isFinite(n) || n <= 0) return 'Enter a valid amount.';
      if (n > walletAmount(w) + 0.004) return 'Amount is more than the balance (' + formatMoney(walletAmount(w), w.currency) + ').';
      w.usd = Math.max(0, w.usd - n / RATES[w.currency]);
    });
  }

  function formatMoney(amount, currency) {
    const c = CURRENCIES[currency] || CURRENCIES.USD;
    return Number(amount || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' ' + c.code;
  }


  // ---------- Админка ----------

  // Аккаунт с этой почтой считается владельцем (Owner) и видит админ-панель
  const ADMIN_EMAILS = [
    'kocuramikola2013@gmail.com',
    'spriteworld3@gmail.com',
    'informat7kocura@gmail.com'
  ];

  function isAdmin(user) {
    const u = user === undefined ? getCurrentUser() : user;
    return Boolean(u && ADMIN_EMAILS.indexOf(String(u.email || '').trim().toLowerCase()) !== -1);
  }

  function isAdminEmail(email) {
    return ADMIN_EMAILS.indexOf(String(email || '').trim().toLowerCase()) !== -1;
  }

  // Одноразовый сброс: когда заходят с одной из админ-почт, старые данные ЭТОЙ почты
  // удаляются один раз (флаг на почту), потом больше никогда. Остальные аккаунты не трогаем.
  function resetAdminOnce(email) {
    const e = String(email || '').trim().toLowerCase();
    if (!isAdminEmail(e)) return false;
    const flag = 'sw_admin_reset_done_' + e;
    try {
      if (localStorage.getItem(flag)) return false;
      const users = readUsers();
      const keep = users.filter((u) => String(u.email || '').trim().toLowerCase() !== e);
      if (keep.length !== users.length) {
        const sid = getSessionId();
        const removedSession = users.some((u) => u.id === sid && !keep.includes(u));
        writeUsers(keep);
        if (removedSession) setSessionId(null);
      }
      localStorage.setItem(flag, '1');
      return true;
    } catch (_) {
      return false;
    }
  }

  function hasAccountWithEmail(email) {
    const e = String(email || '').trim().toLowerCase();
    return readUsers().some((u) => String(u.email || '').toLowerCase() === e);
  }

  // Вызывается ПОСЛЕ подтверждения кода на почте владельца: если аккаунта нет
  // (например после очистки данных) — создаём его и входим, без ошибок.
  function provisionOwner(password, email) {
    const adminEmail = String(email || '').trim().toLowerCase();
    if (!isAdminEmail(adminEmail)) return { ok: false, error: 'Access denied.' };
    if (hasAccountWithEmail(adminEmail)) return { ok: false, error: 'Account already exists.' };
    let nick = 'Owner';
    let i = 1;
    while (isNickTaken(nick)) { nick = 'Owner' + (++i); }
    return registerUser({ name: nick, email: adminEmail, password: password });
  }

  function requireAdmin() {
    if (!isAdmin()) return { ok: false, error: 'Access denied.' };
    return null;
  }

  const PASS_REGEX = /^[A-Za-z0-9!@#$%^&*()_+\-=\[\]{};':"|,.<>/?~`]{4,64}$/;

  // ---------- Рейтинг ----------
  // Очки за предметы в инвентаре + бонус за каждую победу в апгрейдере
  const RATING_ITEM_POINTS = { sprite: 1, elite: 2, legend: 4, king: 8, overlord: 16 };
  const RATING_WIN_BONUS = 5;

  function calcRatingPoints(u) {
    const upg = (u && u.upgrader) || {};
    const inv = Array.isArray(upg.inventory) ? upg.inventory : [];
    let pts = 0;
    inv.forEach((id) => { pts += RATING_ITEM_POINTS[id] || 0; });
    pts += (Number(upg.winsCount) || 0) * RATING_WIN_BONUS;
    return pts;
  }

  // { points, place, total } — место среди всех игроков
  function getRating(u) {
    const users = allUsers();
    const points = calcRatingPoints(u);
    const better = users.filter((x) => x.id !== (u && u.id) && calcRatingPoints(x) > points).length;
    return { points, place: better + 1, total: users.length };
  }

  // { percent, wins, spins, text } — Win Rate игрока в апгрейдере
  function getWinRate(u) {
    const upg = (u && u.upgrader) || {};
    const spins = Number(upg.spinsCount) || 0;
    const wins = Number(upg.winsCount) || 0;
    const percent = spins > 0 ? Math.round((wins / spins) * 100) : 0;
    const text = spins > 0 ? percent + '% · ' + wins + '/' + spins : '—';
    return { percent, wins, spins, text };
  }

  // Публичные данные игрока для поиска (без почты и пароля)
  function toPublicProfile(u) {
    const upg = u.upgrader || {};
    const inv = Array.isArray(upg.inventory) ? upg.inventory : [];
    const rt = getRating(u);
    return {
      name: u.name,
      rating: rt.points,
      ratingPlace: rt.place,
      createdAt: u.createdAt || null,
      isOwner: isAdmin(u),
      inventory: inv.slice(),
      inventoryCount: inv.length,
      spinsCount: Number(upg.spinsCount) || 0,
      winsCount: Number(upg.winsCount) || 0
    };
  }

  // Поиск игроков по нику: сначала точное совпадение, потом "начинается с", потом "содержит"
  function searchPlayers(query, limit) {
    const q = normalizeNick(query);
    if (!q) return [];
    const max = limit || 6;
    const scored = [];
    readUsers().forEach((u) => {
      const n = normalizeNick(u.name);
      if (!n.includes(q)) return;
      const rank = n === q ? 0 : n.startsWith(q) ? 1 : 2;
      scored.push({ rank, name: n, u });
    });
    scored.sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name));
    return scored.slice(0, max).map((x) => toPublicProfile(x.u));
  }

  // Поиск среди ВСЕХ игроков: локальные + с сервера (публичные данные, без почты и пароля)
  const SEARCH_URL = '/api/accounts-search';
  let searchSeq = 0;
  function searchPlayersAll(query, limit) {
    const local = searchPlayers(query, limit);
    const q = normalizeNick(query);
    const my = ++searchSeq;
    if (!q || !canUseServer()) return Promise.resolve(local);
    return new Promise((res) => setTimeout(res, 220)).then(() => {
      if (my !== searchSeq) return local;
      return fetch(SEARCH_URL, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ q: q })
      })
        .then((r) => r.json())
        .then((d) => {
          const out = local.slice();
          const seen = {};
          out.forEach((p) => { seen[normalizeNick(p.name)] = true; });
          ((d && d.players) || []).forEach((p) => {
            if (!seen[normalizeNick(p.name)]) { seen[normalizeNick(p.name)] = true; out.push(p); }
          });
          out.sort((a, b) => {
            const ra = normalizeNick(a.name) === q ? 0 : normalizeNick(a.name).startsWith(q) ? 1 : 2;
            const rb = normalizeNick(b.name) === q ? 0 : normalizeNick(b.name).startsWith(q) ? 1 : 2;
            return ra - rb || normalizeNick(a.name).localeCompare(normalizeNick(b.name));
          });
          return out.slice(0, limit || 6);
        })
        .catch(() => local);
    });
  }

  // Чи зайнятий нік на сервері (якщо сервер недоступний, лишається локальна перевірка)
  function isNickTakenServer(nick, email) {
    if (!canUseServer()) return Promise.resolve(false);
    return fetch(SEARCH_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ taken: nick, email: email || '' })
    }).then((r) => r.json()).then((d) => !!d.taken).catch(() => false);
  }

  // Удаление своего аккаунта: нужно ввести свой ник и пароль
  function deleteOwnAccount({ name, password }) {
    const id = getSessionId();
    if (!id) return { ok: false, error: 'You are not logged in.' };

    const users = readUsers();
    const idx = users.findIndex((u) => u.id === id);
    if (idx === -1) return { ok: false, error: 'Account not found.' };

    const u = users[idx];
    const nickOk = normalizeNick(name) === normalizeNick(u.name);
    const passOk = String(password || '') === String(u.password || '');
    if (!nickOk || !passOk) {
      return { ok: false, error: 'Nickname or password is incorrect.' };
    }

    users.splice(idx, 1);
    writeUsers(users);
    setSessionId(null);
    if (canUseServer()) {
      fetch(SYNC_URL, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ removeSelf: { id: u.id, password: u.password } }),
        keepalive: true
      }).catch(() => {});
    }
    return { ok: true };
  }

  function adminListUsers() {
    const denied = requireAdmin();
    if (denied) return denied;
    const localIds = {};
    readUsers().forEach((u) => { localIds[u.id] = true; });
    const list = allUsers().map((u) => {
      const pub = toPublicProfile(u);
      const wr = getWinRate(u);
      const w = normalizeWallet(u.wallet);
      // Почта отдаётся только владельцу (requireAdmin выше)
      return Object.assign(
        { id: u.id, email: u.email || '', winRate: wr.text, remote: !localIds[u.id],
          balanceUsd: w.usd, balanceCurrency: w.currency, balanceAmount: walletAmount(w),
          balanceText: formatMoney(walletAmount(w), w.currency) },
        pub
      );
    });
    return { ok: true, users: list };
  }

  function findRemote(userId) {
    return remoteUsers.findIndex((u) => u && u.id === userId);
  }

  // Без подтверждений — по просьбе владельца
  function adminDeleteUser(userId) {
    const denied = requireAdmin();
    if (denied) return denied;
    if (userId === getSessionId()) {
      return { ok: false, error: 'You cannot delete your own account here (use Profile).' };
    }
    const users = readUsers();
    const idx = users.findIndex((u) => u.id === userId);
    const rIdx = findRemote(userId);
    if (idx === -1 && rIdx === -1) return { ok: false, error: 'Account not found.' };
    if (idx !== -1) {
      users.splice(idx, 1);
      writeUsers(users);
    }
    if (rIdx !== -1) remoteUsers.splice(rIdx, 1);
    adminCall({ action: 'delete', id: userId }).catch(() => {});
    return { ok: true };
  }

  function adminSetPassword(userId, newPass) {
    const denied = requireAdmin();
    if (denied) return denied;
    if (!PASS_REGEX.test(String(newPass || ''))) {
      return { ok: false, error: 'Password: English characters only, 4-64 chars.' };
    }
    const users = readUsers();
    const idx = users.findIndex((u) => u.id === userId);
    const rIdx = findRemote(userId);
    if (idx === -1 && rIdx === -1) return { ok: false, error: 'Account not found.' };
    if (idx !== -1) {
      users[idx].password = String(newPass);
      writeUsers(users);
    }
    if (rIdx !== -1) remoteUsers[rIdx].password = String(newPass);
    adminCall({ action: 'edit', id: userId, password: String(newPass) }).catch(() => {});
    return { ok: true };
  }


  // Адмін зменшує баланс: mode 'all' — стерти весь, 'amount' — відняти суму (у валюті гравця)
  function adminReduceBalance(userId, mode, amount) {
    const denied = requireAdmin();
    if (denied) return denied;
    const users = readUsers();
    const idx = users.findIndex((u) => u.id === userId);
    const rIdx = findRemote(userId);
    if (idx === -1 && rIdx === -1) return { ok: false, error: 'Account not found.' };
    const base = idx !== -1 ? users[idx] : remoteUsers[rIdx];
    const w = normalizeWallet(base.wallet);
    let usd = 0;
    if (mode === 'all') {
      if (w.usd <= 0) return { ok: false, error: 'Balance is already 0.' };
    } else if (mode === 'amount') {
      const n = r2(Number(String(amount).replace(',', '.')));
      if (!Number.isFinite(n) || n <= 0) return { ok: false, error: 'Enter a valid amount.' };
      if (n > walletAmount(w) + 0.004) return { ok: false, error: 'Amount is more than the balance (' + formatMoney(walletAmount(w), w.currency) + ').' };
      usd = Math.min(w.usd, n / RATES[w.currency]);
    } else {
      return { ok: false, error: 'Choose All or Amount.' };
    }
    const opId = 'op_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7);
    const newUsd = mode === 'all' ? 0 : Math.max(0, w.usd - usd);
    if (idx !== -1) {
      users[idx].wallet = { currency: w.currency, usd: newUsd, lastOp: opId };
      writeUsers(users);
    }
    if (rIdx !== -1) remoteUsers[rIdx].wallet = { currency: w.currency, usd: newUsd, lastOp: w.lastOp };
    adminCall({ action: 'wallet', id: userId, op: { id: opId, mode: mode, usd: usd } }).catch(() => {});
    return { ok: true };
  }

  function adminSetNickname(userId, newNick) {
    const denied = requireAdmin();
    if (denied) return denied;
    const cleanName = String(newNick || '').trim();
    if (!/^[A-Za-z0-9_-]{3,20}$/.test(cleanName)) {
      return { ok: false, error: 'Nickname: 3-20 English characters (letters, numbers, _, -).' };
    }
    if (isNickTaken(cleanName, userId)) {
      return { ok: false, error: 'This nickname is already taken.' };
    }
    const users = readUsers();
    const idx = users.findIndex((u) => u.id === userId);
    const rIdx = findRemote(userId);
    if (idx === -1 && rIdx === -1) return { ok: false, error: 'Account not found.' };
    if (idx !== -1) {
      users[idx].name = cleanName;
      writeUsers(users);
    }
    if (rIdx !== -1) remoteUsers[rIdx].name = cleanName;
    adminCall({ action: 'edit', id: userId, name: cleanName }).catch(() => {});
    return { ok: true };
  }

  window.SW_DB = {
    isNickTaken,
    registerUser,
    loginUser,
    checkCredentials,
    logoutUser,
    getCurrentUser,
    updateUserNickname,
    updateUserPassword,
    updateUserUpgraderData,
    CURRENCIES,
    RATES,
    getWallet,
    topUp,
    setWalletCurrency,
    reduceOwnBalance,
    formatMoney,
    getRating,
    getWinRate,
    isAdmin,
    searchPlayers,
    searchPlayersAll,
    isNickTakenServer,
    deleteOwnAccount,
    isAdminEmail,
    resetAdminOnce,
    loginVerified,
    loginAdminVerified,
    hasAccountWithEmail,
    provisionOwner,
    adminRefreshRemote,
    getRemoteStatus,
    getRemoteError,
    setAdminToken,
    adminListUsers,
    adminDeleteUser,
    adminSetPassword,
    adminSetNickname,
    adminReduceBalance,
    DEFAULT_INVENTORY
  };

  // При каждом открытии сайта отправляем аккаунты этого браузера на сервер
  scheduleSync();
})();