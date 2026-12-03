// 伺服器清單匯出／匯入模組
// 支援 WinSCP / FakeWinScp INI 格式（[Sessions\...]）與 JSON 格式，讓 FakePutty 與 FakeWinScp 雙向互通。

const crypto = require('crypto');
const BOM = Buffer.from([0xef, 0xbb, 0xbf]);
const HEX = '0123456789ABCDEF';
const MAGIC = 0xa3;
const FLAG = 0xff;
const INTERNAL = 0x00;
const INTERNAL2 = 0x02;
const MAXLEN = 50;

function encChar(b) {
  const v = (~b & 0xff) ^ MAGIC;
  return HEX[(v & 0xf0) >> 4] + HEX[v & 0x0f];
}

function encryptWinscpPassword(password, key) {
  const data = Buffer.concat([Buffer.from(String(key || ''), 'utf8'), Buffer.from(String(password || ''), 'utf8')]);
  let out = encChar(FLAG);
  const len = data.length;
  if (len > 255) {
    out += encChar(INTERNAL2) + encChar(len >> 8) + encChar(len & 0xff);
  } else {
    out += encChar(INTERNAL) + encChar(len);
  }
  const dataLen = out.length / 2 + 1 + len;
  const shift = dataLen < MAXLEN ? crypto.randomInt(MAXLEN - dataLen) : 0;
  out += encChar(shift);
  for (let i = 0; i < shift; i++) out += encChar(crypto.randomInt(256));
  for (const b of data) out += encChar(b);
  while (out.length < MAXLEN * 2) out += encChar(crypto.randomInt(256));
  return out;
}

function decryptWinscpPassword(encrypted, key) {
  let s = String(encrypted || '').toUpperCase();
  const next = () => {
    if (s.length < 2) return 0;
    const hi = HEX.indexOf(s[0]);
    const lo = HEX.indexOf(s[1]);
    s = s.slice(2);
    return ~(((hi << 4) + lo) ^ MAGIC) & 0xff;
  };
  if (!s || !/^[0-9A-F]+$/.test(s)) return '';
  const flag = next();
  let length;
  if (flag === FLAG) {
    const version = next();
    if (version === INTERNAL) length = next();
    else if (version === INTERNAL2) length = (next() << 8) + next();
    else return '';
  } else {
    length = flag;
  }
  const shift = next();
  s = s.slice(shift * 2);
  const bytes = [];
  for (let i = 0; i < length; i++) bytes.push(next());
  let result = Buffer.from(bytes);
  if (flag === FLAG) {
    const k = Buffer.from(String(key || ''), 'utf8');
    if (!result.subarray(0, k.length).equals(k)) return '';
    result = result.subarray(k.length);
  }
  return result.toString('utf8');
}

function escapeBytes(buf, isValue) {
  let out = '';
  for (let i = 0; i < buf.length; i++) {
    const b = buf[i];
    const special =
      b === 0x20 ||
      b === 0x5c ||
      b === 0x2a ||
      b === 0x3f ||
      b === 0x25 ||
      b < 0x20 ||
      b > 0x7e ||
      (b === 0x2e && i === 0);
    out += special ? '%' + HEX[b >> 4] + HEX[b & 15] : String.fromCharCode(b);
  }
  return isValue ? out.replace(/%2A/g, '*') : out;
}

function munge(str, isValue) {
  const s = String(str ?? '');
  let bytes = Buffer.from(s, 'utf8');
  if (bytes.length > s.length) {
    bytes = Buffer.concat([BOM, bytes]);
  }
  return escapeBytes(bytes, isValue);
}

function unescapeBytes(str) {
  const out = [];
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i);
    if (str[i] === '%' && /^[0-9A-Fa-f]{2}$/.test(str.slice(i + 1, i + 3))) {
      out.push(parseInt(str.slice(i + 1, i + 3), 16));
      i += 2;
    } else if (c < 0x80) {
      out.push(c);
    } else {
      for (const b of Buffer.from(str[i], 'utf8')) out.push(b);
    }
  }
  return Buffer.from(out);
}

function decodeBytes(buf) {
  if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) {
    return buf.subarray(3).toString('utf8');
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buf);
  } catch (_) {
    try {
      return new TextDecoder('big5').decode(buf);
    } catch (__) {
      return buf.toString('latin1');
    }
  }
}

function unmunge(str) {
  return decodeBytes(unescapeBytes(String(str ?? '')));
}

function parseIni(text) {
  const sections = [];
  let cur = null;
  for (const raw of String(text).replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith(';') || line.startsWith('#')) continue;
    const m = line.match(/^\[(.*)\]$/);
    if (m) {
      cur = { name: m[1], values: {} };
      sections.push(cur);
      continue;
    }
    const eq = line.indexOf('=');
    if (cur && eq > 0) {
      cur.values[line.slice(0, eq).trim()] = line.slice(eq + 1);
    }
  }
  return sections;
}

const WINSCP_FS_LABELS = {
  0: 'SCP',
  1: 'SFTP',
  2: 'SFTP',
  5: 'FTP',
  6: 'WebDAV',
  7: 'S3'
};

/**
 * 將 FakePutty 工作階段匯出為 FakeWinScp / WinSCP 相容的 INI 格式。
 * SSH 工作階段會標記為 FSProtocol=1 (SFTP)，FakeWinScp 可直接匯入；
 * Telnet / Raw 會額外標記 FakePuttyProtocol 與 FSProtocol=99，確保 FakePutty 完整還原而 FakeWinScp 會自動略過。
 */
function exportWinscpIni(sessions) {
  const used = new Set();
  const lines = [
    '; FakePutty 匯出的伺服器清單（相容 FakeWinScp / WinSCP INI 格式）',
    '; 可直接匯入 FakePutty、FakeWinScp 或 WinSCP',
    '; 注意：若包含密碼，係採 WinSCP 混淆編碼，請妥善保管匯出檔案',
    ''
  ];

  for (const s of sessions || []) {
    if (!s || !s.host) continue;
    const baseName = String(s.name || `${s.host}:${s.port || 22}`).replace(/\\/g, '/').trim();
    let uniqueName = baseName;
    for (let i = 2; used.has(uniqueName.toLowerCase()); i++) {
      uniqueName = `${baseName} (${i})`;
    }
    used.add(uniqueName.toLowerCase());

    const protocol = ['ssh', 'telnet', 'raw'].includes(s.protocol) ? s.protocol : 'ssh';
    const defaultPort = protocol === 'ssh' ? 22 : protocol === 'telnet' ? 23 : 80;
    const port = Number(s.port) || defaultPort;

    lines.push(`[Sessions\\${munge(uniqueName, false)}]`);
    lines.push(`HostName=${munge(s.host, true)}`);
    lines.push(`PortNumber=${port}`);
    if (s.username) {
      lines.push(`UserName=${munge(s.username, true)}`);
    }
    if (s.password) {
      lines.push(`Password=${encryptWinscpPassword(s.password, (s.username || '') + s.host)}`);
    }
    if (protocol === 'ssh') {
      lines.push('FSProtocol=1');
    } else {
      lines.push('FSProtocol=99');
    }
    lines.push(`FakePuttyProtocol=${protocol}`);
    if (s.authType === 'key' && s.privateKeyPath) {
      lines.push(`PublicKeyFile=${munge(s.privateKeyPath, true)}`);
    }
    lines.push('');
  }

  return lines.join('\r\n');
}

/**
 * 匯入 FakeWinScp / WinSCP / FakePutty 匯出的 INI 檔案。
 * 回傳 { sessions, skipped }
 */
function importWinscpIni(text) {
  const sections = parseIni(text).filter((s) => /^Sessions\\/i.test(s.name));
  let defaults = {};
  const isDefault = (n) => n.toLowerCase() === 'default settings';
  for (const s of sections) {
    if (isDefault(unmunge(s.name.slice(9)))) {
      defaults = s.values;
    }
  }

  const sessions = [];
  const skipped = [];

  for (const s of sections) {
    const name = unmunge(s.name.slice(9));
    if (isDefault(name)) continue;

    const v = { ...defaults, ...s.values };
    const str = (k) => (v[k] === undefined ? '' : unmunge(v[k]));
    const host = str('HostName').trim();
    if (!host) {
      skipped.push({ name, reason: '沒有主機名稱' });
      continue;
    }

    const fakePuttyProto = str('FakePuttyProtocol').toLowerCase();
    let protocol = null;

    if (['ssh', 'telnet', 'raw'].includes(fakePuttyProto)) {
      protocol = fakePuttyProto;
    } else {
      const fsProtocol = v.FSProtocol === undefined ? 1 : Number(v.FSProtocol);
      if (fsProtocol === 0 || fsProtocol === 1 || fsProtocol === 2) {
        protocol = 'ssh';
      } else {
        const label = WINSCP_FS_LABELS[fsProtocol] || `協定代碼 ${fsProtocol}`;
        skipped.push({ name, reason: `不支援的協定（${label}，FakePutty 僅支援 SSH / Telnet / Raw）` });
        continue;
      }
    }

    const defaultPort = protocol === 'ssh' ? 22 : protocol === 'telnet' ? 23 : 80;
    const portNum = Number(v.PortNumber);
    const port = Number.isInteger(portNum) && portNum >= 1 && portNum <= 65535 ? portNum : defaultPort;
    const username = str('UserName').trim();
    const privateKeyPath = str('PublicKeyFile').trim();
    let password = '';
    if (v.PasswordPlain !== undefined) {
      password = str('PasswordPlain');
    } else if (v.Password) {
      password = decryptWinscpPassword(v.Password, username + host);
    }

    sessions.push({
      name,
      protocol,
      host,
      port,
      username,
      password,
      authType: privateKeyPath ? 'key' : 'password',
      privateKeyPath
    });
  }

  return { sessions, skipped };
}

/**
 * 匯出為 FakePutty JSON 格式（FakeWinScp 亦支援匯入此格式）。
 */
function exportJson(sessions) {
  const clean = (sessions || [])
    .filter((s) => s && s.host)
    .map((s) => ({
      name: String(s.name || `${s.host}:${s.port || 22}`).trim(),
      protocol: ['ssh', 'telnet', 'raw'].includes(s.protocol) ? s.protocol : 'ssh',
      host: String(s.host).trim(),
      port: Number(s.port) || (s.protocol === 'telnet' ? 23 : s.protocol === 'raw' ? 80 : 22),
      username: String(s.username || '').trim(),
      authType: s.authType === 'key' ? 'key' : 'password',
      privateKeyPath: String(s.privateKeyPath || '').trim()
    }));

  return JSON.stringify(
    {
      format: 'fakeputty-sessions',
      version: 1,
      exportedAt: new Date().toISOString(),
      sessions: clean
    },
    null,
    2
  );
}

/**
 * 匯入 JSON 格式：同時相容 FakePutty 匯出檔（{ sessions: [...] }）與 FakeWinScp 的 sites.json 陣列格式。
 */
function importJson(text) {
  let parsed;
  try {
    parsed = JSON.parse(String(text).replace(/^\uFEFF/, ''));
  } catch (err) {
    throw new Error(`JSON 格式錯誤：${err.message}`);
  }

  const rawList = Array.isArray(parsed)
    ? parsed
    : Array.isArray(parsed && parsed.sessions)
      ? parsed.sessions
      : Array.isArray(parsed && parsed.sites)
        ? parsed.sites
        : null;

  if (!rawList) {
    throw new Error('JSON 檔案中找不到 sessions 或 sites 陣列');
  }

  const sessions = [];
  const skipped = [];

  for (const item of rawList) {
    if (!item || typeof item !== 'object') continue;
    const host = String(item.host || '').trim();
    const name = String(item.name || host || '未命名').trim();
    if (!host) {
      skipped.push({ name, reason: '沒有主機名稱' });
      continue;
    }

    const rawProto = String(item.protocol || 'ssh').toLowerCase();
    let protocol = null;
    if (rawProto === 'ssh' || rawProto === 'sftp' || rawProto === 'scp') {
      protocol = 'ssh';
    } else if (rawProto === 'telnet' || rawProto === 'raw') {
      protocol = rawProto;
    } else {
      skipped.push({ name, reason: `不支援的協定（${rawProto.toUpperCase()}）` });
      continue;
    }

    const defaultPort = protocol === 'ssh' ? 22 : protocol === 'telnet' ? 23 : 80;
    const portNum = Number(item.port);
    const port = Number.isInteger(portNum) && portNum >= 1 && portNum <= 65535 ? portNum : defaultPort;
    const username = String(item.username ?? item.user ?? '').trim();
    const privateKeyPath = String(item.privateKeyPath ?? item.keyFile ?? '').trim();
    const authType = item.authType === 'key' || privateKeyPath ? 'key' : 'password';

    sessions.push({
      name,
      protocol,
      host,
      port,
      username,
      authType,
      privateKeyPath
    });
  }

  return { sessions, skipped };
}

/**
 * 自動偵測 INI 或 JSON 格式並匯入。
 */
function importSessionsText(text, filePath = '') {
  const trimmed = String(text || '').replace(/^\uFEFF/, '').trimStart();
  const isJsonExt = /\.json$/i.test(filePath);
  const looksJson = trimmed.startsWith('{') || trimmed.startsWith('[');
  if (isJsonExt || looksJson) {
    return importJson(text);
  }
  return importWinscpIni(text);
}

module.exports = {
  exportWinscpIni,
  importWinscpIni,
  exportJson,
  importJson,
  importSessionsText,
  munge,
  unmunge
};
