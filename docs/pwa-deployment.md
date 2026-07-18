# PWA + Web Push 部署

## 1. 本地与 Vercel 环境变量

将 `.env.local` 中的以下变量同步到 Vercel Production：

- `NEXT_PUBLIC_SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY`
- `NEXT_PUBLIC_VAPID_PUBLIC_KEY`
- `VAPID_PRIVATE_KEY`
- `VAPID_SUBJECT`
- `CRON_SECRET`

修改 `NEXT_PUBLIC_*` 后必须重新部署前端。

## 2. 初始化 Supabase

在 Supabase SQL Editor 执行：

`supabase/migrations/202607130001_pwa_push.sql`

该 migration 会创建 `push_devices`、`remote_reminders` 和原子领取到期任务的 `claim_due_reminders` 函数。两张表均启用 RLS，浏览器不能直接访问。

## 3. 部署派发函数

安装并登录 Supabase CLI 后执行：

```powershell
npx supabase link --project-ref YOUR_PROJECT_REF
npx supabase secrets set VAPID_PUBLIC_KEY="..." VAPID_PRIVATE_KEY="..." VAPID_SUBJECT="mailto:..." CRON_SECRET="..."
npx supabase functions deploy dispatch-reminders --no-verify-jwt
```

`SUPABASE_URL` 和 `SUPABASE_SERVICE_ROLE_KEY` 由 Supabase Edge Functions 自动提供，不需要手动设置。

## 4. 创建每分钟任务

在 Supabase Vault 创建名为 `farm_cron_secret` 的 secret，值与 `.env.local` 的 `CRON_SECRET` 相同。然后把 `supabase/cron-setup.sql` 中的 `YOUR_PROJECT_REF` 替换为项目 ref，在 SQL Editor 执行一次。

可用下面的 SQL 查看任务：

```sql
select * from cron.job where jobname = 'dispatch-farm-reminders';
```

## 5. 验收

1. Android Chrome 安装 PWA 后启用后台提醒。
2. iPhone Safari 添加到主屏幕，从主屏幕启动后启用后台提醒。
3. 创建 1 分钟后的任务，关闭网页并锁屏。
4. 确认 0–60 秒调度误差内收到 Push。
5. 点击通知，确认页面聚焦对应时间轴。
6. 验证已处理、取消、稍后 1/3/5 分钟。

Push 会受网络、专注模式和系统通知设置影响，不能作为系统闹钟使用。
