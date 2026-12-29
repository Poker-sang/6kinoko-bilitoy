# 可选的 BiliToy 服务

这个目录将 B 站云存档和总分榜接到网页的「操作与设置」中。引擎、原作脚本和本地存档格式都保持不变。通用网页和离线版无需这个目录，删除它也能正常构建。

## 选择发布包

先按[工程说明](../../README.md)构建通用版。其他网站直接解压 `release/6kinoko-web.zip` 或 `release/6kinoko-hq.zip`，这两个包里没有 B 站 SDK。只有准备在 BiliToy 上启用服务时，才需要执行对应的打包命令。

| 已构建的文件 | 在工程根目录执行 | 生成的文件 |
| --- | --- | --- |
| `6kinoko-web.zip` | `python platform/bilitoy/package.py web` | `release/6kinoko-toy.zip` |
| `6kinoko-hq.zip` | `python platform/bilitoy/package.py hq` | `release/6kinoko-toy-hq.zip` |

脚本读取通用 ZIP，在根入口中引用带内容指纹的 JS 和 CSS，并逐个核对其余文件的内容。无需重新编译 WebAssembly。部署到 BiliToy 前请核实作品权限、榜单配置和[官方 SDK 文档](https://www.bilibili.com/toy/publish/sdk)。

## 玩家可以控制哪些数据

仅在 HTTPS 的 `bilibili.com`、`bilibilitoy.com` 及其子域名下，设置页才会显示「B 站服务」。展开面板与读取本地分数都无需联网。玩家主动使用在线功能时，页面才会尝试使用 `window.toy` 或加载[官方 SDK](https://s1.hdslb.com/bfs/seed/toy/app/sdk/toy-sdk.js)。不自动同步，不在后台轮询。未登录、权限不足或接口不可用时仍可游玩和使用本地备份。

- **本地存档**仍需在游戏里顶 SAVE 方块。设置中的 JSON 备份用 Base64 保存各槽位的原始 DAT 字节和已有按键配置，不包含平台账号、游玩须知标记或触控偏好。
- **上传备份**先读取当前账号的云备份，显示涉及的槽位和覆盖提示，确认后才整份替换。备份相同则跳过。短时间内重复查看会复用本次面板中最近 10 秒的结果。
- **从云端恢复**先检查分块、大小、SHA-256 和存档结构。确认后覆盖同名文件，保留备份里没有的本地槽位，再重新加载网页。未保存的游戏进度会丢失。更换设备前建议另存一份 JSON。
- **总分榜**从有效存档中读取已保存的最高总分，包括导入存档。确认后仅向 `submitScore` 传入榜单编号 1 和分数。查看总榜前十与个人排名需分别点按。榜单只供娱乐，客户端存档不能证明成绩真实。

## 接口和限制

- `saves.js` 只读解析游戏的压缩表，依据 `src/squirrel/table_serialization.cpp` 和 Squirrel 2.2.2 的类型标记读取文件名、`status.score` 和 `result.savecount`。需要浏览器支持 `DecompressionStream`，云备份还需 Web Crypto。
- 云存档按 1,024 字节分块。本模块把 JSON 正文限制在 48 KiB，最多 48 个分块与一个索引，用 `getCloudStorage` 和 `setCloudStorage` 分别批量读写。超出限制可使用通用 JSON 导出。摘要用于检测传输损坏。
- `panel.js` 处理交互和 SDK 调用。榜单使用 `board: 1`，查询周期为 `all`。页面不重复提交已知的同分或更低成绩。遇到 307044 限流会延迟下一次请求，等待超时后请先查看实际状态再重试。

## 本地验证

安装 `playwright-core`，准备 Edge 或用 `K6_EDGE` 指定 Chromium。以下示例在工程根目录的 PowerShell 里运行。高音质版可改用 `6kinoko-toy-hq.zip` 和另一个空目录。

```powershell
python -m zipfile -e release/6kinoko-toy.zip runtime-builds/toy
$env:K6_BUILD = 'toy'
$env:K6_TEST = 'toy-services'
node platform/bilitoy/verify.cjs
Remove-Item Env:K6_BUILD, Env:K6_TEST
```

脚本使用隔离的浏览器、合成存档和内存中的模拟接口。页面请求全部由本机拦截，不操作真实账号。覆盖普通站点隐藏、按需加载、取消与确认、分块恢复、损坏拒绝、排名、限流和 SDK 加载失败。真实平台域名、登录授权、云端持久化及榜单规则仍需在 B 站环境验证。
