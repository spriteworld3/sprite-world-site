// Общий скрипт для главной и профиля:
// 1) поиск игроков по нику (как на YouTube) в верхней панели
// 2) ссылка "Admin" в меню — только для владельца
(function () {
  const scriptUrl = document.currentScript ? document.currentScript.src : location.href;

  // ---------- Стили (вшиты, чтобы не зависеть от пути) ----------
  const css = `
    .sw-search { position: relative; flex: 1; max-width: 520px; margin: 0 16px; min-width: 0; }
    .sw-search-form { display: flex; }
    .sw-search-input {
      flex: 1; min-width: 0; height: 38px; padding: 0 16px;
      background: #0d1017; color: #fff; font-size: 14px;
      border: 1px solid #35415e; border-right: none;
      border-radius: 20px 0 0 20px; outline: none;
    }
    .sw-search-input:focus { border-color: #facc15; }
    .sw-search-btn {
      width: 56px; height: 38px; cursor: pointer; font-size: 15px;
      background: #1a2030; color: #e2e8f0; border: 1px solid #35415e;
      border-radius: 0 20px 20px 0;
    }
    .sw-search-btn:hover { background: #252d42; }
    .sw-search-dd {
      display: none; position: absolute; top: 44px; left: 0; right: 0; z-index: 50;
      background: #151821; border: 1px solid #2a3246; border-radius: 12px;
      padding: 6px; box-shadow: 0 10px 30px rgba(0,0,0,0.5);
    }
    .sw-search-dd.open { display: block; }
    .sw-search-item {
      width: 100%; display: flex; align-items: center; gap: 10px;
      padding: 8px 10px; border: none; border-radius: 8px; cursor: pointer;
      background: transparent; color: #fff; font-size: 14px; text-align: left;
    }
    .sw-search-item:hover, .sw-search-item.hl { background: #1c2231; }
    .sw-search-ava, .sw-pl-ava {
      border-radius: 50%; background: linear-gradient(135deg, #ef4444, #facc15);
      color: #141414; font-weight: 900; display: inline-flex;
      align-items: center; justify-content: center; flex-shrink: 0;
    }
    .sw-search-ava { width: 28px; height: 28px; font-size: 13px; }
    .sw-search-name { font-weight: bold; }
    .sw-search-empty { padding: 10px; color: #94a3b8; font-size: 13px; }

    .sw-pl-overlay {
      display: none; position: fixed; inset: 0; z-index: 100; padding: 16px;
      background: rgba(0,0,0,0.65); align-items: center; justify-content: center;
    }
    .sw-pl-overlay.show { display: flex; }
    .sw-pl-card {
      width: 100%; max-width: 440px; background: #151821; color: #fff;
      border: 1px solid #252b3b; border-radius: 14px; padding: 24px;
      display: flex; flex-direction: column; gap: 16px;
    }
    .sw-pl-head { display: flex; align-items: center; gap: 14px; }
    .sw-pl-ava { width: 56px; height: 56px; font-size: 24px; }
    .sw-pl-name { font-size: 22px; font-weight: 800; word-break: break-all; }
    .sw-pl-owner {
      display: inline-block; margin-left: 8px; font-size: 11px; font-weight: 800;
      padding: 2px 7px; border-radius: 6px; vertical-align: middle;
      color: #facc15; background: rgba(250,204,21,0.12); border: 1px solid rgba(250,204,21,0.35);
    }
    .sw-pl-sub { color: #94a3b8; font-size: 12px; margin-top: 2px; }
    .sw-pl-stats { display: grid; grid-template-columns: repeat(2, 1fr); gap: 12px; }
    .sw-pl-stat { background: #10131b; border: 1px solid #262e40; border-radius: 10px; padding: 12px; }
    .sw-pl-stat-lbl { font-size: 11px; color: #94a3b8; margin-bottom: 4px; }
    .sw-pl-stat-val { font-size: 18px; font-weight: 800; color: #fde047; }
    .sw-pl-close {
      padding: 10px 16px; border-radius: 8px; border: none; cursor: pointer;
      background: #facc15; color: #1c1406; font-size: 13px; font-weight: 800;
    }
    .sw-topleft { display: flex; align-items: center; gap: 10px; flex-shrink: 0; }
    .sw-burger {
      width: 40px; height: 40px; flex-shrink: 0; padding: 0; cursor: pointer;
      display: inline-flex; flex-direction: column; align-items: center; justify-content: center; gap: 5px;
      background: #1a2030; border: 1px solid #35415e; border-radius: 10px;
    }
    .sw-burger:hover { background: #252d42; border-color: #facc15; }
    .sw-burger i { display: block; width: 20px; height: 2px; background: #e2e8f0; border-radius: 2px; }
    body .sw-shell { grid-template-columns: 1fr !important; }
    body .sw-sidebar {
      position: fixed; top: 0; left: 0; bottom: 0; z-index: 200;
      width: 285px; max-width: 85vw; overflow-y: auto;
      transform: translateX(-105%); transition: transform .22s ease;
      border-right: 1px solid #252b3b !important; border-bottom: none !important;
      padding-top: 70px !important;
    }
    body.sw-menu-open .sw-sidebar { transform: none; box-shadow: 8px 0 30px rgba(0,0,0,0.5); }
    .sw-menu-close {
      position: absolute; top: 12px; right: 12px; width: 38px; height: 38px; cursor: pointer;
      background: #1a2030; color: #e2e8f0; border: 1px solid #35415e; border-radius: 10px; font-size: 16px;
    }
    .sw-backdrop { display: none; position: fixed; inset: 0; z-index: 150; background: rgba(0,0,0,0.55); }
    body.sw-menu-open .sw-backdrop { display: block; }
    body.sw-menu-open { overflow: hidden; }

    .sw-pl-stat-btn { cursor: pointer; text-align: left; color: inherit; font: inherit; }
    .sw-pl-stat-btn:hover { border-color: #facc15; background: #161b27; }
    .sw-pl-stat-hint { font-size: 10px; color: #64748b; margin-top: 2px; }
    .sw-pl-inv-grid {
      display: grid; grid-template-columns: repeat(auto-fill, minmax(96px, 1fr)); gap: 10px;
      max-height: 55vh; overflow-y: auto;
    }
    .sw-pl-inv-item {
      background: #10131b; border: 1px solid #262e40; border-radius: 10px; padding: 8px;
      text-align: center; font-size: 12px; font-weight: bold;
    }
    .sw-pl-inv-item img { width: 100%; aspect-ratio: 1; object-fit: cover; border-radius: 8px; display: block; margin-bottom: 6px; }
    .sw-pl-inv-empty { color: #94a3b8; font-size: 13px; padding: 14px; text-align: center; }
    @media (max-width: 640px) {
      .sw-search { margin: 0 8px; }
      .sw-brand span:last-child { display: none; }
      .sw-search-btn { width: 44px; }
    }
  `;
  const styleEl = document.createElement('style');
  styleEl.textContent = css;
  document.head.appendChild(styleEl);

  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  }

  // ---------- Карточка игрока ----------
  const overlay = el('div', 'sw-pl-overlay');
  const card = el('div', 'sw-pl-card');
  overlay.appendChild(card);
  document.body.appendChild(overlay);

  function closePlayer() { overlay.classList.remove('show'); }
  overlay.addEventListener('click', (e) => { if (e.target === overlay) closePlayer(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closePlayer(); });

  function openPlayer(p) {
    card.innerHTML = '';

    const head = el('div', 'sw-pl-head');
    head.appendChild(el('div', 'sw-pl-ava', p.name.charAt(0).toUpperCase()));
    const info = el('div');
    const nameLine = el('div', 'sw-pl-name', p.name);
    if (p.isOwner) nameLine.appendChild(el('span', 'sw-pl-owner', 'Owner'));
    info.appendChild(nameLine);
    const reg = p.createdAt ? new Date(p.createdAt).toLocaleDateString() : '—';
    info.appendChild(el('div', 'sw-pl-sub', 'Registered: ' + reg));
    head.appendChild(info);
    card.appendChild(head);

    const rate = p.spinsCount > 0 ? Math.round((p.winsCount / p.spinsCount) * 100) + '%' : '—';
    const grid = el('div', 'sw-pl-stats');
    [
      ['Inventory Items', p.inventoryCount, true],
      ['Upgrades Spun', p.spinsCount],
      ['Wins', p.winsCount],
      ['Win Rate', rate]
    ].forEach(([lbl, val, clickable]) => {
      const box = el(clickable ? 'button' : 'div', 'sw-pl-stat' + (clickable ? ' sw-pl-stat-btn' : ''));
      if (clickable) {
        box.type = 'button';
        box.addEventListener('click', () => openInventory(p));
      }
      box.appendChild(el('div', 'sw-pl-stat-lbl', lbl));
      box.appendChild(el('div', 'sw-pl-stat-val', String(val)));
      if (clickable) box.appendChild(el('div', 'sw-pl-stat-hint', 'Tap to view inventory'));
      grid.appendChild(box);
    });
    card.appendChild(grid);

    const close = el('button', 'sw-pl-close', 'Close');
    close.type = 'button';
    close.addEventListener('click', closePlayer);
    card.appendChild(close);

    overlay.classList.add('show');
  }

  // ---------- Инвентарь игрока (только просмотр) ----------
  const RANK_NAMES = { sprite: 'Sprite', elite: 'Elite', legend: 'Legend', king: 'King', overlord: 'Overlord' };
  const RANK_TIER = { sprite: 1, elite: 2, legend: 3, king: 4, overlord: 5 };

  function openInventory(p) {
    card.innerHTML = '';

    const head = el('div', 'sw-pl-head');
    head.appendChild(el('div', 'sw-pl-ava', p.name.charAt(0).toUpperCase()));
    const info = el('div');
    info.appendChild(el('div', 'sw-pl-name', p.name));
    info.appendChild(el('div', 'sw-pl-sub', 'Inventory · ' + p.inventoryCount + ' item(s) · view only'));
    head.appendChild(info);
    card.appendChild(head);

    const items = (Array.isArray(p.inventory) ? p.inventory : [])
      .filter((id) => RANK_NAMES[id])
      .sort((a, b) => RANK_TIER[b] - RANK_TIER[a]);

    if (items.length === 0) {
      card.appendChild(el('div', 'sw-pl-inv-empty', 'Inventory is empty.'));
    } else {
      const grid = el('div', 'sw-pl-inv-grid');
      items.forEach((id) => {
        const box = el('div', 'sw-pl-inv-item');
        const img = document.createElement('img');
        img.src = new URL('assets/donates/' + id + '.jpg', scriptUrl).href;
        img.alt = RANK_NAMES[id];
        img.loading = 'lazy';
        box.appendChild(img);
        box.appendChild(el('div', '', RANK_NAMES[id]));
        grid.appendChild(box);
      });
      card.appendChild(grid);
    }

    const back = el('button', 'sw-pl-close', 'Back');
    back.type = 'button';
    back.addEventListener('click', () => openPlayer(p));
    card.appendChild(back);
    overlay.classList.add('show');
  }

  // ---------- Бургер-меню (три полоски) ----------
  function mountBurger() {
    const bar = document.querySelector('.sw-topbar');
    const side = document.querySelector('.sw-sidebar');
    if (!bar || !side || bar.querySelector('.sw-burger')) return;

    const left = el('div', 'sw-topleft');
    const burger = el('button', 'sw-burger');
    burger.type = 'button';
    burger.setAttribute('aria-label', 'Open menu');
    for (let i = 0; i < 3; i++) burger.appendChild(document.createElement('i'));
    left.appendChild(burger);
    const brand = bar.querySelector('.sw-brand');
    if (brand) left.appendChild(brand);
    bar.insertBefore(left, bar.firstChild);

    const backdrop = el('div', 'sw-backdrop');
    document.body.appendChild(backdrop);

    const closeBtn = el('button', 'sw-menu-close', '✕');
    closeBtn.type = 'button';
    closeBtn.setAttribute('aria-label', 'Close menu');
    side.appendChild(closeBtn);

    function setOpen(open) { document.body.classList.toggle('sw-menu-open', open); }
    burger.addEventListener('click', () => setOpen(!document.body.classList.contains('sw-menu-open')));
    closeBtn.addEventListener('click', () => setOpen(false));
    backdrop.addEventListener('click', () => setOpen(false));
    side.addEventListener('click', (e) => { if (e.target.closest('a')) setOpen(false); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') setOpen(false); });
  }

  // ---------- Строка поиска ----------
  // opts.source(query) -> [{ name, sub? }]; opts.onPick(item). Без opts — публичный поиск игроков.
  function mountSearch(opts) {
    const bar = document.querySelector('.sw-topbar');
    if (!bar || !window.SW_DB || bar.querySelector('.sw-search')) return;
    opts = opts || {};
    const source = opts.source || ((q) => window.SW_DB.searchPlayersAll(q, 6));
    const onPick = opts.onPick || openPlayer;
    const right = bar.querySelector('.sw-topbar-right');

    const wrap = el('div', 'sw-search');
    const form = el('form', 'sw-search-form');
    form.autocomplete = 'off';
    const input = el('input', 'sw-search-input');
    input.type = 'text';
    input.maxLength = opts.maxLength || 20;
    input.placeholder = opts.placeholder || 'Search player by nickname';
    input.setAttribute('aria-label', 'Search player by nickname');
    const btn = el('button', 'sw-search-btn', '🔍');
    btn.type = 'submit';
    btn.setAttribute('aria-label', 'Search');
    form.appendChild(input);
    form.appendChild(btn);

    const dd = el('div', 'sw-search-dd');
    wrap.appendChild(form);
    wrap.appendChild(dd);
    bar.insertBefore(wrap, right);

    let results = [];
    let hl = -1;

    function closeDd() { dd.classList.remove('open'); hl = -1; }

    function pick(p) {
      closeDd();
      input.value = p.name;
      onPick(p);
    }

    function renderDd(showEmpty) {
      dd.innerHTML = '';
      if (!input.value.trim()) { closeDd(); return; }
      if (results.length === 0) {
        if (!showEmpty) { closeDd(); return; }
        dd.appendChild(el('div', 'sw-search-empty', 'Player not found'));
        dd.classList.add('open');
        return;
      }
      results.forEach((p, i) => {
        const item = el('button', 'sw-search-item' + (i === hl ? ' hl' : ''));
        item.type = 'button';
        item.appendChild(el('span', 'sw-search-ava', p.name.charAt(0).toUpperCase()));
        item.appendChild(el('span', 'sw-search-name', p.name));
        if (p.sub) { const sub = el('span', '', p.sub); sub.style.cssText = 'color:#94a3b8;font-size:12px;margin-left:auto;'; item.appendChild(sub); }
        item.addEventListener('click', () => pick(p));
        dd.appendChild(item);
      });
      dd.classList.add('open');
    }

    let seq = 0;
    function refresh(showEmpty) {
      const my = ++seq;
      const r = source(input.value);
      if (r && typeof r.then === 'function') {
        return r.then((list) => {
          if (my !== seq) return;
          results = list || [];
          renderDd(showEmpty);
        }).catch(() => {});
      }
      results = r || [];
      renderDd(showEmpty);
      return Promise.resolve();
    }

    input.addEventListener('input', () => { hl = -1; refresh(false); });
    input.addEventListener('focus', () => refresh(false));
    input.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown' && results.length) {
        e.preventDefault(); hl = (hl + 1) % results.length; renderDd(false);
      } else if (e.key === 'ArrowUp' && results.length) {
        e.preventDefault(); hl = (hl - 1 + results.length) % results.length; renderDd(false);
      } else if (e.key === 'Escape') {
        closeDd();
      }
    });

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      refresh(true).then(() => {
        if (results.length === 0) return;
        // Enter: выбранный стрелками, иначе лучший результат
        pick(results[hl >= 0 ? hl : 0]);
      });
    });

    document.addEventListener('click', (e) => { if (!wrap.contains(e.target)) closeDd(); });
  }

  // ---------- Ссылка Admin для владельца ----------
  // Работает на всех страницах: и в новой (.sw-nav-list), и в старой (.menu-list) раскладке
  function mountAdminLink() {
    if (!window.SW_DB || !window.SW_DB.isAdmin()) return;
    // Уже есть (страница админки). Vercel «clean URLs» может переписать href="admin.html" в "admin",
    // поэтому проверяем и по адресу без .html, и по тексту ссылки.
    const exists = Array.prototype.some.call(document.querySelectorAll('.sw-nav-link, .menu-link'), function (a) {
      const href = (a.getAttribute('href') || '').split(/[?#]/)[0];
      return /(^|\/)admin(\.html)?$/.test(href) || /^\s*Admin\b/.test(a.textContent);
    });
    if (exists) return;
    const href = new URL('pages/admin/admin.html', scriptUrl).href;
    const swList = document.querySelector('.sw-nav-list');
    if (swList) {
      const a = el('a', 'sw-nav-link');
      a.href = href;
      a.appendChild(el('span', '', 'Admin'));
      a.appendChild(el('span', 'sw-badge badge-ready', 'Owner'));
      swList.appendChild(a);
      return;
    }
    const oldList = document.querySelector('.menu-list');
    if (oldList) {
      const li = document.createElement('li');
      const a = el('a', 'menu-link');
      a.href = href;
      a.appendChild(el('span', '', 'Admin'));
      a.appendChild(el('span', 'tag-ok', 'Owner'));
      li.appendChild(a);
      oldList.appendChild(li);
    }
  }

  // Публичный поиск — только на Home и Profile (в админке свой поиск, на остальных вкладках поиска нет)
  const lastSeg = (location.pathname.split('/').pop() || '').toLowerCase();
  if (['', 'uk', 'ru', 'index', 'index.html', 'profile', 'profile.html'].indexOf(lastSeg) !== -1) mountSearch();
  window.SW_mountSearch = mountSearch;
  mountBurger();
  mountAdminLink();
})();
