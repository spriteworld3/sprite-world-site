// Баланс і кнопка Top Up (Home + Profile).
// Підключати після db/sw-db.js. Монтується у елементи з id="swWalletMount" (кнопка + лічильник)
// і id="swWalletStat" (поле "Balance" у статистиці профілю).
(function () {
  const DB = window.SW_DB;
  if (!DB || typeof DB.getWallet !== 'function') return;

  const css = `
    .sw-wallet { display:flex; align-items:center; justify-content:center; gap:12px; flex-wrap:wrap; margin-top:16px; }
    .sw-wallet-balance { display:inline-flex; align-items:center; gap:8px; height:38px; padding:0 14px;
      background:#0d1017; border:1px solid #35415e; border-radius:10px; color:#fde047; font-weight:800; font-size:14px; }
    .sw-wallet-balance small { color:#94a3b8; font-weight:600; font-size:11px; letter-spacing:.4px; text-transform:uppercase; }
    .sw-topup-btn { height:38px; padding:0 18px; border:none; border-radius:10px; cursor:pointer; font-weight:800; font-size:13px;
      background:linear-gradient(90deg,#facc15 0%,#fde047 50%,#eab308 100%); color:#1c1406; }
    .sw-topup-btn:hover { filter:brightness(1.06); }
    .sw-cur-select { height:30px; background:#0d1017; color:#fff; border:1px solid #35415e; border-radius:8px; padding:0 6px; font-size:12px; cursor:pointer; }
    .sw-topup-overlay { position:fixed; inset:0; z-index:200; background:rgba(0,0,0,.65); display:none; align-items:center; justify-content:center; padding:16px; }
    .sw-topup-overlay.open { display:flex; }
    .sw-topup-modal { width:100%; max-width:380px; background:#151821; border:1px solid #2a3246; border-radius:14px; padding:22px; color:#fff; display:flex; flex-direction:column; gap:12px; }
    .sw-topup-modal h2 { font-size:20px; }
    .sw-topup-lbl { font-size:12px; color:#94a3b8; margin-bottom:-6px; }
    .sw-cur-row { display:flex; gap:8px; }
    .sw-cur-opt { flex:1; height:38px; border-radius:8px; border:1px solid #35415e; background:#0d1017; color:#e2e8f0; font-weight:700; cursor:pointer; }
    .sw-cur-opt.active { border-color:#facc15; color:#fde047; background:#1c1a0e; }
    .sw-topup-input { height:40px; padding:0 12px; background:#0d1017; color:#fff; border:1px solid #35415e; border-radius:8px; font-size:15px; outline:none; }
    .sw-topup-input:focus { border-color:#facc15; }
    .sw-topup-actions { display:flex; gap:8px; }
    .sw-topup-cancel { height:38px; padding:0 14px; border-radius:10px; border:1px solid #35415e; background:#1a2030; color:#e2e8f0; cursor:pointer; }
    .sw-del-bal { display:flex; flex-direction:column; gap:6px; margin-top:10px; }
    .sw-del-btn2 { height:30px; border-radius:8px; border:1px solid #592b33; background:#2b1d22; color:#ff7b7b; font-weight:700; font-size:12px; cursor:pointer; }
    .sw-topup-msg { min-height:16px; font-size:13px; }
    .sw-topup-msg.err { color:#f87171; } .sw-topup-msg.ok { color:#4ade80; }
  `;
  const st = document.createElement('style');
  st.textContent = css;
  document.head.appendChild(st);

  const CUR = DB.CURRENCIES;
  const codes = Object.keys(CUR);
  let chosen = 'USD';

  // ---- модальне вікно ----
  const overlay = document.createElement('div');
  overlay.className = 'sw-topup-overlay';
  overlay.innerHTML =
    '<form class="sw-topup-modal" autocomplete="off">' +
    '<h2>Top Up</h2>' +
    '<div class="sw-topup-lbl">Currency</div>' +
    '<div class="sw-cur-row">' +
    codes.map((c) => '<button type="button" class="sw-cur-opt" data-cur="' + c + '">' + c + '</button>').join('') +
    '</div>' +
    '<div class="sw-topup-lbl">Amount</div>' +
    '<input class="sw-topup-input" type="text" inputmode="decimal" placeholder="Enter amount" maxlength="10" />' +
    '<div class="sw-topup-msg"></div>' +
    '<div class="sw-topup-actions"><button type="submit" class="sw-topup-btn">Top Up</button>' +
    '<button type="button" class="sw-topup-cancel">Cancel</button></div>' +
    '</form>';
  document.body.appendChild(overlay);
  const form = overlay.querySelector('form');
  const input = overlay.querySelector('.sw-topup-input');
  const msg = overlay.querySelector('.sw-topup-msg');

  function paintChoice() {
    overlay.querySelectorAll('.sw-cur-opt').forEach((b) => b.classList.toggle('active', b.dataset.cur === chosen));
  }
  overlay.querySelectorAll('.sw-cur-opt').forEach((b) =>
    b.addEventListener('click', () => { chosen = b.dataset.cur; paintChoice(); input.focus(); })
  );
  input.addEventListener('input', () => {
    const v = input.value.replace(/[^0-9.,]/g, '');
    if (v !== input.value) input.value = v;
  });
  function closeModal() { overlay.classList.remove('open'); }
  overlay.querySelector('.sw-topup-cancel').addEventListener('click', closeModal);
  overlay.addEventListener('click', (e) => { if (e.target === overlay) closeModal(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeModal(); });

  function openModal() {
    if (!DB.getCurrentUser()) {
      location.href = (document.body.dataset.authPath || 'auth/auth.html');
      return;
    }
    const w = DB.getWallet();
    chosen = w ? w.currency : 'USD';
    paintChoice();
    input.value = '';
    msg.textContent = '';
    msg.className = 'sw-topup-msg';
    overlay.classList.add('open');
    input.focus();
  }

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const res = DB.topUp(chosen, input.value);
    if (!res.ok) {
      msg.textContent = res.error;
      msg.className = 'sw-topup-msg err';
      return;
    }
    msg.textContent = 'Added ' + DB.formatMoney(input.value.replace(',', '.'), chosen) + '!';
    msg.className = 'sw-topup-msg ok';
    renderAll();
    setTimeout(closeModal, 700);
  });

  // ---- виведення ----
  function renderAll() {
    const w = DB.getWallet();
    document.querySelectorAll('[data-sw-balance]').forEach((el) => {
      el.textContent = w ? DB.formatMoney(w.amount, w.currency) : '—';
    });
    document.querySelectorAll('.sw-cur-select').forEach((sel) => { if (w) sel.value = w.currency; });
  }

  function buildSelect() {
    const sel = document.createElement('select');
    sel.className = 'sw-cur-select';
    sel.title = 'Change currency';
    sel.innerHTML = codes.map((c) => '<option value="' + c + '">' + c + '</option>').join('');
    sel.addEventListener('change', () => { DB.setWalletCurrency(sel.value); renderAll(); });
    return sel;
  }

  const mount = document.getElementById('swWalletMount');
  if (mount) {
    mount.className = 'sw-wallet';
    const bal = document.createElement('div');
    bal.className = 'sw-wallet-balance';
    bal.innerHTML = '<small>Balance</small><span data-sw-balance>—</span>';
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'sw-topup-btn';
    btn.textContent = 'Top Up';
    btn.addEventListener('click', openModal);
    mount.appendChild(bal);
    mount.appendChild(btn);
  }

  const stat = document.getElementById('swWalletStat');
  if (stat) {
    stat.innerHTML = '<div class="sw-stat-lbl">Balance</div>' +
      '<div class="sw-stat-val" data-sw-balance>—</div>';
    const sel = buildSelect();
    sel.style.marginTop = '8px';
    stat.appendChild(sel);

    // Видалення балансу: All або Amount (при Amount з'являється рядок)
    const del = document.createElement('div');
    del.className = 'sw-del-bal';
    del.innerHTML =
      '<select class="sw-cur-select sw-del-mode"><option value="">Delete balance…</option><option value="all">All</option><option value="amount">Amount</option></select>' +
      '<input class="sw-topup-input sw-del-amt" type="text" inputmode="decimal" maxlength="12" placeholder="How much to take" style="display:none;height:32px;font-size:13px;" />' +
      '<button type="button" class="sw-del-btn2">Delete balance</button>' +
      '<div class="sw-topup-msg"></div>';
    stat.appendChild(del);
    const mode = del.querySelector('.sw-del-mode');
    const amt = del.querySelector('.sw-del-amt');
    const dmsg = del.querySelector('.sw-topup-msg');
    mode.addEventListener('change', () => {
      amt.style.display = mode.value === 'amount' ? '' : 'none';
      if (mode.value === 'amount') amt.focus();
    });
    amt.addEventListener('input', () => {
      const v = amt.value.replace(/[^0-9.,]/g, '');
      if (v !== amt.value) amt.value = v;
    });
    del.querySelector('.sw-del-btn2').addEventListener('click', () => {
      const res = DB.reduceOwnBalance(mode.value, amt.value);
      dmsg.textContent = res.ok ? 'Balance updated.' : res.error;
      dmsg.className = 'sw-topup-msg ' + (res.ok ? 'ok' : 'err');
      if (res.ok) { mode.value = ''; amt.value = ''; amt.style.display = 'none'; renderAll(); }
    });
  }

  renderAll();
})();
