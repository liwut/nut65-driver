'use strict';
/**
 * NUT65 桌面端改键工具 —— Electron 主进程
 *
 * 设计要点：
 * 1. 本地起一个 http://127.0.0.1 服务托管 web/ 下的 VIA 前端（离线可用、且是 secure context，WebHID 才可用）；
 * 2. 接管 WebHID 授权流程，见到维咖(0x342D)设备直接放行，不再弹浏览器的设备选择框；
 * 3. /definitions/ 目录优先读本地，缺失时回源到 via.toqmk.com 并落盘缓存。
 */
const { app, BrowserWindow, session, Menu, shell, dialog } = require('electron');
const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');

const WEB_ROOT = path.join(__dirname, '..', 'web');
const REMOTE_ORIGIN = 'https://via.toqmk.com';
const TARGET_VID = 0x342d;                    // Weikav / 维咖
const TARGET_PIDS = [0xe51a, 0xe545];         // 标准版 / CU 纯铜版
let mainWindow = null;
let serverPort = 0;

/* 调试用：在页面里直接跟键盘对一次 VIA 协议，确认原始 HID 通道是否通 */
const PROBE_JS = `(async () => {
  const out = { devices: [] };
  try {
    const ds = await navigator.hid.getDevices();
    out.devices = ds.map((d) => ({
      name: d.productName,
      vid: d.vendorId.toString(16),
      pid: d.productId.toString(16),
      cols: d.collections.map((c) => c.usagePage.toString(16) + ':' + c.usage.toString(16)),
    }));
    const dev = ds.find((d) => d.collections.some((c) => c.usagePage === 0xff60));
    if (!dev) { out.error = '没有 0xFF60 原始 HID 接口'; return JSON.stringify(out); }
    if (!dev.opened) await dev.open();
    const ask = (bytes) => new Promise((resolve) => {
      let done = false;
      const onInput = (e) => {
        const v = new Uint8Array(e.data.buffer, e.data.byteOffset, e.data.byteLength);
        if (v[0] === bytes[0] && !done) {
          done = true;
          dev.removeEventListener('inputreport', onInput);
          resolve(Array.from(v).slice(0, 8));
        }
      };
      dev.addEventListener('inputreport', onInput);
      const buf = new Uint8Array(32);
      buf.set(bytes);
      dev.sendReport(0, buf);
      setTimeout(() => {
        if (!done) { dev.removeEventListener('inputreport', onInput); resolve(null); }
      }, 800);
    });
    out.protocol = await ask([0x01]);
    out.layerCount = await ask([0x11]);
    out.keymap = await ask([0x04, 0x00, 0x00, 0x00, 0x08]);
    await dev.close();
    const texts = Array.from(document.querySelectorAll('svg text')).slice(0, 12).map((t) => ({
      txt: t.textContent,
      fill: getComputedStyle(t).fill,
      fs: getComputedStyle(t).fontSize,
      vis: getComputedStyle(t).visibility,
    }));
    out.legends = texts;
    out.legendCount = document.querySelectorAll('svg text').length;
    out.tab = document.querySelector('[aria-selected="true"]')?.textContent || null;
  } catch (e) { out.error = String(e); }
  return JSON.stringify(out);
})()`;

/* ---------------------------------------------------------------- 日志 */
function logDir() {
  return path.join(app.getPath('userData'), 'logs');
}

function log(...args) {
  const line = `[${new Date().toISOString()}] ${args.join(' ')}`;
  console.log(line);
  try {
    fs.mkdirSync(logDir(), { recursive: true });
    fs.appendFileSync(path.join(logDir(), 'app.log'), line + '\n');
  } catch (_) { /* 日志失败不影响主流程 */ }
}

/* -------------------------------------------------------- 本地静态服务 */
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
};

function sendFile(res, filePath, status = 200) {
  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('404');
      return;
    }
    res.writeHead(status, {
      'Content-Type': MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
    });
    res.end(data);
  });
}

/** 本地缺失的定义文件，回源到 via.toqmk.com 并缓存 */
function proxyDefinition(reqPath, res) {
  const dst = path.join(WEB_ROOT, reqPath.replace(/\//g, path.sep));
  if (!dst.startsWith(WEB_ROOT)) {
    res.writeHead(403).end();
    return;
  }
  https
    .get(REMOTE_ORIGIN + reqPath, { timeout: 15000 }, (r) => {
      if (r.statusCode !== 200) {
        log('定义回源失败', reqPath, r.statusCode);
        r.resume();
        res.writeHead(404).end('404');
        return;
      }
      const chunks = [];
      r.on('data', (c) => chunks.push(c));
      r.on('end', () => {
        const buf = Buffer.concat(chunks);
        try {
          fs.mkdirSync(path.dirname(dst), { recursive: true });
          fs.writeFileSync(dst, buf);
          log('定义已缓存', reqPath, buf.length + 'B');
        } catch (e) {
          log('定义缓存写入失败', String(e));
        }
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-cache' });
        res.end(buf);
      });
    })
    .on('error', (e) => {
      log('定义回源异常', reqPath, String(e));
      res.writeHead(404).end('404');
    });
}

function handleRequest(req, res) {
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(req.url, 'http://127.0.0.1').pathname);
  } catch (_) {
    pathname = '/';
  }
  if (pathname === '/' || pathname === '') pathname = '/index.html';

  const filePath = path.join(WEB_ROOT, pathname);
  if (!filePath.startsWith(WEB_ROOT)) {
    res.writeHead(403).end();
    return;
  }

  fs.stat(filePath, (err, st) => {
    if (!err && st.isFile()) {
      sendFile(res, filePath);
      return;
    }
    // 定义文件走回源
    if (pathname.startsWith('/definitions/')) {
      proxyDefinition(pathname, res);
      return;
    }
    // SPA 路由（/settings、/design 等）全部落到 index.html
    if (path.extname(pathname) === '') {
      sendFile(res, path.join(WEB_ROOT, 'index.html'));
      return;
    }
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('404');
  });
}

function startServer() {
  return new Promise((resolve) => {
    const server = http.createServer(handleRequest);
    const wanted = Number(process.env.NUT65_PORT || 0);
    server.on('error', () => {
      // 端口被占就退回随机端口
      server.listen(0, '127.0.0.1', () => {
        serverPort = server.address().port;
        log('本地服务已启动 http://127.0.0.1:' + serverPort);
        resolve(server);
      });
    });
    server.listen(wanted, '127.0.0.1', () => {
      serverPort = server.address().port;
      log('本地服务已启动 http://127.0.0.1:' + serverPort);
      resolve(server);
    });
  });
}

/* ------------------------------------------------------------ WebHID */
function isTargetDevice(d) {
  return d.vendorId === TARGET_VID;
}

function pickDevice(deviceList) {
  if (!deviceList || deviceList.length === 0) return undefined;
  // 优先 QMK Raw HID（usage page 0xFF60 / usage 0x61）
  return (
    deviceList.find((d) => d.usagePage === 0xff60 && d.usage === 0x61) ||
    deviceList.find((d) => isTargetDevice(d) && d.vendorId === TARGET_VID && TARGET_PIDS.includes(d.productId)) ||
    deviceList.find(isTargetDevice) ||
    deviceList[0]
  );
}

function setupHidHandlers(ses) {
  // 任何权限申请一律放行（本应用只加载本地前端）
  ses.setPermissionRequestHandler((_wc, permission, callback) => {
    log('权限申请:', permission);
    callback(true);
  });
  ses.setPermissionCheckHandler(() => true);

  // 已授权过的设备直接视为可用，VIA 启动时 navigator.hid.getDevices() 就能看到键盘
  ses.setDevicePermissionHandler((details) => {
    const ok = details.deviceType === 'hid';
    if (ok) log('设备权限检查:', details.device?.vendorId?.toString(16), details.device?.productId?.toString(16));
    return ok;
  });

  // requestDevice 时自动选中 NUT65，免去浏览器那层弹窗
  ses.on('select-hid-device', (event, details, callback) => {
    event.preventDefault();
    const picked = pickDevice(details.deviceList);
    log(
      'select-hid-device 候选',
      details.deviceList.length,
      '选中:',
      picked ? `${picked.vendorId.toString(16)}:${picked.productId.toString(16)} ${picked.name}` : '无'
    );
    callback(picked ? picked.deviceId : undefined);
  });

  // 键盘热插拔后自动补授权
  ses.on('hid-device-added', (_event, details, callback) => {
    log('HID 新增:', details.device?.name);
    if (typeof callback === 'function') callback({ deviceId: details.device?.deviceId });
  });
  ses.on('hid-device-removed', (_event, details) => {
    log('HID 移除:', details.device?.name);
  });
}

/* 判断页面当前状态：还在找设备 / 已经连上 */
const HEALTH_JS = `(() => {
  const t = document.body.innerText || "";
  if (/搜索设备|Searching for device/i.test(t)) return "searching";
  if (/键盘测试|分层|层\\s*0|Key Tester/i.test(t)) return "ok";
  return "unknown";
})()`;

/**
 * 设备看门狗：冷启动时 Chromium 的 HID 枚举可能还没就绪，
 * VIA 的 requestDevice 拿到空列表就一直卡在「搜索设备…」。
 * 这里每隔 2.5 秒看一次，卡住就重载页面，最多重试 8 次。
 */
function watchDevice(win) {
  let reloaded = 0;
  let timer = null;
  const tick = async () => {
    if (!win || win.isDestroyed()) {
      clearInterval(timer);
      return;
    }
    let state = 'unknown';
    try {
      state = await win.webContents.executeJavaScript(HEALTH_JS, true);
    } catch (_) {
      return; // 页面正在跳转，下一次再看
    }
    if (state === 'ok') {
      clearInterval(timer);
      log('设备已连接，看门狗退出');
      return;
    }
    if (state === 'searching' && reloaded < 8) {
      reloaded += 1;
      log(`未找到设备，第 ${reloaded} 次重试`);
      win.webContents.reload();
    }
  };
  timer = setInterval(tick, 2500);
  win.on('closed', () => clearInterval(timer));
}

function loadWindowBounds() {
  try {
    return JSON.parse(fs.readFileSync(path.join(app.getPath('userData'), 'window.json'), 'utf-8'));
  } catch (_) {
    return { width: 1200, height: 840 };
  }
}

function saveWindowBounds(win) {
  try {
    if (!win || win.isDestroyed() || win.isMinimized()) return;
    fs.writeFileSync(path.join(app.getPath('userData'), 'window.json'), JSON.stringify(win.getBounds()));
  } catch (_) { /* 忽略 */ }
}

async function createWindow() {
  const bounds = loadWindowBounds();
  mainWindow = new BrowserWindow({
    ...bounds,
    minWidth: 940,
    minHeight: 640,
    show: false,
    backgroundColor: '#1c1c1c',
    title: 'NUT65 驱动',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false,
    },
  });

  setupHidHandlers(mainWindow.webContents.session);

  mainWindow.once('ready-to-show', () => mainWindow.show());
  mainWindow.on('resize', () => saveWindowBounds(mainWindow));
  mainWindow.on('move', () => saveWindowBounds(mainWindow));
  mainWindow.on('closed', () => { mainWindow = null; });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });

  mainWindow.webContents.on('render-process-gone', (_e, d) => log('渲染进程崩溃', JSON.stringify(d)));
  mainWindow.webContents.on('did-fail-load', (_e, code, desc) => log('页面加载失败', code, desc));
  mainWindow.webContents.on('console-message', (_e, level, message) => {
    if (process.env.NUT65_DEBUG) log('console:', message);
  });

  const page = process.env.NUT65_PAGE || '/';
  const target = process.env.NUT65_REMOTE ? 'https://via.toqmk.com/' : `http://127.0.0.1:${serverPort}${page}`;
  await mainWindow.loadURL(target);
  watchDevice(mainWindow);

  if (process.env.NUT65_RELOAD_AT) {
    setTimeout(() => {
      log('主动重新加载页面（排查用）');
      mainWindow?.reload();
    }, Number(process.env.NUT65_RELOAD_AT));
  }

  // 截图模式（自检用）：NUT65_SHOT=路径 npm start
  if (process.env.NUT65_SHOT) {
    if (process.env.NUT65_ZOOM) {
      mainWindow.webContents.setZoomLevel(Number(process.env.NUT65_ZOOM));
    }
    setTimeout(async () => {
      try {
        if (process.env.NUT65_DEBUG) {
          const probe = await mainWindow.webContents.executeJavaScript(PROBE_JS, true);
          log('HID 探测:', probe);
        }
        if (process.env.NUT65_EVAL) {
          const r = await mainWindow.webContents.executeJavaScript(process.env.NUT65_EVAL, true);
          log('EVAL 结果:', typeof r === 'string' ? r : JSON.stringify(r));
        }
        const img = await mainWindow.capturePage();
        fs.writeFileSync(process.env.NUT65_SHOT, img.toPNG());
        log('已截图', process.env.NUT65_SHOT);
      } catch (e) {
        log('截图失败', String(e));
      }
      app.quit();
    }, Number(process.env.NUT65_SHOT_DELAY || 6000));
  }
}

/* -------------------------------------------------------------- 菜单 */
function showHelp() {
  dialog.showMessageBox({
    type: 'info',
    title: '常见问题',
    message: 'NUT65 驱动使用说明',
    detail: [
      '1. 一直显示「搜索设备…」：程序会自动重试 8 次；仍不行就拔插一次 USB。',
      '2. 键盘图上是空的、没有键位文字：先按一下键盘任意键唤醒，再按 F5 重新读取。',
      '3. 改完键位要按「保存」才会写进键盘。',
      '4. 无线（蓝牙/2.4G）模式下改不了键，要插 USB 并 Fn+T 切有线。',
      '5. 别同时开 VIA、OpenRGB、SignalRGB，会抢同一个 HID 通道导致灯效冲突。',
      '6. 日志：帮助 → 打开日志目录。',
    ].join('\n\n'),
    buttons: ['知道了'],
    noLink: true,
  });
}

function buildMenu() {
  const go = (p) => mainWindow?.loadURL(`http://127.0.0.1:${serverPort}${p}`);
  const template = [
    {
      label: '界面',
      submenu: [
        { label: '1. 改键（VIA）', accelerator: 'Ctrl+1', click: () => go('/') },
        { label: '2. 灯效控制（逐键上色）', accelerator: 'Ctrl+2', click: () => go('/lighting.html') },
        { type: 'separator' },
        { label: '返回改键界面', accelerator: 'Esc', click: () => go('/') },
      ],
    },
    {
      label: '文件',
      submenu: [
        { label: '重新加载界面', accelerator: 'F5', click: () => mainWindow?.reload() },
        { label: '强制刷新（清缓存）', accelerator: 'Ctrl+F5', click: () => mainWindow?.webContents.reloadIgnoringCache() },
        { type: 'separator' },
        { label: '退出', accelerator: 'Ctrl+Q', role: 'quit' },
      ],
    },
    {
      label: '视图',
      submenu: [
        { label: '放大', accelerator: 'CmdOrCtrl+=', click: () => mainWindow?.webContents.setZoomLevel(mainWindow.webContents.getZoomLevel() + 0.5) },
        { label: '缩小', accelerator: 'CmdOrCtrl+-', click: () => mainWindow?.webContents.setZoomLevel(mainWindow.webContents.getZoomLevel() - 0.5) },
        { label: '恢复默认缩放', accelerator: 'CmdOrCtrl+0', click: () => mainWindow?.webContents.setZoomLevel(0) },
        { type: 'separator' },
        { label: '全屏', accelerator: 'F11', click: () => mainWindow?.setFullScreen(!mainWindow.isFullScreen()) },
        { label: '开发者工具', accelerator: 'Ctrl+Shift+I', click: () => mainWindow?.webContents.toggleDevTools() },
      ],
    },
    {
      label: '帮助',
      submenu: [
        { label: '常见问题', click: showHelp },
        { label: '固件仓库（NUT65 开源固件）', click: () => shell.openExternal('https://gitee.com/packOrTake/weika-nut65-firmware') },
        { label: 'VIA 官方文档', click: () => shell.openExternal('https://docs.qmk.fm/') },
        { type: 'separator' },
        { label: '打开日志目录', click: () => shell.openPath(logDir()) },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

/* -------------------------------------------------------------- 生命周期 */
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(async () => {
    log('==== 启动 NUT65 驱动 ====');
    await startServer();
    buildMenu();
    createWindow();
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on('window-all-closed', () => app.quit());
}
