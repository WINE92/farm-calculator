# 王者荣耀世界 · 农场计算器（Farm Calculator）

> [!NOTE]
> **项目状态：已暂停维护**  
> 本仓库为早期个人练手与为群友提供的自用工具，随着公测几轮版本推迟游戏也不更新已耗尽耐心游戏已弃。  
> 目前项目已停更，内置作物价格与玩法数值可能已随游戏更新失效，仅保留代码作为归档记录。

一个基于 **Next.js** 与 **Tauri 2** 构建的农场种菜收益计算与浇水提醒小工具。

## [项目线上站点](https://farm.wine92.cn/)

## 主要功能

- **作物收益计算**：结合熟练度等级与基础售价，快速对比不同作物的实时收益。
- **浇水计划与时间轴**：规划浇水节点（含“只浇两次”等策略），本地缓存状态并处理错过提醒。
- **多端提醒方式**：支持网页端悬浮通知与 Windows 桌面客户端（Tauri 2 系统托盘 + 桌面通知），另提供 ICS 日历导出作为移动端备用方案。

## 本地运行

```bash
# 安装依赖
npm install

# 启动网页开发服务 (http://localhost:3000)
npm run dev

# 启动 Windows 桌面端开发模式 (Tauri 2)
npm run dev:desktop

# 构建 Windows 安装包 (NSIS / MSI)
npm run build:desktop
```

桌面端当前为实验性功能，处于测试阶段，可能存在未知问题。  
Desktop 打包与发布细节见 [docs/DESKTOP.md](docs/DESKTOP.md)。
