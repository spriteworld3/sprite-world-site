// Общий скрипт каркаса в стиле Home для страниц Donate / Wiki / Rules / Upgrader:
// показывает кнопку Log In или Logout в верхней панели
(function () {
  const authBtn = document.getElementById('topAuthBtn');
  const logoutBtn = document.getElementById('topLogoutBtn');
  const DB = window.SW_DB;
  const user = DB && typeof DB.getCurrentUser === 'function' ? DB.getCurrentUser() : null;

  if (!user) {
    if (authBtn) authBtn.style.display = 'inline-block';
    if (logoutBtn) logoutBtn.style.display = 'none';
    return;
  }

  if (authBtn) authBtn.style.display = 'none';
  if (logoutBtn) {
    logoutBtn.style.display = 'inline-block';
    logoutBtn.addEventListener('click', function () {
      DB.logoutUser();
      location.reload();
    });
  }
})();
