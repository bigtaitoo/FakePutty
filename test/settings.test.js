const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { SettingsStore, MIN_FONT_SIZE, MAX_FONT_SIZE } = require('../src/main/settingsStore');
const { ConnectionManager, processTelnetData } = require('../src/main/connectionManager');
const sessionExchange = require('../src/main/sessionExchange');

test('SettingsStore persists fontSize and appearance across reloads', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fakeputty-test-'));
  const configPath = path.join(tmpDir, 'config.json');

  try {
    const store1 = new SettingsStore(configPath);
    assert.equal(store1.getSettings().appearance.fontSize, 14);

    store1.updateAppearance({ fontSize: 20, theme: 'solarized-dark', cursorStyle: 'bar' });

    const store2 = new SettingsStore(configPath);
    const loaded = store2.getSettings();
    assert.equal(loaded.appearance.fontSize, 20);
    assert.equal(loaded.appearance.theme, 'solarized-dark');
    assert.equal(loaded.appearance.cursorStyle, 'bar');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('SettingsStore clamps fontSize to safe bounds', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fakeputty-test-'));
  const configPath = path.join(tmpDir, 'config.json');

  try {
    const store = new SettingsStore(configPath);
    store.updateAppearance({ fontSize: 100 });
    assert.equal(store.getSettings().appearance.fontSize, MAX_FONT_SIZE);

    store.updateAppearance({ fontSize: 2 });
    assert.equal(store.getSettings().appearance.fontSize, MIN_FONT_SIZE);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('SettingsStore persists encrypted passwords across reloads without plaintext on disk', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fakeputty-test-'));
  const configPath = path.join(tmpDir, 'config.json');

  try {
    const store = new SettingsStore(configPath);
    store.saveSession({
      id: 'srv-1',
      name: 'Production Web',
      protocol: 'ssh',
      host: '10.0.0.5',
      port: 2222,
      username: 'ubuntu',
      authType: 'password',
      password: 'super-secret-password',
      passphrase: 'secret-passphrase'
    });

    // Plaintext must not appear in config.json
    const rawFile = fs.readFileSync(configPath, 'utf8');
    assert.equal(rawFile.includes('super-secret-password'), false);
    assert.equal(rawFile.includes('secret-passphrase'), false);

    // Simulate restarting the app
    const store2 = new SettingsStore(configPath);
    const pub = store2.getSettings().sessions;
    assert.equal(pub.length, 1);
    assert.equal(pub[0].host, '10.0.0.5');
    assert.equal(pub[0].port, 2222);
    assert.equal(pub[0].hasPassword, true);
    assert.equal(pub[0].hasPassphrase, true);
    assert.equal(pub[0].password, undefined);

    const secrets = store2.getSessionSecrets('srv-1');
    assert.equal(secrets.password, 'super-secret-password');
    assert.equal(secrets.passphrase, 'secret-passphrase');

    // Updating other fields with password=undefined preserves saved password
    store2.saveSession({
      id: 'srv-1',
      name: 'Production Web Updated',
      protocol: 'ssh',
      host: '10.0.0.5',
      port: 2222,
      username: 'ubuntu',
      authType: 'password',
      password: undefined,
      passphrase: undefined
    });
    assert.equal(store2.getSessionSecrets('srv-1').password, 'super-secret-password');

    store2.deleteSession('srv-1');
    assert.equal(store2.getSettings().sessions.length, 0);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('SettingsStore supports adding new site, editing existing site, and deleting specific site', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fakeputty-test-'));
  const configPath = path.join(tmpDir, 'config.json');

  try {
    const store = new SettingsStore(configPath);
    // Add first site without preset id
    store.saveSession({
      name: 'CQC Controller',
      protocol: 'ssh',
      host: '10.1.2.9',
      port: 22,
      username: 'cctadmin',
      password: 'pw1'
    });
    assert.equal(store.getSettings().sessions.length, 1);
    const firstId = store.getSettings().sessions[0].id;

    // Add second site (after clearing form so id is undefined) - must NOT overwrite first site
    store.saveSession({
      name: 'CQC Edge',
      protocol: 'ssh',
      host: '10.1.2.8',
      port: 22,
      username: 'webadmin',
      password: 'pw2'
    });
    assert.equal(store.getSettings().sessions.length, 2);
    const secondId = store.getSettings().sessions[1].id;
    assert.notEqual(firstId, secondId);

    // Edit existing site via Site Manager (update host/name, preserve password)
    store.saveSession({
      id: firstId,
      name: 'CQC Controller Prod',
      protocol: 'ssh',
      host: '10.1.2.19',
      port: 2222,
      username: 'cctadmin',
      password: undefined
    });
    const edited = store.getSettings().sessions.find((s) => s.id === firstId);
    assert.equal(edited.name, 'CQC Controller Prod');
    assert.equal(edited.host, '10.1.2.19');
    assert.equal(edited.port, 2222);
    assert.equal(store.getSessionSecrets(firstId).password, 'pw1');

    // Clear password explicitly when requested in Site Manager
    store.saveSession({
      id: firstId,
      name: 'CQC Controller Prod',
      protocol: 'ssh',
      host: '10.1.2.19',
      port: 2222,
      username: 'cctadmin',
      password: ''
    });
    assert.equal(store.getSettings().sessions.find((s) => s.id === firstId).hasPassword, false);

    // Delete only the first site
    store.deleteSession(firstId);
    const remaining = store.getSettings().sessions;
    assert.equal(remaining.length, 1);
    assert.equal(remaining[0].id, secondId);
    assert.equal(remaining[0].name, 'CQC Edge');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('SettingsStore.mergeImportedSessions handles replace, both, and skip modes', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fakeputty-test-'));
  const configPath = path.join(tmpDir, 'config.json');

  try {
    const store = new SettingsStore(configPath);
    store.saveSession({ id: 's1', name: 'Web 正式機', protocol: 'ssh', host: '10.0.0.1', port: 22, username: 'old' });

    const rSkip = store.mergeImportedSessions(
      [
        { name: 'Web 正式機', protocol: 'ssh', host: '10.0.0.9', port: 22, username: 'new' },
        { name: 'DB Server', protocol: 'ssh', host: '10.0.0.2', port: 2222, username: 'db' }
      ],
      'skip'
    );
    assert.equal(rSkip.added, 1);
    assert.equal(rSkip.skippedDupes, 1);
    assert.equal(rSkip.settings.sessions.find((s) => s.name === 'Web 正式機').host, '10.0.0.1');

    const rReplace = store.mergeImportedSessions(
      [{ name: 'Web 正式機', protocol: 'ssh', host: '10.0.0.99', port: 2200, username: 'admin' }],
      'replace'
    );
    assert.equal(rReplace.replaced, 1);
    assert.equal(rReplace.settings.sessions.find((s) => s.name === 'Web 正式機').host, '10.0.0.99');

    const rBoth = store.mergeImportedSessions(
      [{ name: 'Web 正式機', protocol: 'ssh', host: '10.0.0.100', port: 22, username: 'admin2' }],
      'both'
    );
    assert.equal(rBoth.added, 1);
    assert.ok(rBoth.settings.sessions.some((s) => s.name === 'Web 正式機 (2)'));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('ConnectionManager validates empty host and handles disconnect cleanly', () => {
  const statuses = [];
  const manager = new ConnectionManager({
    onStatus: (tabId, status, message) => statuses.push({ tabId, status, message })
  });

  manager.connect('tab_empty', { protocol: 'ssh', host: '   ', port: 22 });
  assert.equal(statuses.length, 1);
  assert.equal(statuses[0].status, 'error');

  assert.doesNotThrow(() => {
    manager.write('tab_missing', 'ls\n');
    manager.resize('tab_missing', 120, 40);
    manager.disconnect('tab_missing');
    manager.disconnectAll();
  });
});

test('processTelnetData strips IAC commands and keeps clean payload', () => {
  const written = [];
  const fakeSocket = { write: (buf) => written.push(buf) };
  const input = Buffer.concat([Buffer.from([255, 253, 24]), Buffer.from('Welcome')]);
  const output = processTelnetData(input, fakeSocket);

  assert.equal(output, 'Welcome');
  assert.equal(written.length, 1);
  assert.deepEqual(Array.from(written[0]), [255, 252, 24]);
});

test('SessionExchange INI roundtrip preserves SSH, Telnet, Raw, and UTF-8 names', () => {
  const sample = [
    { name: '正式機 Web (台北)', protocol: 'ssh', host: '192.168.10.5', port: 2222, username: 'deploy', authType: 'key', privateKeyPath: '/Users/demo/.ssh/id_ed25519' },
    { name: 'Switch Core', protocol: 'telnet', host: '10.1.1.1', port: 23, username: '' },
    { name: 'Raw Sensor', protocol: 'raw', host: '10.1.1.9', port: 9100, username: '' }
  ];

  const ini = sessionExchange.exportWinscpIni(sample);
  const { sessions, skipped } = sessionExchange.importSessionsText(ini, 'FakePutty-sessions.ini');

  assert.equal(skipped.length, 0);
  assert.equal(sessions.length, 3);
  assert.equal(sessions[0].name, '正式機 Web (台北)');
  assert.equal(sessions[0].protocol, 'ssh');
  assert.equal(sessions[0].port, 2222);
  assert.equal(sessions[0].authType, 'key');
  assert.equal(sessions[0].privateKeyPath, '/Users/demo/.ssh/id_ed25519');
  assert.equal(sessions[1].protocol, 'telnet');
  assert.equal(sessions[2].protocol, 'raw');
});

test('Interoperability with FakeWinScp (both INI and JSON directions)', () => {
  const fakeWinScpIniPath = path.resolve(__dirname, '../../FakeWinScp/New/src/winscpIni.js');
  if (!fs.existsSync(fakeWinScpIniPath)) {
    return;
  }

  const fakeWinScpIni = require(fakeWinScpIniPath);

  // 1) FakePutty -> INI -> FakeWinScp (including password roundtrip)
  const puttySessions = [
    { name: '台北主機 SSH', protocol: 'ssh', host: '10.20.30.40', port: 2222, username: 'ubuntu', password: 'p@ssword123', authType: 'key', privateKeyPath: '/keys/prod.pem' },
    { name: '舊交換器 Telnet', protocol: 'telnet', host: '10.20.30.50', port: 23, username: '' }
  ];
  const exportedIni = sessionExchange.exportWinscpIni(puttySessions);
  const importedByWinScp = fakeWinScpIni.importWinscpIni(exportedIni);

  assert.equal(importedByWinScp.sites.length, 1);
  assert.equal(importedByWinScp.sites[0].name, '台北主機 SSH');
  assert.equal(importedByWinScp.sites[0].protocol, 'sftp');
  assert.equal(importedByWinScp.sites[0].host, '10.20.30.40');
  assert.equal(importedByWinScp.sites[0].port, 2222);
  assert.equal(importedByWinScp.sites[0].user, 'ubuntu');
  assert.equal(importedByWinScp.sites[0].password, 'p@ssword123');
  assert.equal(importedByWinScp.sites[0].keyFile, '/keys/prod.pem');
  assert.equal(importedByWinScp.skipped.length, 1);

  // 2) FakeWinScp -> INI -> FakePutty
  const winScpSites = [
    { name: '公司 SFTP 機', protocol: 'sftp', host: 'sftp.example.com', port: 22, user: 'ops', keyFile: '/keys/ops.pem' },
    { name: '備份 SCP 機', protocol: 'scp', host: 'scp.example.com', port: 2202, user: 'root', keyFile: '' },
    { name: '外部 FTP 站', protocol: 'ftp', host: 'ftp.example.com', port: 21, user: 'ftpuser', ftpSecure: 'none' }
  ];
  const winScpExportedIni = fakeWinScpIni.exportWinscpIni(winScpSites);
  const importedByPutty = sessionExchange.importSessionsText(winScpExportedIni, 'FakeWinScp-sites.ini');

  assert.equal(importedByPutty.sessions.length, 2);
  assert.equal(importedByPutty.sessions[0].name, '公司 SFTP 機');
  assert.equal(importedByPutty.sessions[0].protocol, 'ssh');
  assert.equal(importedByPutty.sessions[0].username, 'ops');
  assert.equal(importedByPutty.sessions[0].authType, 'key');
  assert.equal(importedByPutty.sessions[1].name, '備份 SCP 機');
  assert.equal(importedByPutty.sessions[1].port, 2202);
  assert.equal(importedByPutty.skipped.length, 1);

  // 3) FakePutty -> JSON -> FakeWinScp
  const exportedJson = sessionExchange.exportJson(puttySessions);
  const jsonImportedByWinScp = fakeWinScpIni.importFakePuttyJson(exportedJson);
  assert.equal(jsonImportedByWinScp.sites.length, 1);
  assert.equal(jsonImportedByWinScp.sites[0].protocol, 'sftp');
  assert.equal(jsonImportedByWinScp.sites[0].host, '10.20.30.40');
  assert.equal(jsonImportedByWinScp.skipped.length, 1);

  // 4) FakeWinScp raw sites.json array -> FakePutty
  const puttyFromWinScpJson = sessionExchange.importSessionsText(JSON.stringify(winScpSites), 'sites.json');
  assert.equal(puttyFromWinScpJson.sessions.length, 2);
  assert.equal(puttyFromWinScpJson.skipped.length, 1);
});
