(function () {
  // Ключ OpenRouter хранится на сервере (Vercel), в браузере его нет
  const API_URL = '/api/chat';

  // ---------- Доступ тільки для зареєстрованих ----------
  const SW = window.SW_DB;
  const swUser = SW && typeof SW.getCurrentUser === 'function' ? SW.getCurrentUser() : null;
  if (!swUser) {
    const gate = document.getElementById('authGate');
    if (gate) gate.hidden = false;
    setTimeout(() => { location.href = '../../auth/auth.html'; }, 3000);
    return;
  }
  const UID = swUser.id;
  const UEMAIL = String(swUser.email || '').trim().toLowerCase();
  const DATA_KEY = 'Sprite_World_AI_data_v2_' + UEMAIL;
  const CLOUD_URL = '/api/ai-data';

  const DEFAULT_CHAT_PROMPTS = {
    uk: 'Спілкуйся ввічливо, спокійно та поважно, нікого у відповідь не ображай і чітко виконуй інструкції користувача.',
    ru: 'Общайся вежливо, спокойно и уважительно, никого в ответ не оскорбляй и чётко выполняй инструкции пользователя.',
    en: 'Communicate politely, calmly, and respectfully, never insult anyone in return, and follow the user’s instructions clearly.'
  };

  const LANG_NAMES = {
    uk: 'Українська',
    ru: 'Русский',
    en: 'English'
  };

  const sidebar = document.getElementById('sidebar');
  const overlay = document.getElementById('overlay');
  const chatListEl = document.getElementById('chatList');
  const chatEl = document.getElementById('chat');
  const modelSelect = document.getElementById('model');
  const langSelect = document.getElementById('langSelect');
  const promptInput = document.getElementById('prompt');
  const sendBtn = document.getElementById('sendBtn');
  const aiModal = document.getElementById('aiModal');
  const chatPromptInput = document.getElementById('chatPromptInput');
  const codePromptInput = document.getElementById('codePromptInput');

  function safeRead(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (e) {
      return fallback;
    }
  }

  const stored = safeRead(DATA_KEY, null) || {};
  let chats = Array.isArray(stored.chats) ? stored.chats : [];
  let deletedChats = stored.deleted && typeof stored.deleted === 'object' ? stored.deleted : {};
  let currentChatId = null;
  let isGenerating = false;
  let abortController = null;
  let lastEnterTime = 0;
  let prevNewlinesCount = 0;

  let aiSettings = stored.settings || {
    lang: 'uk',
    chatPrompt: DEFAULT_CHAT_PROMPTS.uk,
    isCustomChatPrompt: false,
    codePrompt: '',
    style: 'friendly',
    activeMode: ''
  };
  if (!aiSettings.style) aiSettings.style = 'friendly';
  if (typeof aiSettings.activeMode !== 'string') aiSettings.activeMode = '';
  if (!LANG_NAMES[aiSettings.lang]) aiSettings.lang = 'uk';
  if (langSelect) langSelect.value = aiSettings.lang;
  if (!aiSettings.isCustomChatPrompt || !aiSettings.chatPrompt) {
    aiSettings.chatPrompt = DEFAULT_CHAT_PROMPTS[aiSettings.lang] || DEFAULT_CHAT_PROMPTS.uk;
  }

  function persistLocal() {
    const pack = () => JSON.stringify({ chats, settings: aiSettings, deleted: deletedChats });
    try {
      localStorage.setItem(DATA_KEY, pack());
    } catch (e) {
      // не вистачає місця: прибираємо картинки зі старих повідомлень і пробуємо ще раз
      chats.forEach(c => (c.messages || []).forEach((m, i, arr) => {
        if (m.attachments && i < arr.length - 1) m.attachments.forEach(a => { if (a.kind === 'image') delete a.data; });
      }));
      try { localStorage.setItem(DATA_KEY, pack()); } catch (e2) {}
    }
    try { localStorage.setItem('Sprite_World_AI_theme', aiSettings.theme === 'dark' ? 'dark' : 'light'); } catch (e3) {}
  }

  function saveSettings() {
    aiSettings.updated = Date.now();
    persistLocal();
    scheduleCloudSave();
  }

  function saveChats() {
    chats.forEach(c => {
      const last = (c.messages || [])[(c.messages || []).length - 1];
      const sig = (c.title || '') + '|' + (c.messages || []).length + '|' + (last ? String(last.content || '').length : 0);
      if (c._sig !== sig) { c._sig = sig; c.updated = Date.now(); }
    });
    persistLocal();
    scheduleCloudSave();
  }

  function setSendBtn(generating) {
    isGenerating = generating;
    if (!sendBtn) return;
    if (generating) {
      sendBtn.classList.add('stopping');
      sendBtn.title = 'Зупинити';
      sendBtn.innerHTML = '<span class="stop-circle"><span class="stop-square"></span></span>';
    } else {
      sendBtn.classList.remove('stopping');
      sendBtn.title = 'Надіслати';
      sendBtn.textContent = '➤';
    }
  }

  function stopGeneration() {
    if (abortController) {
      abortController.abort();
    }
  }

  function toggleSidebar(force) {
    if (!sidebar || !overlay) return;
    const open = typeof force === 'boolean' ? force : !sidebar.classList.contains('open');
    sidebar.classList.toggle('open', open);
    overlay.classList.toggle('open', open);
  }

  function switchSideTab(tabName) {
    [['chats', 'tabChatsBtn', 'sideChats'], ['code', 'tabCodeBtn', 'sideCode'], ['modes', 'tabModesBtn', 'sideModes']].forEach(([n, b, sec]) => {
      const be = document.getElementById(b);
      const se = document.getElementById(sec);
      if (be) be.classList.toggle('active', n === tabName);
      if (se) se.classList.toggle('active', n === tabName);
    });
  }

  function switchModalTab(tabName) {
    const isChat = tabName === 'chat';
    const modalTabChatBtn = document.getElementById('modalTabChatBtn');
    const modalTabCodeBtn = document.getElementById('modalTabCodeBtn');
    const paneChat = document.getElementById('paneChat');
    const paneCode = document.getElementById('paneCode');
    if (modalTabChatBtn) modalTabChatBtn.classList.toggle('active', isChat);
    if (modalTabCodeBtn) modalTabCodeBtn.classList.toggle('active', !isChat);
    if (paneChat) paneChat.classList.toggle('active', isChat);
    if (paneCode) paneCode.classList.toggle('active', !isChat);
  }

  function openAiModal(tabName) {
    if (!aiModal) return;
    const activePrompt = aiSettings.chatPrompt || DEFAULT_CHAT_PROMPTS[aiSettings.lang] || DEFAULT_CHAT_PROMPTS.uk;
    if (chatPromptInput) chatPromptInput.value = activePrompt;
    if (codePromptInput) codePromptInput.value = aiSettings.codePrompt || '';
    switchModalTab(tabName || 'chat');
    aiModal.classList.add('open');
    toggleSidebar(false);
  }

  function closeAiModal() {
    if (!aiModal) return;
    aiModal.classList.remove('open');
  }

  function saveAiSettings() {
    const updatedChat = chatPromptInput ? chatPromptInput.value.trim() : '';
    const currentDefault = DEFAULT_CHAT_PROMPTS[aiSettings.lang] || DEFAULT_CHAT_PROMPTS.uk;
    aiSettings.chatPrompt = updatedChat || currentDefault;
    aiSettings.isCustomChatPrompt = Boolean(updatedChat && updatedChat !== currentDefault);
    aiSettings.codePrompt = codePromptInput ? codePromptInput.value : '';
    saveSettings();
    closeAiModal();
  }

  function copyText(text, btn) {
    const mark = () => {
      if (!btn) return;
      const prev = btn.textContent;
      btn.textContent = 'Скопійовано ✓';
      setTimeout(() => { btn.textContent = prev; }, 1400);
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(mark).catch(() => {
        fallbackCopy(text);
        mark();
      });
    } else {
      fallbackCopy(text);
      mark();
    }
  }

  function fallbackCopy(text) {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); } catch (e) {}
    ta.remove();
  }

  // Сам розуміє, що потрібно: звичайна відповідь, один файл коду чи цілий проєкт (zip).
  // Старі фрази «створи код» / «створи zip» в кінці теж працюють.
  function detectEndTrigger(text, hasZipAttachment) {
    const raw = (text || '').trim();
    const cleaned = raw.replace(/[.!?…]+$/u, '').trim();
    if (/створи\s+zip$/iu.test(cleaned)) return 'zip';
    if (/створи\s+код$/iu.test(cleaned)) return 'code';

    const t = raw.toLowerCase();
    const tokens = t.split(/[^a-zа-яіїєґ0-9+#]+/).filter(Boolean);
    const stem = (list) => tokens.some(tk => list.some(st => tk.indexOf(st) === 0));
    const word = (list) => tokens.some(tk => list.indexOf(tk) !== -1);

    const verb = stem(['створ', 'зроб', 'напиш', 'згенер', 'склад', 'розроб', 'зверста', 'накод', 'допиш', 'дай', 'дайте', 'скин', 'надішл', 'надісл', 'відправ', 'give', 'send', 'make', 'create', 'build', 'write', 'generate', 'develop']);
    const editVerb = stem(['виправ', 'поправ', 'змін', 'додай', 'доповн', 'онов', 'перероб', 'перепиш', 'покращ', 'оптиміз', 'рефактор', 'fix', 'update', 'refactor', 'improv', 'modif']) || word(['add']);
    const zipSay = stem(['zip', 'зіп', 'архів', 'архив']);
    const zipWords = stem(['проєкт', 'проект', 'сайт', 'веб', 'лендінг', 'landing', 'website', 'додаток', 'додатк', 'застосунок', 'мобільн', 'бот', 'ігр', 'game', 'сервер', 'backend', 'фронтенд', 'frontend'])
      || word(['гру', 'гра', 'гри', 'app', 'apps']);
    const codeWords = stem(['код', 'скрипт', 'функці', 'програм', 'html', 'css', 'javascript', 'python', 'питон', 'react', 'vue', 'node', 'компонент', 'алгоритм', 'script', 'function', 'snippet', 'regex', 'bash'])
      || word(['js', 'sql', 'java', 'php', 'c++', 'c#', 'api', 'клас', 'класи', 'class', 'ts', 'typescript']);

    if (zipSay && (verb || editVerb || /(в|у)\s+(zip|архів|архиві)/.test(t))) return 'zip';
    if (hasZipAttachment && editVerb) return 'zip';
    if (verb && zipWords) return 'zip';
    if ((verb || editVerb) && codeWords) return 'code';
    if (raw.indexOf('```') !== -1 && (editVerb || /(помилк|баг|не працює|error|bug|поясни)/.test(t))) return 'code';
    return 'chat';
  }

  function extractFiles(replyText) {
    const files = [];
    const regex = /###\s*([^\n\r]+)\s*[\r\n]+```[^\n\r]*[\r\n]([\s\S]*?)```/g;
    let match;
    while ((match = regex.exec(replyText)) !== null) {
      const cleanName = match[1].trim().replace(/^[`"'/]+|[`"]+$/g, '');
      if (cleanName) files.push({ name: cleanName, content: match[2] });
    }
    if (!files.length) {
      const codeRegex = /```([a-zA-Z0-9_-]+)?\s*[\r\n]([\s\S]*?)```/g;
      let idx = 1;
      while ((match = codeRegex.exec(replyText)) !== null) {
        files.push({ name: `file_${idx}.${(match[1] || 'txt').toLowerCase()}`, content: match[2] });
        idx++;
      }
    }
    return files;
  }

  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const CRC_TABLE = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
      t[n] = c >>> 0;
    }
    return t;
  })();

  function crc32(bytes) {
    let c = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }

  function buildZip(files) {
    const encoder = new TextEncoder();
    const localParts = [];
    const centralParts = [];
    let offset = 0;

    files.forEach(f => {
      const nameBytes = encoder.encode(f.name);
      const dataBytes = encoder.encode(f.content);
      const crc = crc32(dataBytes);

      const lh = new Uint8Array(30);
      const lv = new DataView(lh.buffer);
      lv.setUint32(0, 0x04034b50, true);
      lv.setUint16(4, 20, true);
      lv.setUint16(6, 0x0800, true);
      lv.setUint32(14, crc, true);
      lv.setUint32(18, dataBytes.length, true);
      lv.setUint32(22, dataBytes.length, true);
      lv.setUint16(26, nameBytes.length, true);

      localParts.push(lh, nameBytes, dataBytes);

      const ch = new Uint8Array(46);
      const cv = new DataView(ch.buffer);
      cv.setUint32(0, 0x02014b50, true);
      cv.setUint16(4, 20, true);
      cv.setUint16(6, 20, true);
      cv.setUint16(8, 0x0800, true);
      cv.setUint32(16, crc, true);
      cv.setUint32(20, dataBytes.length, true);
      cv.setUint32(24, dataBytes.length, true);
      cv.setUint16(28, nameBytes.length, true);
      cv.setUint32(42, offset, true);

      centralParts.push(ch, nameBytes);
      offset += lh.length + nameBytes.length + dataBytes.length;
    });

    const centralSize = centralParts.reduce((s, p) => s + p.length, 0);
    const eocd = new Uint8Array(22);
    const ev = new DataView(eocd.buffer);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(8, files.length, true);
    ev.setUint16(10, files.length, true);
    ev.setUint32(12, centralSize, true);
    ev.setUint32(16, offset, true);

    return new Blob([...localParts, ...centralParts, eocd], { type: 'application/zip' });
  }

  const ICONS = {
    copy: '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1"/></svg>',
    check: '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>',
    edit: '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>',
    share: '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12v7a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-7"/><path d="M16 6l-4-4-4 4"/><path d="M12 2v14"/></svg>',
    download: '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12"/><path d="m7 11 5 5 5-5"/><path d="M5 21h14"/></svg>',
    mic: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="2.5" width="6" height="12" rx="3"/><path d="M5 11a7 7 0 0 0 14 0"/><path d="M12 18v3.5"/><path d="M8.5 21.5h7"/></svg>'
  };

  function iconBtn(cls, iconKey, title, onClick) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = cls;
    b.title = title;
    b.setAttribute('aria-label', title);
    b.innerHTML = ICONS[iconKey];
    b.addEventListener('click', () => onClick(b));
    return b;
  }

  function flashCopied(btn) {
    btn.innerHTML = ICONS.check;
    setTimeout(() => { btn.innerHTML = ICONS.copy; }, 1400);
  }

  function shareText(text) {
    if (navigator.share) {
      navigator.share({ text }).catch(() => {});
    } else {
      copyText(text, null);
      alert('Поділитись напряму не підтримується в цьому браузері — текст скопійовано.');
    }
  }

  function getCurrentChat() {
    return chats.find(c => c.id === currentChatId) || null;
  }

  function createNewChat() {
    if (isGenerating) stopGeneration();
    const empty = chats.find(c => Array.isArray(c.messages) && c.messages.length === 0);
    if (empty) {
      currentChatId = empty.id;
    } else {
      const nc = { id: Date.now().toString(), title: 'Новий чат', messages: [] };
      chats.unshift(nc);
      currentChatId = nc.id;
      saveChats();
    }
    renderChatList();
    renderMessages();
    toggleSidebar(false);
  }

  function switchChat(id) {
    if (isGenerating) stopGeneration();
    currentChatId = id;
    renderChatList();
    renderMessages();
    toggleSidebar(false);
  }

  function deleteChat(id) {
    deletedChats[id] = Date.now();
    chats = chats.filter(c => c.id !== id);
    if (currentChatId === id) currentChatId = chats.length ? chats[0].id : null;
    saveChats();
    if (!currentChatId) createNewChat();
    else {
      renderChatList();
      renderMessages();
    }
  }

  function renderChatList() {
    if (!chatListEl) return;
    chatListEl.innerHTML = '';
    chats.forEach(c => {
      const item = document.createElement('div');
      item.className = 'chat-item' + (c.id === currentChatId ? ' active' : '');
      item.addEventListener('click', () => switchChat(c.id));

      const title = document.createElement('span');
      title.className = 'chat-title';
      title.textContent = c.title || 'Новий чат';

      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'del-chat';
      del.textContent = '✕';
      del.title = 'Видалити чат';
      del.addEventListener('click', (e) => {
        e.stopPropagation();
        const ask = document.createElement('span'); ask.className = 'chat-title'; ask.textContent = 'Видалити чат?';
        const make = (t, fn) => { const x = document.createElement('button'); x.type = 'button'; x.className = 'del-yes'; x.textContent = t; x.onclick = (ev) => { ev.stopPropagation(); fn(); }; return x; };
        item.replaceChildren(ask, make('Так', () => deleteChat(c.id)), make('Ні', renderChatList));
      });

      item.appendChild(title);
      item.appendChild(del);
      chatListEl.appendChild(item);
    });
  }

  function openMessageEditor(msgDiv, msgIndex, role) {
    if (isGenerating) return;
    const current = getCurrentChat();
    if (!current || !current.messages[msgIndex]) return;
    if (msgDiv.querySelector('.edit-box')) return;

    const box = document.createElement('div');
    box.className = 'edit-box';

    const ta = document.createElement('textarea');
    ta.className = 'edit-textarea';
    ta.value = current.messages[msgIndex].content;

    const btns = document.createElement('div');
    btns.className = 'edit-btns';

    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'edit-cancel-btn';
    cancelBtn.textContent = 'Скасувати зміни';
    cancelBtn.addEventListener('click', () => {
      box.remove();
      Array.from(msgDiv.children).forEach(ch => { ch.style.display = ''; });
    });

    const saveBtn = document.createElement('button');
    saveBtn.type = 'button';
    saveBtn.className = 'edit-save-btn';
    saveBtn.textContent = 'Оновити';
    saveBtn.addEventListener('click', () => {
      const updated = ta.value.trim();
      if (!updated) return;
      current.messages[msgIndex].content = updated;
      current.messages = current.messages.slice(0, msgIndex + 1);
      if (msgIndex === 0 && role === 'user') {
        current.title = updated.slice(0, 32) + (updated.length > 32 ? '...' : '');
      }
      saveChats();
      renderChatList();
      renderMessages();
      runAssistant(updated);
    });

    btns.appendChild(cancelBtn);
    btns.appendChild(saveBtn);
    box.appendChild(ta);
    box.appendChild(btns);
    Array.from(msgDiv.children).forEach(ch => { ch.style.display = 'none'; });
    msgDiv.appendChild(box);
    ta.focus();
  }

  function refreshFromIndex(msgIndex) {
    if (isGenerating) return;
    const current = getCurrentChat();
    if (!current || !Array.isArray(current.messages) || !current.messages.length) return;

    current.messages = current.messages.slice(0, msgIndex + 1);
    let lastUser = '';
    for (let i = msgIndex; i >= 0; i--) {
      if (current.messages[i].role === 'user') {
        lastUser = current.messages[i].content;
        break;
      }
    }
    if (!lastUser) return;
    saveChats();
    renderMessages();
    runAssistant(lastUser);
  }

  function renderBotBody(div, text, mode, isPending, msgIndex, isError) {
    Array.from(div.querySelectorAll('.bot-body-wrap, .bot-actions')).forEach(el => el.remove());

    // Полный текст нужен для сборки ZIP, а на экране в zip-режиме показываем только краткое пояснение
    const fullText = text;
    if (mode === 'zip' && !isError) {
      text = text
        .replace(/###\s*[^\n\r]+\s*[\r\n]+```[^\n\r]*[\r\n][\s\S]*?```/g, '')
        .replace(/```[\s\S]*?```/g, '')
        .replace(/###[^\n\r]*[\r\n]+```[\s\S]*$/, '')
        .replace(/```[\s\S]*$/, '')
        .replace(/^#{1,6}\s+\S[^\n]*$/gm, '')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
      if (!text && !isPending && extractFiles(fullText).length) text = 'Готово — архів нижче.';
    }

    const wrap = document.createElement('div');
    wrap.className = 'bot-body-wrap';

    const codeRegex = /```([a-zA-Z0-9_.-]+)?\s*[\r\n]([\s\S]*?)```/g;
    let lastIndex = 0;
    let match;

    while ((match = codeRegex.exec(text)) !== null) {
      const before = text.slice(lastIndex, match.index);
      if (before.trim()) {
        const p = document.createElement('div');
        p.className = 'msg-text';
        setLinkedText(p, before.trim());
        wrap.appendChild(p);
      }

      const codeText = match[2].replace(/\n$/, '');
      const box = document.createElement('div');
      box.className = 'code-block';

      const head = document.createElement('div');
      head.className = 'code-block-head';

      const langSpan = document.createElement('span');
      langSpan.className = 'code-lang';
      langSpan.textContent = (match[1] || 'code').trim();

      const copyCodeBtn = document.createElement('button');
      copyCodeBtn.type = 'button';
      copyCodeBtn.className = 'copy-code-btn';
      copyCodeBtn.textContent = 'Копіювати';
      copyCodeBtn.addEventListener('click', () => copyText(codeText, copyCodeBtn));

      head.appendChild(langSpan);
      head.appendChild(copyCodeBtn);

      const pre = document.createElement('pre');
      pre.textContent = codeText;

      box.appendChild(head);
      box.appendChild(pre);
      wrap.appendChild(box);

      lastIndex = codeRegex.lastIndex;
    }

    const rest = text.slice(lastIndex);
    if (rest.trim() || wrap.childNodes.length === 0) {
      const p = document.createElement('div');
      p.className = 'msg-text';
      setLinkedText(p, rest.trim() || (isPending ? 'Думаю...' : ''));
      wrap.appendChild(p);
    }

    div.appendChild(wrap);

    if (!isPending && text && isError) {
      const bar = document.createElement('div');
      bar.className = 'bot-actions';
      const rb = document.createElement('button');
      rb.type = 'button';
      rb.className = 'dl-btn';
      rb.textContent = '↻ Спробувати ще раз';
      rb.addEventListener('click', retryLast);
      bar.appendChild(rb);
      div.appendChild(bar);
    } else if (!isPending && fullText) {
      const actionsBar = document.createElement('div');
      actionsBar.className = 'bot-actions';
      actionsBar.appendChild(iconBtn('bot-act-btn', 'copy', 'Копіювати', (btn) => { copyText(text, null); flashCopied(btn); }));
      actionsBar.appendChild(iconBtn('bot-act-btn', 'share', 'Поділитись', () => shareText(text)));
      actionsBar.appendChild(iconBtn('bot-act-btn', 'download', 'Завантажити', () => {
        openDownloadDialog({ text: fullText, files: extractFiles(fullText), base: 'sprite-world-answer' });
      }));

      const hasFileBlocks = /###\s*[^\n\r]+\s*[\r\n]+```/.test(fullText);
      if (mode === 'code' || mode === 'zip' || hasFileBlocks) {
        const files = extractFiles(fullText);
        if (files.length && (hasFileBlocks || mode === 'zip' || files.length > 1 || files[0].content.split('\n').length > 12)) {
          if (mode === 'zip' || files.length >= 2) {
            const zipBtn = document.createElement('button');
            zipBtn.type = 'button';
            zipBtn.className = 'dl-btn';
            zipBtn.textContent = `📦 Скачати .ZIP (${files.length})`;
            zipBtn.addEventListener('click', () => downloadBlob(buildZip(files), 'sprite-world-project.zip'));
            actionsBar.appendChild(zipBtn);
          }
          if (mode !== 'zip' && files.length <= 6) {
            files.forEach(f => {
              const btn = document.createElement('button');
              btn.type = 'button';
              btn.className = 'dl-btn sec';
              const safeName = f.name.split('/').pop() || 'code.txt';
              btn.textContent = `⬇ ${safeName}`;
              btn.addEventListener('click', () => {
                downloadBlob(new Blob([f.content], { type: 'text/plain;charset=utf-8' }), safeName);
              });
              actionsBar.appendChild(btn);
            });
          }
        }
      }
      div.appendChild(actionsBar);
    }
  }

  function appendUserMsg(text, idx, attachments) {
    if (!chatEl) return;
    const hint = chatEl.querySelector('.empty-hint');
    if (hint) hint.remove();

    const div = document.createElement('div');
    div.className = 'msg user';

    if (attachments && attachments.length) {
      const box = document.createElement('div');
      box.className = 'user-atts';
      attachments.forEach(a => {
        if (a.kind === 'image' && a.data) {
          const im = document.createElement('img');
          im.src = a.data; im.alt = a.name || 'image'; im.className = 'att-img';
          box.appendChild(im);
        } else {
          const ch = document.createElement('span');
          ch.className = 'att-chip';
          ch.textContent = (a.kind === 'image' ? '🖼 ' : '📄 ') + (a.name || 'файл');
          box.appendChild(ch);
        }
      });
      div.appendChild(box);
    }

    if (text) {
      const textEl = document.createElement('div');
      textEl.className = 'user-text';
      textEl.textContent = text;
      div.appendChild(textEl);
      const dec = decodeLayout(text);
      if (dec.changed) {
        const note = document.createElement('div');
        note.className = 'decoded-note';
        note.textContent = '↪ Розпізнано: ' + dec.text;
        div.appendChild(note);
      }
    }

    const bar = document.createElement('div');
    bar.className = 'msg-actions';

    bar.appendChild(iconBtn('user-act-btn', 'copy', 'Копіювати', (btn) => { copyText(text, null); flashCopied(btn); }));
    bar.appendChild(iconBtn('user-act-btn', 'edit', 'Редагувати', () => openMessageEditor(div, idx, 'user')));
    div.appendChild(bar);

    chatEl.appendChild(div);
    chatEl.scrollTop = chatEl.scrollHeight;
  }

  const when = (t) => new Date(t).toLocaleString('uk-UA', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: '2-digit' });

  async function api(body, signal) {
    const res = await fetch(API_URL, { method: 'POST', signal, headers: { 'Content-Type': 'application/json', 'x-sw-email': UEMAIL, 'x-sw-pass': swUser.password || '' }, body: JSON.stringify(body) });
    const d = await res.json().catch(() => ({}));
    if (d.usage) showUsage(d.usage);
    if (!res.ok || d.error) { const e = new Error((d.error && d.error.message) || 'HTTP ' + res.status); e.resetAt = d.error && d.error.resetAt; throw e; }
    return d;
  }

  function shrink(src, max) {
    return new Promise((ok) => {
      const im = new Image();
      im.onload = () => {
        const k = Math.min(1, max / Math.max(im.width, im.height));
        const c = document.createElement('canvas');
        c.width = Math.round(im.width * k); c.height = Math.round(im.height * k);
        c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
        ok(c.toDataURL('image/jpeg', 0.8));
      };
      im.onerror = () => ok(src);
      im.src = src;
    });
  }

  function showUsage(u) {
    let box = document.getElementById('usageBar');
    if (!box) {
      box = document.createElement('div'); box.id = 'usageBar';
      box.innerHTML = '<b></b><div>Ви використали ліміт · <button type="button">більше</button></div><div class="usage-pop" hidden></div>';
      document.querySelector('#main header').after(box);
      box.querySelector('button').onclick = () => { const p = box.querySelector('.usage-pop'); p.hidden = !p.hidden; };
      // дотик будь-де поза меню закриває його
      document.addEventListener('pointerdown', (e) => { if (!e.target.closest('#usageBar button, .usage-pop')) box.querySelector('.usage-pop').hidden = true; }, true);
    }
    const all = [u.msg, u.app, u.img];
    box.querySelector('b').textContent = Math.round(100 * all.reduce((s, x) => s + x.n, 0) / all.reduce((s, x) => s + x.max, 0)) + '%';
    box.querySelector('.usage-pop').textContent = [['💬 Повідомлення', u.msg], ['🎮 Ігри, сайти, програми', u.app], ['🖼 Картинки', u.img]]
      .map(([n, x]) => n + ': ' + x.n + ' з ' + x.max + (x.resetAt ? ' (оновиться ' + when(x.resetAt) + ')' : '')).join('\n');
  }

  async function loadLiveModels() {
    try {
      const { models } = await (await fetch('/api/models')).json();
      if (!models.length) return;
      const prev = aiSettings.model || modelSelect.value;
      modelSelect.innerHTML = '';
      modelSelect.add(new Option('Auto', AUTO_ID));
      const seen = new Set(); // однакові назви показуємо один раз
      models.forEach(m => {
        if (seen.has(m.label)) return;
        seen.add(m.label);
        modelSelect.add(new Option(m.label, m.id));
      });
      modelSelect.value = prev;
      if (!modelSelect.value) modelSelect.value = AUTO_ID;
    } catch (e) {}
  }

  // Кнопка «Запустити»: html-блок (разом з css/js) у захищеному вікні прямо в чаті
  function addRunner(div, text) {
    const blocks = [...String(text).matchAll(/```(\w+)[^\n]*\n([\s\S]*?)```/g)];
    const html = blocks.find(b => b[1].toLowerCase() === 'html');
    if (!html) return;
    const join = (re) => blocks.filter(b => re.test(b[1])).map(b => b[2]).join('\n');
    const code = html[2] + '<style>' + join(/^css$/i) + '</style><script>' + join(/^(js|javascript)$/i) + '<\/script>';
    const btn = document.createElement('button');
    btn.type = 'button'; btn.className = 'dl-btn'; btn.textContent = '▶ Запустити';
    let frame = null;
    btn.onclick = () => {
      if (frame) { frame.remove(); frame = null; btn.textContent = '▶ Запустити'; return; }
      frame = document.createElement('iframe');
      frame.className = 'run-frame'; frame.sandbox = 'allow-scripts allow-pointer-lock'; frame.srcdoc = code;
      div.appendChild(frame); btn.textContent = '■ Закрити'; frame.focus();
    };
    div.appendChild(btn);
    const full = document.createElement('button');
    full.type = 'button'; full.className = 'dl-btn'; full.textContent = 'На весь екран';
    full.onclick = () => {
      if (!frame) btn.onclick();
      const open = frame.requestFullscreen || frame.webkitRequestFullscreen;
      if (open) open.call(frame);
    };
    div.appendChild(full);
  }

  // Делает ссылки кликабельными (без innerHTML, только http/https)
  function setLinkedText(el, text) {
    el.textContent = '';
    String(text).split(/<?(https?:\/\/[^\s<>"]+)>?/g).forEach((part, i) => {
      if (!(i % 2)) { el.appendChild(document.createTextNode(part)); return; }
      const url = part.replace(/[.,;:!?)\]*]+$/, '');
      const a = document.createElement('a');
      a.href = url; a.textContent = url; a.target = '_blank'; a.rel = 'noopener noreferrer';
      a.style.color = '#60a5fa'; a.style.wordBreak = 'break-all';
      el.appendChild(a);
      el.appendChild(document.createTextNode(part.slice(url.length)));
    });
  }

  function appendBotMsg(text, modelName, mode, isPending, idx, isError) {
    if (!chatEl) return null;
    const hint = chatEl.querySelector('.empty-hint');
    if (hint) hint.remove();

    const div = document.createElement('div');
    div.className = 'msg bot' + (isError ? ' error' : '');

    if (modelName) {
      const tag = document.createElement('span');
      tag.className = 'model-tag';
      tag.textContent = modelName;
      div.appendChild(tag);
    }

    renderBotBody(div, text, mode, isPending, idx, isError);
    const stored = !isPending && ((getCurrentChat() || {}).messages || [])[idx];
    ((stored && stored.attachments) || []).forEach(a => {
      if (!a.data) return;
      const link = document.createElement('a'); link.href = a.data; link.download = 'image.jpg';
      const im = document.createElement('img'); im.src = a.data; im.className = 'gen-img';
      link.appendChild(im); div.appendChild(link);
    });
    if (!isPending && !isError) addRunner(div, text);
    chatEl.appendChild(div);
    chatEl.scrollTop = chatEl.scrollHeight;
    return div;
  }

  function scrollChatToBottom() {
    if (!chatEl) return;
    chatEl.scrollTop = chatEl.scrollHeight;
    requestAnimationFrame(() => { chatEl.scrollTop = chatEl.scrollHeight; });
  }

  function renderMessages(keepIfScrolledUp) {
    if (!chatEl) return;
    const prevTop = chatEl.scrollTop;
    const nearBottom = chatEl.scrollHeight - chatEl.clientHeight - prevTop < 220;
    chatEl.innerHTML = '';
    const current = getCurrentChat();
    if (!current || !Array.isArray(current.messages) || current.messages.length === 0) {
      const hint = document.createElement('div');
      hint.className = 'empty-hint';
      hint.textContent = 'Sprite World';
      chatEl.appendChild(hint);
      return;
    }
    current.messages.forEach((m, i) => {
      if (m.role === 'user') appendUserMsg(m.content, i, m.attachments);
      else appendBotMsg(m.content, m.model, m.mode, false, i, m.error);
    });
    if (keepIfScrolledUp && !nearBottom) chatEl.scrollTop = prevTop;
    else scrollChatToBottom();
    if (!translating) setTimeout(translateChat, 0);
  }

  // переклад відповідей ШІ після зміни мови (ваші повідомлення не чіпаємо)
  let translating = false;
  async function translateChat() {
    const chat = getCurrentChat();
    if (translating || !chat) return;
    const lang = aiSettings.lang;
    // довгі відповіді та файли з кодом не перекладаємо, щоб не обрізати
    const todo = (chat.messages || []).filter(m => m.lang && m.lang !== lang && !m.error && typeof m.content === 'string' && m.content.length <= 4000 && !m.content.includes('```'));
    if (!todo.length) return;
    translating = true;
    let failed = false;
    for (const m of todo) {
      m.tr = m.tr || { [m.lang]: m.content };
      try {
        if (!m.tr[lang]) m.tr[lang] = (await callTranslate(m.content, lang)).text;
        if (!m.tr[lang]) throw new Error('empty');
        m.content = m.tr[lang];
        m.lang = lang;
        chat.updated = Date.now();
        saveChats();
        if (getCurrentChat() === chat && !isGenerating) renderMessages(true);
      } catch (_) { failed = true; break; }
    }
    translating = false;
    if (!failed && (aiSettings.lang !== lang || getCurrentChat() !== chat)) translateChat();
  }
  async function callTranslate(text, lang) {
    const res = await fetch(API_URL, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-sw-email': UEMAIL, 'x-sw-pass': swUser.password || '' }, body: JSON.stringify({ action: 'translate', text, lang }) });
    const d = await res.json();
    if (!res.ok || d.error) throw new Error('translate');
    return d;
  }

  function buildSystemPrompt(mode) {
    const langName = LANG_NAMES[aiSettings.lang] || LANG_NAMES.uk;
    let sys = aiSettings.chatPrompt || DEFAULT_CHAT_PROMPTS[aiSettings.lang] || DEFAULT_CHAT_PROMPTS.uk;
    sys += '\n\nReply in this language: ' + langName + '.';
    sys += '\n\nWhenever you give the user complete code files or a project, put every file in its own block: first a line "### path/filename.ext", then a fenced code block with the full content of that file. Short snippets used only to explain something do not need this.';
    if (mode === 'zip') {
      sys += '\n\nThe user wants a whole project delivered as a ZIP archive. Provide ALL files of the project, each in the "### path/filename.ext" + fenced block format, complete and working. Do not skip files and do not shorten code. The app builds the ZIP itself from your file blocks and shows a download button, so NEVER say you cannot create or send a ZIP. STRICT OUTPUT FORMAT: first write ONE or TWO short sentences saying what you did, then immediately the file blocks, and nothing else. Do NOT add a README unless the user asked for it. Do NOT explain how to create, pack, unzip, install or run anything. Do NOT write any shell or PowerShell commands (zip, Compress-Archive, etc.). No extra explanations, no questions, no offers of further help.';
    }
    const STYLE_PROMPTS = {
      friendly: 'Style: be a friendly, warm conversational partner. Natural tone, light humour is fine, but stay accurate.',
      strict: 'Style: be a strict technical assistant. Precise and structured, no small talk, no emojis, point out errors and risks directly.',
      brief: 'Style: answer as briefly as possible. No filler, no preamble, do not repeat the question, only the essentials.'
    };
    sys += '\n\n' + (STYLE_PROMPTS[aiSettings.style] || STYLE_PROMPTS.friendly);
    if (aiSettings.activeMode === 'ideas') {
      sys += '\n\nMODE: Ideas / plugins / configs. The user builds plugins, mods, bots or configs (infer the platform from context). Reply with a short numbered list of concrete ideas: features, commands, permissions, config options. If the user names a plugin they are already making, suggest improvements and new features specifically for that plugin, and when useful give a ready config snippet in a code block. If the user says what it is for, tailor everything to that. Keep it compact.';
    }
    if (aiSettings.activeMode === 'quickcode') {
      sys += '\n\nMODE: Quick code / web. Give complete, working code immediately with minimal prose (at most one short sentence before or after). For web tasks produce complete runnable HTML/CSS/JS. Put every file in its own "### path/filename.ext" + fenced block.';
    }
    sys += '\n\nBe concise. If you truly cannot do something, say so in one short sentence — never write a long excuse and then do it anyway. The app itself turns your file blocks into download buttons, so never say you cannot attach or send files; just output the file blocks.';
    sys += '\n\nUsers often type with the wrong keyboard layout (English letters instead of Ukrainian/Russian, or the other way round, e.g. "ghbdtn" = "привіт"). If a message looks like that, silently work out what they meant and answer that, without commenting on the typo.';
    if (mode === 'code' || mode === 'zip') {
      sys += '\n\nThe user wants code files. Put every file in its own block: first a line "### path/filename.ext", then a fenced code block with the full file content. Do not skip files and do not shorten code.';
      if (aiSettings.codePrompt && aiSettings.codePrompt.trim()) sys += '\n\n' + aiSettings.codePrompt.trim();
    }
    return sys;
  }

  // ---------- Живий список моделей OpenRouter ----------
  let liveModels = [];        // [{id,name,free,created,ctx,price}]
  const AUTO_ID = 'openrouter/free';

  function parseModels(list) {
    return list.filter(m => m && m.id && !/^openrouter\//.test(m.id))
      .filter(m => {
        const out = m.architecture && m.architecture.output_modalities;
        return !out || (out.length === 1 && out[0] === 'text');
      })
      .filter(m => !/embed|rerank|audio|tts|image|vision-only|moderation|guard/i.test(m.id))
      .map(m => {
        const p = parseFloat(m.pricing && m.pricing.prompt);
        const q = parseFloat(m.pricing && m.pricing.completion);
        const free = /:free$/.test(m.id) || (p === 0 && q === 0);
        const inp = (m.architecture && m.architecture.input_modalities) || [];
        return {
          id: m.id,
          full: (m.name || m.id).replace(/\s*\(free\)\s*$/i, ''),
          vision: inp.indexOf('image') !== -1,
          name: (m.name || m.id).replace(/^[^:]+:\s+/, '').replace(/\s*\(free\)\s*$/i, ''),
          free,
          created: m.created || 0,
          ctx: m.context_length || 0,
          price: isNaN(p) ? 99 : p
        };
      });
  }

  async function loadOldModels() {
    try {
      let url = '/api/models';
      let all = [];
      for (let page = 0; page < 6 && url; page++) {
        const res = await fetch(url);
        if (!res.ok) throw new Error('models ' + res.status);
        const j = await res.json();
        all = all.concat(j.data || []);
        const next = j.links && j.links.next;
        url = null;
      }
      const parsed = parseModels(all);
      if (parsed.length < 5) throw new Error('too few');
      liveModels = parsed;
      buildModelSelect();
    } catch (e) {
      liveModels = [];
    }
  }

  const PINNED = [
    ['openai/gpt-oss-120b:free', 'ChatGPT / OpenAI'],
    ['google/gemma-4-31b-it:free', 'Google'],
    ['deepseek/deepseek-r1-0528:free', 'DeepSeek R1'],
    ['meta-llama/llama-3.3-70b-instruct:free', 'Llama 3.3 70B'],
    ['qwen/qwen-2.5-72b-instruct:free', 'Qwen 2.5 72B']
  ];

  const BRANDS = [
    { label: 'ChatGPT / OpenAI', re: /^openai\/(gpt|o\d)/i },
    { label: 'Gemini', re: /^google\/gemini/i },
    { label: 'Google Gemma', re: /^google\/gemma/i },
    { label: 'Claude', re: /^anthropic\/claude/i },
    { label: 'DeepSeek', re: /^deepseek\//i },
    { label: 'Llama', re: /^meta-llama\//i },
    { label: 'Qwen', re: /^qwen\//i },
    { label: 'Mistral', re: /^mistralai\//i }
  ];

  function newest(arr) {
    return arr.slice().sort((a, b) => b.created - a.created)[0];
  }

  const FAME = [/^openai\//, /^deepseek\//, /^google\/gemini/, /^anthropic\//, /^google\//, /^meta-llama\//, /^qwen\//, /^mistralai\//, /^x-ai\//, /^nvidia\//];
  function fameRank(id) {
    for (let i = 0; i < FAME.length; i++) if (FAME[i].test(id)) return i;
    return FAME.length;
  }

  function buildModelSelect() {
    if (!modelSelect || !liveModels.length) return;
    const prev = aiSettings.model || modelSelect.value;
    const items = liveModels.filter(m => m.free).map(m => ({ id: m.id, label: m.full, created: m.created }));
    PINNED.forEach(p => {
      if (!items.some(i => i.id === p[0])) items.push({ id: p[0], label: p[1], created: 0 });
    });
    items.sort((a, b) => fameRank(a.id) - fameRank(b.id) || b.created - a.created);

    const perRank = {};
    const shown = items.filter(i => {
      const r = fameRank(i.id);
      perRank[r] = (perRank[r] || 0) + 1;
      return r === FAME.length ? perRank[r] <= 25 : perRank[r] <= 4;
    });

    modelSelect.innerHTML = '';
    const add = (id, text) => {
      const o = document.createElement('option');
      o.value = id; o.textContent = text; modelSelect.appendChild(o);
    };
    add(AUTO_ID, 'Auto');
    shown.forEach(i => add(i.id, i.label));

    const exists = Array.from(modelSelect.options).some(o => o.value === prev);
    modelSelect.value = exists ? prev : AUTO_ID;
    aiSettings.model = modelSelect.value;
    saveSettings();
  }

  // ---------- Розумний Auto ----------
  function classify(text) {
    const t = (text || '').toLowerCase();
    const words = t.split(/\s+/).filter(Boolean).length;
    if (/```|створи\s+(код|zip)|\bкод\b|\bcode\b|скрипт|функці|\bбаг|python|javascript|\bjs\b|html|css|\bsql\b|react|програм|алгоритм|\bapi\b|компіл|debug|bug|exception|traceback/.test(t)) return 'code';
    if (/розв.?яж|реши|доведи|порахуй|обчисли|математ|рівняння|інтеграл|логічн|поетапно|step by step|prove|solve|\d\s*[-+*/^=]\s*\d/.test(t)) return 'reason';
    if (words <= 12 && t.length < 90) return 'fast';
    return 'general';
  }

  function sizeB(m) {
    const x = /(\d+(?:\.\d+)?)\s*b\b/i.exec(m.id);
    return x ? parseFloat(x[1]) : null;
  }

  function pickAutoCandidates(kind) {
    const free = liveModels.filter(m => m.free);
    if (!free.length) return [];
    const prefs = {
      code: [/coder/i, /claude/i, /gpt-oss|gpt-5|openai/i, /deepseek/i, /gemini/i, /glm|kimi|minimax/i, /qwen/i],
      reason: [/deepseek/i, /gpt-oss|openai/i, /qwen3|qwq|qwen/i, /gemini/i, /claude/i, /glm|kimi/i],
      general: [/gpt-oss|openai/i, /gemini/i, /claude/i, /llama.*70b|llama.*3\.3/i, /qwen/i, /deepseek/i, /glm|kimi/i],
      fast: []
    };
    let ordered = [];
    if (kind === 'vision') {
      const pref = [/gemma|gemini/i, /qwen/i, /llama/i, /nemotron/i, /claude|gpt|openai/i, /mistral|pixtral/i];
      const vis = free.filter(m => m.vision);
      pref.forEach(re => { ordered = ordered.concat(vis.filter(m => re.test(m.id)).sort((a, b) => b.created - a.created).slice(0, 1)); });
      ordered = ordered.concat(vis.sort((a, b) => b.created - a.created));
    } else if (kind === 'fast') {
      ordered = free.filter(m => { const b = sizeB(m); return b !== null && b >= 7 && b <= 32; })
        .sort((a, b) => sizeB(a) - sizeB(b) || b.created - a.created);
      ordered = ordered.concat(free.filter(m => /flash|mini|small|lite|nano|air/i.test(m.id)).sort((a, b) => b.created - a.created));
    } else {
      (prefs[kind] || prefs.general).forEach(re => {
        ordered = ordered.concat(free.filter(m => re.test(m.id)).sort((a, b) => b.ctx - a.ctx || b.created - a.created).slice(0, 2));
      });
    }
    const seen = new Set();
    return ordered.filter(m => !seen.has(m.id) && seen.add(m.id)).slice(0, 4);
  }

  // ---------- Запит до моделі ----------
  function toParts(c) {
    return typeof c === 'string' ? [{ type: 'text', text: c }] : c;
  }

  function lastUserIndex(current) {
    for (let i = current.messages.length - 1; i >= 0; i--) if (current.messages[i].role === 'user') return i;
    return -1;
  }

  function lastUserHasImages(current) {
    const i = lastUserIndex(current);
    return i >= 0 && (current.messages[i].attachments || []).some(a => a.kind === 'image' && a.data);
  }

  function buildHistory(current) {
    const out = [];
    const lastUser = lastUserIndex(current);
    current.messages.forEach((m, idx) => {
      if (m.error) return;
      const atts = m.attachments || [];
      let text = m.content || '';
      if (m.role === 'user') { const dec = decodeLayout(text); if (dec.changed) text = dec.text; }
      atts.filter(a => a.kind === 'file').forEach(f => {
        text += `\n\n[Файл: ${f.name}]\n\`\`\`\n${f.text}\n\`\`\``;
      });
      const imgs = atts.filter(a => a.kind === 'image');
      if (!text.trim() && !imgs.length) return;
      let content = text.trim();
      if (imgs.length) {
        if (idx === lastUser && imgs.some(a => a.data)) {
          content = [{ type: 'text', text: content || 'Опиши це зображення.' }]
            .concat(imgs.filter(a => a.data).map(a => ({ type: 'image_url', image_url: { url: a.data } })));
        } else {
          content = (content ? content + '\n\n' : '') + '[До повідомлення було додано зображень: ' + imgs.length + ']';
        }
      }
      const last = out[out.length - 1];
      if (last && last.role === m.role) {
        if (typeof last.content === 'string' && typeof content === 'string') last.content += '\n\n' + content;
        else last.content = toParts(last.content).concat(toParts(content));
      } else out.push({ role: m.role, content });
    });
    return out;
  }

  async function callModel(modelId, messages, maxTokens, outerSignal) {
    const ctrl = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; ctrl.abort(); }, 60000);
    const onAbort = () => ctrl.abort();
    if (outerSignal) outerSignal.addEventListener('abort', onAbort);
    try {
      for (let attempt = 0; attempt < 2; attempt++) {
        const res = await fetch(API_URL, {
          method: 'POST',
          signal: ctrl.signal,
          headers: {
            'Content-Type': 'application/json',
            'x-sw-email': UEMAIL,
            'x-sw-pass': swUser.password || ''
          },
          body: JSON.stringify({ model: modelId, messages, max_tokens: maxTokens })
        });
        const raw = await res.text();
        let data = null;
        try { data = JSON.parse(raw); } catch (e) {}
        const errMsg = data && data.error ? (data.error.message || JSON.stringify(data.error)) : (!res.ok ? raw.slice(0, 300) : '');
        if (!res.ok || (data && data.error)) {
          const afford = /can only afford (\d+)/i.exec(errMsg || '');
          if (res.status === 402 && afford && attempt === 0 && parseInt(afford[1], 10) > 300) {
            maxTokens = parseInt(afford[1], 10) - 50;
            continue;
          }
          const e = new Error('HTTP ' + res.status + ': ' + errMsg);
          e.status = res.status;
          throw e;
        }
        const choice = data && data.choices && data.choices[0];
        const msg = choice && choice.message;
        const reply = msg && msg.content ? String(msg.content).trim() : '';
        if (!reply) { const e = new Error('Порожня відповідь від моделі.'); e.status = 204; throw e; }
        return reply;
      }
    } catch (err) {
      if (timedOut) { const e = new Error('Модель відповідає надто довго.'); e.status = 408; throw e; }
      throw err;
    } finally {
      clearTimeout(timer);
      if (outerSignal) outerSignal.removeEventListener('abort', onAbort);
    }
  }

  async function runAssistant(userText) {
    const current = getCurrentChat();
    if (!current || isGenerating) return;
    const lastU = current.messages[lastUserIndex(current)] || {};
    const atts = lastU.attachments || [];
    const hasZip = atts.some(a => a.kind === 'file' && /\.zip$/i.test(a.name || ''));
    const dec = decodeLayout(userText);
    if (dec.changed) userText = dec.text;
    let mode = detectEndTrigger(userText, hasZip);
    if (aiSettings.activeMode === 'quickcode' && mode === 'chat') mode = 'code';
    const messages = [{ role: 'system', content: buildSystemPrompt(mode) }].concat(buildHistory(current));
    let source = (atts.find(a => a.kind === 'image' && a.data) || {}).data;
    const prevBot = current.messages[current.messages.length - 2];
    if (!source && prevBot && prevBot.role === 'assistant') source = ((prevBot.attachments || []).find(a => a.data) || {}).data;
    const pending = appendBotMsg('', 'Auto', mode, true, current.messages.length);
    abortController = new AbortController();
    setSendBtn(true);
    const msg = { role: 'assistant', content: '', model: '', mode: mode, error: false };
    try {
      const d = await api({ model: modelSelect.value, messages, text: userText, kind: mode === 'chat' ? 'chat' : 'app', image: source ? await shrink(source, 510) : undefined }, abortController.signal);
      msg.content = d.reply; msg.model = d.model;
      if (d.image) msg.attachments = [{ kind: 'image', name: 'image.jpg', data: await shrink(d.image, 768) }];
    } catch (e) {
      msg.error = true; msg.mode = 'chat';
      msg.content = e.name === 'AbortError' ? 'Зупинено.' : '⚠ ' + e.message + (e.resetAt ? ' Знову можна: ' + when(e.resetAt) : '');
    }
    abortController = null;
    setSendBtn(false);
    current.messages.push(msg);
    saveChats();
    loadLiveModels();
    const now = getCurrentChat();
    if (now && now.id === current.id) { if (pending) pending.remove(); renderMessages(true); }
  }

  function retryLast() {
    if (isGenerating) return;
    const current = getCurrentChat();
    if (!current) return;
    while (current.messages.length && current.messages[current.messages.length - 1].role === 'assistant') current.messages.pop();
    const lastUser = current.messages.length ? current.messages[current.messages.length - 1].content : '';
    if (!lastUser) return;
    saveChats();
    renderMessages();
    runAssistant(lastUser);
  }

  // ---------- Вкладення (фото, камера, файли) ----------
  let pendingAttachments = [];
  const MAX_ITEMS = 5;
  const MAX_FILE_BYTES = 500 * 1024;
  const MAX_FILE_CHARS = 30000;
  const TEXT_EXT = /\.(txt|md|markdown|json|csv|tsv|log|xml|yml|yaml|toml|ini|js|mjs|ts|tsx|jsx|py|java|c|h|cpp|cs|go|rs|php|rb|swift|kt|sh|bat|html|htm|css|scss|sql|vue|svelte)$/i;

  function showNote(text) {
    const bar = document.getElementById('attachBar');
    if (!bar) return;
    let n = bar.querySelector('.attach-note');
    if (!n) { n = document.createElement('div'); n.className = 'attach-note'; bar.prepend(n); }
    n.textContent = text;
    bar.classList.add('has-items');
    setTimeout(() => { if (n.parentNode) n.remove(); renderAttachBar(); }, 4000);
  }

  function renderAttachBar() {
    const bar = document.getElementById('attachBar');
    if (!bar) return;
    bar.innerHTML = '';
    pendingAttachments.forEach((a, i) => {
      const chip = document.createElement('div');
      chip.className = 'attach-chip';
      if (a.kind === 'image') {
        const im = document.createElement('img');
        im.src = a.data; im.alt = a.name;
        chip.appendChild(im);
      } else {
        const t = document.createElement('span');
        t.textContent = '📄 ' + a.name;
        chip.appendChild(t);
      }
      const x = document.createElement('button');
      x.type = 'button'; x.className = 'attach-x'; x.textContent = '✕'; x.title = 'Прибрати';
      x.addEventListener('click', () => { pendingAttachments.splice(i, 1); renderAttachBar(); });
      chip.appendChild(x);
      bar.appendChild(chip);
    });
    bar.classList.toggle('has-items', pendingAttachments.length > 0);
  }

  function downscaleImage(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        const max = 1024;
        const k = Math.min(1, max / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * k));
        const h = Math.max(1, Math.round(img.height * k));
        const cv = document.createElement('canvas');
        cv.width = w; cv.height = h;
        const ctx = cv.getContext('2d');
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        URL.revokeObjectURL(url);
        resolve(cv.toDataURL('image/jpeg', 0.75));
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('img')); };
      img.src = url;
    });
  }

  function readFileText(file) {
    return new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result || ''));
      r.onerror = () => reject(new Error('read'));
      r.readAsText(file);
    });
  }

  // ---------- ZIP: читаємо лише потрібні частини, архів до 2 ГБ ----------
  const MAX_ZIP_BYTES = 2 * 1024 * 1024 * 1024;
  const ZIP_TOTAL_CHARS = 60000;
  const ZIP_FILE_CHARS = 12000;
  const ZIP_SKIP = /(^|\/)(node_modules|\.git|__MACOSX|dist|build|\.idea|\.vscode)(\/|$)|\.DS_Store$/i;

  async function inflateRaw(blob) {
    if (typeof DecompressionStream === 'undefined') throw new Error('nodecomp');
    const stream = blob.stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return new Response(stream).arrayBuffer();
  }

  async function readZip(file) {
    const tailSize = Math.min(file.size, 65557 + 22);
    const tail = new DataView(await file.slice(file.size - tailSize).arrayBuffer());
    let eocd = -1;
    for (let i = tail.byteLength - 22; i >= 0; i--) {
      if (tail.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error('notzip');
    const cdSize = tail.getUint32(eocd + 12, true);
    const cdOff = tail.getUint32(eocd + 16, true);
    if (cdOff === 0xffffffff || cdSize === 0xffffffff) throw new Error('zip64');

    const cd = new DataView(await file.slice(cdOff, cdOff + cdSize).arrayBuffer());
    const dec = new TextDecoder('utf-8');
    const entries = [];
    let p = 0;
    while (p + 46 <= cd.byteLength && cd.getUint32(p, true) === 0x02014b50 && entries.length < 20000) {
      const flags = cd.getUint16(p + 8, true);
      const method = cd.getUint16(p + 10, true);
      const comp = cd.getUint32(p + 20, true);
      const size = cd.getUint32(p + 24, true);
      const nl = cd.getUint16(p + 28, true);
      const el = cd.getUint16(p + 30, true);
      const cl = cd.getUint16(p + 32, true);
      const off = cd.getUint32(p + 42, true);
      const name = dec.decode(new Uint8Array(cd.buffer, cd.byteOffset + p + 46, nl));
      if (!name.endsWith('/')) entries.push({ name, flags, method, comp, size, off });
      p += 46 + nl + el + cl;
    }
    const visible = entries.filter(e => !ZIP_SKIP.test(e.name));

    const textual = visible
      .filter(e => TEXT_EXT.test(e.name) && !(e.flags & 1) && e.size <= 400 * 1024 && (e.method === 0 || e.method === 8))
      .sort((a, b) => a.name.split('/').length - b.name.split('/').length || a.name.localeCompare(b.name));

    let out = '';
    let used = 0;
    let read = 0;
    for (const e of textual) {
      if (out.length >= ZIP_TOTAL_CHARS) break;
      try {
        const lh = new DataView(await file.slice(e.off, e.off + 30).arrayBuffer());
        const start = e.off + 30 + lh.getUint16(26, true) + lh.getUint16(28, true);
        const blob = file.slice(start, start + e.comp);
        const buf = e.method === 0 ? await blob.arrayBuffer() : await inflateRaw(blob);
        let t = dec.decode(buf);
        if (t.length > ZIP_FILE_CHARS) t = t.slice(0, ZIP_FILE_CHARS) + '\n…(файл обрізано)';
        out += '\n\n--- ' + e.name + ' ---\n' + t;
        read++;
      } catch (err) {
        if (err && err.message === 'nodecomp') throw err;
      }
    }

    const names = visible.map(e => e.name);
    const tree = names.slice(0, 300).join('\n') + (names.length > 300 ? '\n…ще ' + (names.length - 300) + ' файлів' : '');
    return {
      text: 'Структура архіву (' + visible.length + ' файлів):\n' + tree + out,
      read, total: visible.length, textCount: textual.length
    };
  }

  async function handleFiles(fileList) {
    const files = Array.from(fileList || []);
    for (const f of files) {
      if (pendingAttachments.length >= MAX_ITEMS) { showNote('Максимум ' + MAX_ITEMS + ' вкладень за раз.'); break; }
      try {
        if (/\.zip$/i.test(f.name || '') || f.type === 'application/zip' || f.type === 'application/x-zip-compressed') {
          if (f.size > MAX_ZIP_BYTES) { showNote('Архів «' + f.name + '» завеликий (максимум 2 ГБ).'); continue; }
          showNote('Читаю архів «' + f.name + '»…');
          try {
            const z = await readZip(f);
            pendingAttachments.push({ kind: 'file', name: f.name, text: z.text });
            showNote('Архів: прочитано ' + z.read + ' текстових файлів із ' + z.total + '. Решта (картинки, бінарні) — лише в списку.');
          } catch (err) {
            const m = err && err.message;
            showNote(m === 'zip64' ? 'Цей архів у форматі ZIP64 — не підтримується.' : m === 'nodecomp' ? 'Цей браузер не вміє розпаковувати zip. Онови браузер.' : 'Не вдалося прочитати «' + f.name + '» як zip.');
          }
          continue;
        }
        if ((f.type || '').indexOf('image/') === 0) {
          const data = await downscaleImage(f);
          pendingAttachments.push({ kind: 'image', name: f.name || 'photo.jpg', data });
        } else if ((f.type || '').indexOf('text/') === 0 || TEXT_EXT.test(f.name || '')) {
          if (f.size > MAX_FILE_BYTES) { showNote('Файл «' + f.name + '» завеликий (максимум 500 КБ).'); continue; }
          let text = await readFileText(f);
          if (text.length > MAX_FILE_CHARS) text = text.slice(0, MAX_FILE_CHARS) + '\n…(файл обрізано)';
          pendingAttachments.push({ kind: 'file', name: f.name, text });
        } else {
          showNote('«' + f.name + '»: підтримуються зображення та текстові файли (txt, код, json, csv…). PDF і Word — ні, zip — так.');
        }
      } catch (e) {
        showNote('Не вдалося прочитати «' + (f.name || 'файл') + '».');
      }
    }
    renderAttachBar();
  }

  function sendMessage() {
    if (isGenerating) {
      stopGeneration();
      return;
    }
    const text = promptInput ? promptInput.value.trim() : '';
    if (!text && !pendingAttachments.length) return;

    let current = getCurrentChat();
    if (!current) {
      createNewChat();
      current = getCurrentChat();
    }
    if (!current) return;

    const atts = pendingAttachments.slice();
    const msg = { role: 'user', content: text };
    if (atts.length) msg.attachments = atts;
    current.messages.push(msg);
    if (current.messages.length === 1) {
      const t = text || (atts[0] && atts[0].name) || 'Вкладення';
      current.title = t.slice(0, 32) + (t.length > 32 ? '...' : '');
    }
    pendingAttachments = [];
    renderAttachBar();
    saveChats();
    promptInput.value = '';
    autoResize();
    renderChatList();
    renderMessages();
    if (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) promptInput.blur();
    runAssistant(text);
  }

  function autoResize() {
    if (!promptInput) return;
    promptInput.style.height = 'auto';
    promptInput.style.height = Math.min(promptInput.scrollHeight, 120) + 'px';
  }

  function appendToPrompt(phrase) {
    if (!promptInput) return;
    const v = promptInput.value.replace(/\s+$/, '');
    promptInput.value = (v ? v + ' ' : '') + phrase;
    autoResize();
    toggleSidebar(false);
    promptInput.focus();
  }

  function on(id, evt, fn) {
    const el = document.getElementById(id);
    if (el) el.addEventListener(evt, fn);
  }

  function applyTheme() {
    const t = aiSettings.theme === 'dark' ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', t);
    const tb = document.getElementById('themeBtn');
    if (tb) { tb.textContent = t === 'dark' ? '☀' : '🌙'; tb.title = t === 'dark' ? 'Світла тема' : 'Темна тема'; }
  }

  function fitViewport() {
    const vv = window.visualViewport;
    const h = vv ? vv.height : window.innerHeight;
    document.documentElement.style.setProperty('--app-h', Math.round(h) + 'px');
    if (window.scrollX || window.scrollY) window.scrollTo(0, 0);
    if (document.scrollingElement) document.scrollingElement.scrollTop = 0;
  }

  function init() {
    fitViewport();
    window.addEventListener('resize', fitViewport);
    window.addEventListener('scroll', () => { if (window.scrollY || window.scrollX) window.scrollTo(0, 0); }, { passive: true });
    if (window.visualViewport) {
      window.visualViewport.addEventListener('resize', fitViewport);
      window.visualViewport.addEventListener('scroll', fitViewport);
    }
    applyTheme();
    const plus = document.getElementById('plusBtn');
    const menu = document.getElementById('attachMenu');
    if (plus && menu) {
      plus.addEventListener('click', (e) => { e.stopPropagation(); menu.classList.toggle('open'); });
      document.addEventListener('click', (e) => { if (!menu.contains(e.target)) menu.classList.remove('open'); });
      [['attachCameraBtn', 'cameraInput'], ['attachPhotoBtn', 'photoInput'], ['attachFileBtn', 'fileInput']].forEach(([b, i]) => {
        on(b, 'click', () => { menu.classList.remove('open'); const inp = document.getElementById(i); if (inp) inp.click(); });
        const inp = document.getElementById(i);
        if (inp) inp.addEventListener('change', async () => { await handleFiles(inp.files); inp.value = ''; });
      });
    }
    on('themeBtn', 'click', () => {
      aiSettings.theme = aiSettings.theme === 'dark' ? 'light' : 'dark';
      saveSettings();
      applyTheme();
    });
    on('menuBtn', 'click', () => toggleSidebar());
    on('closeSideBtn', 'click', () => toggleSidebar(false));
    on('overlay', 'click', () => toggleSidebar(false));
    on('newChatBtn', 'click', createNewChat);
    on('tabChatsBtn', 'click', () => switchSideTab('chats'));
    on('tabCodeBtn', 'click', () => switchSideTab('code'));
    on('addCodeTriggerBtn', 'click', () => appendToPrompt('створи код'));
    on('addZipTriggerBtn', 'click', () => appendToPrompt('створи zip'));
    on('openCodeRulesBtn', 'click', () => openAiModal('code'));
    on('openAiSettingsBtn', 'click', () => openAiModal('chat'));
    on('closeModalBtn', 'click', closeAiModal);
    on('modalTabChatBtn', 'click', () => switchModalTab('chat'));
    on('modalTabCodeBtn', 'click', () => switchModalTab('code'));
    on('saveSettingsBtn', 'click', saveAiSettings);
    if (aiModal) aiModal.addEventListener('click', (e) => { if (e.target === aiModal) closeAiModal(); });

    if (sendBtn) sendBtn.addEventListener('click', () => { if (micOn) stopMic(); sendMessage(); });

    if (micBtn) {
      renderMicBtn();
      micBtn.addEventListener('click', () => { if (micOn) stopMic(); else startMic(); });
    }
    on('tabModesBtn', 'click', () => switchSideTab('modes'));
    document.querySelectorAll('.mode-btn').forEach(b => b.addEventListener('click', () => setMode(b.dataset.mode)));
    on('modeChipX', 'click', () => { aiSettings.activeMode = ''; saveSettings(); renderModeUI(); });
    on('exportChatBtn', 'click', exportCurrentChat);
    const dlModal = document.getElementById('dlModal');
    if (dlModal) dlModal.addEventListener('click', (e) => { if (e.target === dlModal) dlModal.classList.remove('open'); });
    const styleBtn = document.getElementById('styleBtn');
    const styleMenu = document.getElementById('styleMenu');
    if (styleBtn && styleMenu) {
      styleBtn.addEventListener('click', (e) => { e.stopPropagation(); styleMenu.classList.toggle('open'); });
      document.addEventListener('click', (e) => { if (!styleMenu.contains(e.target)) styleMenu.classList.remove('open'); });
      styleMenu.querySelectorAll('button').forEach(b => b.addEventListener('click', () => {
        aiSettings.style = b.dataset.style;
        saveSettings();
        renderStyleUI();
        styleMenu.classList.remove('open');
      }));
    }
    renderStyleUI();
    renderModeUI();
    document.addEventListener('visibilitychange', () => { if (!document.hidden && !isGenerating) cloudSyncNow(); });

    if (promptInput) {
      promptInput.addEventListener('input', autoResize);
      promptInput.addEventListener('keydown', (e) => {
        const isTouch = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
        if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && !isTouch) {
          e.preventDefault();
          sendMessage();
        }
      });
    }

    if (langSelect) {
      langSelect.addEventListener('change', () => {
        chats.forEach(c => (c.messages || []).forEach(m => { if (m.role !== 'user' && !m.lang) m.lang = aiSettings.lang; }));
        aiSettings.lang = langSelect.value;
        if (!aiSettings.isCustomChatPrompt) aiSettings.chatPrompt = DEFAULT_CHAT_PROMPTS[aiSettings.lang];
        saveSettings();
        saveChats();
        translateChat();
      });
    }

    if (modelSelect) {
      if (aiSettings.model && Array.from(modelSelect.options).some(o => o.value === aiSettings.model)) {
        modelSelect.value = aiSettings.model;
      }
      modelSelect.addEventListener('change', () => {
        aiSettings.model = modelSelect.value;
        saveSettings();
      });
    }

    const pb = document.getElementById('pagesBtn'), pm = document.getElementById('pagesMenu');
    if (pb && pm) {
      pb.addEventListener('click', (e) => { e.stopPropagation(); pm.hidden = !pm.hidden; pb.setAttribute('aria-expanded', String(!pm.hidden)); });
      document.addEventListener('click', (e) => { if (!pm.contains(e.target)) pm.hidden = true; });
    }
    createNewChat();
    renderChatList();
    renderMessages();
    loadLiveModels();
    cloudSyncNow().then(() => api({ action: 'usage' })).catch(() => {});
  }

    // ================= Розпізнавання неправильної розкладки (EN ↔ UA/RU) =================
  const KEYS_EN = "qwertyuiop[]asdfghjkl;'zxcvbnm,./`";
  const KEYS_RU = 'йцукенгшщзхъфывапролджэячсмитьбю.ё';
  const KEYS_UK = 'йцукенгшщзхїфівапролджєячсмитьбю.ґ';
  const EN2RU = {}, EN2UK = {}, CYR2EN = {};
  for (let i = 0; i < KEYS_EN.length; i++) {
    EN2RU[KEYS_EN[i]] = KEYS_RU[i];
    EN2UK[KEYS_EN[i]] = KEYS_UK[i];
    CYR2EN[KEYS_RU[i]] = KEYS_EN[i];
    CYR2EN[KEYS_UK[i]] = KEYS_EN[i];
  }
  CYR2EN['.'] = '/'; // на кириличній розкладці "." — це клавіша "/"

  const WORDS_CYR = new Set(('привіт привет вітаю здрастуйте здравствуйте добрий добрый день вечір вечер ранок доброго дякую спасибо будь ласка пожалуйста ' +
    'допоможи допомогти помоги помочь напиши написати напишите напиши зроби зробити сделай сделать створи створити создай создать скажи розкажи расскажи поясни объясни ' +
    'що как какой яка який яке такий чому почему коли когда де где хто кто мені мне тобі тебе можеш можешь можна можно потрібно нужно хочу хочеш хочешь ' +
    'код сайт гра гру игра игру чат файл файли помилка ошибка працює работает працюють мова язык плагін плагин конфіг конфиг ідея ідеї идея идеи сервер ' +
    'програма програму программа скрипт функція функция проект проєкт тест текст відповідь ответ питання вопрос приклад пример покажи покажіть дай дайте ' +
    'це это цей этот той той ось вот тут тут там тепер сейчас зараз завжди всегда ніколи никогда дуже очень добре хорошо погано плохо гарно красиво ' +
    'українська украинский російська русский англійська английский переклади переведи переклад перевод ' +
    'знаєш знаешь розумієш понимаешь думаєш думаешь вмієш умеешь робиш делаешь пишу пишешь ' +
    'для про при після после перед через між между всі все всё тільки только також также ще еще вже уже ' +
    'мій мой твій твой наш ваш його её їх их себе собі ' +
    'чи або или але но тому потому якщо если тоді тогда бо потому що ' +
    'будь були были буде будет має имеет може может треба надо ' +
    'так нет ні ага ладно добре окей').split(/\s+/).filter(w => w.length >= 3));

  const WORDS_EN = new Set(('the and you are how what why when where who which this that these those with for from can could would should will have has had make create write ' +
    'code please help hello hey thanks thank not but about into out over any some all your yours our their them they his her its was were been being does did done ' +
    'tell show give need want like know think work works working use using used get got let just also very much many more most other another same then than there here ' +
    'html css javascript python java plugin config server site website game file error bug function class project test text answer question example ' +
    'minecraft discord telegram bot script api json yaml sql react node').split(/\s+/).filter(w => w.length >= 3));

  function stripEdgePunct(w) { return w.replace(/^[^\p{L}]+|[^\p{L}]+$/gu, '').toLowerCase(); }

  function scoreWords(text, dict) {
    let score = 0;
    text.split(/\s+/).forEach(tok => {
      const w = stripEdgePunct(tok);
      if (w.length >= 3 && dict.has(w)) score += w.length;
    });
    return score;
  }

  // Латинські символи → кирилиця. Розділові знаки (, .) в кінці слова залишаємо як є.
  function latToCyr(text, map) {
    return text.split(/(\s+)/).map(tok => {
      if (/^\s*$/.test(tok)) return tok;
      return Array.from(tok).map((ch, i, arr) => {
        const low = ch.toLowerCase();
        const atEnd = i === arr.length - 1;
        if ((ch === ',' || ch === '.') && atEnd && arr.length > 1) return ch;
        const m = map[low];
        if (!m) return ch;
        return ch !== low ? m.toUpperCase() : m;
      }).join('');
    }).join('');
  }

  function cyrToLat(text) {
    return Array.from(text).map(ch => {
      const low = ch.toLowerCase();
      const m = CYR2EN[low];
      if (!m) return ch;
      return ch !== low ? m.toUpperCase() : m;
    }).join('');
  }

  const RE_LAT_MSG = /^[A-Za-z0-9\s\[\];',./`!?:()\-+=_"@#$%^&*{}|<>~\\]+$/;
  const RE_HAS_LAT = /[A-Za-z]/;
  const RE_HAS_CYR = /[А-Яа-яІіЇїЄєҐґЁёЪъЭэЫы]/;

  function decodeLayout(text) {
    const src = String(text || '');
    const out = { changed: false, text: src };
    if (!src.trim() || src.indexOf('```') !== -1 || /https?:\/\//i.test(src)) return out;

    if (RE_HAS_LAT.test(src) && !RE_HAS_CYR.test(src) && RE_LAT_MSG.test(src)) {
      if (scoreWords(src, WORDS_EN) > 0) return out; // це справжня англійська
      const uk = latToCyr(src, EN2UK);
      const ru = latToCyr(src, EN2RU);
      const su = scoreWords(uk, WORDS_CYR);
      const sr = scoreWords(ru, WORDS_CYR);
      if (Math.max(su, sr) >= 3) {
        const pickRu = sr > su || (sr === su && aiSettings.lang === 'ru');
        return { changed: true, text: pickRu ? ru : uk };
      }
      return out;
    }

    if (RE_HAS_CYR.test(src) && !RE_HAS_LAT.test(src)) {
      if (scoreWords(src, WORDS_CYR) > 0) return out; // це справжній текст кирилицею
      const en = cyrToLat(src);
      if (scoreWords(en, WORDS_EN) >= 3) return { changed: true, text: en };
    }
    return out;
  }

  // ================= Голосовий ввід (мікрофон) =================
  const VOICE_LANG = { uk: 'uk-UA', ru: 'ru-RU', en: 'en-US' };
  const micBtn = document.getElementById('micBtn');
  let recog = null;
  let micOn = false;
  let micBase = '';
  let micFinal = '';

  function renderMicBtn() {
    if (!micBtn) return;
    micBtn.classList.toggle('recording', micOn);
    micBtn.title = micOn ? 'Зупинити запис' : 'Голосовий ввід';
    micBtn.innerHTML = micOn ? '<span class="stop-circle"><span class="stop-square"></span></span>' : ICONS.mic;
  }

  function stopMic() {
    micOn = false;
    if (recog) { try { recog.stop(); } catch (e) {} }
    renderMicBtn();
  }

  function startMic() {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) { showNote('Голосовий ввід не підтримується в цьому браузері. Спробуй Chrome, Edge або Safari.'); return; }
    if (isGenerating) return;
    recog = new SR();
    recog.lang = VOICE_LANG[aiSettings.lang] || 'uk-UA';
    recog.continuous = true;
    recog.interimResults = true;
    micBase = promptInput.value ? promptInput.value.replace(/\s+$/, '') + ' ' : '';
    micFinal = '';
    recog.onresult = (e) => {
      let interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) micFinal += r[0].transcript; else interim += r[0].transcript;
      }
      promptInput.value = micBase + micFinal + interim;
      autoResize();
    };
    recog.onerror = (e) => {
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
        showNote('Немає доступу до мікрофона. Дозволь його в налаштуваннях браузера для цього сайту.');
        stopMic();
      } else if (e.error === 'audio-capture') {
        showNote('Мікрофон не знайдено.');
        stopMic();
      }
    };
    recog.onend = () => {
      if (!micOn) { renderMicBtn(); return; }
      // браузер сам завершує запис після паузи — продовжуємо, поки користувач не натисне стоп
      micBase = promptInput.value ? promptInput.value.replace(/\s+$/, '') + ' ' : '';
      micFinal = '';
      try { recog.start(); } catch (err) { stopMic(); }
    };
    try {
      micOn = true;
      recog.start();
      renderMicBtn();
    } catch (err) {
      micOn = false;
      renderMicBtn();
    }
  }

  // ================= Стиль відповіді і режими =================
  const STYLE_NAMES = { friendly: 'Дружній', strict: 'Суворий технічний', brief: 'Коротко' };
  const MODE_NAMES = { ideas: '💡 Ідеї / плагіни / конфіги', quickcode: '⚡ Швидкий код / веб' };

  function renderStyleUI() {
    const b = document.getElementById('styleBtn');
    if (b) b.textContent = 'Стиль: ' + (STYLE_NAMES[aiSettings.style] || STYLE_NAMES.friendly) + ' ▾';
    document.querySelectorAll('#styleMenu button').forEach(x => x.classList.toggle('active', x.dataset.style === aiSettings.style));
  }

  function renderModeUI() {
    const chip = document.getElementById('modeChip');
    const txt = document.getElementById('modeChipText');
    if (chip && txt) {
      chip.hidden = !aiSettings.activeMode;
      txt.textContent = MODE_NAMES[aiSettings.activeMode] || '';
    }
    document.querySelectorAll('.mode-btn').forEach(b => b.classList.toggle('active', b.dataset.mode === aiSettings.activeMode));
  }

  function setMode(m) {
    aiSettings.activeMode = aiSettings.activeMode === m ? '' : m;
    saveSettings();
    renderModeUI();
    toggleSidebar(false);
    if (promptInput) promptInput.focus();
  }

  // ================= Завантаження файлів =================
  const DL_EXTS = ['zip', 'txt', 'md', 'html', 'css', 'js', 'json', 'xml', 'yml', 'java', 'py', 'ts', 'sql', 'sh', 'csv', 'php', 'c', 'cpp', 'cs', 'go', 'rs', 'kt'];
  const CP1251_EXTRA = { 'Ё': 0xA8, 'ё': 0xB8, 'Є': 0xAA, 'є': 0xBA, 'І': 0xB2, 'і': 0xB3, 'Ї': 0xAF, 'ї': 0xBF, 'Ґ': 0xA5, 'ґ': 0xB4, '№': 0xB9 };

  function encodeText(str, enc) {
    if (enc === 'utf-16le') {
      const buf = new Uint8Array(2 + str.length * 2);
      buf[0] = 0xFF; buf[1] = 0xFE;
      for (let i = 0; i < str.length; i++) {
        const c = str.charCodeAt(i);
        buf[2 + i * 2] = c & 0xFF;
        buf[3 + i * 2] = c >> 8;
      }
      return buf;
    }
    if (enc === 'cp1251') {
      const bytes = [];
      for (const ch of str) {
        const c = ch.codePointAt(0);
        if (c < 0x80) bytes.push(c);
        else if (c >= 0x410 && c <= 0x44F) bytes.push(c - 0x410 + 0xC0);
        else if (CP1251_EXTRA[ch] !== undefined) bytes.push(CP1251_EXTRA[ch]);
        else bytes.push(0x3F);
      }
      return new Uint8Array(bytes);
    }
    const body = new TextEncoder().encode(str);
    if (enc === 'utf-8-bom') {
      const out = new Uint8Array(body.length + 3);
      out.set([0xEF, 0xBB, 0xBF]); out.set(body, 3);
      return out;
    }
    return body;
  }

  function cleanFileBase(name) {
    return String(name || '').replace(/[\\/:*?"<>|\x00-\x1f]/g, '').replace(/\s+/g, '-').replace(/^\.+/, '').slice(0, 80) || 'file';
  }

  function openDownloadDialog(src) {
    const modal = document.getElementById('dlModal');
    const card = document.getElementById('dlCard');
    if (!modal || !card) return;
    const files = (src.files || []).filter(f => f && f.name);
    let ext = 'md';
    let base = src.base || 'sprite-world-answer';
    if (files.length >= 2) ext = 'zip';
    else if (files.length === 1) {
      const fn = files[0].name.split('/').pop();
      const dot = fn.lastIndexOf('.');
      if (dot > 0) { ext = fn.slice(dot + 1).toLowerCase(); base = fn.slice(0, dot); }
      else ext = 'txt';
    } else if (src.defaultExt) ext = src.defaultExt;

    card.innerHTML = '';
    const h = document.createElement('h3'); h.textContent = src.title || 'Завантажити відповідь'; card.appendChild(h);

    const l1 = document.createElement('label'); l1.textContent = 'Назва файлу'; card.appendChild(l1);
    const nameIn = document.createElement('input'); nameIn.type = 'text'; nameIn.value = base; nameIn.maxLength = 80; card.appendChild(nameIn);

    const l2 = document.createElement('label'); l2.textContent = 'Формат'; card.appendChild(l2);
    const extBox = document.createElement('div'); extBox.className = 'dl-exts'; card.appendChild(extBox);
    const l3 = document.createElement('label'); l3.textContent = 'Або своє розширення (після крапки)'; card.appendChild(l3);
    const customIn = document.createElement('input'); customIn.type = 'text'; customIn.maxLength = 12; customIn.placeholder = 'наприклад: toml, kts, properties'; card.appendChild(customIn);

    const l4 = document.createElement('label'); l4.textContent = 'Кодування (для не-zip)'; card.appendChild(l4);
    const encSel = document.createElement('select');
    [['utf-8', 'UTF-8'], ['utf-8-bom', 'UTF-8 з BOM'], ['utf-16le', 'UTF-16 LE'], ['cp1251', 'Windows-1251']].forEach(([v, t]) => {
      const o = document.createElement('option'); o.value = v; o.textContent = t; encSel.appendChild(o);
    });
    card.appendChild(encSel);

    const hint = document.createElement('div'); hint.className = 'dl-hint'; card.appendChild(hint);

    function activeExt() {
      const c = customIn.value.trim().replace(/^\.+/, '').toLowerCase().replace(/[^a-z0-9_+-]/g, '');
      return c || ext;
    }
    function refresh() {
      const e = activeExt();
      extBox.querySelectorAll('.dl-ext').forEach(b => b.classList.toggle('active', !customIn.value.trim() && b.dataset.ext === ext));
      encSel.disabled = e === 'zip';
      if (e === 'zip') hint.textContent = files.length ? 'ZIP з ' + files.length + ' файл(ів) зі структурою папок.' : 'ZIP з одним файлом (' + cleanFileBase(nameIn.value) + '.md).';
      else if (files.length === 1) hint.textContent = 'Збережеться вміст файлу ' + files[0].name + ' під обраним розширенням.';
      else if (files.length >= 2) hint.textContent = 'Тут кілька файлів — для них краще ZIP. З іншим форматом збережеться весь текст відповіді.';
      else hint.textContent = 'Збережеться весь текст.';
    }
    DL_EXTS.forEach(x => {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'dl-ext'; b.dataset.ext = x; b.textContent = '.' + x;
      b.addEventListener('click', () => { ext = x; customIn.value = ''; refresh(); });
      extBox.appendChild(b);
    });
    customIn.addEventListener('input', refresh);
    nameIn.addEventListener('input', refresh);

    const actions = document.createElement('div'); actions.className = 'dl-actions';
    const cancel = document.createElement('button'); cancel.type = 'button'; cancel.textContent = 'Скасувати';
    cancel.addEventListener('click', () => modal.classList.remove('open'));
    const go = document.createElement('button'); go.type = 'button'; go.className = 'go'; go.textContent = 'Завантажити';
    go.addEventListener('click', () => {
      const e = activeExt();
      const b = cleanFileBase(nameIn.value);
      if (e === 'zip') {
        const entries = files.length ? files.map(f => ({ name: f.name.replace(/^\/+/, ''), content: f.content })) : [{ name: b + '.md', content: src.text }];
        downloadBlob(buildZip(entries), b + '.zip');
      } else {
        const content = files.length === 1 ? files[0].content : src.text;
        downloadBlob(new Blob([encodeText(content, encSel.value)], { type: 'application/octet-stream' }), b + '.' + e);
      }
      modal.classList.remove('open');
    });
    actions.appendChild(cancel); actions.appendChild(go); card.appendChild(actions);

    refresh();
    modal.classList.add('open');
  }

  function chatToMarkdown(chat) {
    const lines = ['# ' + (chat.title || 'Sprite World AI'), ''];
    (chat.messages || []).forEach(m => {
      if (m.error) return;
      lines.push(m.role === 'user' ? '**Ви:**' : '**Sprite World AI:**', '', m.content || '', '');
    });
    return lines.join('\n');
  }

  function exportCurrentChat() {
    const c = getCurrentChat();
    if (!c || !c.messages.length) { showNote('У чаті ще немає повідомлень.'); return; }
    openDownloadDialog({ title: 'Завантажити діалог', text: chatToMarkdown(c), files: [], base: cleanFileBase(c.title || 'chat'), defaultExt: 'md' });
  }

  // ================= Хмарне збереження (акаунт) =================
  let cloudTimer = null;
  let cloudBusy = false;
  let cloudDirty = false;
  let cloudRetry = 0;

  function setSync(text) {
    const el = document.getElementById('syncStatus');
    if (el) el.textContent = text;
  }

  function cloudPayload() {
    const slim = (c) => {
      const copy = JSON.parse(JSON.stringify(c));
      (copy.messages || []).forEach(m => {
        (m.attachments || []).forEach(a => {
          if (a.kind === 'image') { delete a.data; }
          else if (a.text && a.text.length > 8000) a.text = a.text.slice(0, 8000) + '\n…';
        });
      });
      return copy;
    };
    let list = chats.filter(c => (c.messages || []).length > 0).sort((a, b) => (b.updated || 0) - (a.updated || 0)).map(slim);
    let body = { chats: list, settings: aiSettings, deleted: deletedChats };
    while (JSON.stringify(body).length > 3800000 && list.length > 1) { list.pop(); body.chats = list; }
    return body;
  }

  function cloudCall(action, data) {
    return fetch(CLOUD_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: UEMAIL, password: swUser.password, action, data })
    }).then(r => r.json().catch(() => ({})).then(j => ({ status: r.status, body: j })));
  }

  function adoptMerged(m) {
    if (!m) return;
    const localById = {};
    chats.forEach(c => { localById[c.id] = c; });
    const merged = (m.chats || []).map(sc => {
      const lc = localById[sc.id];
      return lc && (lc.updated || 0) >= (sc.updated || 0) ? lc : sc;
    });
    // чати, які ще не доїхали на сервер, лишаємо
    chats.forEach(c => { if (!merged.some(x => x.id === c.id) && !(m.deleted && m.deleted[c.id])) merged.push(c); });
    merged.sort((a, b) => (b.updated || 0) - (a.updated || 0));
    chats = merged;
    deletedChats = m.deleted || deletedChats;
    if (m.settings && (m.settings.updated || 0) > (aiSettings.updated || 0)) {
      aiSettings = m.settings;
      if (!LANG_NAMES[aiSettings.lang]) aiSettings.lang = 'uk';
      if (!aiSettings.style) aiSettings.style = 'friendly';
      if (typeof aiSettings.activeMode !== 'string') aiSettings.activeMode = '';
      if (langSelect) langSelect.value = aiSettings.lang;
      if (modelSelect && aiSettings.model && Array.from(modelSelect.options).some(o => o.value === aiSettings.model)) modelSelect.value = aiSettings.model;
      applyTheme(); renderStyleUI(); renderModeUI();
    }
    persistLocal();
  }

  let firstSyncDone = false;
  function afterMerge() {
    if (!firstSyncDone) {
      firstSyncDone = true;
      // при першому заході з іншого пристрою прибираємо порожній чат-заглушку і відкриваємо останній справжній
      if (chats.some(c => (c.messages || []).length > 0)) {
        chats = chats.filter(c => (c.messages || []).length > 0 || c.id === currentChatId);
        const cur = getCurrentChat();
        if (!cur) currentChatId = chats[0].id;
        persistLocal();
      }
    }
    if (!getCurrentChat()) currentChatId = chats.length ? chats[0].id : null;
    if (!currentChatId) { createNewChat(); return; }
    renderChatList();
    if (!isGenerating) renderMessages(true);
  }

  function cloudSyncNow() {
    if (cloudBusy) { cloudDirty = true; return Promise.resolve(); }
    cloudBusy = true;
    cloudDirty = false;
    setSync('☁ Синхронізація…');
    return cloudCall('sync', cloudPayload()).then(res => {
      if (res.status === 200 && res.body && res.body.ok) {
        adoptMerged(res.body.data);
        afterMerge();
        cloudRetry = 0;
        setSync('☁ Збережено в акаунті');
      } else if ((res.status === 401 || res.status === 404) && cloudRetry < 4) {
        // акаунт ще не доїхав на сервер — пробуємо знову
        cloudRetry++;
        setTimeout(cloudSyncNow, 2500);
        setSync('☁ Чекаю на акаунт…');
      } else {
        setSync('☁ Немає зв’язку з сервером — збережено лише тут');
      }
    }).catch(() => {
      setSync('☁ Немає зв’язку з сервером — збережено лише тут');
    }).finally(() => {
      cloudBusy = false;
      if (cloudDirty) scheduleCloudSave();
    });
  }

  function scheduleCloudSave() {
    clearTimeout(cloudTimer);
    cloudTimer = setTimeout(cloudSyncNow, 1500);
  }

  init();
})();
