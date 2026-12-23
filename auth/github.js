// Кнопка входа через GitHub
(function () {
  const google = document.getElementById('googleAuthBtn');
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = google.className;
  btn.style.marginTop = '10px';
  const icon = document.createElement('img');
  icon.src = 'https://cdn.jsdelivr.net/npm/simple-icons@13.21.0/icons/github.svg';
  icon.alt = '';
  icon.width = icon.height = 22;
  icon.style.filter = 'invert(1)'; // белый значок на тёмной кнопке
  const label = document.createElement('span');
  label.textContent = 'Continue with GitHub';
  btn.append(icon, label);
  btn.onclick = () => { location.href = '/api/github-auth'; };
  google.after(btn);

  const msg = document.createElement('p');
  msg.style.textAlign = 'center';
  btn.after(msg);

  const q = new URLSearchParams(location.search);
  if (q.has('gh_error')) {
    msg.textContent = q.get('gh_error') === 'email' ? 'Add a verified Gmail to your GitHub account.' : 'GitHub sign in failed. Try again.';
  }
  if (!q.has('github')) return;

  window.addEventListener('load', async () => {
    const r = await fetch('/api/github-auth?me=1');
    history.replaceState(null, '', location.pathname);
    if (!r.ok) { msg.textContent = 'GitHub sign in failed. Try again.'; return; }
    const { email, name } = await r.json();
    let res = window.SW_DB.loginVerified(email);
    if (!res.ok) {
      let nick = String(name).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 16);
      if (nick.length < 3) nick = 'Player';
      while (window.SW_DB.isNickTaken(nick) || await window.SW_DB.isNickTakenServer(nick, email)) nick = nick.slice(0, 16) + Math.floor(100 + Math.random() * 900);
      // случайный пароль, который нельзя угадать
      const pass = Array.from(crypto.getRandomValues(new Uint8Array(24)), (b) => b.toString(16).padStart(2, '0')).join('');
      res = window.SW_DB.registerUser({ name: nick, email, password: pass });
    }
    if (!res.ok) { msg.textContent = res.error; return; }
    location.href = '../index.html';
  });
})();
