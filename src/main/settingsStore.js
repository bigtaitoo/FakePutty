const fs = require('fs');
const path = require('path');

const MIN_FONT_SIZE = 8;
const MAX_FONT_SIZE = 36;

const DEFAULT_SETTINGS = {
  appearance: {
    fontSize: 14,
    fontFamily: 'Menlo, Consolas, "Cascadia Code", "Courier New", monospace',
    theme: 'putty-classic',
    cursorStyle: 'block',
    cursorBlink: true,
    scrollback: 5000,
    rightClickPaste: true
  },
  sessions: []
};

const VALID_THEMES = new Set(['putty-classic', 'dark-modern', 'solarized-dark', 'light']);
const VALID_CURSORS = new Set(['block', 'underline', 'bar']);

const DEFAULT_CRYPTO = {
  encrypt(text) {
    if (!text) return '';
    return 'b64:' + Buffer.from(String(text), 'utf8').toString('base64');
  },
  decrypt(stored) {
    if (!stored) return '';
    try {
      if (stored.startsWith('b64:')) {
        return Buffer.from(stored.slice(4), 'base64').toString('utf8');
      }
    } catch (_) {
      return '';
    }
    return '';
  }
};

function clampFontSize(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) {
    return DEFAULT_SETTINGS.appearance.fontSize;
  }
  return Math.min(MAX_FONT_SIZE, Math.max(MIN_FONT_SIZE, Math.round(num)));
}

function isEncryptedSecret(val) {
  return typeof val === 'string' && (val.startsWith('enc:') || val.startsWith('b64:'));
}

function sanitizeStoredSession(session) {
  const protocol = ['ssh', 'telnet', 'raw'].includes(session.protocol) ? session.protocol : 'ssh';
  const defaultPort = protocol === 'ssh' ? 22 : protocol === 'telnet' ? 23 : 80;
  const portNum = Number(session.port);
  const port = Number.isInteger(portNum) && portNum >= 1 && portNum <= 65535 ? portNum : defaultPort;

  return {
    id: String(session.id || `session_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`),
    name: String(session.name || `${session.host || 'Untitled'}:${port}`).trim(),
    protocol,
    host: String(session.host || '').trim(),
    port,
    username: String(session.username || '').trim(),
    authType: session.authType === 'key' ? 'key' : 'password',
    privateKeyPath: String(session.privateKeyPath || '').trim(),
    password: isEncryptedSecret(session.password) ? session.password : '',
    passphrase: isEncryptedSecret(session.passphrase) ? session.passphrase : ''
  };
}

function toPublicSession(session) {
  const { password, passphrase, ...rest } = session;
  return {
    ...rest,
    hasPassword: Boolean(password),
    hasPassphrase: Boolean(passphrase)
  };
}

class SettingsStore {
  constructor(configFilePath, cryptoAdapter = DEFAULT_CRYPTO) {
    this.configFilePath = configFilePath;
    this.crypto = cryptoAdapter || DEFAULT_CRYPTO;
    this.settings = this.load();
  }

  _encryptSecret(plain) {
    if (!plain) return '';
    return this.crypto.encrypt(String(plain));
  }

  _decryptSecret(stored) {
    if (!stored) return '';
    return this.crypto.decrypt(String(stored));
  }

  load() {
    try {
      if (!fs.existsSync(this.configFilePath)) {
        return this._cloneDefaults();
      }
      const raw = fs.readFileSync(this.configFilePath, 'utf8');
      const parsed = JSON.parse(raw);
      return this._mergeWithDefaults(parsed);
    } catch (err) {
      return this._cloneDefaults();
    }
  }

  _cloneDefaults() {
    return {
      appearance: { ...DEFAULT_SETTINGS.appearance },
      sessions: []
    };
  }

  _mergeWithDefaults(parsed) {
    const rawApp = (parsed && typeof parsed.appearance === 'object' && parsed.appearance) || {};
    const appearance = {
      fontSize: clampFontSize(rawApp.fontSize ?? DEFAULT_SETTINGS.appearance.fontSize),
      fontFamily: typeof rawApp.fontFamily === 'string' && rawApp.fontFamily.trim()
        ? rawApp.fontFamily.trim()
        : DEFAULT_SETTINGS.appearance.fontFamily,
      theme: VALID_THEMES.has(rawApp.theme) ? rawApp.theme : DEFAULT_SETTINGS.appearance.theme,
      cursorStyle: VALID_CURSORS.has(rawApp.cursorStyle) ? rawApp.cursorStyle : DEFAULT_SETTINGS.appearance.cursorStyle,
      cursorBlink: typeof rawApp.cursorBlink === 'boolean' ? rawApp.cursorBlink : DEFAULT_SETTINGS.appearance.cursorBlink,
      scrollback: Number.isInteger(rawApp.scrollback) && rawApp.scrollback >= 100 && rawApp.scrollback <= 50000
        ? rawApp.scrollback
        : DEFAULT_SETTINGS.appearance.scrollback,
      rightClickPaste: typeof rawApp.rightClickPaste === 'boolean'
        ? rawApp.rightClickPaste
        : DEFAULT_SETTINGS.appearance.rightClickPaste
    };

    const sessions = Array.isArray(parsed && parsed.sessions)
      ? parsed.sessions.filter(Boolean).map(sanitizeStoredSession)
      : [];

    return { appearance, sessions };
  }

  save() {
    const dir = path.dirname(this.configFilePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const tmpPath = `${this.configFilePath}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(this.settings, null, 2), { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmpPath, this.configFilePath);
    return this.getSettings();
  }

  getSettings() {
    return {
      appearance: { ...this.settings.appearance },
      sessions: this.settings.sessions.map(toPublicSession)
    };
  }

  getSessionSecrets(sessionId) {
    const found = this.settings.sessions.find((s) => s.id === sessionId);
    if (!found) {
      return { password: '', passphrase: '' };
    }
    return {
      password: this._decryptSecret(found.password),
      passphrase: this._decryptSecret(found.passphrase)
    };
  }

  getAllSessionsWithSecrets() {
    return this.settings.sessions.map((s) => ({
      ...toPublicSession(s),
      password: this._decryptSecret(s.password),
      passphrase: this._decryptSecret(s.passphrase)
    }));
  }

  updateAppearance(partial) {
    const next = { ...this.settings.appearance, ...(partial || {}) };
    this.settings = this._mergeWithDefaults({
      appearance: next,
      sessions: this.settings.sessions
    });
    return this.save();
  }

  saveSession(sessionInput) {
    const existing = sessionInput.id
      ? this.settings.sessions.find((s) => s.id === sessionInput.id)
      : null;

    const password =
      sessionInput.password === undefined
        ? (existing ? existing.password : '')
        : this._encryptSecret(sessionInput.password);

    const passphrase =
      sessionInput.passphrase === undefined
        ? (existing ? existing.passphrase : '')
        : this._encryptSecret(sessionInput.passphrase);

    const sanitized = sanitizeStoredSession({
      ...sessionInput,
      password,
      passphrase
    });

    const idx = this.settings.sessions.findIndex((s) => s.id === sanitized.id);
    if (idx >= 0) {
      this.settings.sessions[idx] = sanitized;
    } else {
      this.settings.sessions.push(sanitized);
    }
    return this.save();
  }

  deleteSession(sessionId) {
    this.settings.sessions = this.settings.sessions.filter((s) => s.id !== sessionId);
    return this.save();
  }

  /**
   * 批次匯入工作階段，支援同名處理模式：
   * - 'replace'：取代現有同名工作階段
   * - 'both'：保留兩者並為新項目加上編號
   * - 'skip'：略過同名工作階段
   */
  mergeImportedSessions(incomingSessions, mode = 'replace') {
    const existing = this.settings.sessions;
    const byName = new Map(existing.map((s) => [s.name.toLowerCase(), s]));
    const usedNames = new Set(existing.map((s) => s.name.toLowerCase()));

    let added = 0;
    let replaced = 0;
    let skippedDupes = 0;

    for (const raw of incomingSessions || []) {
      const incomingPassword = raw.password ? this._encryptSecret(raw.password) : '';
      const incomingPassphrase = raw.passphrase ? this._encryptSecret(raw.passphrase) : '';
      const sanitized = sanitizeStoredSession({
        ...raw,
        password: incomingPassword,
        passphrase: incomingPassphrase
      });
      const key = sanitized.name.toLowerCase();
      const dupe = byName.get(key);

      if (dupe) {
        if (mode === 'skip') {
          skippedDupes += 1;
          continue;
        }
        if (mode === 'replace') {
          const updated = {
            ...sanitized,
            id: dupe.id,
            password: incomingPassword || dupe.password || '',
            passphrase: incomingPassphrase || dupe.passphrase || ''
          };
          const idx = existing.findIndex((s) => s.id === dupe.id);
          if (idx >= 0) existing[idx] = updated;
          byName.set(key, updated);
          replaced += 1;
          continue;
        }
        let nextName = sanitized.name;
        for (let i = 2; usedNames.has(nextName.toLowerCase()); i++) {
          nextName = `${sanitized.name} (${i})`;
        }
        sanitized.name = nextName;
      }

      usedNames.add(sanitized.name.toLowerCase());
      byName.set(sanitized.name.toLowerCase(), sanitized);
      existing.push(sanitized);
      added += 1;
    }

    const settings = this.save();
    return { settings, added, replaced, skippedDupes };
  }
}

module.exports = {
  SettingsStore,
  DEFAULT_SETTINGS,
  DEFAULT_CRYPTO,
  MIN_FONT_SIZE,
  MAX_FONT_SIZE,
  clampFontSize
};
