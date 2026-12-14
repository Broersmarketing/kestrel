/**
 * Desktop notifications for fired alerts, through the browser's Notification API. Everything here
 * is a no-op where the API is missing or permission was refused; the in-app toast always shows.
 */

function api(): typeof Notification | null {
  return typeof window !== 'undefined' && 'Notification' in window ? window.Notification : null;
}

/** True when desktop notifications may be shown now. */
export function canNotify(): boolean {
  return api()?.permission === 'granted';
}

/** Asks for permission (the browser shows its own prompt once). Resolves true when granted. */
export async function requestNotifyPermission(): Promise<boolean> {
  const notification = api();
  if (!notification) return false;
  if (notification.permission !== 'default') return notification.permission === 'granted';
  try {
    return (await notification.requestPermission()) === 'granted';
  } catch {
    return false;
  }
}

/** Shows a desktop notification when allowed. */
export function showDesktopNotification(title: string, body: string, tag: string): void {
  const notification = api();
  if (!notification || notification.permission !== 'granted') return;
  try {
    new notification(title, { body, tag });
  } catch {
    // Some browsers only allow notifications from a service worker; the toast is enough there.
  }
}
