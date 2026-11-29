<p align="center">
  <img src="./package/assets/icon128.png" alt="KeyPiP" width="96" height="96">
</p>

<h1 align="center">KeyPiP</h1>

<p align="center">
  支持全局快捷键控制与列表连播的 Chrome 画中画（Picture-in-Picture）扩展程序（Manifest V3）
</p>

---

**KeyPiP** 可以将网页视频一键弹出为桌面悬浮小窗，让你在浏览其他页面或切换桌面窗口的同时继续观看，并通过快捷键随时控制播放进度、音量与播放状态。

## 核心功能

- **一键开启 / 退出画中画**：点击工具栏 `KeyPiP` 图标，自动选取当前页面主视频进入小窗模式；再次点击即可退出。
- **快捷键控制小窗**：无需切回原视频标签页，通过快捷键即可控制小窗视频的快进/快退、音量增减、播放/暂停、退出与重新打开。
- **播放列表连播不退出**：开启后，当同一标签页切换剧集或更新视频源时，自动保持画中画模式。
- **智能标签页管理**：在其他视频标签页点开新小窗时，自动释放并暂停上一个标签页的画中画视频；在无视频页面误点不会抢占当前控制目标。
- **Chrome Manifest V3**：采用 Service Worker 与 `chrome.scripting` 架构，支持 Chrome 95 及以上版本。

## 安装方法

1. 获取发布包 `package.zip`（或下载本仓库源码中的 `package/` 目录）。
2. 在 Chrome 地址栏打开 `chrome://extensions`，打开右上角**开发者模式**。
3. 将 `package.zip` 直接拖拽到扩展管理页面中完成安装（或解压后点击「加载已解压的扩展程序」并选择对应目录）。

## 使用与设置

### 1. 快捷键设置

在地址栏打开 `chrome://extensions/shortcuts`（也可在插件「选项」页点击「快捷键设置」按钮快速跳转）：

| 命令 | 说明 | 默认快捷键（Windows / Linux / ChromeOS） | 默认快捷键（macOS） |
| :--- | :--- | :--- | :--- |
| `backward` | 后退 | `Ctrl + Left` | `Command + Left` |
| `forward` | 前进 | `Ctrl + Right` | `Command + Right` |
| `play` | 播放 / 暂停 | `Ctrl + Space` | `Command + Space` |
| `volumeUp` | 音量增 | 未预设（可手动设置） | 未预设（可手动设置） |
| `volumeDown` | 音量减 | 未预设（可手动设置） | 未预设（可手动设置） |
| `exit` | 退出小窗口模式 | 未预设（可手动设置） | 未预设（可手动设置） |
| `reopen` | 重新打开小窗口模式 | 未预设（可手动设置） | 未预设（可手动设置） |

> **提示**：如果希望在切换到其他软件或窗口时依然能控制画中画小窗，请在快捷键设置页把对应命令右侧的作用范围切换为 **「全局」**。

### 2. 插件选项

右键点击工具栏中的 `KeyPiP` 图标，选择 **「选项」** 即可打开设置界面：

- **前进/后退间隔**：每次快进或快退的秒数，默认为 `5` 秒。
- **音量增减间隔**：每次调节音量的百分比，默认为 `5%`（范围 `1 ~ 100`）。
- **播放列表时不退出小窗口**：勾选后在连续播放或切集时自动重进画中画，默认开启。
- **快捷键设置**：快捷跳转到 `chrome://extensions/shortcuts`。
- **确定**：修改后点击「确定」保存生效。

## 技术与权限说明

- **运行环境**：基于 W3C [Picture-in-Picture](https://w3c.github.io/picture-in-picture/) API 与 Manifest V3，要求 Chrome `95` 及以上版本。
- **权限说明**：
  - `storage`：保存用户设置的步长、连播开关与当前控制的目标标签页信息。
  - `scripting` 与 `<all_urls>`：在用户点击图标或使用快捷键时向视频所在标签页（含内嵌 `iframe`）注入画中画控制逻辑。

## 开源协议与致谢

- 本项目基于 [c4rO-0/chromeExtPIP](https://github.com/c4rO-0/chromeExtPIP) 进行 Manifest V3 迁移与功能完善。
- 遵循 [Mozilla Public License 2.0 (MPL-2.0)](./LICENSE) 开源协议。
