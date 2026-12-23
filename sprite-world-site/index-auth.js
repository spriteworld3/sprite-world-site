(function () {
  const SESSION_KEY = 'sw_current_user_v1';
  const USERS_KEY = 'sw_users_v1';

  const topAuthBtnEl = document.getElementById('topAuthBtn');
  const topLogoutBtnEl = document.getElementById('topLogoutBtn');
  const profileNameEl = document.getElementById('profileName');
  const profileEmailEl = document.getElementById('profileEmail');
  const profilePasswordEl = document.getElementById('profilePassword');
  const togglePassEyeBtnEl = document.getElementById('togglePassEyeBtn');

  let passwordVisible = false;

  function loadSession() {
    try {
      const raw = localStorage.getItem(SESSION_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (_) {
      return null;
    }
  }

  function findStoredUser(session) {
    if (!session || !session.nick) return null;
    try {
      const raw = localStorage.getItem(USERS_KEY);
      const users = raw ? JSON.parse(raw) : {};
      const key = session.nick.toLowerCase();
      return users[key] || null;
    } catch (_) {
      return null;
    }
  }

  function getDisplayPassword(session, storedUser) {
    if (!session) return '••••••••';
    if (session.plainPassword) return session.plainPassword;
    if (storedUser && storedUser.plainPassword) return storedUser.plainPassword;
    if (session.provider === 'google') return 'Google Account';
    return '•••• (hidden)';
  }

  function renderProfile() {
    const session = loadSession();
    const storedUser = findStoredUser(session);

    if (session && session.nick) {
      if (topAuthBtnEl) topAuthBtnEl.style.display = 'none';
      if (topLogoutBtnEl) topLogoutBtnEl.style.display = 'inline-block';

      if (profileNameEl) profileNameEl.textContent = session.nick;
      if (profileEmailEl) {
        profileEmailEl.textContent =
          session.email || (storedUser && storedUser.email) || 'Not set';
      }

      const realPass = getDisplayPassword(session, storedUser);
      if (profilePasswordEl) {
        profilePasswordEl.textContent = passwordVisible ? realPass : '••••••••';
      }
      if (togglePassEyeBtnEl) {
        togglePassEyeBtnEl.textContent = passwordVisible ? '🙈' : '👁';
      }
    } else {
      passwordVisible = false;
      if (topAuthBtnEl) topAuthBtnEl.style.display = 'inline-block';
      if (topLogoutBtnEl) topLogoutBtnEl.style.display = 'none';

      if (profileNameEl) profileNameEl.textContent = 'Guest';
      if (profileEmailEl) profileEmailEl.textContent = '—';
      if (profilePasswordEl) profilePasswordEl.textContent = '••••••••';
      if (togglePassEyeBtnEl) togglePassEyeBtnEl.textContent = '👁';
    }
  }

  if (togglePassEyeBtnEl) {
    togglePassEyeBtnEl.addEventListener('click', () => {
      const session = loadSession();
      if (!session || !session.nick) return;
      passwordVisible = !passwordVisible;
      renderProfile();
    });
  }

  if (topLogoutBtnEl) {
    topLogoutBtnEl.addEventListener('click', () => {
      localStorage.removeItem(SESSION_KEY);
      passwordVisible = false;
      renderProfile();
    });
  }

  renderProfile();
})();