# 可安装的独立网页版

这是一套可选的静态网站打包工具。它在通用 ZIP 上加入 Web App Manifest、桌面图标、安装入口与离线缓存，保留原包的游戏和触摸控制。生成的站点不加载 B 站 SDK，不连接云存档或排行榜。

## 构建

先按仓库说明准备有权使用的本地素材并构建通用版。需要 Python 3.10+、Node.js、`playwright-core` 和 Edge 或 Chromium。脚本在离线浏览器中把工程现有 `web/cap.svg` 内的 32 × 32 像素图标输出成启动图标，默认查找 Windows 版 Edge，其他环境可用 `K6_EDGE` 指定浏览器可执行文件。

| 输入 | 命令 | 输出 |
| --- | --- | --- |
| `release/6kinoko-web.zip` | `python platform/pwa/package.py web` | `release/6kinoko-pwa.zip` |
| `release/6kinoko-hq.zip` | `python platform/pwa/package.py hq` | `release/6kinoko-pwa-hq.zip` |

## 部署与安装

1. 解压到独立的 HTTPS 目录，保留所有文件名和相对路径。默认入口为 `index.html`，目录地址应带末尾斜杠。不要与其他游戏、通用版或 Toy 包共用目录。
2. 服务器应返回正确的 MIME 类型，包括 `.wasm` 的 `application/wasm`、`.js` 的 `text/javascript` 和 `.webmanifest` 的 `application/manifest+json`。部署后不要改写 HTML 或脚本内容。建议对带指纹的文件使用长期缓存，对 `index.html`、`sw.js`、图标和清单使用 `Cache-Control: no-cache`。
3. 联网打开网站，在「操作与设置」底部查看离线状态。出现「已可离线游玩」后，在支持的浏览器中按「安装游戏」或使用浏览器菜单。iOS 和 iPadOS 可用 Safari 的「分享 → 添加到主屏幕」。部分平台会将安装后的应用与浏览器隔离，首次从桌面启动时请联网，并重新确认离线状态。
4. 游戏进度仍需在香霖堂手动保存。切换入口前先「备份全部 JSON」，如新入口没有进度，再导入备份。清除网站数据可能同时移除离线缓存、本机存档、布局和时光机历史。

本机可在已解压的静态文件目录执行 `python -m http.server 8616 --bind 127.0.0.1`，在同一台电脑上访问 `http://localhost:8616/`。手机访问普通局域网 HTTP 地址无法使用 Service Worker。双击试玩请用单文件离线版。

## 更新与验证

首次安装逐项校验构建时记录的 SHA-256，缓存仅覆盖当前目录内列出的应用文件。安装中断可在设置里重试。后续更新在独立缓存中进行，若引擎和资源包的指纹没有变化，先校验并复用已缓存的副本。任一文件缺失或不匹配都会取消本次更新。新版本准备完毕后，等该应用的旧窗口全部关闭才接管，不会重载正在进行的游戏。不同目录的离线缓存互不清理，同一来源下的浏览器本地存档仍可能共享。

把待测 PWA 解压到 `runtime-builds/pwa-web/` 后，运行 `node platform/pwa/verify.cjs`。使用 `K6_BUILD` 可以指定其他运行子目录。测试在本机回环地址及临时浏览器中检查损坏首装与重试、图标、目录隔离、损坏更新、正常更新、复用未变资源、断网冷启动、十字键和许可页。手机桌面安装界面由系统和浏览器决定。
