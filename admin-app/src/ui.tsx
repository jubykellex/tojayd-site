import { createContext, lazy, Suspense, useCallback, useContext, useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { AnimatePresence, m, T } from './components/motion'
import { Badge, type Tone } from './components/ui/badge'
import { Input, Label } from './components/ui/input'
import { TooltipProvider } from './components/ui/tooltip'
import { stageLabel } from './lib/format'

// Overlays are fetched the first time they open, then stay mounted so their exit animation can finish.
const LazyModal = lazy(() => import('./components/ui/dialog').then(m => ({ default: m.Modal })))
const LazySheet = lazy(() => import('./components/ui/sheet').then(m => ({ default: m.Sheet })))
function useEverOpen(open: boolean) { const [ever, setEver] = useState(open); useEffect(() => { if (open) setEver(true) }, [open]); return ever || open }

// ---- toasts ----
const ToastCtx = createContext<(msg: string, tone?: 'ok' | 'bad') => void>(() => {})
export const useToast = () => useContext(ToastCtx)
export function ToastProvider({ children }: { children: ReactNode }) {
  const [t, setT] = useState<{ msg: string; tone: 'ok' | 'bad'; k: number } | null>(null)
  const show = useCallback((msg: string, tone: 'ok' | 'bad' = 'ok') => setT({ msg, tone, k: Date.now() }), [])
  useEffect(() => { if (!t) return; const id = setTimeout(() => setT(null), 3800); return () => clearTimeout(id) }, [t])
  return (
    <ToastCtx.Provider value={show}>
      <TooltipProvider>
        <DialogProvider>{children}</DialogProvider>
      </TooltipProvider>
      <div aria-live="polite" role="status" className="pointer-events-none fixed inset-x-0 bottom-[calc(9rem+env(safe-area-inset-bottom))] z-[70] flex justify-center px-4 md:bottom-6">
        <AnimatePresence>
          {t && <m.div key={t.k} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 8 }} transition={T.fast}
            className={'pointer-events-auto rounded-[8px] border px-3 py-2 shadow-float ' + (t.tone === 'ok' ? 'border-line-strong bg-ink text-on-ink' : 'border-bad-fg bg-bad-bg text-bad-fg')}>{t.msg}</m.div>}
        </AnimatePresence>
      </div>
    </ToastCtx.Provider>
  )
}

// ---- confirm and name-prompt dialogs (replace the browser's confirm() and prompt(), which have no transition) ----
type Ask = { kind: 'confirm'; title: string; body?: string; action: string } | { kind: 'prompt'; title: string; body?: string; action: string; label: string }
const DialogCtx = createContext<{ confirm: (o: Omit<Extract<Ask, { kind: 'confirm' }>, 'kind'>) => Promise<boolean>; prompt: (o: Omit<Extract<Ask, { kind: 'prompt' }>, 'kind'>) => Promise<string | null> } | null>(null)
export const useConfirm = () => useContext(DialogCtx)!.confirm
export const usePrompt = () => useContext(DialogCtx)!.prompt
function DialogProvider({ children }: { children: ReactNode }) {
  const [ask, setAsk] = useState<Ask | null>(null); const [open, setOpen] = useState(false); const [val, setVal] = useState('')
  const resolver = useRef<(v: any) => void>(() => {})
  const api = useRef({
    confirm: (o: any) => new Promise<boolean>(r => { resolver.current = r; setAsk({ kind: 'confirm', ...o }); setOpen(true) }),
    prompt: (o: any) => new Promise<string | null>(r => { resolver.current = r; setVal(''); setAsk({ kind: 'prompt', ...o }); setOpen(true) }),
  })
  const close = (v: boolean | string | null) => { setOpen(false); resolver.current(ask?.kind === 'confirm' ? v === true : typeof v === 'string' ? v : null) }
  return (
    <DialogCtx.Provider value={api.current}>
      {children}
      {ask && <Suspense fallback={null}><LazyModal open={open} onOpenChange={o => { if (!o) close(ask?.kind === 'confirm' ? false : null) }} title={ask?.title ?? ''} description={ask?.body}>
        <form className="px-5 pb-5 pt-4" onSubmit={e => { e.preventDefault(); close(ask?.kind === 'prompt' ? val.trim() || null : true) }}>
          {ask?.kind === 'prompt' && <div className="mb-4"><Label htmlFor="dlg-input">{ask.label}</Label><Input id="dlg-input" autoFocus value={val} maxLength={80} onChange={e => setVal(e.target.value)} /></div>}
          <div className="mt-2 flex justify-end gap-2">
            <button type="button" className="btn" onClick={() => close(ask?.kind === 'confirm' ? false : null)}>Cancel</button>
            <button className="btn btn-primary" disabled={ask?.kind === 'prompt' && !val.trim()}>{ask?.action}</button>
          </div>
        </form>
      </LazyModal></Suspense>}
    </DialogCtx.Provider>
  )
}

// ---- layout bits ----
export function PageHeader({ title, sub, actions }: { title: string; sub?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3 border-b border-gold/60 pb-4">
      <div>
        <h1 className="page-title">{title}</h1>
        {sub && <p className="meta mt-1">{sub}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  )
}
export const Panel = ({ children, className = '' }: { children: ReactNode; className?: string }) => <section className={'panel ' + className}>{children}</section>
export const PanelHead = ({ title, right }: { title: string; right?: ReactNode }) => (
  <div className="flex min-h-12 items-center justify-between gap-3 border-b border-line px-4 py-2"><h2 className="section-title">{title}</h2>{right}</div>
)
export const Empty = ({ title, children }: { title: string; children?: ReactNode }) => (
  <div className="flex flex-col items-start gap-2 px-4 py-8"><p className="font-medium">{title}</p>{children && <div className="meta max-w-md">{children}</div>}</div>
)
export const Skeleton = ({ rows = 4 }: { rows?: number }) => (
  <div className="space-y-2 p-4" role="status" aria-busy="true" aria-label="Loading">{Array.from({ length: rows }, (_, i) => <div key={i} className="skeleton h-5" style={{ width: 90 - i * 9 + '%' }} />)}</div>
)
export const ErrorLine = ({ msg }: { msg?: string }) => (msg ? <p role="alert" className="err-text mt-2">{msg}</p> : null)

// ---- form fields ----
export function Field({ label, hint, children }: { label: string; hint?: ReactNode; children: (id: string) => ReactNode }) {
  const id = useId()
  return <div><Label htmlFor={id}>{label}</Label>{children(id)}{hint && <p className="hint">{hint}</p>}</div>
}
export const TextField = ({ label, hint, ...p }: { label: string; hint?: ReactNode } & React.InputHTMLAttributes<HTMLInputElement>) => (
  <Field label={label} hint={hint}>{id => <Input id={id} {...p} />}</Field>
)

// ---- pills (Badge) ----
const STAGE_TONE: Record<string, Tone> = { new: 'neutral', drafted: 'neutral', sent: 'info', replied: 'info', qualified: 'ok', hold: 'warn', bounced: 'bad', won: 'ok', lost: 'bad', do_not_contact: 'bad' }
export const StagePill = ({ stage }: { stage: string }) => <Badge tone={STAGE_TONE[stage] || 'neutral'}>{stageLabel(stage)}</Badge>
export const PriorityPill = ({ p }: { p: string }) => <Badge tone={p === 'A' ? 'warn' : 'neutral'} className="num" title={'Priority ' + p}>{p}</Badge>
const BOOKING_TONE: Record<string, [Tone, string]> = { paid: ['ok', 'Paid'], confirmed: ['ok', 'Confirmed'], registered: ['ok', 'Registered'], pending_payment: ['warn', 'Waiting to pay'], payment_link: ['warn', 'Link sent'], hold: ['warn', 'Hold'], refund_due: ['bad', 'Refund due (not confirmed)'] }
export const BookingPill = ({ status }: { status: string }) => { const [c, l] = BOOKING_TONE[status] || ['neutral' as Tone, status]; return <Badge tone={c}>{l}</Badge> }

// ---- drawer (shadcn Sheet + Motion) ----
export function Drawer(props: React.ComponentProps<typeof LazySheet>) {
  const ever = useEverOpen(props.open)
  return ever ? <Suspense fallback={null}><LazySheet {...props} /></Suspense> : null
}

// ---- small hooks ----
export function useAsync<T>(fn: () => Promise<T>, deps: unknown[]) {
  const [state, set] = useState<{ data?: T; error?: unknown; loading: boolean }>({ loading: true })
  const run = useRef(0)
  const load = useCallback(() => {
    const id = ++run.current
    set(s => ({ ...s, loading: true }))
    fn().then(data => id === run.current && set({ data, loading: false }), error => id === run.current && set({ error, loading: false }))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)
  useEffect(load, [load])
  return { ...state, reload: load }
}
export function useDebounced<T>(v: T, ms = 300) {
  const [d, setD] = useState(v)
  useEffect(() => { const id = setTimeout(() => setD(v), ms); return () => clearTimeout(id) }, [v, ms])
  return d
}
export async function copyText(t: string) {
  try { await navigator.clipboard.writeText(t); return true } catch { window.prompt('Copy this:', t); return false }
}
