(function () {
  let user = window.SW_DB && typeof window.SW_DB.getCurrentUser === 'function'
    ? window.SW_DB.getCurrentUser()
    : null;

  const authBtn = document.getElementById('topAuthBtn');
  const logoutBtn = document.getElementById('topLogoutBtn');
  const guestCard = document.getElementById('guestProfileCard');
  const userCard = document.getElementById('userProfileCard');

  const sideName = document.getElementById('profileName');
  const sideEmail = document.getElementById('profileEmail');
  const sideRating = document.getElementById('profileRating');
  const eyeBtn = document.getElementById('toggleEmailEyeBtn');

  const mainNick = document.getElementById('mainUserNick');
  const mainEmail = document.getElementById('mainUserEmail');
  const mainEyeBtn = document.getElementById('mainEmailEyeBtn');
  const mainPass = document.getElementById('mainUserPass');
  const mainPassEyeBtn = document.getElementById('mainPassEyeBtn');
  const openChangePassBtn = document.getElementById('openChangePassBtn');
  const changePassForm = document.getElementById('changePassForm');
  const oldPassInput = document.getElementById('oldPassInput');
  const newPassInput = document.getElementById('newPassInput');
  const repeatNewPassInput = document.getElementById('repeatNewPassInput');
  const cancelPassBtn = document.getElementById('cancelPassBtn');
  const passChangeMsg = document.getElementById('passChangeMsg');

  const nickForm = document.getElementById('changeNickForm');
  const newNickInput = document.getElementById('newNickInput');
  const nickMsg = document.getElementById('nickChangeMsg');

  if (!user) {
    if (authBtn) authBtn.style.display = 'inline-block';
    if (logoutBtn) logoutBtn.style.display = 'none';
    if (guestCard) guestCard.style.display = 'flex';
    if (userCard) userCard.style.display = 'none';
    return;
  }

  if (authBtn) authBtn.style.display = 'none';
  if (logoutBtn) {
    logoutBtn.style.display = 'inline-block';
    logoutBtn.addEventListener('click', function () {
      window.SW_DB.logoutUser();
      location.reload();
    });
  }

  if (guestCard) guestCard.style.display = 'none';
  if (userCard) userCard.style.display = 'flex';

  let emailVisible = false;
  const MASKED_EMAIL = '•'.repeat(12);

  function renderEmailDisplay(u) {
    const emailText = (u && u.email) || '—';
    const shown = emailVisible ? emailText : MASKED_EMAIL;
    if (sideEmail) sideEmail.textContent = shown;
    if (mainEmail) mainEmail.textContent = shown;
    const icon = emailVisible ? '🙈' : '👁';
    if (eyeBtn) { eyeBtn.textContent = icon; eyeBtn.style.display = 'inline-block'; }
    if (mainEyeBtn) mainEyeBtn.textContent = icon;
  }

  let passVisible = false;
  function renderPassDisplay(u) {
    if (mainPass) mainPass.textContent = passVisible ? ((u && u.password) || '—') : '•'.repeat(12);
    if (mainPassEyeBtn) mainPassEyeBtn.textContent = passVisible ? '🙈' : '👁';
  }
  if (mainPassEyeBtn) mainPassEyeBtn.addEventListener('click', function () {
    passVisible = !passVisible;
    renderPassDisplay(user);
  });

  function renderRating(u) {
    if (!window.SW_DB || typeof window.SW_DB.getWinRate !== 'function') return;
    const wr = window.SW_DB.getWinRate(u);
    if (sideRating) sideRating.textContent = wr.text;
    const statRating = document.getElementById('statRating');
    const statPlace = document.getElementById('statRatingPlace');
    if (statRating) statRating.textContent = wr.spins > 0 ? wr.percent + '%' : '—';
    if (statPlace) statPlace.textContent = wr.wins + ' wins of ' + wr.spins + ' spins';
  }

  function syncUserView(u) {
    user = u;
    const nameText = u.name || 'Player';
    if (sideName) sideName.textContent = nameText;
    if (mainNick) mainNick.textContent = nameText;
    if (newNickInput) {
      newNickInput.value = nameText;
    }
    renderEmailDisplay(u);
    renderPassDisplay(u);
    renderRating(u);
  }

  syncUserView(user);

  function toggleEmailVisibility() {
    emailVisible = !emailVisible;
    renderEmailDisplay(user);
  }

  if (eyeBtn) eyeBtn.addEventListener('click', toggleEmailVisibility);
  if (mainEyeBtn) mainEyeBtn.addEventListener('click', toggleEmailVisibility);

  if (openChangePassBtn && changePassForm) {
    openChangePassBtn.addEventListener('click', function () {
      const isOpen = changePassForm.style.display === 'flex';
      changePassForm.style.display = isOpen ? 'none' : 'flex';
      if (passChangeMsg) passChangeMsg.textContent = '';
      if (!isOpen && oldPassInput) {
        oldPassInput.value = '';
        newPassInput.value = '';
        repeatNewPassInput.value = '';
        oldPassInput.focus();
      }
    });
  }

  if (cancelPassBtn && changePassForm) {
    cancelPassBtn.addEventListener('click', function () {
      changePassForm.style.display = 'none';
      if (passChangeMsg) passChangeMsg.textContent = '';
    });
  }

  [newPassInput, repeatNewPassInput].forEach(function (inp) {
    if (!inp) return;
    inp.addEventListener('input', function () {
      const cleaned = inp.value.replace(/[^A-Za-z0-9!@#$%^&*()_+\-=\[\]{};':"|,.<>/?~`]/g, '');
      if (inp.value !== cleaned) inp.value = cleaned;
    });
  });

  if (changePassForm) {
    changePassForm.addEventListener('submit', function (e) {
      e.preventDefault();
      const oldP = oldPassInput.value;
      const newP = newPassInput.value;
      const repP = repeatNewPassInput.value;

      if (newP !== repP) {
        if (passChangeMsg) {
          passChangeMsg.textContent = 'New passwords do not match.';
          passChangeMsg.className = 'sw-nick-msg err';
        }
        return;
      }

      if (!window.SW_DB || typeof window.SW_DB.updateUserPassword !== 'function') return;
      const res = window.SW_DB.updateUserPassword(oldP, newP);
      if (!res.ok) {
        if (passChangeMsg) {
          passChangeMsg.textContent = res.error;
          passChangeMsg.className = 'sw-nick-msg err';
        }
        return;
      }

      syncUserView(res.user);
      changePassForm.style.display = 'none';
      if (passChangeMsg) {
        passChangeMsg.textContent = 'Password updated!';
        passChangeMsg.className = 'sw-nick-msg ok';
      }
    });
  }

  if (newNickInput) {
    newNickInput.addEventListener('input', function () {
      const cleaned = newNickInput.value.replace(/[^A-Za-z0-9_-]/g, '');
      if (newNickInput.value !== cleaned) {
        newNickInput.value = cleaned;
      }
    });
  }

  if (nickForm && newNickInput) {
    nickForm.addEventListener('submit', async function (e) {
      e.preventDefault();
      if (!window.SW_DB || typeof window.SW_DB.updateUserNickname !== 'function') return;

      const me = window.SW_DB.getCurrentUser();
      const taken = await window.SW_DB.isNickTakenServer(newNickInput.value.trim(), me && me.email);
      const res = taken ? { ok: false, error: 'This nickname is already taken.' } : window.SW_DB.updateUserNickname(newNickInput.value);
      if (!res.ok) {
        if (nickMsg) {
          nickMsg.textContent = res.error;
          nickMsg.className = 'sw-nick-msg err';
        }
        return;
      }

      syncUserView(res.user);
      if (nickMsg) {
        nickMsg.textContent = 'Nickname updated to ' + res.user.name + '!';
        nickMsg.className = 'sw-nick-msg ok';
      }
    });
  }

  const upg = user.upgrader || {};
  const invArr = Array.isArray(upg.inventory) ? upg.inventory : [];
  const statInv = document.getElementById('statInvCount');
  const statSpins = document.getElementById('statSpinsCount');
  const statWins = document.getElementById('statWinsCount');

  if (statInv) statInv.textContent = String(invArr.length);
  if (statSpins) statSpins.textContent = String(Number(upg.spinsCount) || 0);
  if (statWins) statWins.textContent = String(Number(upg.winsCount) || 0);

  const openDeleteBtn = document.getElementById('openDeleteBtn');
  const deleteForm = document.getElementById('deleteAccForm');
  const delNickInput = document.getElementById('delNickInput');
  const delPassInput = document.getElementById('delPassInput');
  const cancelDeleteBtn = document.getElementById('cancelDeleteBtn');
  const deleteMsg = document.getElementById('deleteMsg');

  if (openDeleteBtn && deleteForm) {
    openDeleteBtn.addEventListener('click', function () {
      const isOpen = deleteForm.style.display === 'flex';
      deleteForm.style.display = isOpen ? 'none' : 'flex';
      deleteMsg.textContent = '';
      if (!isOpen) {
        delNickInput.value = '';
        delPassInput.value = '';
        delNickInput.focus();
      }
    });
  }

  if (cancelDeleteBtn && deleteForm) {
    cancelDeleteBtn.addEventListener('click', function () {
      deleteForm.style.display = 'none';
      deleteMsg.textContent = '';
    });
  }

  if (deleteForm) {
    deleteForm.addEventListener('submit', function (e) {
      e.preventDefault();
      const res = window.SW_DB.deleteOwnAccount({
        name: delNickInput.value,
        password: delPassInput.value
      });
      if (!res.ok) {
        deleteMsg.textContent = res.error;
        deleteMsg.className = 'sw-nick-msg err';
        return;
      }
      location.href = '../../index.html';
    });
  }

  window.addEventListener('pageshow', function (e) {
    if (e.persisted) location.reload();
  });
})();