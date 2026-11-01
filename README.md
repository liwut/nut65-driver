# NUT65 桌面驱动（自建）

> 维咖 NUT65（Weikav NUT65, `342D:E51A`）的桌面端改键 + 灯效工具。
> 把 VIA 中文网页版搬进 Electron 窗口，另外自己写了一个逐键上色的灯效页。
> A desktop configurator & per-key lighting tool for the Weikav NUT65 keyboard (Windows, Electron).

![改键界面](docs/screenshot-keymap.png)
![灯效界面](docs/screenshot-lighting.png)

安装位置：`D:\NUT65-Driver`；桌面快捷方式 → `dist\NUT65-Driver-win32-x64\NUT65-Driver.exe`。

## 为什么不用官网 / 官方桌面版

- `via.toqmk.com` 是 VIA 官方前端（`the-via/app`）的中文自托管版，好用但每次要开浏览器、点「Authorize Device +」、还夹带引流链接和备案号。
- 官方 Electron 桌面版（`the-via/releases`）最后一版停在 2023-03，之后网页版一路迭代，桌面包没跟上；而且不带 NUT65 定义，要自己拖 JSON。

这个仓库 = 镜像下来的前端 + 自己的壳 + 自己的灯效页。断网可用，插上就认。

## 两个界面

| 界面 | 入口 | 能力 |
|---|---|---|
| 改键（VIA） | 启动默认界面 / `Ctrl+1` | 全键位改键、层、宏、固件自带灯效参数、按键测试 |
| 灯效控制 | 右下角「◐ 灯效」按钮 / `Ctrl+2` / 菜单「界面」 | 逐键 HSV 上色、灯带开关、灯效/亮度/速度/色相饱和度读写、一键恢复常亮 |

灯效页的协议来自两个社区项目的逆向结果（都遵守 VIA 的 `07/08/09` 命令通道）：

| 来源 | 用到的部分 |
|---|---|
| [bhctsntrk/nut65-signalrgb](https://github.com/bhctsntrk/nut65-signalrgb)（MIT） | 免刷机路径的逐键 HSV 报文字段（通道 0 的 `03` 上色 / `02` 提交）、82 颗灯珠的矩阵映射、Close All=45 |
| [Qenior/nut-studio](https://github.com/Qenior/nut-studio)（MIT） | 灯光通道 3 的 `1 亮度 / 2 灯效 / 3 速度 / 4 色相+饱和度` 语义、读取-回读-保存的事务顺序、灯带通道 0 用法 |
| [packOrTake 开源固件](https://gitee.com/packOrTake/weika-nut65-firmware) | 46 个灯效的编号与名称、CU/标准版差异 |

灯效名称与编号直接取自内置的 VIA v3 定义 `web/definitions/v3/875423002.json`，不靠猜。

## 为什么这么做

网页版难用的三个点，桌面版都绕开了：

| 网页版问题 | 桌面版做法 |
|---|---|
| 每次要开浏览器，还要点「Authorize Device +」并在弹窗里选设备 | Electron 里接管 WebHID，权限全放行，`getDevices()` 直接拿到键盘 |
| 断网/网站挂了就打不开 | 前端整包镜像到本地 `web/`，纯离线 |
| 不带 NUT65 定义，要自己拖 JSON | 定义已内置（VID 0x342D / PID 0xE51A 标准版，0xE545 CU 版也写进了放行规则） |
| 页面里一堆引流链接、备案号 | 预加载脚本自动隐藏 |
| 只能改键，改不了逐键颜色 | 自写灯效页，逐键 HSV + 灯带 |

## 目录

```
D:\NUT65-Driver\
├── src/main.js         主进程：本地静态服务 + HID 授权 + 菜单 + 设备看门狗
├── src/preload.js      页面精简 + 右下角「灯效」入口
├── web/                镜像下来的 VIA 前端（离线可用）
│   ├── lighting.html   自写灯效页（逐键上色）
│   └── definitions/    键盘定义：v3/875423002.json 就是 NUT65
├── tools/mirror.py     镜像脚本（Python）
├── tools/update-web.js 镜像脚本（Node，推荐）
├── start-dev.bat       源码模式启动
├── update-web.bat      同步上游界面
└── dist/               打包产物
```

## 用法

双击桌面快捷方式，或 `dist\NUT65-Driver-win32-x64\NUT65-Driver.exe`。
源码模式：双击 `start-dev.bat`，或 `npm install && npm start`。
重新打包：`npm run pack`（国内必须带 `ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/`）。

## 灯效页怎么玩

1. 点「连接键盘」——不需要选设备，会自动找到 0x342D。
2. 点「读取当前灯效」，看到固件现在的灯效/亮度/速度/色相饱和度。
3. 想逐键上色：先点「进入逐键模式（切到 45）」，再选画笔色相/饱和度，然后直接点键盘格子，点一下就写一次。
4. 玩完点「恢复常亮灯效」回到 1 号 Solid Color，别留在 45（Close All 就是全灭待机）。

## 更新界面

上游 `via.toqmk.com` 更新后，双击 `update-web.bat`（或 `npm run update:web:node`）同步，
会覆盖 `web/assets`；`lighting.html` 与 `definitions/` 不受影响。

## 调试开关

| 环境变量 | 作用 |
|---|---|
| `NUT65_SHOT=路径.png` | 启动后截图并退出，自检用 |
| `NUT65_SHOT_DELAY=毫秒` | 截图前等待时间，默认 6000 |
| `NUT65_PAGE=/lighting.html` | 启动时直接打开某个页面 |
| `NUT65_DEBUG=1` | 打印渲染进程 console，并跑一次 VIA 协议探测 |
| `NUT65_EVAL="js表达式"` | 在页面里执行任意 JS 并打日志 |
| `NUT65_REMOTE=1` | 改为直接加载线上网页版（对照排查用） |

Git Bash 里传 `NUT65_PAGE` 要加 `MSYS_NO_PATHCONV=1`，否则 `/lighting.html` 会被改写成 Windows 路径。

## 已知限制

- **一直显示「搜索设备…」**：程序自带看门狗会自动重载重试 8 次；仍不行就拔插一次 USB。
- **按键图上是空的、没有键位文字**：`web/index.html` 里被加了全局 `font-family` 覆盖就会这样——VIA 的键帽文字是画在 canvas 上的，字体样式被改掉字就画不出来。保持 index.html 原样（更新脚本已注意）。
- **VIA / 灯效页 / OpenRGB / SignalRGB 不能同时控制**：会抢同一个原始 HID 接口。
- **无线模式改不了**：蓝牙 / 2.4G 下没有原始 HID 通道，要插 USB 并 `Fn + T` 切有线。
- 灯效页只做「写参数 / 逐键 HSV」，不做动画上传、不刷固件、不擦 EEPROM。

## 第三方与许可

本项目以 **GPL-3.0** 发布（见 [LICENSE](LICENSE)）。

| 组件 | 来源 | 许可 |
|---|---|---|
| `web/assets/*`、`web/index.html` | [the-via/app](https://github.com/the-via/app) 的构建产物（即 `via.toqmk.com` 部署的那份） | GPL-3.0 |
| 灯效协议参考 | [bhctsntrk/nut65-signalrgb](https://github.com/bhctsntrk/nut65-signalrgb)、[Qenior/nut-studio](https://github.com/Qenior/nut-studio) | MIT |
| 键盘定义 `web/definitions/v3/875423002.json` | 上游 `via.toqmk.com` 提供的 NUT65 v3 定义 | 随 VIA 定义体系 |
| 固件资料 | [packOrTake/weika-nut65-firmware](https://gitee.com/packOrTake/weika-nut65-firmware) | 见原仓库 |

`web/` 是 GPL-3.0 程序的构建产物，本仓库同时提供外壳源码与镜像脚本（`tools/`），满足源码可得的要求。
如果你想自己从上游重新构建前端，用 `node tools/update-web.js` 同步即可。

本项目与 WEIKAV（维咖）、VIA、QMK 官方均无隶属关系，纯个人自用工具，刷机/改键风险自负。
