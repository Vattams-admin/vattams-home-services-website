import { SUPABASE_URL, SUPABASE_ANON_KEY } from '@/lib/supabase';
import { getMessagingInstance, firebaseVapidKey, firebasePushConfigured } from './firebase-config';
import { getToken, onMessage, deleteToken, Messaging } from 'firebase/messaging';

export interface FCMToken {
  id: string;
  user_type: 'customer' | 'technician' | 'admin';
  user_id: string;
  token: string;
  device_info: string | null;
  is_active: boolean;
}

type UserType = 'customer' | 'technician' | 'admin';

// Narrow, non-navigable scope for the Firebase Cloud Messaging service worker.
// Keeping it off the root scope prevents it from competing with the main
// caching service worker (/sw.js) for control of page fetches, while it can
// still receive push events regardless of scope.
const FCM_SW_SCOPE = '/firebase-cloud-messaging-push-scope';

let foregroundCallback: ((payload: { notification?: { title?: string; body?: string }; data?: Record<string, unknown> }) => void) | null = null;
let foregroundListenerRegistered = false;

export async function requestNotificationPermission(): Promise<NotificationPermission> {
  if (typeof window === 'undefined' || !('Notification' in window)) return 'denied';
  if (Notification.permission === 'granted') return 'granted';
  return await Notification.requestPermission();
}

function sessionFor(userType: UserType): { token: string; id: string } | null {
  if (typeof window === 'undefined') return null;
  try {
    if (userType === 'admin') return {
      token: window.sessionStorage.getItem('vattams_admin') || '',
      id: window.sessionStorage.getItem('vattams_admin_id') || '',
    };
    if (userType === 'technician') return {
      token: window.sessionStorage.getItem('vattams_technician_session') || '',
      id: window.sessionStorage.getItem('vattams_technician_id') || '',
    };
    let id = '';
    try {
      const customer = window.sessionStorage.getItem('vattams_customer');
      id = customer ? String(JSON.parse(customer).id || '') : '';
    } catch {
      // The customer session token is still checked below; malformed profile cache is ignored.
    }
    return {
      token: window.sessionStorage.getItem('vattams_customer_session') || '',
      id,
    };
  } catch {
    // Do not attempt push registration without readable session credentials.
    return null;
  }
}

async function fcmData(body: Record<string, unknown>): Promise<Record<string, unknown>> {
  const response = await fetch(`${SUPABASE_URL}/functions/v1/fcm-data`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
    },
    body: JSON.stringify(body),
  });
  const parsed: unknown = await response.json().catch(() => null);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error(`FCM service returned an invalid response (HTTP ${response.status}).`);
  }
  const data = parsed as Record<string, unknown>;
  if (!response.ok || typeof data.error === 'string') {
    throw new Error(typeof data.error === 'string' && data.error.trim()
      ? data.error
      : 'FCM request failed');
  }
  return data;
}

export async function registerFCMToken(
  userType: UserType,
  userId: string,
  token: string,
  deviceInfo?: string,
): Promise<boolean> {
  if (!firebasePushConfigured || !['customer', 'technician', 'admin'].includes(userType)
    || typeof userId !== 'string' || !userId.trim() || userId.length > 200
    || typeof token !== 'string' || !token.trim() || token.length > 4096
    || (deviceInfo !== undefined && (typeof deviceInfo !== 'string' || deviceInfo.length > 200))) {
    return false;
  }
  try {
    const session = sessionFor(userType);
    if (!session?.token) return false;
    // When the cached signed-in identity is available, never register a device
    // token against a different account ID supplied by the caller.
    if (session.id && session.id !== userId) {
      console.warn('[fcm] rejected token registration for a mismatched account identity');
      return false;
    }
    await fcmData({
      action: 'register', user_type: userType, user_id: userId, token,
      device_info: deviceInfo ?? null, session_token: session.token,
      admin_id: userType === 'admin' ? session.id : undefined,
    });
    return true;
  } catch (error) {
    console.error('[fcm] register token error:', error);
    return false;
  }
}

export async function unregisterFCMToken(token: string): Promise<boolean> {
  if (typeof token !== 'string' || !token.trim() || token.length > 4096) return false;
  for (const userType of ['customer', 'technician', 'admin'] as UserType[]) {
    const session = sessionFor(userType);
    if (!session?.token) continue;
    try {
      await fcmData({
        action: 'unregister', user_type: userType, token,
        session_token: session.token,
        admin_id: userType === 'admin' ? session.id : undefined,
      });
      return true;
    } catch {
      // Best-effort unregister: stale tokens are ignored by the notification gateway.
    }
  }
  return false;
}

export async function getTokensForUser(
  userType: UserType,
  userId: string,
): Promise<string[]> {
  if (!['customer', 'technician', 'admin'].includes(userType)
    || typeof userId !== 'string' || !userId.trim() || userId.length > 200) {
    return [];
  }
  try {
    const session = sessionFor(userType);
    if (!session?.token) return [];
    const data = await fcmData({
      action: 'list', user_type: userType, user_id: userId,
      session_token: session.token,
      admin_id: userType === 'admin' ? session.id : undefined,
    });
    if (!Array.isArray(data.tokens)) return [];
    // Treat gateway data as untrusted: return only bounded, non-empty token strings
    // and remove duplicates before callers use the device-token list.
    const tokens = data.tokens
      .filter((row): row is { token: string } =>
        Boolean(row && typeof row === 'object'
          && typeof (row as { token?: unknown }).token === 'string'
          && (row as { token: string }).token.trim().length > 0
          && (row as { token: string }).token.length <= 4096))
      .map((row) => row.token);
    return [...new Set(tokens)];
  } catch {
    return [];
  }
}

function getDeviceInfo(): string {
  const ua = navigator.userAgent;
  const platform = navigator.platform;
  return `${platform} | ${ua}`.slice(0, 200);
}

async function waitForServiceWorkerActivation(
  registration: ServiceWorkerRegistration,
): Promise<ServiceWorkerRegistration> {
  if (registration.active?.state === 'activated') return registration;

  const worker = registration.installing ?? registration.waiting ?? registration.active;
  if (!worker) throw new Error('FCM service worker has no active lifecycle worker');

  if ((worker.state as string) !== 'activated') {
    await new Promise<void>((resolve, reject) => {
      const onStateChange = () => {
        if ((worker.state as ServiceWorkerState) === 'activated') {
          worker.removeEventListener('statechange', onStateChange);
          resolve();
        } else if (worker.state === 'redundant') {
          worker.removeEventListener('statechange', onStateChange);
          reject(new Error('FCM service worker installation failed'));
        }
      };
      worker.addEventListener('statechange', onStateChange);
      onStateChange();
    });
  }

  if (!registration.active || (registration.active.state as string) !== 'activated') {
    throw new Error('FCM service worker did not become active');
  }
  return registration;
}

export async function initFCM(
  userType: UserType,
  userId: string,
): Promise<string | null> {
  if (!['customer', 'technician', 'admin'].includes(userType)
    || typeof userId !== 'string' || !userId.trim() || userId.length > 200) {
    return null;
  }
  try {
    // Request permission before the first asynchronous wait. This allows the
    // dashboard's explicit Enable Notifications click to satisfy browsers'
    // user-gesture requirement for displaying the permission prompt.
    const permission = await requestNotificationPermission();
    if (permission !== 'granted') return null;

    const messaging = await getMessagingInstance();
    if (!messaging) return null;

    const vapidKey = firebaseVapidKey;
    if (!vapidKey) {
      console.error('[fcm] VAPID key not configured');
      return null;
    }

    if (!('serviceWorker' in navigator)) return null;

    // Do not fall back to navigator.serviceWorker.ready: that resolves to the
    // app's root PWA worker, which is not the dedicated FCM worker.
    await registerServiceWorker();
    const registration = await navigator.serviceWorker.getRegistration(
      new URL(`${FCM_SW_SCOPE}/`, window.location.origin).href,
    );
    if (!registration) {
      console.error('[fcm] dedicated messaging service worker registration is missing');
      return null;
    }
    const fcmRegistration = await waitForServiceWorkerActivation(registration);

    const token = await getToken(messaging, {
      vapidKey,
      serviceWorkerRegistration: fcmRegistration,
    });

    if (!token) return null;

    const registered = await registerFCMToken(userType, userId, token, getDeviceInfo());
    if (!registered) {
      console.error('[fcm] token was generated but could not be registered with the backend');
      return null;
    }

    // Avoid stacking duplicate foreground handlers after repeated logins.
    if (!foregroundListenerRegistered) {
      onMessage(messaging, (payload) => {
        if (foregroundCallback) {
          foregroundCallback(payload);
        } else {
          const { title, body } = payload.notification ?? {};
          if (title && Notification.permission === 'granted') {
            new Notification(title, {
              body: body ?? '',
              icon: '/logo.svg',
              badge: '/favicon.svg',
            });
          }
        }
      });
      foregroundListenerRegistered = true;
    }

    return token;
  } catch (err) {
    console.error('[fcm] init error:', err);
    return null;
  }
}

export function onForegroundMessage(
  callback: (payload: { notification?: { title?: string; body?: string }; data?: Record<string, unknown> }) => void,
): void {
  if (typeof callback !== 'function') {
    foregroundCallback = null;
    return;
  }
  foregroundCallback = callback;
}

export async function unregisterUserFCM(userType: UserType, userId: string): Promise<void> {
  if (!['customer', 'technician', 'admin'].includes(userType)
    || typeof userId !== 'string' || !userId.trim() || userId.length > 200) {
    return;
  }
  try {
    const messaging = await getMessagingInstance();
    if (messaging) await deleteToken(messaging);
  } catch {
    // Firebase token cleanup is best-effort; revoke the server session below.
  }
  const session = sessionFor(userType);
  if (!session?.token) return;
  try {
    await fcmData({
      action: 'unregister_user', user_type: userType, user_id: userId,
      session_token: session.token,
      admin_id: userType === 'admin' ? session.id : undefined,
    });
  } catch (error) {
    console.error('[fcm] unregister user error:', error);
  }
}

export async function sendPushNotification(
  _userType: UserType,
  _userId: string,
  _title: string,
  _body: string,
  _data?: Record<string, string>,
): Promise<boolean> {
  void _userType;
  void _userId;
  void _title;
  void _body;
  void _data;
  console.warn('[fcm] direct client push dispatch is disabled; use notification-ops');
  return false;
}

export async function registerServiceWorker(): Promise<void> {
  if (!('serviceWorker' in navigator)) return;

  // Main service worker: handles offline caching and PWA installability
  // for the whole app at the root scope.
  try {
    await navigator.serviceWorker.register('/sw.js', { scope: '/' });
  } catch (err) {
    console.error('[sw] registration failed:', err);
  }

  if (!firebasePushConfigured) return;

  // Firebase Cloud Messaging service worker: registered at a dedicated
  // narrow scope so it never takes control of page fetches away from
  // /sw.js. It still receives push notifications regardless of scope.
  try {
    await navigator.serviceWorker.register('/firebase-messaging-sw.js', {
      scope: FCM_SW_SCOPE,
    });
  } catch (err) {
    console.error('[fcm] SW registration failed:', err);
  }
}

// Keep this module's service-worker registration behavior explicit for CI/runtime audits.
export type { Messaging };