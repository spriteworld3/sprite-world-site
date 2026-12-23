const USERS_KEY = 'sw_users_v1';
const SESSION_KEY = 'sw_current_user_v1';

// Path from auth/ folder to pages/upgrader/upgrader.html
const REDIRECT_AFTER_AUTH = '../pages/upgrader/upgrader.html';

let mode = 'login'; // 'login' or 'register'

const tabLoginEl = document.getElementById('tabLogin');
const tabRegisterEl = document.getElementById('tabRegister');
const authTitleEl = document.getElementById('authTitle');
const authSubtitleEl = document.getElementById('authSubtitle');
const authFormEl = document.getElementById('authForm');
const authNickEl = document.getElementById('authNick');
const authPasswordEl = document.getElementById('authPassword');
const repeatPassGroupEl = document.getElementById('repeatPassGroup');
const authPasswordRepeatEl = document.getElementById('authPasswordRepeat');
const authSubmitBtnEl = document.getElementById('authSubmitBtn');
const googleAuthBtnEl = document.getElementById('googleAuthBtn');
const authMessageEl = document.getElementById('authMessage');

function setMessage(text, isError = false) {
  authMessageEl.textContent = text;
  authMessageEl.className = 'auth-message ' + (isError ? 'msg-error' : 'msg-success');
}

function getUsers() {
  try {
    const raw = localStorage.getItem(USERS_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch (_) {
    return {};
  }
}

function saveUsers(users) {
  localStorage.setItem(USERS_KEY, JSON.stringify(users));
}

async function hashPassword(password) {
  const enc = new TextEncoder().encode(password);
  const buf = await crypto.subtle.digest('SHA-256', enc);
  return Array.from(new Uint8Array(buf))
    .map(b => b.toString(16).padStart(2, '0'))
    .join('');
}

function switchMode(nextMode) {
  mode = nextMode;
  setMessage('');

  if (mode === 'login') {
    tabLoginEl.classList.add('active');
    tabRegisterEl.classList.remove('active');
    authTitleEl.textContent = 'Sign In';
    authSubtitleEl.textContent = 'Enter your nickname and password or continue with Google';
    repeatPassGroupEl.classList.add('hidden');
    authPasswordRepeatEl.required = false;
    authSubmitBtnEl.textContent = 'Sign In';
  } else {
    tabRegisterEl.classList.add('active');
    tabLoginEl.classList.remove('active');
    authTitleEl.textContent = 'Register';
    authSubtitleEl.textContent = 'Create a unique nickname and password';
    repeatPassGroupEl.classList.remove('hidden');
    authPasswordRepeatEl.required = true;
    authSubmitBtnEl.textContent = 'Create Account';
  }
}

function completeAuth(userObj) {
  localStorage.setItem(SESSION_KEY, JSON.stringify(userObj));
  setMessage(`Welcome, ${userObj.nick}! Redirecting...`, false);
  setTimeout(() => {
    window.location.href = REDIRECT_AFTER_AUTH;
  }, 600);
}

authFormEl.addEventListener('submit', async (e) => {
  e.preventDefault();
  const nick = authNickEl.value.trim();
  const password = authPasswordEl.value;

  if (!/^[a-zA-Z0-9_-]{3,20}$/.test(nick)) {
    setMessage('Nickname: 3–20 characters (letters, numbers, _ or -)', true);
    return;
  }

  if (password.length < 4) {
    setMessage('Password must be at least 4 characters long', true);
    return;
  }

  const users = getUsers();
  const lowerKey = nick.toLowerCase();
  const passHash = await hashPassword(password);

  if (mode === 'register') {
    if (users[lowerKey]) {
      setMessage('This nickname is already taken! Pick another one.', true);
      return;
    }

    if (password !== authPasswordRepeatEl.value) {
      setMessage('Passwords do not match!', true);
      return;
    }

    users[lowerKey] = {
      nick,
      provider: 'local',
      passHash,
      createdAt: Date.now()
    };
    saveUsers(users);
    completeAuth({ nick, provider: 'local' });
  } else {
    const existing = users[lowerKey];
    if (!existing || existing.passHash !== passHash) {
      setMessage('Invalid nickname or password.', true);
      return;
    }

    completeAuth({ nick: existing.nick, provider: existing.provider || 'local' });
  }
});

googleAuthBtnEl.addEventListener('click', () => {
  const users = getUsers();
  const googleKey = 'google_player';
  if (!users[googleKey]) {
    users[googleKey] = {
      nick: 'GooglePlayer',
      provider: 'google',
      createdAt: Date.now()
    };
    saveUsers(users);
  }
  completeAuth({ nick: 'GooglePlayer', provider: 'google' });
});

tabLoginEl.addEventListener('click', () => switchMode('login'));
tabRegisterEl.addEventListener('click', () => switchMode('register'));