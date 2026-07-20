This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.


## Desktop (Windows EXE)

Windows 主路线为 **Tauri 2** 桌面客户端（系统托盘 + 主进程提醒）。手机备用路线为 ICS 导出。

```bash
# 开发（自动启动 Next.js 并打开桌面窗口）
npm run dev:desktop

# 打包 Windows 安装包（NSIS / MSI）
npm run build:desktop
```

产物目录：`src-tauri/target/release/bundle/`  
详见 [docs/DESKTOP.md](docs/DESKTOP.md)。


## Desktop downloads on website

`ash
npm run release:desktop
`

This builds Tauri packages, copies them to public/downloads/, and writes SHA-256 + latest.json for the download section.

Then deploy the site (or commit/upload public/downloads).
