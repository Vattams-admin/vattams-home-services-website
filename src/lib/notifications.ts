import { SUPABASE_URL, SUPABASE_ANON_KEY } from '@/lib/supabase';
import { adminData } from '@/lib/adminData';

export type NotificationRecipientType = 'customer' | 'technician' | 'admin';
export type TechnicianNotificationSource = 'wallet' | 'job';
export type NotificationStatus = 'sent' | 'delivered' | 'read' | 'failed';

export interface NotificationRow {
  technicianSource?: TechnicianNotificationSource;
  id: string;
  recipient_type: NotificationRecipientType;
  recipient_id: string;
  title: string;
  message: string;
  type: string;
  reference_type: string | null;
  reference_id: string | null;
  channels: string[];
  status: NotificationStatus;
  is_read: boolean;
  read_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface CreateNotificationInput {
  recipientType: NotificationRecipientType;
  recipientId: string;
  title: string;
  message: string;
  type: string;
  referenceType?: string;
  referenceId?: string;
  channels?: string[];
  bookingActionToken?: string;
}

export async function createNotification(input: CreateNotificationInput): Promise<NotificationRow | null> {
  if (!input || typeof input !== 'object'
    || !['customer', 'technician', 'admin'].includes(input.recipientType)
    || typeof input.recipientId !== 'string' || !input.recipientId.trim() || input.recipientId.length > 200
    || typeof input.title !== 'string' || !input.title.trim() || input.title.length > 200
    || typeof input.message !== 'string' || !input.message.trim() || input.message.length > 5000
    || typeof input.type !== 'string' || !input.type.trim() || input.type.length > 100
    || (input.referenceType !== undefined && (typeof input.referenceType !== 'string' || input.referenceType.length > 100))
    || (input.referenceId !== undefined && (typeof input.referenceId !== 'string' || input.referenceId.length > 200))
    || (input.bookingActionToken !== undefined && (typeof input.bookingActionToken !== 'string' || !input.bookingActionToken.trim() || input.bookingActionToken.length > 2000))
    || (input.channels !== undefined && (!Array.isArray(input.channels) || input.channels.length > 4
      || new Set(input.channels).size !== input.channels.length
      || input.channels.some((channel) => typeof channel !== 'string' || !['in_app', 'push'].includes(channel))))) {
    return null;
  }
  try {
    const sessionKey =
      input.recipientType === 'admin' ? 'vattams_admin' :
      input.recipientType === 'technician' ? 'vattams_technician_session' :
      'vattams_customer_session';
    if (typeof sessionStorage === 'undefined') return null;
    // A booking action token authorizes a booking-specific operation; it is not an account session.
    const token = sessionStorage.getItem(sessionKey) || '';
    if (!token.trim()) return null;
    const body: Record<string, unknown> = {
      input: {
        recipientType: input.recipientType,
        recipientId: input.recipientId,
        title: input.title,
        message: input.message,
        type: input.type,
        referenceType: input.referenceType,
        referenceId: input.referenceId,
        channels: input.channels ?? ['in_app', 'push'],
      },
      ...(input.bookingActionToken ? { booking_action_token: input.bookingActionToken } : {}),
      ...(input.recipientType === 'admin' ? {
        admin_session_token: token,
        admin_id: sessionStorage.getItem('vattams_admin_id'),
      } : input.recipientType === 'technician' ? {
        technician_session_token: token,
      } : {
        customer_session_token: token,
      }),
    };
    const response = await fetch(`${SUPABASE_URL}/functions/v1/notification-ops`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${SUPABASE_ANON_KEY}` },
      body: JSON.stringify(body),
    });
    const parsed: unknown = await response.json().catch(() => null);
    const data = parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? parsed as Record<string, unknown>
      : {};
    if (!response.ok || typeof data.error === 'string') {
      console.error('[notifications] gateway error:', data.error ?? `HTTP ${response.status}`);
      return null;
    }

    // A 2xx response alone does not prove a notification was persisted.
    // Require the gateway to return a minimally identifiable notification
    // before callers treat this operation as successful.
    const notification = data.notification;
    if (!notification || typeof notification !== 'object' || Array.isArray(notification)) {
      console.error('[notifications] gateway returned an incomplete notification response');
      return null;
    }
    const notificationRow = notification as Record<string, unknown>;
    if (typeof notificationRow.id !== 'string'
      || !notificationRow.id.trim()
      || notificationRow.recipient_type !== input.recipientType
      || notificationRow.recipient_id !== input.recipientId
      || notificationRow.title !== input.title
      || notificationRow.type !== input.type) {
      console.error('[notifications] gateway returned an incomplete notification response');
      return null;
    }
    return notificationRow as unknown as NotificationRow;
  } catch (err) {
    console.error('[notifications] gateway error:', err);
    return null;
  }
}

export async function createNotificationsBatch(inputs: CreateNotificationInput[]): Promise<number> {
  if (!Array.isArray(inputs) || inputs.length === 0) return 0;
  // Bound batch size to avoid accidental unbounded sequential gateway requests.
  const batch = inputs.slice(0, 100);
  let count = 0;
  for (const input of batch) {
    if (await createNotification(input)) count++;
  }
  return count;
}

export async function fetchNotifications(recipientType: NotificationRecipientType, recipientId: string, limit = 50): Promise<NotificationRow[]> {
  if (!['customer', 'technician', 'admin'].includes(recipientType)
    || typeof recipientId !== 'string' || !recipientId.trim() || recipientId.length > 200) {
    return [];
  }
  const safeLimit = Number.isFinite(limit) ? Math.max(1, Math.min(1000, Math.floor(limit))) : 50;
  try {
    if (recipientType === 'admin') {
      const { notifications } = await adminData<{ notifications: NotificationRow[] }>('notifications', { limit: safeLimit });
      return Array.isArray(notifications) ? notifications.slice(0, safeLimit) : [];
    }
    const endpoint = recipientType === 'technician' ? 'technician-data' : 'customer-data';
    const sessionKey = recipientType === 'technician' ? 'vattams_technician_session' : 'vattams_customer_session';
    const token = sessionStorage.getItem(sessionKey);
    if (!token) return [];
    const response = await fetch(`${SUPABASE_URL}/functions/v1/${endpoint}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${SUPABASE_ANON_KEY}` },
      body: JSON.stringify({ action: 'account', session_token: token }),
    });
    if (!response.ok) return [];
    const parsed: unknown = await response.json().catch(() => null);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return [];
    const data = parsed as Record<string, unknown>;
    const validRows = (rows: unknown): NotificationRow[] => Array.isArray(rows)
      ? rows.filter((row): row is NotificationRow => Boolean(row && typeof row === 'object'
        && typeof row.id === 'string' && row.id.trim()
        && typeof row.title === 'string' && typeof row.message === 'string'
        && typeof row.is_read === 'boolean' && typeof row.created_at === 'string'
        && Number.isFinite(Date.parse(row.created_at))))
      : [];
    if (recipientType === 'customer') {
      // The customer endpoint already scopes the account query and returns a minimal row.
      return validRows(data.notifications).slice(0, safeLimit).map(row => ({
        ...row, recipient_type: 'customer', recipient_id: recipientId,
        reference_type: row.reference_type ?? null, reference_id: row.reference_id ?? null,
        channels: row.channels ?? ['in_app'], status: row.status ?? (row.is_read ? 'read' : 'sent'),
        read_at: row.read_at ?? null, updated_at: row.updated_at ?? row.created_at,
      }));
    }
    const jobs = validRows(data.jobNotifications)
      .filter(row => row.recipient_type === 'technician' && row.recipient_id === recipientId)
      .map(row => ({ ...row, technicianSource: 'job' as const }));
    const wallet = validRows(data.notifications)
      .filter(row => (row as NotificationRow & { technician_id?: string }).technician_id === recipientId)
      .map(row => ({
        ...row,
        recipient_type: 'technician' as const,
        recipient_id: recipientId,
        reference_type: row.reference_type ?? null,
        reference_id: row.reference_id ?? null,
        channels: row.channels ?? ['in_app'],
        status: row.is_read ? 'read' as const : 'sent' as const,
        read_at: row.read_at ?? null,
        updated_at: row.updated_at ?? row.created_at,
        technicianSource: 'wallet' as const,
      }));
    return [...jobs, ...wallet]
      .sort((left, right) => Date.parse(right.created_at) - Date.parse(left.created_at))
      .slice(0, safeLimit);
  } catch { return []; }
}

export async function fetchUnreadCount(recipientType: NotificationRecipientType, recipientId: string): Promise<number> {
  if (!['customer', 'technician', 'admin'].includes(recipientType)
    || typeof recipientId !== 'string' || !recipientId.trim() || recipientId.length > 200) {
    return 0;
  }
  const legacyFallback = async (): Promise<number> => {
    // Keep production badges operational while the new Edge Function actions
    // are being rolled out independently of Cloudflare Pages.
    const rows = await fetchNotifications(recipientType, recipientId, 1000);
    return rows.filter((notification) => notification.is_read === false).length;
  };
  try {
    if (recipientType === 'admin') {
      const result = await adminData<{ unread_count: number }>('notification_unread_count');
      return Number.isSafeInteger(result.unread_count) && result.unread_count >= 0
        ? result.unread_count
        : legacyFallback();
    }
    const endpoint = recipientType === 'technician' ? 'technician-data' : 'customer-data';
    const sessionKey = recipientType === 'technician' ? 'vattams_technician_session' : 'vattams_customer_session';
    const token = sessionStorage.getItem(sessionKey);
    if (!token) return 0;
    const response = await fetch(`${SUPABASE_URL}/functions/v1/${endpoint}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${SUPABASE_ANON_KEY}` },
      body: JSON.stringify({ action: 'notification_unread_count', session_token: token }),
    });
    if (!response.ok) return legacyFallback();
    const parsed: unknown = await response.json().catch(() => null);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return legacyFallback();
    const count = (parsed as Record<string, unknown>).unread_count;
    return Number.isSafeInteger(count) && typeof count === 'number' && count >= 0
      ? count
      : legacyFallback();
  } catch {
    return legacyFallback();
  }
}

export async function markAsRead(notificationId: string, recipientType: NotificationRecipientType, technicianSource?: TechnicianNotificationSource): Promise<boolean> {
  if (typeof notificationId !== 'string' || !notificationId.trim() || notificationId.length > 200) {
    return false;
  }
  try {
    const adminToken = sessionStorage.getItem('vattams_admin');
    if (recipientType === 'admin') {
      if (!adminToken) return false;
      await adminData('notification_read', { notification_id: notificationId });
      return true;
    }
    const techToken = sessionStorage.getItem('vattams_technician_session');
    if (recipientType === 'technician') {
      if (!techToken || (technicianSource !== 'job' && technicianSource !== 'wallet')) return false;
      const res = await fetch(`${SUPABASE_URL}/functions/v1/technician-data`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
        },
        body: JSON.stringify({
          action: 'notification_read',
          session_token: techToken,
          notification_id: notificationId,
          source: technicianSource,
        }),
      });
      return res.ok;
    }
    const customerToken = sessionStorage.getItem('vattams_customer_session');
    if (customerToken) {
      const res=await fetch(`${SUPABASE_URL}/functions/v1/customer-data`, { method:'POST', headers:{'Content-Type':'application/json',Authorization:`Bearer ${SUPABASE_ANON_KEY}`}, body:JSON.stringify({action:'notification_read',session_token:customerToken,notification_id:notificationId}) });
      return res.ok;
    }
  } catch {
    // Mark-as-read is best-effort; retain the unread state on failure.
  }
  return false;
}

export async function markAllAsRead(recipientType: NotificationRecipientType, recipientId: string): Promise<boolean> {
  if (!['customer', 'technician', 'admin'].includes(recipientType)
    || typeof recipientId !== 'string' || !recipientId.trim() || recipientId.length > 200) {
    return false;
  }
  try {
    if (recipientType === 'admin') {
      // adminData throws for HTTP failures and gateway error payloads.
      await adminData('notifications_read_all');
      return true;
    }
    const endpoint=recipientType==='technician'?'technician-data':'customer-data';
    const token=sessionStorage.getItem(recipientType==='technician'?'vattams_technician_session':'vattams_customer_session');
    if(!token) return false;
    const res=await fetch(`${SUPABASE_URL}/functions/v1/${endpoint}`,{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${SUPABASE_ANON_KEY}`},body:JSON.stringify({action:'notifications_read_all',session_token:token})});
    return res.ok;
  } catch { return false; }
}

export async function deleteNotification(notificationId: string): Promise<boolean> {
  if (typeof notificationId !== 'string' || !notificationId.trim() || notificationId.length > 200) {
    return false;
  }
  try {
    if (typeof sessionStorage === 'undefined' || !sessionStorage.getItem('vattams_admin')) {
      return false;
    }
    await adminData('notification_delete', { notification_id: notificationId });
    return true;
  } catch {
    return false;
  }
  // Notification deletion is intentionally not exposed to customer/technician clients.
}

export function subscribeToNotifications(
  _recipientType: NotificationRecipientType,
  _recipientId: string,
  _onNew: (notification: NotificationRow) => void,
): (() => void) | null {
  void _recipientType;
  void _recipientId;
  void _onNew;
  // Custom session authentication is not represented by Supabase Auth.
  // Do not expose notification rows through client Realtime.
  return null;
}


async function notify(
  recipientType: NotificationRecipientType,
  recipientId: string,
  title: string,
  message: string,
  type: string,
  referenceId?: string,
): Promise<NotificationRow | null> {
  return createNotification({
    recipientType,
    recipientId,
    title,
    message,
    type,
    referenceType: referenceId ? 'booking' : undefined,
    referenceId,
    channels: ['in_app', 'push'],
  });
}

export const notifyCustomer = {
  serviceStarted: (mobile: string, bookingNumber: string, bookingId: string) =>
    notify('customer', mobile, 'Service Started', `Service for booking ${bookingNumber} has started.`, 'service_started', bookingId),
  serviceCompleted: (mobile: string, bookingNumber: string, bookingId: string) =>
    notify('customer', mobile, 'Service Completed', `Service for booking ${bookingNumber} has been completed.`, 'service_completed', bookingId),
  bookingCancelled: (mobile: string, bookingNumber: string, bookingId: string) =>
    notify('customer', mobile, 'Booking Cancelled', `Booking ${bookingNumber} has been cancelled.`, 'booking_cancelled', bookingId),
  technicianAssigned: (mobile: string, bookingNumber: string, technicianName: string, bookingId: string) =>
    notify('customer', mobile, 'Technician Assigned', `${technicianName} has been assigned to booking ${bookingNumber}.`, 'technician_assigned', bookingId),
  bookingReceived: (mobile: string, bookingNumber: string, bookingId: string, bookingActionToken?: string) =>
    createNotification({ recipientType: 'customer', recipientId: mobile, title: 'Booking Received', message: 'Booking ' + bookingNumber + ' has been received.', type: 'booking_received', referenceType: 'booking', referenceId: bookingId, channels: ['in_app', 'push'], bookingActionToken }),
};

export const notifyTechnician = {
  jobAssigned: (technicianId: string, bookingNumber: string, jobId: string) =>
    notify('technician', technicianId, 'New Job Assigned', `Booking ${bookingNumber} has been assigned to you.`, 'job_assigned', jobId),
  jobCancelled: (technicianId: string, bookingNumber: string) =>
    notify('technician', technicianId, 'Job Cancelled', `Booking ${bookingNumber} has been cancelled.`, 'job_cancelled'),
  registrationApproved: (technicianId: string, name: string) =>
    notify('technician', technicianId, 'Registration Approved', `Welcome ${name}. Your technician registration is approved.`, 'registration_approved'),
  registrationRejected: (technicianId: string, name: string) =>
    notify('technician', technicianId, 'Registration Update', `Your technician registration for ${name} was not approved.`, 'registration_rejected'),
  walletRechargeApproved: (technicianId: string, amount: number) =>
    notify('technician', technicianId, 'Wallet Recharge Approved', `Your wallet recharge of ₹${amount} was approved.`, 'wallet_recharge_approved'),
  walletRechargeRejected: (technicianId: string, amount: number) =>
    notify('technician', technicianId, 'Wallet Recharge Rejected', `Your wallet recharge of ₹${amount} was rejected.`, 'wallet_recharge_rejected'),
};


export async function sendAnnouncementToTechnicians(
  recipients: Array<{ id: string }>,
  title: string,
  message: string,
): Promise<number> {
  return createNotificationsBatch(recipients.map((r) => ({
    recipientType: 'technician',
    recipientId: r.id,
    title,
    message,
    type: 'announcement',
  })));
}

export async function sendAnnouncementToCustomers(
  recipients: string[],
  title: string,
  message: string,
): Promise<number> {
  return createNotificationsBatch(recipients.map((id) => ({
    recipientType: 'customer',
    recipientId: id,
    title,
    message,
    type: 'announcement',
  })));
}
