# 6kinoko-bilitoy

《魔理沙と６つのキノコ》（New Super Marisa Land）的非官方网页移植。用 Emscripten 将 [6kinoko-modern](https://github.com/Poker-sang/6kinoko-modern) 的 C++ 引擎和 Squirrel 2.2.2 编译为 WebAssembly，配合 WebGL 2 和 Web Audio 运行。手机、平板和电脑共用一套引擎，画面保持原作的 640 × 480。

**此仓库公开源代码，不提供游戏资源、存档或可玩包。** 首次公开时从源码快照建立独立历史。原版资料见黄昏边境的[作品页](https://tasofro.net/6kinoko/index.html)。

## 网页版

- 触屏默认使用八向摇杆和自动奔跑。按黄色键攻击或搬运，按住滑到跳跃可带着物品起跳。方向控制也可以切换为[十字键](docs/十字键.md)。支持键盘和标准手柄，详见[帧率、输入和振动](docs/帧率与输入.md)。横竖屏切换不会扩大关卡视野。
- [菜单和帮助](docs/汉化说明.md)支持简体中文、繁體中文和原版日文。标题、关卡、演出和原版片尾保持原文。
- 首次打开会提示手动存档和版权信息。确认后同一浏览器会记住选择。设置中的「制作与致谢」可查看项目链接、MIT 许可和第三方声明。
- [切到后台](docs/后台恢复.md)会暂停运行并释放可重建缓存。原生存档仍由游戏决定写入时机。网页将各槽位的 DAT 字节和按键配置用 Base64 封装到一份 JSON 备份中，可从设置导入和导出。
- 部署包是静态网站，可以挂在子目录。无需后端服务、跨源隔离或 SharedArrayBuffer。请使用支持 WebAssembly 异常处理和 WebGL 2 的浏览器。

## 原版存档互通

在「设置 → 导入存档」选择原版 `marisaA.dat`、`marisaB.dat` 或 `marisaC.dat`。网页会根据文件内容选中原槽位，也可以改选 A、B、C。已有存档时先对照两份进度，点击「确认覆盖」才会替换。取消会保留原存档。导入会重载页面，请先保存当前游戏。

在「导出原版 DAT」点槽位字母即可单独下载。同槽导入保留原始字节。换槽只改存档内的文件名并重新压缩。完整备份仍用「备份全部 JSON」，包含已有槽位和按键配置。原版资源包、`index.dat`、按键配置不能作为单槽进度导入。

BiliToy 自动同步开启时，导入 DAT 后会尝试同步这个槽位。云端为空或与刚确认替换的原档一致时可直接上传。若云端另有进度，先选择要保留的版本。导入 JSON 仍按备份恢复处理，不会主动排队上传。

## 构建准备

请在本地准备有权使用的资源，不要将下列文件提交到 Git。本项目引用的资源布局与原版 Windows 的 DAT 不同，不能通过改扩展名来转换。

| 本地输入 | 说明 |
| --- | --- |
| `assets/6kinoko.bin` | K6PACK04 格式的 A、B、C 合并资源包，可用 `-Bundle` 另行指定。仓库没有原始 DAT、合并包或其下载地址 |
| `assets/menus-zh.bin`、`assets/help-zh.bin` | 需要与 `src/web/*_layout.inc` 匹配。可按[汉化说明](docs/汉化说明.md)用自己的字体与图像重新制作，同时更新对应索引 |
| `assets/fonts/NotoSansCJKjp-Regular.otf` | 动态文字使用的字体，参见 [OFL 与字体说明](assets/fonts/NOTICE.txt) |
| `web/cap.svg`、`web/title.png` | 32 × 32 图标和 640 × 224 标题图，可自行制作替代图 |
| `web/mushrooms.png` | 致谢页横幅中的六色蘑菇。可用 `python tools/banner.py` 和六张自己的 32 × 32 透明 PNG 生成，需安装 Pillow |
| `web/dpad.webp` | 按[十字键说明](docs/十字键.md)用项目提供的 C++ 渲染器生成 |

运行环境为 Emscripten 7.0.5、CMake 3.24+、Ninja、Python 3.10+。准备好本地资源后，在已激活 Emscripten 的 PowerShell 中执行以下命令。

```powershell
./tools/build.ps1 -Offline
python tools/serve.py --open
```

`release/6kinoko-web.zip` 可解压后部署到静态主机，请保留完整目录和指纹文件名，并为 `.wasm` 配置 `application/wasm`。单文件 `release/6kinoko-offline.html` 供本地使用。开发构建使用 `./tools/build.ps1 -Channel dev`。浏览器检查脚本位于 `tools/`，需自行安装 `playwright-core`，默认通过 Edge 在本机回环地址运行。

## 可选的 BiliToy 服务

普通网站直接使用通用 ZIP。所有 B 站适配代码都在 [platform/bilitoy](platform/bilitoy/README.md) 中。构建通用包后，可运行 `python platform/bilitoy/package.py web` 另生成 `release/6kinoko-toy.zip`。高音质构建使用参数 `hq`。平台包只在入口添加单独的 JS 和 CSS，游戏和本地存档格式保持不变。

BiliToy 包默认开启云存档。顶 SAVE 方块并成功保存到本机后，会自动上传该槽位。启动时会从云端恢复本机空槽。每个槽位独立记录 DAT 的 SHA-256 和保存时间。能确认一份存档由另一份继续游玩而来时，自动保留后续进度。两端分别玩出了不同的进度，或旧档缺少可核对的记录时，由玩家逐槽选择。日期和分数只供参考。断网时保留本机存档，重新联网或下次启动时尝试补传。可在「设置 → B 站服务 → 云存档」关闭自动同步，手动备份和恢复仍可用。排行榜只在手动确认后提交，含导入进度，仅供娱乐。现有自动化验证使用本地模拟接口，尚未在 B 站线上联调。

## 相关项目与署名

| 项目 | 说明 |
| --- | --- |
| [6kinoko-rebuild](https://github.com/Poker-sang/6kinoko-rebuild) | 原生引擎重建 |
| [6kinoko-modern](https://github.com/Poker-sang/6kinoko-modern) | 跨平台引擎，本移植基于 `ebc979db` |
| [6kinoko-tas](https://github.com/Poker-sang/6kinoko-tas) | TAS 编辑器 |

原作游戏 © 2010 [黄昏フロンティア（黄昏边境）](https://tasofro.net/6kinoko/index.html)。插画由モタ绘制，音乐作者为うに和 ziki_7。东方 Project 原作为上海アリス幻樂団（ZUN）。

网页移植与维护由 [Poker-sang](https://github.com/Poker-sang) 主导。GPT 6.3 Astra 协助移植、中文排版和验证。本项目与原作社团无隶属关系。

本项目的自有代码采用 [MIT 许可](LICENSE)。第三方代码保留各自许可证，另见 [第三方说明](pack/THIRD_PARTY.txt)。游戏程序素材、图像、角色、音乐和字体等权利归各自权利人所有，代码许可不授予相应素材的再分发权。
