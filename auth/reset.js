const $ = (id) => document.getElementById(id);
const HOME = '../index.html';
const WAIT_KEY = 'sw_reset_wait';
let device = localStorage.getItem('sw_device');
if (!device) localStorage.setItem('sw_device', (device = crypto.randomUUID()));
const token = location.hash.slice(1);
let step;      // request | approve | password
let rid = '';
let timer = null;

function setStep(next) {
  step = next;
  $('msg').textContent = '';
  $('btn').disabled = false;
  $('hint').hidden = $('block').hidden = next !== 'approve';
  $('b').hidden = next !== 'password';
  $('b').required = next === 'password';
  $('a').value = $('b').value = '';
  $('a').removeAttribute('inputmode');
  $('a').removeAttribute('maxlength');
  $('a').hidden = false;
  $('a').required = true;
  if (next === 'request') {
    $('title').textContent = 'Reset password';
    Object.assign($('a'), { type: 'text', placeholder: 'Nickname or email' });
    $('btn').textContent = 'Send link';
  } else if (next === 'approve') {
    $('title').textContent = 'Confirm password reset';
    $('hint').textContent = 'Enter the 4-digit code shown on the device where you asked for the reset. If you did not ask for it, press Block.';
    Object.assign($('a'), { type: 'text', placeholder: '4-digit code', inputMode: 'numeric', maxLength: 4 });
    $('btn').textContent = 'Confirm';
    if (own) { // код уже відомий цьому браузеру
      $('a').hidden = true;
      $('a').required = false;
      $('hint').textContent = 'Press Confirm to set a new password on this device.';
    }
  } else {
    $('title').textContent = 'New password';
    Object.assign($('a'), { type: 'password', placeholder: 'New password' });
    $('btn').textContent = 'Save password';
  }
}

async function api(body) {
  const r = await fetch('/api/reset-password', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body)
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || 'Error. Try again later.');
  return d;
}

function stopWaiting() {
  clearTimeout(timer);
  timer = null;
  $('modal').hidden = true;
  localStorage.removeItem(WAIT_KEY);
}

function goHome(text) {
  $('msg').textContent = text;
  $('btn').disabled = true;
  setTimeout(() => location.replace(HOME), 1500);
}

// віконечко: чекаємо, поки натиснуть Confirm у листі
function wait(data) {
  rid = data.rid;
  localStorage.setItem(WAIT_KEY, JSON.stringify(data));
  $('sentTo').textContent = data.sentTo;
  $('code').textContent = data.code;
  $('modal').hidden = false;
  clearTimeout(timer);
  const poll = async () => {
    const mine = timer;
    let status = 'waiting';
    try { status = (await api({ action: 'status', rid: data.rid })).status; } catch (_) { /* повторимо */ }
    if (mine !== timer) return; // вікно закрили, поки чекали відповідь
    if (status === 'confirmed') { stopWaiting(); setStep('password'); $('a').focus(); return; }
    if (status === 'blocked') { stopWaiting(); $('msg').textContent = 'The account owner blocked this request.'; return; }
    if (status === 'done') { stopWaiting(); goHome('Password changed! Redirecting…'); return; }
    if (status === 'expired') { stopWaiting(); $('msg').textContent = 'The link expired. Request a new one.'; return; }
    timer = setTimeout(poll, 3000);
  };
  timer = setTimeout(poll, 3000);
}

$('close').onclick = () => { stopWaiting(); $('btn').disabled = false; };
// посилання з листа відкрили в цій самій вкладці
window.addEventListener('hashchange', () => location.reload());

$('f').onsubmit = async (e) => {
  e.preventDefault();
  const value = $('a').value;
  if (step === 'password' && value !== $('b').value) { $('msg').textContent = 'Passwords do not match.'; return; }
  $('btn').disabled = true;
  $('msg').textContent = '';
  try {
    if (step === 'request') {
      wait(await api({ action: 'request', login: value.trim(), device }));
    } else if (step === 'approve') {
      await api({ action: 'approve', token, code: own ? own.code : value.trim() });
      // той самий браузер, що й просив скидання: міняємо пароль тут
      if (own) { rid = own.rid; localStorage.removeItem(WAIT_KEY); $('a').hidden = false; setStep('password'); return; }
      $('block').hidden = $('a').hidden = $('btn').hidden = $('hint').hidden = true;
      $('msg').textContent = 'Confirmed! Go back to the device where you asked for the reset and enter your new password there.';
    } else {
      const d = await api({ action: 'reset', rid, password: value });
      // обновляем пароль и в этом браузере
      const users = JSON.parse(localStorage.getItem('sw_db_users_v1') || '[]');
      users.forEach((u) => { if (String(u.email).toLowerCase() === d.email) u.password = value; });
      localStorage.setItem('sw_db_users_v1', JSON.stringify(users));
      history.replaceState(null, '', location.pathname);
      goHome('Password changed! Redirecting…');
    }
  } catch (err) {
    // збережений запит не від цього листа: просимо код вручну
    if (step === 'approve' && own) { own = null; setStep('approve'); }
    $('msg').textContent = err.message;
    $('btn').disabled = false;
  }
};

$('block').onclick = async () => {
  $('block').disabled = true;
  try {
    await api({ action: 'block', token });
    $('block').hidden = $('btn').hidden = $('hint').hidden = true;
    $('msg').textContent = 'Blocked. The password was not changed.';
  } catch (err) {
    $('msg').textContent = err.message;
    $('block').disabled = false;
  }
};

let own = token ? JSON.parse(localStorage.getItem(WAIT_KEY) || 'null') : null;
if (token) {
  setStep('approve');
} else {
  setStep('request');
  const saved = JSON.parse(localStorage.getItem(WAIT_KEY) || 'null');
  if (saved) wait(saved); // сторінку оновили під час очікування
}
