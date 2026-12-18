import { CalendarDays, FileSignature, Home, KanbanSquare, Lock, MoreHorizontal, Plus, ReceiptText, Search, Users } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { go } from '../lib/route'
import type { Session } from '../lib/types'
import { Drawer } from '../ui'
import { Tooltip } from './ui/tooltip'

// True below 1280px, where the sidebar is the 64px icon rail and labels live in tooltips.
function useRail() {
  const q = '(max-width: 1279.98px)'
  const [rail, setRail] = useState(() => matchMedia(q).matches)
  useEffect(() => { const mq = matchMedia(q); const f = () => setRail(mq.matches); mq.addEventListener('change', f); return () => mq.removeEventListener('change', f) }, [])
  return rail
}

export const NAV = [
  { to: 'dashboard', label: 'Dashboard', icon: Home, group: 'Workspace' },
  { to: 'pipeline', label: 'Pipeline', icon: KanbanSquare, group: 'CRM' },
  { to: 'contacts', label: 'Contacts and leads', icon: Users, group: 'CRM' },
  { to: 'calendar', label: 'Booking calendar', icon: CalendarDays, group: 'Bookings' },
  { to: 'booking', label: 'Manual booking', icon: ReceiptText, group: 'Bookings' },
  { to: 'registrations', label: 'Guest registrations', icon: FileSignature, group: 'Bookings' },
] as const
const MOBILE = ['dashboard', 'pipeline', 'calendar', 'booking']

export function EnvBanner({ session }: { session: Session }) {
  if (session.production) return null
  const pay = session.payments === 'test' ? 'Paystack test mode' : session.payments === 'live' ? 'Paystack LIVE keys are set on this environment' : 'Paystack not configured'
  return (
    <div role="status" className="flex flex-wrap items-center justify-center gap-x-3 border-b border-warn-fg/25 bg-warn-bg px-3 py-1.5 text-center text-[12px] font-medium text-warn-fg">
      <span>Preview environment</span><span>Not the live site. Use test data only.</span><span>{pay}</span>
    </div>
  )
}

export function Shell({ route, session, onLock, onPalette, children }: { route: string; session: Session; onLock: () => void; onPalette: () => void; children: ReactNode }) {
  const [more, setMore] = useState(false)
  const rail = useRail()
  const tip = (label: string, el: React.ReactElement) => (rail ? <Tooltip label={label}>{el}</Tooltip> : el)
  const groups = [...new Set(NAV.map(n => n.group))]
  const active = (to: string) => route === to || (to === 'contacts' && route === 'record')
  return (
    <div className="flex min-h-full flex-col md:h-dvh md:overflow-hidden">
      <EnvBanner session={session} />
      <div className="flex min-h-0 flex-1 md:overflow-hidden">
        {/* Sidebar: 240px on wide screens, 64px icon rail below 1280px, gone on phones */}
        <aside className="hidden h-full shrink-0 flex-col border-r border-line bg-stone md:flex md:w-16 xl:w-60" aria-label="Main">
          <div className="flex h-14 items-center px-4 xl:px-5">
            <img src="/logo/lockup-plum.png" alt="TOJAYD" width={509} height={112} className="hidden h-6 w-auto xl:block" />
            <img src="/logo/icon-32.png" alt="TOJAYD" width={32} height={32} className="h-7 w-7 xl:hidden" />
          </div>
          <div className="mx-3 border-t border-gold/60" />
          <nav className="flex-1 overflow-y-auto px-2 py-3 xl:px-3">
            {tip('Search or jump to (⌘K)', <button onClick={onPalette} className="btn mb-3 w-full justify-between max-xl:px-0 max-xl:justify-center" aria-label="Open command palette">
              <span className="flex items-center gap-2 text-ink-2"><Search size={16} strokeWidth={1.5} /><span className="hidden xl:inline">Search or jump to</span></span>
              <span className="kbd hidden xl:inline-flex">⌘K</span>
            </button>)}
            {groups.map(g => (
              <div key={g} className="mb-3">
                <p className="meta mb-1 hidden px-2 xl:block">{g}</p>
                {NAV.filter(n => n.group === g).map(n => (
                  <span key={n.to} className="block">{tip(n.label, <a href={'#/' + n.to} aria-current={active(n.to) ? 'page' : undefined} aria-label={n.label}
                    className={'mb-0.5 flex h-8 items-center gap-2 rounded-[8px] px-2 transition-colors duration-150 max-xl:justify-center hover:bg-stone-2 ' + (active(n.to) ? 'bg-stone-2 font-semibold' : 'text-ink-2')}>
                    <n.icon size={16} strokeWidth={1.5} /><span className="hidden xl:inline">{n.label}</span>
                  </a>)}</span>
                ))}
              </div>
            ))}
          </nav>
          <div className="border-t border-line p-2 xl:p-3">
            <p className="meta mb-2 hidden px-2 xl:block">Nothing sends automatically. You press Send.</p>
            {tip('Lock', <button onClick={onLock} className="btn btn-quiet w-full max-xl:px-0" aria-label="Lock"><Lock size={16} strokeWidth={1.5} /><span className="hidden xl:inline">Lock</span></button>)}
          </div>
        </aside>

        <div className="flex min-w-0 flex-1 flex-col md:overflow-y-auto">
          <header className="flex h-12 items-center justify-between gap-3 border-b border-line bg-ivory px-4 md:hidden">
            <img src="/logo/lockup-plum.png" alt="TOJAYD" width={509} height={112} className="h-5 w-auto" />
            <button onClick={onPalette} className="btn btn-icon" aria-label="Search or jump to"><Search size={16} strokeWidth={1.5} /></button>
          </header>
          <main id="main" className="mx-auto w-full max-w-[1440px] flex-1 px-4 pb-[calc(7rem+env(safe-area-inset-bottom))] pt-5 md:px-8 md:pb-10 md:pt-7">{children}</main>
        </div>
      </div>

      {/* Phone bottom bar */}
      <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-50 grid grid-cols-5 border-t border-line-strong bg-stone pb-[env(safe-area-inset-bottom)] md:hidden">
        {MOBILE.map(to => { const n = NAV.find(x => x.to === to)!; return (
          <a key={to} href={'#/' + to} aria-current={active(to) ? 'page' : undefined} className={'flex h-14 flex-col items-center justify-center gap-0.5 text-[11px] transition-colors duration-150 ' + (active(to) ? 'font-semibold text-ink' : 'text-ink-2')}>
            <n.icon size={18} strokeWidth={1.5} />{n.to === 'calendar' ? 'Calendar' : n.label.split(' ')[0]}
          </a>) })}
        <button onClick={() => setMore(true)} className="flex h-14 flex-col items-center justify-center gap-0.5 text-[11px] text-ink-2"><MoreHorizontal size={18} strokeWidth={1.5} />More</button>
      </nav>
      <Drawer open={more} onOpenChange={setMore} title="More">
        <div className="flex flex-col gap-1">
          {['contacts', 'registrations'].map(to => { const n = NAV.find(x => x.to === to)!; return (
            <a key={to} href={'#/' + to} onClick={() => setMore(false)} className="flex h-11 items-center gap-3 rounded-[8px] px-2 hover:bg-stone"><n.icon size={16} strokeWidth={1.5} />{n.label}</a>) })}
          <button onClick={() => { setMore(false); go('booking') }} className="flex h-11 items-center gap-3 rounded-[8px] px-2 text-left hover:bg-stone"><Plus size={16} strokeWidth={1.5} />New manual booking</button>
          <button onClick={onLock} className="flex h-11 items-center gap-3 rounded-[8px] px-2 text-left hover:bg-stone"><Lock size={16} strokeWidth={1.5} />Lock</button>
          <p className="meta mt-4">Nothing sends automatically. You press Send.</p>
        </div>
      </Drawer>
    </div>
  )
}
