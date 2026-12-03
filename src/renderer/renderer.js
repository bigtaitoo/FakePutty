(() => {
  const MIN_FONT_SIZE = 8;
  const MAX_FONT_SIZE = 36;
  const DEFAULT_FONT_SIZE = 14;

  const THEMES = {
    'putty-classic': {
      background: '#000000',
      foreground: '#bbbbbb',
      cursor: '#00ff00',
      selectionBackground: '#264f78',
      black: '#000000',
      red: '#bb0000',
      green: '#00bb00',
      yellow: '#bbbb00',
      blue: '#0000bb',
      magenta: '#bb00bb',
      cyan: '#00bbbb',
      white: '#bbbbbb',
      brightBlack: '#555555',
      brightRed: '#ff5555',
      brightGreen: '#55ff55',
      brightYellow: '#ffff55',
      brightBlue: '#5555ff',
      brightMagenta: '#ff55ff',
      brightCyan: '#55ffff',
      brightWhite: '#ffffff'
    },
    'dark-modern': {
      background: '#0f1419',
      foreground: '#e6edf3',
      cursor: '#60a5fa',
      selectionBackground: '#334155',
      black: '#1e293b',
      red: '#f87171',
      green: '#4ade80',
      yellow: '#facc15',
      blue: '#60a5fa',
      magenta: '#c084fc',
      cyan: '#22d3ee',
      white: '#e2e8f0'
    },
    'solarized-dark': {
      background: '#002b36',
      foreground: '#839496',
      cursor: '#93a1a1',
      selectionBackground: '#073642',
      black: '#073642',
      red: '#dc322f',
      green: '#859900',
      yellow: '#b58900',
      blue: '#268bd2',
      magenta: '#d33682',
      cyan: '#2aa198',
      white: '#eee8d5'
    },
    light: {
      background: '#ffffff',
      foreground: '#1f2937',
      cursor: '#111827',
      selectionBackground: '#bfdbfe',
      black: '#1f2937',
      red: '#dc2626',
      green: '#16a34a',
      yellow: '#ca8a04',
      blue: '#2563eb',
      magenta: '#9333ea',
      cyan: '#0891b2',
      white: '#f3f4f6'
    }
  };

  const state = {
    settings: {
      appearance: {
        fontSize: DEFAULT_FONT_SIZE,
        fontFamily: 'Menlo, Consolas, "Cascadia Code", "Courier New", monospace',
        theme: 'putty-classic',
        cursorStyle: 'block',
        cursorBlink: true,
        scrollback: 5000,
        rightClickPaste: true
      },
      sessions: []
    },
    protocol: 'ssh',
    tabs: new Map(), // tabId -> { id, title, config, status, statusMessage, term, fitAddon, paneEl }
    activeTabId: null,
    tabCounter: 0,
    savedBadgeTimer: null
  };

  // DOM References
  const el = {
    sidebar: document.getElementById('sidebar'),
    btnToggleSidebar: document.getElementById('btn-toggle-sidebar'),
    tabBar: document.getElementById('tab-bar'),
    btnTabsLeft: document.getElementById('btn-tabs-left'),
    btnTabsRight: document.getElementById('btn-tabs-right'),
    tabCountBadge: document.getElementById('tab-count-badge'),
    btnOpenSettings: document.getElementById('btn-open-settings'),

    protoBtns: document.querySelectorAll('.proto-btn'),
    connectForm: document.getElementById('connect-form'),
    sessionId: document.getElementById('session-id'),
    inputHost: document.getElementById('input-host'),
    inputPort: document.getElementById('input-port'),
    sshFields: document.getElementById('ssh-fields'),
    inputUsername: document.getElementById('input-username'),
    selectAuth: document.getElementById('select-auth'),
    authPasswordGroup: document.getElementById('auth-password-group'),
    authKeyGroup: document.getElementById('auth-key-group'),
    inputPassword: document.getElementById('input-password'),
    inputKeyPath: document.getElementById('input-key-path'),
    btnBrowseKey: document.getElementById('btn-browse-key'),
    inputPassphrase: document.getElementById('input-passphrase'),
    inputSessionName: document.getElementById('input-session-name'),
    btnSaveSession: document.getElementById('btn-save-session'),

    sidebarFontSlider: document.getElementById('sidebar-font-slider'),
    sidebarFontValue: document.getElementById('sidebar-font-value'),
    btnSidebarFontDec: document.getElementById('btn-sidebar-font-dec'),
    btnSidebarFontInc: document.getElementById('btn-sidebar-font-inc'),
    sidebarFontSavedBadge: document.getElementById('sidebar-font-saved-badge'),

    sessionsCount: document.getElementById('sessions-count'),
    savedSessionsList: document.getElementById('saved-sessions-list'),
    btnImportSessions: document.getElementById('btn-import-sessions'),
    btnExportSessions: document.getElementById('btn-export-sessions'),

    terminalToolbar: document.getElementById('terminal-toolbar'),
    activeSessionInfo: document.getElementById('active-session-info'),
    btnReconnect: document.getElementById('btn-reconnect'),
    btnDisconnect: document.getElementById('btn-disconnect'),
    btnClear: document.getElementById('btn-clear'),
    btnCopy: document.getElementById('btn-copy'),
    btnPaste: document.getElementById('btn-paste'),
    welcomeScreen: document.getElementById('welcome-screen'),
    terminalPanes: document.getElementById('terminal-panes'),

    statusDot: document.getElementById('status-dot'),
    statusText: document.getElementById('status-text'),
    statusDims: document.getElementById('status-dims'),
    statusFontSize: document.getElementById('status-font-size'),
    btnStatusFontDec: document.getElementById('btn-status-font-dec'),
    btnStatusFontInc: document.getElementById('btn-status-font-inc'),
    statusPlatform: document.getElementById('status-platform'),

    settingsModal: document.getElementById('settings-modal'),
    btnCloseSettings: document.getElementById('btn-close-settings'),
    btnCancelSettings: document.getElementById('btn-cancel-settings'),
    btnSaveSettings: document.getElementById('btn-save-settings'),
    btnResetSettings: document.getElementById('btn-reset-settings'),
    modalFontSizeSlider: document.getElementById('modal-font-size-slider'),
    modalFontSizeNum: document.getElementById('modal-font-size-num'),
    modalFontFamily: document.getElementById('modal-font-family'),
    modalTheme: document.getElementById('modal-theme'),
    modalCursorStyle: document.getElementById('modal-cursor-style'),
    modalCursorBlink: document.getElementById('modal-cursor-blink'),
    modalRightClickPaste: document.getElementById('modal-right-click-paste'),
    fontPreviewBox: document.getElementById('font-preview-box'),
    configPathValue: document.getElementById('config-path-value')
  };

  function clampFontSize(val) {
    const n = Number(val);
    if (!Number.isFinite(n)) return DEFAULT_FONT_SIZE;
    return Math.min(MAX_FONT_SIZE, Math.max(MIN_FONT_SIZE, Math.round(n)));
  }

  function getFitAddonConstructor() {
    if (window.FitAddon && typeof window.FitAddon.FitAddon === 'function') {
      return window.FitAddon.FitAddon;
    }
    if (typeof window.FitAddon === 'function') {
      return window.FitAddon;
    }
    return null;
  }

  function flashSavedBadge() {
    el.sidebarFontSavedBadge.classList.add('visible');
    clearTimeout(state.savedBadgeTimer);
    state.savedBadgeTimer = setTimeout(() => {
      el.sidebarFontSavedBadge.classList.remove('visible');
    }, 1500);
  }

  function syncFontSizeDisplays(fontSize) {
    el.sidebarFontSlider.value = String(fontSize);
    el.sidebarFontValue.textContent = `${fontSize}px`;
    el.statusFontSize.textContent = `${fontSize}px`;
  }

  function applyAppearanceToAllTerminals() {
    const appCfg = state.settings.appearance;
    const themeObj = THEMES[appCfg.theme] || THEMES['putty-classic'];

    syncFontSizeDisplays(appCfg.fontSize);

    for (const tab of state.tabs.values()) {
      tab.term.options.fontSize = appCfg.fontSize;
      tab.term.options.fontFamily = appCfg.fontFamily;
      tab.term.options.theme = themeObj;
      tab.term.options.cursorStyle = appCfg.cursorStyle;
      tab.term.options.cursorBlink = appCfg.cursorBlink;
      tab.paneEl.style.backgroundColor = themeObj.background;

      if (tab.id === state.activeTabId) {
        fitTab(tab);
      }
    }
  }

  async function updateAndSaveAppearance(partial, showBadge = false) {
    const updated = await window.fakePutty.updateAppearance(partial);
    state.settings = updated;
    applyAppearanceToAllTerminals();
    if (showBadge) {
      flashSavedBadge();
    }
  }

  async function adjustFontSize(delta) {
    const nextSize = clampFontSize(state.settings.appearance.fontSize + delta);
    if (nextSize === state.settings.appearance.fontSize) return;
    await updateAndSaveAppearance({ fontSize: nextSize }, true);
  }

  function setProtocol(protocol, updatePort = true) {
    state.protocol = protocol;
    el.protoBtns.forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.protocol === protocol);
    });
    el.sshFields.classList.toggle('hidden', protocol !== 'ssh');
    if (updatePort) {
      const defaultPort = protocol === 'ssh' ? 22 : protocol === 'telnet' ? 23 : 80;
      el.inputPort.value = String(defaultPort);
    }
  }

  function syncAuthVisibility() {
    const isKey = el.selectAuth.value === 'key';
    el.authPasswordGroup.classList.toggle('hidden', isKey);
    el.authKeyGroup.classList.toggle('hidden', !isKey);
  }

  function readFormConfig() {
    return {
      id: el.sessionId.value || undefined,
      name: el.inputSessionName.value.trim(),
      protocol: state.protocol,
      host: el.inputHost.value.trim(),
      port: Number(el.inputPort.value) || (state.protocol === 'ssh' ? 22 : state.protocol === 'telnet' ? 23 : 80),
      username: el.inputUsername.value.trim(),
      authType: el.selectAuth.value,
      password: el.inputPassword.value,
      privateKeyPath: el.inputKeyPath.value.trim(),
      passphrase: el.inputPassphrase.value
    };
  }

  function populateFormFromSession(session) {
    el.sessionId.value = session.id || '';
    setProtocol(session.protocol || 'ssh', false);
    el.inputHost.value = session.host || '';
    el.inputPort.value = String(session.port || 22);
    el.inputUsername.value = session.username || '';
    el.selectAuth.value = session.authType || 'password';
    el.inputKeyPath.value = session.privateKeyPath || '';
    el.inputSessionName.value = session.name || '';
    el.inputPassword.value = '';
    el.inputPassword.dataset.dirty = 'false';
    el.inputPassword.placeholder = session.hasPassword ? '••••••••（已儲存密碼，留空將沿用）' : '輸入 SSH 密碼';
    el.inputPassphrase.value = '';
    el.inputPassphrase.dataset.dirty = 'false';
    el.inputPassphrase.placeholder = session.hasPassphrase ? '••••••••（已儲存密碼詞，留空將沿用）' : '若私鑰有加密請輸入';
    syncAuthVisibility();
  }

  function renderSavedSessions() {
    const sessions = state.settings.sessions || [];
    el.sessionsCount.textContent = String(sessions.length);

    if (sessions.length === 0) {
      el.savedSessionsList.innerHTML = '<div class="empty-hint">尚無已儲存的工作階段</div>';
      return;
    }

    el.savedSessionsList.innerHTML = '';
    for (const s of sessions) {
      const card = document.createElement('div');
      card.className = 'session-card';
      card.title = '單擊載入設定，雙擊直接連線';

      const info = document.createElement('div');
      info.className = 'session-card-info';

      const nameEl = document.createElement('div');
      nameEl.className = 'session-card-name';
      nameEl.textContent = s.name;

      const metaEl = document.createElement('div');
      metaEl.className = 'session-card-meta';
      const userPrefix = s.protocol === 'ssh' && s.username ? `${s.username}@` : '';
      metaEl.textContent = `${s.protocol.toUpperCase()} · ${userPrefix}${s.host}:${s.port}`;

      info.appendChild(nameEl);
      info.appendChild(metaEl);

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'session-card-delete';
      delBtn.textContent = '✕';
      delBtn.title = '刪除此工作階段';
      delBtn.addEventListener('click', async (e) => {
        e.stopPropagation();
        state.settings = await window.fakePutty.deleteSession(s.id);
        renderSavedSessions();
      });

      card.addEventListener('click', () => {
        populateFormFromSession(s);
      });

      card.addEventListener('dblclick', () => {
        populateFormFromSession(s);
        openConnectionTab(readFormConfig());
      });

      card.appendChild(info);
      card.appendChild(delBtn);
      el.savedSessionsList.appendChild(card);
    }
  }

  function fitTab(tab) {
    if (!tab || !tab.fitAddon) return;
    try {
      tab.fitAddon.fit();
      const { cols, rows } = tab.term;
      window.fakePutty.resize(tab.id, cols, rows);
      if (tab.id === state.activeTabId) {
        el.statusDims.textContent = `${cols} × ${rows}`;
      }
    } catch (_) {
      // Ignore fit errors when hidden
    }
  }

  function updateTabScrollControls() {
    const bar = el.tabBar;
    const overflowing = bar.scrollWidth > bar.clientWidth + 1;
    el.btnTabsLeft.classList.toggle('hidden', !overflowing);
    el.btnTabsRight.classList.toggle('hidden', !overflowing);
    el.tabCountBadge.classList.toggle('hidden', !overflowing);

    if (overflowing) {
      el.btnTabsLeft.disabled = bar.scrollLeft <= 1;
      el.btnTabsRight.disabled = bar.scrollLeft + bar.clientWidth >= bar.scrollWidth - 1;
      el.tabCountBadge.textContent = String(state.tabs.size);
    }
  }

  function scrollActiveTabIntoView() {
    const activeEl = el.tabBar.querySelector('.tab-item.active');
    if (activeEl) {
      activeEl.scrollIntoView({ behavior: 'smooth', inline: 'nearest', block: 'nearest' });
    }
    requestAnimationFrame(updateTabScrollControls);
  }

  function renderTabs(ensureActiveVisible = false) {
    const prevScrollLeft = el.tabBar.scrollLeft;
    el.tabBar.innerHTML = '';

    for (const tab of state.tabs.values()) {
      const tabEl = document.createElement('div');
      tabEl.className = `tab-item${tab.id === state.activeTabId ? ' active' : ''}`;
      tabEl.role = 'tab';
      tabEl.title = tab.title;

      const dot = document.createElement('span');
      dot.className = `status-dot ${tab.status}`;

      const title = document.createElement('span');
      title.className = 'tab-title';
      title.textContent = tab.title;

      const closeBtn = document.createElement('button');
      closeBtn.type = 'button';
      closeBtn.className = 'tab-close';
      closeBtn.textContent = '✕';
      closeBtn.title = '關閉分頁';
      closeBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        closeTab(tab.id);
      });

      tabEl.addEventListener('click', () => activateTab(tab.id));

      tabEl.appendChild(dot);
      tabEl.appendChild(title);
      tabEl.appendChild(closeBtn);
      el.tabBar.appendChild(tabEl);
    }

    el.tabBar.scrollLeft = prevScrollLeft;

    const hasTabs = state.tabs.size > 0;
    el.welcomeScreen.classList.toggle('hidden', hasTabs);
    el.terminalToolbar.classList.toggle('hidden', !hasTabs);
    el.terminalPanes.classList.toggle('has-tabs', hasTabs);

    updateStatusBar();
    if (ensureActiveVisible) {
      requestAnimationFrame(scrollActiveTabIntoView);
    } else {
      requestAnimationFrame(updateTabScrollControls);
    }
  }

  function updateStatusBar() {
    const activeTab = state.tabs.get(state.activeTabId);
    if (!activeTab) {
      el.statusDot.className = 'status-dot idle';
      el.statusText.textContent = '就緒';
      el.statusDims.textContent = '-- × --';
      el.activeSessionInfo.textContent = '';
      return;
    }

    el.statusDot.className = `status-dot ${activeTab.status}`;
    el.statusText.textContent = activeTab.statusMessage || activeTab.status;
    el.statusDims.textContent = `${activeTab.term.cols} × ${activeTab.term.rows}`;

    const cfg = activeTab.config;
    const userPart = cfg.protocol === 'ssh' && cfg.username ? `${cfg.username}@` : '';
    el.activeSessionInfo.textContent = `${cfg.protocol.toUpperCase()} · ${userPart}${cfg.host}:${cfg.port}`;
  }

  function activateTab(tabId) {
    state.activeTabId = tabId;

    for (const tab of state.tabs.values()) {
      tab.paneEl.classList.toggle('active', tab.id === tabId);
    }

    renderTabs(true);

    const activeTab = state.tabs.get(tabId);
    if (activeTab) {
      requestAnimationFrame(() => {
        fitTab(activeTab);
        activeTab.term.focus();
      });
    }
  }

  function closeTab(tabId) {
    const tab = state.tabs.get(tabId);
    if (!tab) return;

    window.fakePutty.disconnect(tabId);
    tab.term.dispose();
    tab.paneEl.remove();
    state.tabs.delete(tabId);

    if (state.activeTabId === tabId) {
      const remaining = Array.from(state.tabs.keys());
      state.activeTabId = remaining.length > 0 ? remaining[remaining.length - 1] : null;
    }

    if (state.activeTabId) {
      activateTab(state.activeTabId);
    } else {
      renderTabs();
    }
  }

  function openConnectionTab(config) {
    if (!config.host) {
      el.inputHost.focus();
      return;
    }

    state.tabCounter += 1;
    const tabId = `tab_${state.tabCounter}`;
    const appCfg = state.settings.appearance;
    const themeObj = THEMES[appCfg.theme] || THEMES['putty-classic'];

    const paneEl = document.createElement('div');
    paneEl.className = 'terminal-pane';
    paneEl.style.backgroundColor = themeObj.background;
    el.terminalPanes.appendChild(paneEl);

    const term = new window.Terminal({
      fontSize: appCfg.fontSize,
      fontFamily: appCfg.fontFamily,
      theme: themeObj,
      cursorStyle: appCfg.cursorStyle,
      cursorBlink: appCfg.cursorBlink,
      scrollback: appCfg.scrollback,
      allowProposedApi: true
    });

    const FitAddonCtor = getFitAddonConstructor();
    const fitAddon = FitAddonCtor ? new FitAddonCtor() : null;
    if (fitAddon) {
      term.loadAddon(fitAddon);
    }

    term.open(paneEl);

    // Send user keystrokes to backend
    term.onData((data) => {
      window.fakePutty.write(tabId, data);
    });

    // PuTTY-style right-click paste
    paneEl.addEventListener('contextmenu', async (e) => {
      e.preventDefault();
      if (!state.settings.appearance.rightClickPaste) return;
      try {
        const text = await navigator.clipboard.readText();
        if (text) {
          window.fakePutty.write(tabId, text);
        }
      } catch (_) {
        // Clipboard permission unavailable
      }
    });

    const title = config.name || `${config.host}:${config.port}`;
    const tab = {
      id: tabId,
      title,
      config,
      status: 'connecting',
      statusMessage: `正在連線至 ${config.host}:${config.port}...`,
      term,
      fitAddon,
      paneEl
    };

    state.tabs.set(tabId, tab);
    activateTab(tabId);

    requestAnimationFrame(() => {
      fitTab(tab);
      window.fakePutty.connect(tabId, {
        ...config,
        cols: term.cols,
        rows: term.rows
      });
    });
  }

  // Settings Modal Logic
  function updateModalPreview() {
    const fontSize = clampFontSize(el.modalFontSizeNum.value);
    const fontFamily = el.modalFontFamily.value;
    const themeObj = THEMES[el.modalTheme.value] || THEMES['putty-classic'];

    el.fontPreviewBox.style.fontSize = `${fontSize}px`;
    el.fontPreviewBox.style.fontFamily = fontFamily;
    el.fontPreviewBox.style.backgroundColor = themeObj.background;
    el.fontPreviewBox.style.color = themeObj.foreground;
  }

  async function openSettingsModal() {
    const appCfg = state.settings.appearance;
    el.modalFontSizeSlider.value = String(appCfg.fontSize);
    el.modalFontSizeNum.value = String(appCfg.fontSize);

    // Ensure matching option or fallback
    const hasOption = Array.from(el.modalFontFamily.options).some((opt) => opt.value === appCfg.fontFamily);
    el.modalFontFamily.value = hasOption ? appCfg.fontFamily : el.modalFontFamily.options[0].value;

    el.modalTheme.value = appCfg.theme;
    el.modalCursorStyle.value = appCfg.cursorStyle;
    el.modalCursorBlink.checked = Boolean(appCfg.cursorBlink);
    el.modalRightClickPaste.checked = Boolean(appCfg.rightClickPaste);

    updateModalPreview();

    try {
      const cfgPath = await window.fakePutty.getConfigPath();
      el.configPathValue.textContent = cfgPath;
    } catch (_) {
      el.configPathValue.textContent = '無法取得路徑';
    }

    el.settingsModal.classList.remove('hidden');
  }

  function closeSettingsModal() {
    el.settingsModal.classList.add('hidden');
  }

  // Wire Event Listeners
  function bindEvents() {
    el.btnToggleSidebar.addEventListener('click', () => {
      el.sidebar.classList.toggle('collapsed');
      const activeTab = state.tabs.get(state.activeTabId);
      if (activeTab) {
        requestAnimationFrame(() => fitTab(activeTab));
      }
      requestAnimationFrame(updateTabScrollControls);
    });

    const scrollTabsBy = (direction) => {
      const step = Math.max(160, Math.round(el.tabBar.clientWidth * 0.65));
      el.tabBar.scrollBy({ left: direction * step, behavior: 'smooth' });
    };

    el.btnTabsLeft.addEventListener('click', () => scrollTabsBy(-1));
    el.btnTabsRight.addEventListener('click', () => scrollTabsBy(1));
    el.tabBar.addEventListener('scroll', updateTabScrollControls);
    el.tabBar.addEventListener(
      'wheel',
      (e) => {
        if (el.tabBar.scrollWidth <= el.tabBar.clientWidth + 1) return;
        if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
          e.preventDefault();
          el.tabBar.scrollLeft += e.deltaY;
        }
      },
      { passive: false }
    );

    if (typeof ResizeObserver === 'function') {
      const tabBarResizeObserver = new ResizeObserver(() => updateTabScrollControls());
      tabBarResizeObserver.observe(el.tabBar);
    }

    el.protoBtns.forEach((btn) => {
      btn.addEventListener('click', () => setProtocol(btn.dataset.protocol, true));
    });

    el.selectAuth.addEventListener('change', syncAuthVisibility);

    el.btnBrowseKey.addEventListener('click', async () => {
      const selected = await window.fakePutty.selectKeyFile();
      if (selected) {
        el.inputKeyPath.value = selected;
      }
    });

    el.connectForm.addEventListener('submit', (e) => {
      e.preventDefault();
      openConnectionTab(readFormConfig());
    });

    el.inputPassword.addEventListener('input', () => {
      el.inputPassword.dataset.dirty = 'true';
    });
    el.inputPassphrase.addEventListener('input', () => {
      el.inputPassphrase.dataset.dirty = 'true';
    });

    el.btnSaveSession.addEventListener('click', async () => {
      const cfg = readFormConfig();
      if (!cfg.host) {
        el.inputHost.focus();
        return;
      }
      if (cfg.id && el.inputPassword.dataset.dirty !== 'true' && cfg.password === '') {
        cfg.password = undefined;
      }
      if (cfg.id && el.inputPassphrase.dataset.dirty !== 'true' && cfg.passphrase === '') {
        cfg.passphrase = undefined;
      }
      state.settings = await window.fakePutty.saveSession(cfg);
      renderSavedSessions();
      const savedName = cfg.name || `${cfg.host}:${cfg.port}`;
      const saved = (cfg.id && state.settings.sessions.find((s) => s.id === cfg.id)) || state.settings.sessions[state.settings.sessions.length - 1];
      if (saved) {
        populateFormFromSession(saved);
      }
      el.statusText.textContent = `已儲存工作階段「${savedName}」`;
    });

    const handleImportSessions = async () => {
      const res = await window.fakePutty.importSessions();
      if (res && !res.canceled && res.settings) {
        state.settings = res.settings;
        renderSavedSessions();
        el.statusText.textContent = `已匯入伺服器清單（新增 ${res.added || 0}、取代 ${res.replaced || 0}）`;
      }
    };

    const handleExportSessions = async () => {
      const res = await window.fakePutty.exportSessions();
      if (res && !res.canceled) {
        el.statusText.textContent = `已匯出 ${res.count || 0} 筆伺服器設定`;
      }
    };

    el.btnImportSessions.addEventListener('click', handleImportSessions);
    el.btnExportSessions.addEventListener('click', handleExportSessions);

    // Quick Font Size controls (Sidebar + Status Bar)
    el.sidebarFontSlider.addEventListener('input', () => {
      const size = clampFontSize(el.sidebarFontSlider.value);
      syncFontSizeDisplays(size);
      state.settings.appearance.fontSize = size;
      applyAppearanceToAllTerminals();
    });

    el.sidebarFontSlider.addEventListener('change', async () => {
      const size = clampFontSize(el.sidebarFontSlider.value);
      await updateAndSaveAppearance({ fontSize: size }, true);
    });

    el.btnSidebarFontDec.addEventListener('click', () => adjustFontSize(-1));
    el.btnSidebarFontInc.addEventListener('click', () => adjustFontSize(1));
    el.btnStatusFontDec.addEventListener('click', () => adjustFontSize(-1));
    el.btnStatusFontInc.addEventListener('click', () => adjustFontSize(1));

    // Terminal Toolbar Actions
    el.btnReconnect.addEventListener('click', () => {
      const tab = state.tabs.get(state.activeTabId);
      if (!tab) return;
      tab.term.writeln('\r\n\x1b[33m--- 重新連線中 ---\x1b[0m');
      window.fakePutty.connect(tab.id, {
        ...tab.config,
        cols: tab.term.cols,
        rows: tab.term.rows
      });
    });

    el.btnDisconnect.addEventListener('click', () => {
      const tab = state.tabs.get(state.activeTabId);
      if (!tab) return;
      window.fakePutty.disconnect(tab.id);
      tab.status = 'disconnected';
      tab.statusMessage = '已手動中斷連線';
      tab.term.writeln('\r\n\x1b[33m--- 已手動中斷連線 ---\x1b[0m');
      renderTabs();
    });

    el.btnClear.addEventListener('click', () => {
      const tab = state.tabs.get(state.activeTabId);
      if (tab) {
        tab.term.clear();
        tab.term.focus();
      }
    });

    el.btnCopy.addEventListener('click', async () => {
      const tab = state.tabs.get(state.activeTabId);
      if (!tab) return;
      const sel = tab.term.getSelection();
      if (sel) {
        await navigator.clipboard.writeText(sel);
      }
    });

    el.btnPaste.addEventListener('click', async () => {
      const tab = state.tabs.get(state.activeTabId);
      if (!tab) return;
      try {
        const text = await navigator.clipboard.readText();
        if (text) {
          window.fakePutty.write(tab.id, text);
          tab.term.focus();
        }
      } catch (_) {}
    });

    // Settings Modal Controls
    el.btnOpenSettings.addEventListener('click', openSettingsModal);
    el.btnCloseSettings.addEventListener('click', closeSettingsModal);
    el.btnCancelSettings.addEventListener('click', closeSettingsModal);

    el.settingsModal.addEventListener('click', (e) => {
      if (e.target === el.settingsModal) {
        closeSettingsModal();
      }
    });

    el.modalFontSizeSlider.addEventListener('input', () => {
      el.modalFontSizeNum.value = el.modalFontSizeSlider.value;
      updateModalPreview();
    });

    el.modalFontSizeNum.addEventListener('input', () => {
      const clamped = clampFontSize(el.modalFontSizeNum.value);
      el.modalFontSizeSlider.value = String(clamped);
      updateModalPreview();
    });

    el.modalFontFamily.addEventListener('change', updateModalPreview);
    el.modalTheme.addEventListener('change', updateModalPreview);

    el.btnResetSettings.addEventListener('click', () => {
      el.modalFontSizeSlider.value = String(DEFAULT_FONT_SIZE);
      el.modalFontSizeNum.value = String(DEFAULT_FONT_SIZE);
      el.modalFontFamily.selectedIndex = 0;
      el.modalTheme.value = 'putty-classic';
      el.modalCursorStyle.value = 'block';
      el.modalCursorBlink.checked = true;
      el.modalRightClickPaste.checked = true;
      updateModalPreview();
    });

    el.btnSaveSettings.addEventListener('click', async () => {
      await updateAndSaveAppearance(
        {
          fontSize: clampFontSize(el.modalFontSizeNum.value),
          fontFamily: el.modalFontFamily.value,
          theme: el.modalTheme.value,
          cursorStyle: el.modalCursorStyle.value,
          cursorBlink: el.modalCursorBlink.checked,
          rightClickPaste: el.modalRightClickPaste.checked
        },
        true
      );
      closeSettingsModal();
    });

    // Resize active terminal on window resize
    window.addEventListener('resize', () => {
      const activeTab = state.tabs.get(state.activeTabId);
      if (activeTab) {
        fitTab(activeTab);
      }
      updateTabScrollControls();
    });

    // IPC Events from Main Process
    window.fakePutty.onSessionData(({ tabId, data }) => {
      const tab = state.tabs.get(tabId);
      if (tab) {
        tab.term.write(data);
      }
    });

    window.fakePutty.onSessionStatus(({ tabId, status, message }) => {
      const tab = state.tabs.get(tabId);
      if (!tab) return;
      tab.status = status;
      tab.statusMessage = message;
      renderTabs();
    });

    window.fakePutty.onSessionClose(({ tabId, reason }) => {
      const tab = state.tabs.get(tabId);
      if (!tab) return;
      tab.status = 'disconnected';
      tab.statusMessage = reason || '連線已關閉';
      tab.term.writeln(`\r\n\x1b[33m[${tab.statusMessage}]\x1b[0m`);
      renderTabs();
    });

    window.fakePutty.onMenuAction(async ({ type }) => {
      if (type === 'open-settings') {
        openSettingsModal();
      } else if (type === 'font-increase') {
        await adjustFontSize(1);
      } else if (type === 'font-decrease') {
        await adjustFontSize(-1);
      } else if (type === 'font-reset') {
        await updateAndSaveAppearance({ fontSize: DEFAULT_FONT_SIZE }, true);
      } else if (type === 'toggle-sidebar') {
        el.btnToggleSidebar.click();
      } else if (type === 'new-connection') {
        el.sidebar.classList.remove('collapsed');
        el.inputHost.focus();
      } else if (type === 'import-sessions') {
        await handleImportSessions();
      } else if (type === 'export-sessions') {
        await handleExportSessions();
      }
    });
  }

  async function init() {
    const plat = window.fakePutty.platform;
    el.statusPlatform.textContent = plat === 'darwin' ? 'macOS' : plat === 'win32' ? 'Windows' : plat;

    bindEvents();
    syncAuthVisibility();

    state.settings = await window.fakePutty.getSettings();
    applyAppearanceToAllTerminals();
    renderSavedSessions();
    renderTabs();
  }

  init();
})();
