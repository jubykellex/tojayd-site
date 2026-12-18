import { useCallback, useEffect, useState } from 'react'
import { CommandPalette } from './components/CommandPalette'
import { Login } from './components/Login'
import { Shell } from './components/Shell'
import { ApiError, get, post } from './lib/api'
import { go, useRoute } from './lib/route'
import type { Session } from './lib/types'
import { ToastProvider } from './ui'
import { Booking } from './views/BookingView'
import { Calendar } from './views/CalendarView'
import { Contacts } from './views/ContactsView'
import { Dashboard } from './views/DashboardView'
import { Pipeline } from './views/PipelineView'
import { Record } from './views/RecordView'
import { Registrations } from './views/RegistrationsView'

export default function App() {
  const [session, setSession] = useState<Session | null | undefined>(undefined)
  const [notice, setNotice] = useState<string>()
  const [palette, setPalette] = useState(false)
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

  const lock = async () => { try { await post({ action: 'logout' }) } catch { /* already signed out */ } setNotice(undefined); setSession(null) }

  if (session === undefined) return <div className="p-8 meta" aria-busy="true">Loading</div>
  if (!session) return <ToastProvider><Login onDone={check} notice={notice} /></ToastProvider>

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
    <ToastProvider>
      <Shell route={page || 'dashboard'} session={session} onLock={lock} onPalette={() => setPalette(true)}>{view}</Shell>
      <CommandPalette open={palette} onOpenChange={setPalette} />
    </ToastProvider>
  )
}
