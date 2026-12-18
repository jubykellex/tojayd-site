import { lazy, Suspense, useCallback, useEffect, useState } from 'react'
import { Login } from './components/Login'
import { Shell } from './components/Shell'
import { ApiError, get, post } from './lib/api'
import { go, useRoute } from './lib/route'
import type { Session } from './lib/types'
import { MotionRoot } from './components/motion'
import { Skeleton, ToastProvider } from './ui'

// Each screen is its own chunk, so the first paint only carries the shell and sign-in.
const CommandPalette = lazy(() => import('./components/CommandPalette').then(m => ({ default: m.CommandPalette })))
const Booking = lazy(() => import('./views/BookingView').then(m => ({ default: m.Booking })))
const Calendar = lazy(() => import('./views/CalendarView').then(m => ({ default: m.Calendar })))
const Contacts = lazy(() => import('./views/ContactsView').then(m => ({ default: m.Contacts })))
const Dashboard = lazy(() => import('./views/DashboardView').then(m => ({ default: m.Dashboard })))
const Pipeline = lazy(() => import('./views/PipelineView').then(m => ({ default: m.Pipeline })))
const Record = lazy(() => import('./views/RecordView').then(m => ({ default: m.Record })))
const Registrations = lazy(() => import('./views/RegistrationsView').then(m => ({ default: m.Registrations })))

export default function App() {
  const [session, setSession] = useState<Session | null | undefined>(undefined)
  const [notice, setNotice] = useState<string>()
  const [palette, setPalette] = useState(false); const [paletteSeen, setPaletteSeen] = useState(false)
  useEffect(() => { if (palette) setPaletteSeen(true) }, [palette])
  const route = useRoute()

  const check = useCallback(async () => {
    try { setSession(await get<Session>('action=session')) }
    catch (e) { setSession(null); if (e instanceof ApiError && e.status === 503) setNotice('The admin password is not set up on this server yet.') }
  }, [])
  useEffect(() => { check() }, [check])
  useEffect(() => { const f = () => { setSession(null); setNotice('Signed out. Sign in again to continue.') }; window.addEventListener('tjd:unauthorized', f); return () => window.removeEventListener('tjd:unauthorized', f) }, [])
  useEffect(() => {
    const f = (e: KeyboardEvent) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setPalette(p => !p) } }
    window.addEventListener('keydown', f); return () => window.removeEventListener('keydown', f)
  }, [])
  useEffect(() => { if (session && route.path.length === 0) go('dashboard') }, [session, route.path.length])
  // Once signed in, fetch the overlay chunks while the browser is idle so the first palette or drawer opens without a wait.
  useEffect(() => {
    if (!session) return
    const idle = window.requestIdleCallback ?? ((f: () => void) => setTimeout(f, 800))
    idle(() => { import('./components/CommandPalette'); import('./components/ui/sheet'); import('./components/ui/dialog'); import('./components/motion-features') })
  }, [session])

  const lock = async () => { try { await post({ action: 'logout' }) } catch { /* already signed out */ } setNotice(undefined); setSession(null) }

  if (session === undefined) return <div className="p-8 meta" aria-busy="true">Loading</div>
  if (!session) return <MotionRoot><ToastProvider><Login onDone={check} notice={notice} /></ToastProvider></MotionRoot>

  const [page] = route.path
  let view
  switch (page) {
    case 'pipeline': view = <Pipeline params={route.params} />; break
    case 'contacts': view = <Contacts />; break
    case 'record': view = <Record type={route.path[1] || 'lead'} id={Number(route.path[2])} />; break
    case 'calendar': view = <Calendar params={route.params} />; break
    case 'booking': view = <Booking params={route.params} session={session} />; break
    case 'registrations': view = <Registrations params={route.params} />; break
    default: view = <Dashboard session={session} />
  }
  return (
    <MotionRoot>
      <ToastProvider>
        <Shell route={page || 'dashboard'} session={session} onLock={lock} onPalette={() => setPalette(true)}><Suspense fallback={<Skeleton rows={6} />}>{view}</Suspense></Shell>
        {paletteSeen && <Suspense fallback={null}><CommandPalette open={palette} onOpenChange={setPalette} /></Suspense>}
      </ToastProvider>
    </MotionRoot>
  )
}
