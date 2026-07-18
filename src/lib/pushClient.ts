export const INSTALLATION_ID_KEY = 'farm-calculator-installation-id'
export const PUSH_DEVICE_KEY = 'farm-calculator-push-device'
export const PUSH_STATUS_EVENT = 'farm-calculator-push-status'

export function getInstallationId() {
  const current = window.localStorage.getItem(INSTALLATION_ID_KEY)
  if (current) return current
  const created = crypto.randomUUID()
  window.localStorage.setItem(INSTALLATION_ID_KEY, created)
  return created
}

export function isRemotePushEnabled() {
  return Boolean(window.localStorage.getItem(PUSH_DEVICE_KEY))
}

export function urlBase64ToUint8Array(value: string) {
  const padding = '='.repeat((4 - value.length % 4) % 4)
  const base64 = (value + padding).replace(/-/g, '+').replace(/_/g, '/')
  return Uint8Array.from(window.atob(base64), character => character.charCodeAt(0))
}
