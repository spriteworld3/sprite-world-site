(function () {
  const GUEST_KEY = 'sw_guest_upgrader_v1';

  function getActiveUser() {
    if (!window.SW_DB || typeof window.SW_DB.getCurrentUser !== 'function') {
      return null;
    }
    return window.SW_DB.getCurrentUser();
  }

  function loadState() {
    const user = getActiveUser();

    // Тільки зареєстрований / авторизований користувач отримує збережений інвентар
    if (user && user.upgrader && Array.isArray(user.upgrader.inventory)) {
      return {
        isGuest: false,
        inventory: user.upgrader.inventory.slice(),
        spinsCount: Number(user.upgrader.spinsCount) || 0,
        winsCount: Number(user.upgrader.winsCount) || 0
      };
    }

    // Для гостя при кожному вході/перезаході інвентар завжди пустий
    try {
      localStorage.removeItem(GUEST_KEY);
    } catch (_) {}

    return {
      isGuest: true,
      inventory: [],
      spinsCount: 0,
      winsCount: 0
    };
  }

  function loadInventory() {
    return loadState().inventory;
  }

  // isSpin = true только когда реально крутили колесо:
  // раньше спины считались и при добавлении/удалении предмета
  function saveInventory(inventory, wonFlag, isSpin) {
    const cleanInv = Array.isArray(inventory) ? inventory.slice() : [];
    const user = getActiveUser();

    // Зберігаємо тільки якщо є активний акаунт
    if (user && typeof window.SW_DB.updateUserUpgraderData === 'function') {
      window.SW_DB.updateUserUpgraderData(function (prev) {
        return {
          inventory: cleanInv,
          spinsCount: (Number(prev && prev.spinsCount) || 0) + (isSpin ? 1 : 0),
          winsCount: (Number(prev && prev.winsCount) || 0) + (isSpin && wonFlag ? 1 : 0)
        };
      });
    }
  }

  window.SW_UPG_SYNC = {
    loadState,
    loadInventory,
    saveInventory
  };
})();