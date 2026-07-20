export {}

declare global {
  interface Window {
    farmDesktop?: import('@/lib/reminders/desktop').FarmDesktopApi
  }
}
