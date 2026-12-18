// Talks to /api/admin with the signed cookie. Every POST carries the CSRF token that was set at sign-in.
export class ApiError extends Error {
  status: number
  code: string
  data: Record<string, any>
  constructor(status: number, code: string, data: Record<string, any> = {}) {
    super(code)
    this.status = status
    this.code = code
    this.data = data
  }
}

const csrf = () => document.cookie.split('; ').find(c => c.startsWith('tjd_csrf='))?.split('=')[1] ?? ''

async function request<T>(method: 'GET' | 'POST', url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    credentials: 'same-origin',
    headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(method === 'POST' ? { 'x-csrf-token': csrf() } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  })
  const json = await res.json().catch(() => ({}))
  if (res.status === 401 && !url.endsWith('action=session') && !(body && (body as any).action === 'login')) window.dispatchEvent(new Event('tjd:unauthorized'))
  if (!res.ok) throw new ApiError(res.status, json.error || 'http_' + res.status, json)
  return json as T
}

export const get = <T,>(query: string) => request<T>('GET', '/api/admin/?' + query)
export const post = <T,>(body: Record<string, unknown>) => request<T>('POST', '/api/admin/', body)
export const fileUrl = (id: number) => '/api/admin/?action=file&id=' + id

export async function fetchBlobUrl(id: number): Promise<string> {
  const res = await fetch(fileUrl(id), { credentials: 'same-origin' })
  if (!res.ok) throw new ApiError(res.status, 'file')
  return URL.createObjectURL(await res.blob())
}

const MESSAGES: Record<string, string> = {
  overlap_with_paid_booking: 'Those dates overlap a paid stay.',
  overlap_with_booking: 'Those dates overlap another booking or hold.',
  overlap_with_block: 'Those dates overlap an owner block.',
  overlap_with_ota: 'Those dates overlap an Airbnb or Booking.com stay.',
  availability_unconfirmed: 'The Airbnb and Booking.com calendars could not be read, so the dates cannot be confirmed free. Check them by hand, then add a reason to continue.',
  overlap: 'Those dates are already taken.',
  min_nights: 'Minimum stay is 2 nights. Add a reason to override.',
  floor_reason_required: 'Below the net floor. Add a reason to continue.',
  duplicate: 'This lead already exists.',
  compliance_failed: 'The message needs changes before it can be opened.',
  address_locked: 'The address is released only after payment.',
  portal_not_migrated: 'The portal tables are not on this database yet.',
  too_many_attempts: 'Too many attempts. Try again in a few minutes.',
  wrong_password: 'That password is not right.',
  bad_dates: 'Check the dates.',
  bad_phone: 'That phone number does not look right.',
  bad_email: 'That email does not look right.',
  missing_name: 'Add a name.',
  admin_not_configured: 'The admin password is not set up on this server.',
}
export const explain = (e: unknown) => (e instanceof ApiError ? MESSAGES[e.code] || 'That did not work (' + e.code + ').' : 'Could not reach the server.')
