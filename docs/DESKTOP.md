# Windows 桌面客户端（Tauri 主路线）

本项目 Windows 主路线使用 **Tauri 2**（轻量、系统 WebView2）。  
手机备用路线仍为网页 **ICS 导出**。Electron 代码保留在 `desktop/` 作为备选。

## 能力

- 系统托盘常驻：关闭窗口不退出
- 主进程调度提醒：不依赖浏览器标签页常开
- Windows 系统通知
- 开机自启（可选）
- 提醒 JSON 导入/导出（与网页互通）
- 单实例：再次启动会聚焦已有窗口

## 环境要求

1. Node.js + npm
2. Rust (`rustc` / `cargo`)
3. MSVC Build Tools（`link.exe`）
4. WebView2 Runtime（Win10/11 通常已有）

## 开发

```bash
npm install
npm run dev:desktop
```

`tauri dev` 会自动启动 `npm run dev` 并打开桌面窗口。

## 打包

```bash
npm run build:desktop
```

产物目录：`src-tauri/target/release/bundle/`

## 与网页关系

| 通道 | 场景 | 可靠性 |
|------|------|--------|
| Tauri Windows 客户端 | 桌面主路线 | 高 |
| ICS 导出 | 手机日历备用 | 中 |
| 浏览器通知 | 临时网页 | 低 |

提醒数据结构一致（`TimelineReminder`），JSON 可两端互导。


## 网页下载引导（用户向）

网站只展示下载按钮等用户文案，不要展示 npm 开发命令。

1. npm run build:desktop 产出安装包
2. 上传到 GitHub Releases / CDN
3. 配置 NEXT_PUBLIC_DESKTOP_SETUP_URL 等环境变量

未配置时按钮显示「即将上线」。下载为静态文件分发，默认不做登录验证；可选提供 SHA-256 与代码签名降低 SmartScreen 拦截。


## 一键发布到网页下载区

```bash
# 打包 Tauri 并复制到 public/downloads + 生成 SHA-256 / latest.json
npm run release:desktop
```

仅重新生成下载清单（已有 release 产物时）：

```bash
npm run prepare:downloads
```

产物：

- `public/downloads/FarmCalculator-*-setup.exe` 安装包
- `public/downloads/*.sha256` 校验文件
- `public/downloads/latest.json` 网页自动读取版本与哈希
- `public/downloads/site.env` 可复制到部署环境变量

网页组件 `DesktopDownload` 会优先读取 `/downloads/latest.json`，因此只要把 `public/downloads` 部署上线，下载按钮即可用，不必强制配置 env。

可选：把 `site.env` 内容写入 Vercel Environment Variables。

### 用户本地校验 SHA-256

```powershell
Get-FileHash .\FarmCalculator-0.1.0-x64-setup.exe -Algorithm SHA256
```

应与页面展示或 `*.sha256` 文件中的哈希一致。
