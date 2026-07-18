# 农场提醒系统 Roadmap

> 文档目的：为下一阶段的 PWA + Web Push 开发提供当前状态、决策边界与可执行路线。

## 1. 当前项目状态

### 技术栈

- Next.js 15 App Router + React 19 + TypeScript + Tailwind CSS 4。
- 单页计算器入口：`src/app/page.tsx`。
- 种植时间轴、提醒交互和现有浏览器通知集中在 `src/components/CropCalculator.tsx`。
- 当前没有后端、数据库、认证体系、Service Worker 或 Push 服务。

### 已完成的提醒能力

- 可对单个时间轴任务、本时间轴、全部时间轴创建提醒。
- 支持到点提醒及提前 1-10 分钟提醒。
- “立即执行”任务不可提醒；收获任务可提醒。
- 当前提醒仅保存到浏览器 `localStorage`，键名为 `farm-calculator-reminders`。
- 页面重新打开时：
  - 未到提醒时间的任务恢复。
  - 已错过提前提醒、但未到操作时间的任务改为到点提醒。
  - 已过操作时间的任务清理，并显示汇总提示。
- 页面打开时使用单个最近任务的 `setTimeout` 调度；授权后调用浏览器 `Notification API`，无权限时显示页面内提示并高亮时间轴。
- 时间轴提醒浮层、通知权限状态、首次打开状态闪烁、浮层定位和桌面排版已完成。

### 当前架构的硬限制

- `setTimeout` 和 `Notification API` 依赖页面/浏览器仍在运行。
- Windows 游戏模式、请勿打扰、全屏应用可能把 Chrome 通知收入通知中心而不显示横幅。
- 纯网页无法创建 Windows 置顶窗口，也无法可靠地在网页关闭后按时运行。
- 修改页面内“当前时间”输入只影响计算显示；提醒实际调度基于真实系统时间 `Date.now()`。

因此，现有网页提醒应视为辅助提醒，不能作为可靠的主提醒。

## 2. 下一阶段目标

将提醒升级为 **PWA + Web Push**：用户在手机上完成一次安装/授权后，提醒由服务器在指定时间发送，不再依赖网页保持打开。

### 范围

- 优先支持手机端：iOS Safari 主屏幕 Web App、Android Chrome PWA。
- 保留现有网页提醒作为页面打开时的辅助能力。
- 第一版不做账号、跨设备同步、原生 App、短信、微信小程序或 Windows 本地助手。
- Push 不是系统闹钟：仍受手机网络、通知权限、专注模式和系统设置影响；但可靠性显著高于页面定时器。

### 用户首次操作

#### iPhone

1. 用 Safari 打开站点。
2. 通过分享菜单“添加到主屏幕”。
3. 从主屏幕图标启动 Web App。
4. 点击“启用手机后台提醒”，允许通知。

#### Android

1. 用 Chrome 打开站点。
2. 点击“安装应用”或“添加到主屏幕”。
3. 点击“启用手机后台提醒”，允许通知。

首次授权后，用户只需要像当前一样在时间轴创建提醒。

## 3. 目标架构

```text
Next.js 前端 / PWA
  ├─ 计算日程、创建/取消/稍后提醒
  ├─ manifest + Service Worker
  ├─ 请求通知权限并创建 Push Subscription
  └─ 调用后端提醒 API

后端 API + 数据库
  ├─ 保存匿名设备订阅和提醒任务
  ├─ 定时扫描/任务队列调度到点任务
  ├─ 使用 VAPID 发送 Web Push
  └─ 记录发送、确认、稍后提醒状态

手机 Service Worker
  ├─ 接收 Push
  ├─ 显示系统通知
  └─ 点击通知打开站点并定位对应时间轴
```

### 推荐部署边界

- 前端和 API 使用同一 HTTPS 域名，避免跨域与订阅归属复杂度。
- PWA/Web Push 技术上只要求 HTTPS；ICP 备案不是浏览器 Push 的技术前提。
- 后端必须是持续可用的运行环境，不能使用仅在请求时短暂运行、且无可靠定时任务保障的纯静态部署。
- 第一版可用 PostgreSQL + 独立 Worker/定时任务；任务量很小时也可先用单一服务进程加数据库轮询。

## 4. 数据与接口设计

### 设备订阅

第一版使用匿名安装 ID，不要求登录账号。

```ts
type PushDevice = {
  id: string
  installationId: string
  endpoint: string
  p256dh: string
  auth: string
  platform?: 'ios' | 'android' | 'desktop'
  createdAt: string
  updatedAt: string
}
```

### 服务端提醒任务

不要直接复用当前仅适用于浏览器的 `TimelineReminder`。服务端任务需有稳定 ID、状态和设备归属。

```ts
type RemoteReminder = {
  id: string
  deviceId: string
  timelineId: 'real' | 'plant'
  eventId: string
  cropName: string
  action: string
  targetTime: string
  leadMinutes: number
  notifyAt: string
  status: 'scheduled' | 'sent' | 'acknowledged' | 'cancelled' | 'expired'
  createdAt: string
  updatedAt: string
}
```

### 最小 API

- `POST /api/push/subscriptions`：注册或更新当前设备的 Push Subscription。
- `DELETE /api/push/subscriptions/:id`：移除失效设备订阅。
- `POST /api/reminders`：创建服务端提醒。
- `PATCH /api/reminders/:id`：取消、确认处理或稍后提醒。
- `GET /api/reminders?installationId=...`：恢复当前设备待处理提醒。

提醒创建成功后，前端把远端 `id` 与当前时间轴 `eventId` 关联；取消、全选、修改提前时间必须同步更新远端任务。

## 5. 分阶段实施

### Phase 0：先确认基础设施

- 确认生产域名支持 HTTPS。
- 选择后端与数据库部署位置。
- 生成并安全保存 VAPID 公私钥，私钥只存在服务端环境变量。
- 明确服务端定时任务的运行方式与失败重试策略。

验收：生产环境可以访问 HTTPS API，数据库可读写，Worker 可持续运行。

### Phase 1：PWA 安装与订阅

- 添加 Web App Manifest、192/512 图标、应用名称和主题色。
- 添加 Service Worker；先只负责安装、激活和 Push 事件。
- 手机端增加“启用手机后台提醒”入口与安装状态提示。
- 仅在用户明确点击后请求通知权限；拒绝后提供说明，不反复弹权限请求。
- 将 Push Subscription 上传到 API。

验收：Android Chrome 和 iPhone 主屏幕 Web App 都能完成订阅；刷新页面后能识别当前设备已订阅。

### Phase 2：服务端一次性 Push

- 实现设备订阅和提醒任务的数据库表、API、任务调度。
- 时间轴创建提醒时，同时创建远端任务；服务端 `notifyAt` 使用真实 UTC 时间。
- 到点发送 Push，Push payload 必须包含提醒 ID、作物、操作、事件 ID 和跳转 URL。
- Service Worker 用 `showNotification` 展示通知；点击通知后聚焦/打开站点，并携带提醒 ID。

验收：关闭网页后，手机仍可收到单次通知；点击通知回到项目并定位相关时间轴。

### Phase 3：提醒闭环

- 网站打开后拉取该设备待处理任务。
- 用户可标记“已处理”、取消或“稍后 1/3/5 分钟”。
- 后端同步更新提醒状态；确认后不再发送。
- 订阅失效（Push 返回 404/410）时自动删除订阅并在前端提示重新授权。

验收：确认、取消、稍后提醒均不会留下幽灵任务；订阅失效不会反复发送失败请求。

### Phase 4：可选增强

- 未确认时重复提醒，默认每 3 分钟一次，最多 3 次；必须给用户开关，避免骚扰。
- 多设备/账号体系。
- 提醒历史和发送失败状态。
- 桌面 PWA 支持。

## 6. 现有网页提醒的迁移策略

- 保留当前 `localStorage` + 页面定时器，作为未启用 Push 时的兼容路径。
- 用户启用远端 Push 后，远端提醒成为主任务源；网页内提醒只做即时 UI 高亮和页面打开时补充。
- 避免同一任务在本地和远端各发一次：需要按“是否已启用远端 Push”确定唯一主调度源。
- 在界面中明确区分：
  - `仅网页提醒`：关闭页面后不保证。
  - `手机后台提醒已启用`：由服务器按时推送。

## 7. 测试与验收

### 功能测试

- 创建单条、当前时间轴全选、全部时间轴提醒均会创建正确的远端任务。
- 到点和提前 1-10 分钟的 `notifyAt` 正确。
- 关闭网页后仍能收到手机 Push。
- 点击通知能打开/聚焦应用并定位任务。
- 确认、取消、稍后提醒同步更新服务端和前端。
- 订阅拒绝、过期、网络失败有清晰提示。

### 设备测试

- Android Chrome：未安装、安装后、锁屏、浏览器关闭。
- iOS Safari：未添加主屏幕、添加后、从主屏幕启动、锁屏。
- 手机开启专注模式/关闭通知时，界面应说明系统设置会影响到达。

### 回归测试

- `npm run lint`。
- 现有种植计算、收益计算、时间轴布局不回归。
- 桌面提醒浮层无文字挤压、无按钮溢出、无异常换行。

## 8. 新执行线程的建议顺序

1. 先选择并初始化后端/数据库部署，不要先只写前端按钮。
2. 完成 PWA Manifest + Service Worker + 订阅注册。
3. 用一个固定测试 Push 验证手机端订阅链路。
4. 再实现提醒任务表、调度和创建 API。
5. 最后把当前时间轴提醒 UI 接到远端任务。

## 9. 明确不做的事项

- 不尝试用普通网页通知覆盖全屏游戏。
- 不把修改计算器中的“当前时间”输入视为改变真实提醒时间。
- 不依赖手机日历导入、语音助手、短信或微信小程序作为第一版主路径。
- 不在第一版引入账号、跨设备同步或原生移动 App。
