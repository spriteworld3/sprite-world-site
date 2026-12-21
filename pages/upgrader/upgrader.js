const RANKS = [
  { id: 'sprite', name: 'Sprite', code: 'S', tier: 1 },
  { id: 'elite', name: 'Elite', code: 'E', tier: 2 },
  { id: 'legend', name: 'Legend', code: 'L', tier: 3 },
  { id: 'king', name: 'King', code: 'K', tier: 4 },
  { id: 'overlord', name: 'Overlord', code: 'O', tier: 5 }
];

// Точні базові шанси для 1 предмета в ставці (назва_ставки -> { ціль: шанс })
const SINGLE_STAKE_CHANCES = {
  sprite: {
    elite: 30,
    legend: 15,
    king: 7,
    overlord: 3
  },
  elite: {
    legend: 30,
    king: 15,
    overlord: 7
  },
  legend: {
    king: 30,
    overlord: 15
  },
  king: {
    overlord: 30
  }
};

// Точні шанси для 2 різних предметів у ставці (відсортований ключ "rank1+rank2" -> { ціль: шанс })
const PAIR_STAKE_CHANCES = {
  'sprite+elite': {
    legend: 45,
    king: 22,
    overlord: 10
  },
  'sprite+legend': {
    king: 37,
    overlord: 18
  },
  'sprite+king': {
    overlord: 33
  },
  'elite+legend': {
    king: 45,
    overlord: 22
  },
  'elite+king': {
    overlord: 37
  },
  'legend+king': {
    overlord: 45
  }
};

let inventoryItems = [];
let stakeItems = [];

let selectedTargetId = 'elite';
let manualTargetOverride = false;
let currentAngle = 0;
let isSpinning = false;
let contextTargetIndex = null;

function getRankThemeClass(rankOrId) {
  const id = typeof rankOrId === 'string' ? rankOrId : rankOrId?.id;
  return id ? `rank-theme-${id}` : '';
}

function getRankImageSrc(rankOrId) {
  const id = typeof rankOrId === 'string' ? rankOrId : rankOrId?.id;
  return id ? `../../assets/donates/${id}.jpg` : '';
}

function renderRankIconHtml(rank, extraClass = '') {
  if (!rank) {
    return `<div class="rank-square-icon ${extraClass}">—</div>`;
  }
  const src = getRankImageSrc(rank.id);
  const themeClass = getRankThemeClass(rank.id);
  return `
    <div class="rank-img-box ${themeClass} ${extraClass}">
      <img src="${src}" alt="${rank.name}" class="rank-img" loading="lazy" />
    </div>
  `;
}

function isLoggedInUser() {
  return Boolean(
    window.SW_DB &&
    typeof window.SW_DB.getCurrentUser === 'function' &&
    window.SW_DB.getCurrentUser()
  );
}

function loadSavedInventory() {
  if (window.SW_UPG_SYNC && typeof window.SW_UPG_SYNC.loadInventory === 'function') {
    const loaded = window.SW_UPG_SYNC.loadInventory();
    inventoryItems = Array.isArray(loaded) ? loaded.slice() : [];
  } else {
    inventoryItems = [];
  }
}

function persistInventory(wonFlag, isSpin) {
  if (!isLoggedInUser()) return;
  if (window.SW_UPG_SYNC && typeof window.SW_UPG_SYNC.saveInventory === 'function') {
    const toSave = inventoryItems.concat(stakeItems);
    window.SW_UPG_SYNC.saveInventory(toSave, Boolean(wonFlag), Boolean(isSpin));
  }
}

const spinAudio = new Audio('../../sounds/tick.mp3');
spinAudio.volume = 1.0;

function playTickSound() {
  try {
    spinAudio.pause();
    spinAudio.currentTime = 0;
    spinAudio.volume = 1.0;
    spinAudio.play().catch(() => {});
  } catch (_) {}
}

function stopTickSound() {
  try {
    spinAudio.pause();
    spinAudio.currentTime = 0;
  } catch (_) {}
}

function playResultSound(fileName, volume = 1.0) {
  try {
    const audio = new Audio(`../../sounds/${fileName}`);
    audio.volume = Math.min(1, Math.max(0, volume));
    audio.play().catch(() => {});
  } catch (_) {}
}

function playWinSound() {
  playResultSound('win.mp3', 1.0);
}

function playLoseSound() {
  playResultSound('lose.mp3', 1.0);
}

const stakeBoxEl = document.getElementById('stakeBox');
const targetBoxEl = document.getElementById('targetBox');
const targetSquaresGridEl = document.getElementById('targetSquaresGrid');
const wheelRingEl = document.getElementById('wheelRing');
const spinnerArmEl = document.getElementById('spinnerArm');
const wheelChanceValEl = document.getElementById('wheelChanceVal');
const spinBtnEl = document.getElementById('spinBtn');
const spinStatusEl = document.getElementById('spinStatus');
const inventoryGridEl = document.getElementById('inventoryGrid');
const freeShopGridEl = document.getElementById('freeShopGrid');
freeShopGridEl.classList.add('inventory-scroll-grid');
targetSquaresGridEl.classList.add('inventory-scroll-grid');

const wheelCenterEl = wheelChanceValEl ? wheelChanceValEl.parentElement : null;
if (wheelCenterEl) {
  Array.from(wheelCenterEl.childNodes).forEach(node => {
    if (node !== wheelChanceValEl) {
      node.remove();
    }
  });
}

let wheelChanceLabelEl = null;
if (wheelCenterEl) {
  wheelChanceLabelEl = document.createElement('div');
  wheelChanceLabelEl.id = 'wheelChanceLabel';
  wheelChanceLabelEl.className = 'wheel-chance-lbl';
  wheelChanceLabelEl.textContent = 'no chance';
  wheelCenterEl.appendChild(wheelChanceLabelEl);
}

if (wheelRingEl) {
  wheelRingEl.querySelectorAll('.wheel-scale-tag').forEach(el => el.remove());
  const tags = [
    { cls: 'wheel-scale-bottom', text: '0%' },
    { cls: 'wheel-scale-left', text: '50%' },
    { cls: 'wheel-scale-right', text: '50%' },
    { cls: 'wheel-scale-top', text: '100%' }
  ];
  tags.forEach(t => {
    const span = document.createElement('span');
    span.className = `wheel-scale-tag ${t.cls}`;
    span.textContent = t.text;
    wheelRingEl.appendChild(span);
  });
}

const ctxMenuEl = document.createElement('div');
ctxMenuEl.className = 'inv-context-menu';
ctxMenuEl.innerHTML = `<button type="button" id="ctxDeleteBtn" class="inv-ctx-btn">Delete</button>`;
document.body.appendChild(ctxMenuEl);
const ctxDeleteBtnEl = document.getElementById('ctxDeleteBtn');

const resultOverlayEl = document.createElement('div');
resultOverlayEl.className = 'result-modal-overlay';
resultOverlayEl.innerHTML = `
  <div id="resultModalCard" class="result-modal-card">
    <div id="resultBadge" class="result-banner-badge"></div>
    <div id="resultTitle" class="result-modal-title"></div>
    <div id="resultMain" class="result-modal-main"></div>
    <div id="resultSub" class="result-modal-sub"></div>
    <button type="button" id="resultCloseBtn" class="result-modal-btn">OK</button>
  </div>
`;
document.body.appendChild(resultOverlayEl);
const resultCardEl = document.getElementById('resultModalCard');
const resultBadgeEl = document.getElementById('resultBadge');
const resultTitleEl = document.getElementById('resultTitle');
const resultMainEl = document.getElementById('resultMain');
const resultSubEl = document.getElementById('resultSub');
const resultCloseBtnEl = document.getElementById('resultCloseBtn');

function getChanceLabel(chance) {
  if (chance <= 0) return 'no chance';
  if (chance >= 60) return 'high chance';
  if (chance >= 25) return 'medium chance';
  return 'low chance';
}

function getRankById(id) {
  return RANKS.find(r => r.id === id) || null;
}

function getSortedStakeIds() {
  return stakeItems
    .slice()
    .sort((a, b) => (getRankById(a)?.tier || 0) - (getRankById(b)?.tier || 0));
}

function calculateChanceForTarget(targetId) {
  if (!targetId || stakeItems.length === 0) return 0;
  const targetRank = getRankById(targetId);
  if (!targetRank) return 0;

  const sorted = getSortedStakeIds();
  const maxStakeTier = Math.max(...sorted.map(id => getRankById(id)?.tier || 0));
  if (targetRank.tier <= maxStakeTier) return 0;

  if (sorted.length === 1) {
    const base = SINGLE_STAKE_CHANCES[sorted[0]]?.[targetId];
    return typeof base === 'number' ? base : 0;
  }

  if (sorted.length === 2) {
    const [firstId, secondId] = sorted;

    if (firstId === 'king' && secondId === 'king' && targetId === 'overlord') {
      return 65;
    }

    if (firstId === secondId) {
      const singleBase = SINGLE_STAKE_CHANCES[firstId]?.[targetId];
      if (typeof singleBase === 'number') {
        return Math.min(95, singleBase * 2);
      }
      return 0;
    }

    const pairKey = `${firstId}+${secondId}`;
    const pairExact = PAIR_STAKE_CHANCES[pairKey]?.[targetId];
    if (typeof pairExact === 'number') {
      return pairExact;
    }

    const c1 = SINGLE_STAKE_CHANCES[firstId]?.[targetId] || 0;
    const c2 = SINGLE_STAKE_CHANCES[secondId]?.[targetId] || 0;
    const sum = c1 + c2;
    return sum > 0 ? Math.min(95, Math.round(sum * 0.75)) : 0;
  }

  return 0;
}

function getAllowedTargets() {
  if (stakeItems.length === 0) {
    return RANKS.filter(r => r.id !== 'sprite');
  }
  const maxStakeTier = Math.max(...stakeItems.map(id => getRankById(id)?.tier || 0));
  return RANKS.filter(r => r.tier > maxStakeTier);
}

function syncTargetAutomatic() {
  const allowed = getAllowedTargets();
  if (allowed.length === 0) {
    selectedTargetId = null;
    return;
  }

  if (!manualTargetOverride || !allowed.some(r => r.id === selectedTargetId)) {
    selectedTargetId = allowed[0].id;
    manualTargetOverride = false;
  }
}

function calculateChance() {
  return calculateChanceForTarget(selectedTargetId);
}

function hideContextMenu() {
  ctxMenuEl.classList.remove('open');
  contextTargetIndex = null;
}

function openContextMenu(e, invIndex) {
  e.preventDefault();
  if (isSpinning) return;
  contextTargetIndex = invIndex;

  const menuW = 130;
  const menuH = 44;
  const x = Math.min(window.innerWidth - menuW - 8, Math.max(8, e.clientX));
  const y = Math.min(window.innerHeight - menuH - 8, Math.max(8, e.clientY));

  ctxMenuEl.style.left = x + 'px';
  ctxMenuEl.style.top = y + 'px';
  ctxMenuEl.classList.add('open');
}

function showWinModal(rankName) {
  resultCardEl.classList.remove('lose-card');
  resultBadgeEl.textContent = 'Upgrade Success';
  resultTitleEl.textContent = 'Congratulations!';
  resultMainEl.textContent = rankName;
  resultSubEl.textContent = 'Added straight to your Inventory';
  resultCloseBtnEl.textContent = 'Awesome';
  resultOverlayEl.classList.add('show');
}

function showLoseModal(targetName) {
  resultCardEl.classList.add('lose-card');
  resultBadgeEl.textContent = 'Upgrade Failed';
  resultTitleEl.textContent = 'You Lost!';
  resultMainEl.textContent = `Target: ${targetName}`;
  resultSubEl.textContent = 'Your staked ranks were lost';
  resultCloseBtnEl.textContent = 'Try Again';
  resultOverlayEl.classList.add('show');
}

function hideResultModal() {
  resultOverlayEl.classList.remove('show');
}

function addFreeRank(rankId) {
  if (isSpinning) return;
  hideContextMenu();
  inventoryItems.push(rankId);
  persistInventory(false);
  setStatus('Added to Inventory for free', 'st-info');
  renderAll();
}

function clickInventoryAt(invIndex) {
  if (isSpinning) return;
  hideContextMenu();
  if (invIndex < 0 || invIndex >= inventoryItems.length) return;

  if (stakeItems.length >= 2) {
    setStatus('Maximum 2 ranks in Your Stake', 'st-lose');
    return;
  }

  const [pickedId] = inventoryItems.splice(invIndex, 1);
  stakeItems.push(pickedId);
  manualTargetOverride = false;
  syncTargetAutomatic();
  setStatus('Added to Your Stake', 'st-info');
  renderAll();
}

function deleteInventoryAt(invIndex) {
  if (isSpinning) return;
  if (invIndex < 0 || invIndex >= inventoryItems.length) return;

  inventoryItems.splice(invIndex, 1);
  persistInventory(false);
  hideContextMenu();
  setStatus('Deleted from Inventory', 'st-info');
  renderAll();
}

function removeStakeAt(index) {
  if (isSpinning) return;
  const removedId = stakeItems[index];
  if (!removedId) return;

  stakeItems.splice(index, 1);
  inventoryItems.push(removedId);
  manualTargetOverride = false;
  syncTargetAutomatic();
  setStatus('Returned to Inventory', 'st-info');
  renderAll();
}

function clickTargetSquare(rankId) {
  if (isSpinning) return;
  const allowed = getAllowedTargets();
  if (!allowed.some(r => r.id === rankId)) return;
  selectedTargetId = rankId;
  manualTargetOverride = true;
  renderWheelAndTarget();
}

function setStatus(text, cls) {
  spinStatusEl.textContent = text;
  spinStatusEl.className = 'spin-status ' + cls;
}

function getClockwiseOffsetFromTop(screenAngleDeg) {
  return ((screenAngleDeg % 360) + 360) % 360;
}

function spinWheel() {
  if (isSpinning) return;
  hideContextMenu();
  const chance = calculateChance();
  const targetRank = getRankById(selectedTargetId);
  if (stakeItems.length === 0 || !targetRank || chance <= 0) return;

  isSpinning = true;
  spinBtnEl.disabled = true;
  setStatus('Spinning wheel...', 'st-info');
  playTickSound();

  const winArcDeg = (chance / 100) * 360;
  const landPct = Math.random() * 100;
  const landOffset = (landPct / 100) * 360;

  const desiredScreenAngle = landOffset % 360;
  const currentScreenAngle = ((currentAngle % 360) + 360) % 360;
  let deltaToDesired = (desiredScreenAngle - currentScreenAngle + 360) % 360;
  if (deltaToDesired < 20) deltaToDesired += 360;

  const extraSpins = 12 * 360;
  const startAngle = currentAngle;
  const endAngle = startAngle + extraSpins + deltaToDesired;
  const duration = 6000;
  const startTime = performance.now();

  function animate(now) {
    const t = Math.min(1, (now - startTime) / duration);
    const easeOut = 1 - Math.pow(1 - t, 4);
    currentAngle = startAngle + (endAngle - startAngle) * easeOut;
    spinnerArmEl.style.transform = `rotate(${currentAngle}deg)`;

    if (t < 1) {
      requestAnimationFrame(animate);
    } else {
      currentAngle = endAngle % 360;
      spinnerArmEl.style.transform = `rotate(${currentAngle}deg)`;

      const actualOffset = getClockwiseOffsetFromTop(currentAngle);
      const distFromZero = Math.abs(((actualOffset - 180 + 540) % 360) - 180);
      const isWin = distFromZero < winArcDeg / 2;
      finishSpin(isWin, targetRank);
    }
  }

  requestAnimationFrame(animate);
}

function finishSpin(win, targetRank) {
  stopTickSound();

  if (win) {
    inventoryItems.push(targetRank.id);
    setStatus(`Success! Won ${targetRank.name}`, 'st-win');
    playWinSound();
    showWinModal(targetRank.name);
  } else {
    setStatus('Failed! Stake lost', 'st-lose');
    playLoseSound();
    showLoseModal(targetRank.name);
  }

  stakeItems = [];
  manualTargetOverride = false;
  syncTargetAutomatic();
  persistInventory(win, true);
  isSpinning = false;
  renderAll();
}

function renderStake() {
  if (stakeItems.length === 0) {
    stakeBoxEl.classList.remove('filled', 'stake-single', 'stake-pair');
    stakeBoxEl.innerHTML = `
      <div class="rank-square-icon">+</div>
      <div class="rank-item-meta">Left-click ranks in Inventory (max 2)</div>
    `;
    return;
  }

  stakeBoxEl.classList.add('filled');

  if (stakeItems.length === 1) {
    stakeBoxEl.classList.add('stake-single');
    stakeBoxEl.classList.remove('stake-pair');

    const id = stakeItems[0];
    const rank = getRankById(id);
    const label = rank ? rank.name : id;

    stakeBoxEl.innerHTML = `
      <div class="slot-top-counter">In stake: 1 / 2</div>
      <button type="button" class="stake-single-btn" onclick="removeStakeAt(0)" title="Click to return to Inventory">
        ${renderRankIconHtml(rank, 'stake-single-img')}
        <div class="rank-badge-big">${label}</div>
      </button>
    `;
    return;
  }

  stakeBoxEl.classList.add('stake-pair');
  stakeBoxEl.classList.remove('stake-single');

  const pairCardsHtml = stakeItems
    .map((id, idx) => {
      const rank = getRankById(id);
      const label = rank ? rank.name : id;
      const themeClass = getRankThemeClass(rank?.id);

      return `
        <button type="button" class="stake-pair-card ${themeClass}" onclick="removeStakeAt(${idx})" title="Click to return to Inventory">
          ${renderRankIconHtml(rank, 'stake-pair-img')}
          <div class="stake-pair-name">${label}</div>
        </button>
      `;
    })
    .join('');

  stakeBoxEl.innerHTML = `
    <div class="slot-top-counter">In stake: 2 / 2</div>
    <div class="stake-pair-row">${pairCardsHtml}</div>
  `;
}

function renderWheelAndTarget() {
  syncTargetAutomatic();
  const allowed = getAllowedTargets();
  const chance = calculateChance();

  wheelChanceValEl.textContent = chance.toFixed(2) + '%';
  if (wheelChanceLabelEl) {
    wheelChanceLabelEl.textContent = getChanceLabel(chance);
  }
  wheelRingEl.style.setProperty('--win-deg', (chance * 3.6) + 'deg');
  wheelRingEl.style.setProperty('--win-half', (chance * 1.8) + 'deg');

  if (!isSpinning) {
    currentAngle = 180;
    spinnerArmEl.style.transform = `rotate(${currentAngle}deg)`;
  }

  const targetRank = getRankById(selectedTargetId);
  if (!targetRank) {
    targetBoxEl.classList.remove('filled');
    targetBoxEl.innerHTML = `
      <div class="rank-square-icon">—</div>
      <div class="rank-item-meta">No higher rank available</div>
    `;
  } else {
    targetBoxEl.classList.add('filled');
    targetBoxEl.innerHTML = `
      <div class="slot-top-label">Your target</div>
      <div class="target-stage-card">
        ${renderRankIconHtml(targetRank, 'target-main-img')}
        <div class="rank-badge-big">${targetRank.name}</div>
      </div>
    `;
  }

  targetSquaresGridEl.innerHTML = '';
  RANKS.forEach(rank => {
    const isAllowed = allowed.some(a => a.id === rank.id);
    const isSelected = rank.id === selectedTargetId;
    const previewChance = stakeItems.length > 0 && isAllowed ? calculateChanceForTarget(rank.id) : null;
    const themeClass = getRankThemeClass(rank.id);
    const statusText = previewChance !== null
      ? (isSelected ? `Target - ${previewChance}%` : `${previewChance}%`)
      : (isSelected ? 'Target' : (isAllowed ? 'Available' : 'Locked'));

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `square-rank-btn ${themeClass}` + (isSelected ? ' active-target' : '');
    btn.disabled = isSpinning || !isAllowed;
    btn.onclick = () => clickTargetSquare(rank.id);
    btn.innerHTML = `
      ${renderRankIconHtml(rank, 'mini-img target-img')}
      <div class="rank-item-name">${rank.name}</div>
      <div class="rank-item-meta">${statusText}</div>
    `;
    targetSquaresGridEl.appendChild(btn);
  });

  spinBtnEl.disabled = isSpinning || stakeItems.length === 0 || !targetRank || chance <= 0;
}

function renderInventory() {
  inventoryGridEl.innerHTML = '';
  if (inventoryItems.length === 0) {
    inventoryGridEl.innerHTML = `<div class="rank-item-meta">Inventory is empty. Add ranks from Free Test Shop.</div>`;
    return;
  }

  const indexed = inventoryItems.map((rankId, realIndex) => ({
    rankId,
    realIndex,
    tier: getRankById(rankId)?.tier || 0
  }));

  indexed.sort((a, b) => b.tier - a.tier);

  indexed.forEach(item => {
    const rank = getRankById(item.rankId);
    if (!rank) return;
    const canPick = !isSpinning && stakeItems.length < 2;
    const themeClass = getRankThemeClass(rank.id);

    const tile = document.createElement('button');
    tile.type = 'button';
    tile.className = `square-rank-btn ${themeClass}`;
    tile.disabled = !canPick;
    tile.onclick = () => clickInventoryAt(item.realIndex);
    tile.oncontextmenu = (e) => openContextMenu(e, item.realIndex);
    tile.innerHTML = `
      ${renderRankIconHtml(rank, 'mini-img')}
      <div class="rank-item-name">${rank.name}</div>
      <div class="rank-item-meta">1x - Right-click to delete</div>
    `;
    inventoryGridEl.appendChild(tile);
  });
}

function renderFreeShop() {
  freeShopGridEl.innerHTML = '';
  RANKS.forEach(rank => {
    const themeClass = getRankThemeClass(rank.id);
    const tile = document.createElement('button');
    tile.type = 'button';
    tile.className = `square-rank-btn ${themeClass}`;
    tile.onclick = () => addFreeRank(rank.id);
    tile.innerHTML = `
      ${renderRankIconHtml(rank, 'mini-img shop-img')}
      <div class="rank-item-name">${rank.name}</div>
      <div class="shop-free-tag">FREE</div>
    `;
    freeShopGridEl.appendChild(tile);
  });
}

function renderAll() {
  renderStake();
  renderWheelAndTarget();
  renderInventory();
  renderFreeShop();
}

ctxDeleteBtnEl.addEventListener('click', () => {
  if (contextTargetIndex !== null) {
    deleteInventoryAt(contextTargetIndex);
  }
});

resultCloseBtnEl.addEventListener('click', hideResultModal);
resultOverlayEl.addEventListener('click', (e) => {
  if (e.target === resultOverlayEl) hideResultModal();
});

document.addEventListener('click', (e) => {
  if (!ctxMenuEl.contains(e.target)) {
    hideContextMenu();
  }
});

spinBtnEl.addEventListener('click', spinWheel);
loadSavedInventory();
renderAll();