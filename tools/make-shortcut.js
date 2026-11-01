/**
 * 生成桌面快捷方式（用 Electron 自带的 shell.writeShortcutLink，
 * 避免 PowerShell 创建 COM 对象被安全策略拦）。
 * 用法：npx electron tools/make-shortcut.js
 */
const { app, shell } = require('electron');
const path = require('path');

app.whenReady().then(() => {
  const exe = path.join(__dirname, '..', 'dist', 'NUT65-Driver-win32-x64', 'NUT65-Driver.exe');
  const link = path.join(app.getPath('desktop'), 'NUT65 驱动.lnk');
  const ok = shell.writeShortcutLink(link, 'create', {
    target: exe,
    cwd: path.dirname(exe),
    description: '维咖 NUT65 改键 + 灯效控制',
    icon: exe,
    iconIndex: 0,
    appUserModelId: 'com.nut65.driver',
  });
  console.log(ok ? '快捷方式已创建: ' : '创建失败: ', link);
  app.exit(ok ? 0 : 1);
});
