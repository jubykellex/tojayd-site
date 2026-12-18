export const ngn = (n: number | null | undefined) => (n == null ? '' : '₦' + Math.round(n).toLocaleString('en-GB'))
export const day = (iso?: string | null) => (iso ? new Date(String(iso).slice(0, 10) + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '')
export const dayShort = (iso?: string | null) => (iso ? new Date(String(iso).slice(0, 10) + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }) : '')
export const when = (t?: string | null) => (t ? new Date(t).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '')
export const ago = (t?: string | null) => {
  if (!t) return 'Never'
  const s = Math.max(0, (Date.now() - new Date(t).getTime()) / 1000)
  if (s < 3600) return Math.max(1, Math.round(s / 60)) + ' min ago'
  if (s < 86400) return Math.round(s / 3600) + ' h ago'
  return Math.round(s / 86400) + ' d ago'
}
export const isoDay = (d: Date) => d.toISOString().slice(0, 10)
export const addDays = (s: string, n: number) => isoDay(new Date(Date.parse(s + 'T00:00:00Z') + n * 864e5))
export const todayIso = () => isoDay(new Date())
export const STAY: Record<string, string> = { entire: 'Entire home', three: '3 bedrooms', two: '2 bedrooms', master: 'Master suite' }
export const STAY_GUESTS: Record<string, number> = { entire: 8, three: 6, two: 4, master: 2 }
export const stageLabel = (s: string) => s.replace(/_/g, ' ').replace(/^./, c => c.toUpperCase())
export const SEGMENTS: Record<string, string> = { agent: 'Agent', corporate: 'Corporate', film_production: 'Film production', diaspora: 'Diaspora', expat: 'Expat', relocation: 'Relocation', other: 'Other' }
