/**
 * Browser & iOS Home Screen Web Push helpers.
 */

export interface PushEnvironment {
  isIos: boolean;
  isStandalone: boolean;
  needsIosInstall: boolean;
  hasPushApi: boolean;
  permission: NotificationPermission | 'unsupported';
  deviceLabel: string;
  timezone: string;
}

export function detectPushEnvironment(): PushEnvironment {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return {
      isIos: false,
      isStandalone: false,
      needsIosInstall: false,
      hasPushApi: false,
      permission: 'unsupported',
      deviceLabel: 'Device',
      timezone: 'Europe/Madrid',
    };
  }

  const ua = navigator.userAgent || '';
  const isIos =
    /iPad|iPhone|iPod/.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isStandalone =
    window.matchMedia?.('(display-mode: standalone)').matches ||
    (navigator as unknown as { standalone?: boolean }).standalone === true;

  const hasPushApi =
    'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  const needsIosInstall = isIos && !isStandalone;
  const permission: NotificationPermission | 'unsupported' =
    'Notification' in window ? Notification.permission : 'unsupported';

  let deviceLabel = 'Web Browser';
  if (isIos) {
    deviceLabel = isStandalone ? 'iPhone Home Screen' : 'iPhone Safari';
  } else if (/Android/i.test(ua)) {
    deviceLabel = isStandalone ? 'Android App' : 'Android Browser';
  } else if (/Mac/i.test(ua)) {
    deviceLabel = /Safari/i.test(ua) && !/Chrome|Chromium/i.test(ua) ? 'Mac Safari' : 'Mac Browser';
  } else if (/Win/i.test(ua)) {
    deviceLabel = 'Windows Browser';
  } else if (/Linux/i.test(ua)) {
    deviceLabel = 'Linux Browser';
  }

  let timezone = 'Europe/Madrid';
  try {
    timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || timezone;
  } catch {
    // keep default
  }

  return {
    isIos,
    isStandalone,
    needsIosInstall,
    hasPushApi,
    permission,
    deviceLabel,
    timezone,
  };
}

export function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; i++) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export async function getActiveBrowserSubscription(): Promise<PushSubscription | null> {
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) return null;
  try {
    const reg = await navigator.serviceWorker.getRegistration('/sw.js');
    if (!reg) return null;
    return await reg.pushManager.getSubscription();
  } catch {
    return null;
  }
}

export async function registerAndSubscribePush(vapidPublicKey: string): Promise<{
  endpoint: string;
  keys: { p256dh: string; auth: string };
}> {
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
    throw new Error('Web Push is not supported in this browser.');
  }

  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    throw new Error(
      'Notification permission was not granted. Enable notifications for SPBarOffice in your device settings.',
    );
  }

  const reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
  await navigator.serviceWorker.ready;

  let subscription = await reg.pushManager.getSubscription();
  if (!subscription) {
    subscription = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(vapidPublicKey),
    });
  }

  const json = subscription.toJSON();
  if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) {
    throw new Error('Browser returned an incomplete push subscription.');
  }

  return {
    endpoint: json.endpoint,
    keys: { p256dh: json.keys.p256dh, auth: json.keys.auth },
  };
}

export async function unsubscribeBrowserPush(): Promise<string | null> {
  const sub = await getActiveBrowserSubscription();
  if (!sub) return null;
  const endpoint = sub.endpoint;
  await sub.unsubscribe().catch(() => {});
  return endpoint;
}
