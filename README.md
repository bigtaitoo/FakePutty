# FakePutty

使用 **Node.js + Electron** 開發的跨平台 PuTTY 風格終端機連線軟體，支援 **macOS** 與 **Windows**，內建圖形化介面（GUI）以及可即時調整並永久儲存的終端機文字大小設定。

## 主要功能

- **多協定連線**：支援 **SSH**（密碼驗證、Keyboard-Interactive、私鑰檔案與密碼詞）、**Telnet** 與 **Raw TCP**。
- **PuTTY 風格 GUI 與多分頁**：左側可收合的連線與工作階段管理面板，右側支援同時開啟多個終端機分頁，含狀態列、重新連線、中斷、清除畫面、複製/貼上與 PuTTY 風格右鍵貼上。
- **文字大小設定與自動儲存**：
  - 支援 **8px – 36px** 自由調整，修改後即時套用至所有已開啟分頁並自動儲存至本機設定檔。
  - 提供四種調整方式：左側面板快速滑桿、底部狀態列 `− / +` 按鈕、「外觀與字體設定」視窗（含即時預覽）、以及鍵盤快捷鍵（`Cmd/Ctrl + =`、`Cmd/Ctrl + -`、`Cmd/Ctrl + 0`）。
- **外觀自訂**：支援切換等寬字型（Menlo / Consolas / Cascadia Code / Courier New）、四種配色主題（PuTTY 經典黑、現代深色、Solarized Dark、淺色模式）與游標樣式。
- **工作階段管理與 FakeWinScp 互通**：可儲存、載入、雙擊快速連線與刪除常用主機設定，並支援**伺服器清單匯出／匯入**（支援 FakeWinScp / WinSCP `.ini` 與 `.json` 格式，FakePutty 與 FakeWinScp 雙向完全互通；基於安全考量，密碼與私鑰密碼詞不會明碼寫入磁碟或匯出檔）。
- **跨平台支援**：使用純 JavaScript / Node.js 實作網路與設定儲存，無需編譯原生 C++ 模組，macOS 與 Windows 皆可直接執行與打包。

## 系統需求

- Node.js 18 以上（建議使用 LTS 版本）
- npm 9 以上

## 安裝與啟動

```bash
# 1. 安裝相依套件
npm install

# 2. 啟動應用程式（macOS 與 Windows 通用）
npm start

# 3. 執行自動化測試
npm test
```

## 打包為 macOS / Windows 安裝檔

本專案已整合 `electron-builder`，打包後的檔案會輸出至 `dist/` 資料夾：

```bash
# 打包 macOS (.dmg 與 .zip)
npm run build:mac

# 打包 Windows (NSIS 安裝檔 .exe 與免安裝 Portable 版)
npm run build:win
```

## 設定檔儲存位置

字體大小、外觀偏好與已儲存的工作階段皆保存在各作業系統的標準使用者資料目錄下（`config.json`）：

- **macOS**：`~/Library/Application Support/FakePutty/config.json`
- **Windows**：`%APPDATA%\FakePutty\config.json`

您也可以在應用程式內點擊右上角「⚙ 字體與外觀設定」查看實際的設定檔路徑。

## 常用快捷鍵

| 功能 | macOS | Windows |
| --- | --- | --- |
| 放大終端機字體 | `Cmd + =` | `Ctrl + =` |
| 縮小終端機字體 | `Cmd + -` | `Ctrl + -` |
| 重設字體大小 (14px) | `Cmd + 0` | `Ctrl + 0` |
| 開啟外觀與字體設定 | `Cmd + ,` | `Ctrl + ,` |
| 新增連線（聚焦主機欄） | `Cmd + N` | `Ctrl + N` |
| 顯示 / 隱藏側邊欄 | `Cmd + B` | `Ctrl + B` |

## 專案結構

```text
FakePutty/
├── package.json                  # 專案設定、相依套件與 macOS/Windows 打包設定
├── src/
│   ├── main/
│   │   ├── main.js               # Electron 主程序、選單與 IPC 處理
│   │   ├── settingsStore.js      # 字體、外觀與工作階段持久化儲存
│   │   └── connectionManager.js  # SSH / Telnet / Raw TCP 連線管理
│   ├── preload/
│   │   └── preload.js            # 安全隔離的 IPC 橋接層
│   └── renderer/
│       ├── index.html            # GUI 主畫面結構
│       ├── styles.css            # 介面樣式
│       └── renderer.js           # 終端機 (xterm.js)、分頁與設定互動邏輯
└── test/
    └── settings.test.js          # 設定持久化與網路連線自動化測試
```
