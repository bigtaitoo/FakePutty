const fs = require('fs');
const net = require('net');
const { Client: SSHClient } = require('ssh2');

// Telnet IAC constants
const IAC = 255;
const DONT = 254;
const DO = 253;
const WONT = 252;
const WILL = 251;
const SB = 250;
const SE = 240;

/**
 * Parses incoming Telnet buffer, responds to basic IAC negotiation commands,
 * and returns clean displayable payload bytes.
 */
function processTelnetData(buffer, socket) {
  const out = [];
  let i = 0;

  while (i < buffer.length) {
    if (buffer[i] === IAC) {
      if (i + 1 >= buffer.length) break;
      const cmd = buffer[i + 1];

      if (cmd === IAC) {
        // Escaped 255 byte
        out.push(IAC);
        i += 2;
      } else if (cmd === DO || cmd === DONT || cmd === WILL || cmd === WONT) {
        if (i + 2 >= buffer.length) break;
        const opt = buffer[i + 2];
        // Politely refuse unsupported Telnet options so servers proceed cleanly
        if (cmd === DO) {
          socket.write(Buffer.from([IAC, WONT, opt]));
        } else if (cmd === WILL) {
          socket.write(Buffer.from([IAC, DONT, opt]));
        }
        i += 3;
      } else if (cmd === SB) {
        // Skip subnegotiation until IAC SE
        i += 2;
        while (i < buffer.length - 1) {
          if (buffer[i] === IAC && buffer[i + 1] === SE) {
            i += 2;
            break;
          }
          i += 1;
        }
      } else {
        i += 2;
      }
    } else {
      out.push(buffer[i]);
      i += 1;
    }
  }

  return Buffer.from(out).toString('utf8');
}

class ConnectionManager {
  constructor(callbacks = {}) {
    this.sessions = new Map();
    this.onData = callbacks.onData || (() => {});
    this.onStatus = callbacks.onStatus || (() => {});
    this.onClose = callbacks.onClose || (() => {});
  }

  connect(tabId, config) {
    this.disconnect(tabId);

    const protocol = config.protocol || 'ssh';
    const host = String(config.host || '').trim();
    const port = Number(config.port) || (protocol === 'ssh' ? 22 : protocol === 'telnet' ? 23 : 80);

    if (!host) {
      this.onStatus(tabId, 'error', '請輸入主機位址 (Host / IP)');
      return;
    }

    this.onStatus(tabId, 'connecting', `正在連線至 ${host}:${port} (${protocol.toUpperCase()})...`);

    if (protocol === 'ssh') {
      this._connectSSH(tabId, { ...config, host, port });
    } else if (protocol === 'telnet') {
      this._connectSocket(tabId, { host, port, isTelnet: true });
    } else {
      this._connectSocket(tabId, { host, port, isTelnet: false });
    }
  }

  _connectSSH(tabId, config) {
    const conn = new SSHClient();
    const cols = Number(config.cols) || 80;
    const rows = Number(config.rows) || 24;

    const entry = {
      protocol: 'ssh',
      conn,
      stream: null
    };
    this.sessions.set(tabId, entry);

    const sshOptions = {
      host: config.host,
      port: config.port,
      username: config.username || undefined,
      readyTimeout: 20000,
      keepaliveInterval: 15000,
      tryKeyboard: true
    };

    if (config.authType === 'key' && config.privateKeyPath) {
      try {
        sshOptions.privateKey = fs.readFileSync(config.privateKeyPath);
        if (config.passphrase) {
          sshOptions.passphrase = config.passphrase;
        }
      } catch (err) {
        this.sessions.delete(tabId);
        this.onStatus(tabId, 'error', `無法讀取私鑰檔案: ${err.message}`);
        return;
      }
    } else if (config.password) {
      sshOptions.password = config.password;
    }

    conn.on('keyboard-interactive', (_name, _instructions, _lang, prompts, finish) => {
      if (config.password && prompts.length > 0) {
        finish(prompts.map(() => config.password));
      } else {
        finish([]);
      }
    });

    conn.on('ready', () => {
      this.onStatus(tabId, 'connected', `已連線至 ${config.host}:${config.port}`);
      conn.shell({ term: 'xterm-256color', cols, rows }, (err, stream) => {
        if (err) {
          this.onStatus(tabId, 'error', `開啟 Shell 失敗: ${err.message}`);
          conn.end();
          return;
        }
        entry.stream = stream;

        stream.on('data', (chunk) => {
          this.onData(tabId, chunk.toString('utf8'));
        });

        stream.stderr.on('data', (chunk) => {
          this.onData(tabId, chunk.toString('utf8'));
        });

        stream.on('close', () => {
          this.sessions.delete(tabId);
          this.onStatus(tabId, 'disconnected', '連線已關閉');
          this.onClose(tabId, 'SSH 工作階段已結束');
          conn.end();
        });
      });
    });

    conn.on('error', (err) => {
      this.sessions.delete(tabId);
      this.onStatus(tabId, 'error', `SSH 連線錯誤: ${err.message}`);
      this.onData(tabId, `\r\n\x1b[31m[錯誤] ${err.message}\x1b[0m\r\n`);
    });

    conn.on('close', () => {
      if (this.sessions.has(tabId)) {
        this.sessions.delete(tabId);
        this.onStatus(tabId, 'disconnected', '連線已中斷');
        this.onClose(tabId, '連線已中斷');
      }
    });

    try {
      conn.connect(sshOptions);
    } catch (err) {
      this.sessions.delete(tabId);
      this.onStatus(tabId, 'error', `無法建立連線: ${err.message}`);
    }
  }

  _connectSocket(tabId, { host, port, isTelnet }) {
    const socket = new net.Socket();
    const entry = {
      protocol: isTelnet ? 'telnet' : 'raw',
      socket
    };
    this.sessions.set(tabId, entry);

    socket.setTimeout(20000);

    socket.connect(port, host, () => {
      socket.setTimeout(0);
      this.onStatus(tabId, 'connected', `已連線至 ${host}:${port}`);
    });

    socket.on('data', (chunk) => {
      const text = isTelnet ? processTelnetData(chunk, socket) : chunk.toString('utf8');
      if (text) {
        this.onData(tabId, text);
      }
    });

    socket.on('timeout', () => {
      this.onStatus(tabId, 'error', '連線逾時');
      socket.destroy();
    });

    socket.on('error', (err) => {
      this.sessions.delete(tabId);
      this.onStatus(tabId, 'error', `連線錯誤: ${err.message}`);
      this.onData(tabId, `\r\n\x1b[31m[錯誤] ${err.message}\x1b[0m\r\n`);
    });

    socket.on('close', () => {
      if (this.sessions.has(tabId)) {
        this.sessions.delete(tabId);
        this.onStatus(tabId, 'disconnected', '連線已關閉');
        this.onClose(tabId, '連線已關閉');
      }
    });
  }

  write(tabId, data) {
    const entry = this.sessions.get(tabId);
    if (!entry) return;

    if (entry.protocol === 'ssh' && entry.stream) {
      entry.stream.write(data);
    } else if (entry.socket && !entry.socket.destroyed) {
      entry.socket.write(data);
    }
  }

  resize(tabId, cols, rows) {
    const entry = this.sessions.get(tabId);
    if (!entry || entry.protocol !== 'ssh' || !entry.stream) return;

    const safeCols = Math.max(10, Number(cols) || 80);
    const safeRows = Math.max(4, Number(rows) || 24);
    try {
      entry.stream.setWindow(safeRows, safeCols, 0, 0);
    } catch (_) {
      // Ignore resize errors on closing streams
    }
  }

  disconnect(tabId) {
    const entry = this.sessions.get(tabId);
    if (!entry) return;
    this.sessions.delete(tabId);

    try {
      if (entry.protocol === 'ssh') {
        if (entry.stream) entry.stream.end();
        if (entry.conn) entry.conn.end();
      } else if (entry.socket) {
        entry.socket.destroy();
      }
    } catch (_) {
      // Ignore cleanup errors
    }
  }

  disconnectAll() {
    for (const tabId of Array.from(this.sessions.keys())) {
      this.disconnect(tabId);
    }
  }
}

module.exports = {
  ConnectionManager,
  processTelnetData
};
