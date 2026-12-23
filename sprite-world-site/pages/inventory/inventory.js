(function () {
  const RANKS = {
    sprite:   { name: 'Sprite',   code: 'S', tier: 1 },
    elite:    { name: 'Elite',    code: 'E', tier: 2 },
    legend:   { name: 'Legend',   code: 'L', tier: 3 },
    king:     { name: 'King',     code: 'K', tier: 4 },
    overlord: { name: 'Overlord', code: 'O', tier: 5 }
  };

  const DB = window.SW_DB;
  let user = DB && DB.getCurrentUser ? DB.getCurrentUser() : null;

  const authBtn = document.getElementById('topAuthBtn');
  const logoutBtn = document.getElementById('topLogoutBtn');
  const guestCard = document.getElementById('guestCard');
  const invCard = document.getElementById('invCard');

  if (!user) {
    if (authBtn) authBtn.style.display = 'inline-block';
    if (logoutBtn) logoutBtn.style.display = 'none';
    guestCard.style.display = 'flex';
    invCard.style.display = 'none';
    return;
  }

  if (authBtn) authBtn.style.display = 'none';
  if (logoutBtn) {
    logoutBtn.style.display = 'inline-block';
    logoutBtn.addEventListener('click', function () {
      DB.logoutUser();
      location.href = '../../index.html';
    });
  }
  guestCard.style.display = 'none';
  invCard.style.display = 'flex';

  function renderSidebar() {
    const wr = DB.getWinRate(user);
    document.getElementById('invRating').textContent = wr.spins > 0 ? wr.percent + '%' : '—';
  }

  const grid = document.getElementById('invGrid');
  const msg = document.getElementById('invMsg');
  const countEl = document.getElementById('invCount');
  let selected = null;

  function getInv() {
    const upg = user.upgrader || {};
    return Array.isArray(upg.inventory) ? upg.inventory : [];
  }

  function say(text, ok) {
    msg.textContent = text;
    msg.className = 'sw-nick-msg ' + (ok ? 'ok' : 'err');
  }

  function sell(realIndex) {
    const inv = getInv();
    const rankId = inv[realIndex];
    if (rankId === undefined) return;
    const updated = DB.updateUserUpgraderData(function (prev) {
      const next = Array.isArray(prev.inventory) ? prev.inventory.slice() : [];
      next.splice(realIndex, 1);
      return {
        inventory: next,
        spinsCount: Number(prev.spinsCount) || 0,
        winsCount: Number(prev.winsCount) || 0
      };
    });
    if (updated) user = updated;
    selected = null;
    const r = RANKS[rankId];
    say('Sold ' + (r ? r.name : rankId) + '.', true);
    render();
  }

  function withdraw() {
    say('Withdraw is not working yet.', false);
  }

  function render() {
    const inv = getInv();
    countEl.textContent = String(inv.length);
    renderSidebar();
    grid.innerHTML = '';

    if (inv.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'inv-empty';
      empty.innerHTML = 'Your inventory is empty. Get ranks in the <a href="../upgrader/upgrader.html">Upgrader</a>.';
      grid.appendChild(empty);
      return;
    }

    inv
      .map(function (id, i) { return { id: id, i: i, tier: (RANKS[id] || {}).tier || 0 }; })
      .sort(function (a, b) { return b.tier - a.tier; })
      .forEach(function (it) {
        const r = RANKS[it.id];
        if (!r) return;
        const tile = document.createElement('div');
        tile.className = 'inv-item rank-' + it.id + (selected === it.i ? ' selected' : '');
        tile.setAttribute('role', 'button');
        tile.tabIndex = 0;

        const imgBox = document.createElement('div');
        imgBox.className = 'inv-img-box';

        const img = document.createElement('img');
        img.className = 'inv-img';
        img.src = '../../assets/donates/' + it.id + '.jpg';
        img.alt = r.name;
        img.loading = 'lazy';
        imgBox.appendChild(img);

        const nm = document.createElement('div');
        nm.className = 'inv-name';
        nm.textContent = r.name;
        const meta = document.createElement('div');
        meta.className = 'inv-meta';
        meta.textContent = '1x';
        tile.appendChild(imgBox);
        tile.appendChild(nm);
        tile.appendChild(meta);

        if (selected === it.i) {
          const act = document.createElement('div');
          act.className = 'inv-actions';
          const sellBtn = document.createElement('button');
          sellBtn.type = 'button';
          sellBtn.className = 'inv-sell';
          sellBtn.textContent = 'Sell';
          sellBtn.addEventListener('click', function (e) { e.stopPropagation(); sell(it.i); });
          const wdBtn = document.createElement('button');
          wdBtn.type = 'button';
          wdBtn.className = 'inv-withdraw';
          wdBtn.textContent = 'Withdraw';
          wdBtn.addEventListener('click', function (e) { e.stopPropagation(); withdraw(); });
          act.appendChild(sellBtn);
          act.appendChild(wdBtn);
          tile.appendChild(act);
        }

        function toggle() {
          selected = selected === it.i ? null : it.i;
          msg.textContent = '';
          render();
        }
        tile.addEventListener('click', toggle);
        tile.addEventListener('keydown', function (e) {
          if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); }
        });
        grid.appendChild(tile);
      });
  }

  render();

  window.addEventListener('pageshow', function (e) {
    if (e.persisted) location.reload();
  });
})();