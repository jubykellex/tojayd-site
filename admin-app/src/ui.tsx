import * as Dialog from '@radix-ui/react-dialog'
import { X } from 'lucide-react'
import { createContext, useCallback, useContext, useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { stageLabel } from './lib/format'

// ---- toasts ----
const ToastCtx = createContext<(msg: string, tone?: 'ok' | 'bad') => void>(() => {})
export const useToast = () => useContext(ToastCtx)
export function ToastProvider({ children }: { children: ReactNode }) {
  const [t, setT] = useState<{ msg: string; tone: 'ok' | 'bad'; k: number } | null>(null)
  const show = useCallback((msg: string, tone: 'ok' | 'bad' = 'ok') => setT({ msg, tone, k: Date.now() }), [])
  useEffect(() => { if (!t) return; const id = setTimeout(() => setT(null), 3800); return () => clearTimeout(id) }, [t])
  return (
    <ToastCtx.Provider value={show}>
      {children}
      <div aria-live="polite" role="status" className="pointer-events-none fixed inset-x-0 bottom-20 z-[70] flex justify-center px-4 md:bottom-6">
        {t && <div key={t.k} className={'pointer-events-auto rounded-[8px] border px-3 py-2 shadow-float ' + (t.tone === 'ok' ? 'border-line-strong bg-ink text-on-ink' : 'border-bad-fg bg-bad-bg text-bad-fg')}>{t.msg}</div>}
      </div>
    </ToastCtx.Provider>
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
  <div className="space-y-2 p-4" aria-busy="true" aria-label="Loading">{Array.from({ length: rows }, (_, i) => <div key={i} className="skeleton h-5" style={{ width: 90 - i * 9 + '%' }} />)}</div>
)
export const ErrorLine = ({ msg }: { msg?: string }) => (msg ? <p role="alert" className="err-text mt-2">{msg}</p> : null)

// ---- form fields ----
export function Field({ label, hint, children }: { label: string; hint?: ReactNode; children: (id: string) => ReactNode }) {
  const id = useId()
  return <div><label htmlFor={id} className="label">{label}</label>{children(id)}{hint && <p className="hint">{hint}</p>}</div>
}
export const TextField = ({ label, hint, ...p }: { label: string; hint?: ReactNode } & React.InputHTMLAttributes<HTMLInputElement>) => (
  <Field label={label} hint={hint}>{id => <input id={id} className={'input ' + (p.type === 'number' ? 'num' : '')} {...p} />}</Field>
)

// ---- pills ----
const STAGE_TONE: Record<string, string> = { new: '', drafted: '', sent: 'pill-info', replied: 'pill-info', qualified: 'pill-ok', hold: 'pill-warn', bounced: 'pill-bad', won: 'pill-ok', lost: 'pill-bad', do_not_contact: 'pill-bad' }
export const StagePill = ({ stage }: { stage: string }) => <span className={'pill ' + (STAGE_TONE[stage] || '')}>{stageLabel(stage)}</span>
export const PriorityPill = ({ p }: { p: string }) => <span className={'pill num ' + (p === 'A' ? 'pill-warn' : '')} title={'Priority ' + p}>{p}</span>
const BOOKING_TONE: Record<string, [string, string]> = { paid: ['pill-ok', 'Paid'], confirmed: ['pill-ok', 'Confirmed'], registered: ['pill-ok', 'Registered'], pending_payment: ['pill-warn', 'Waiting to pay'], payment_link: ['pill-warn', 'Link sent'], hold: ['pill-warn', 'Hold'], refund_due: ['pill-bad', 'Refund due (not confirmed)'] }
export const BookingPill = ({ status }: { status: string }) => { const [c, l] = BOOKING_TONE[status] || ['', status]; return <span className={'pill ' + c}>{l}</span> }

// ---- drawer ----
export function Drawer({ open, onOpenChange, title, description, children }: { open: boolean; onOpenChange: (o: boolean) => void; title: string; description?: string; children: ReactNode }) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[60] bg-ink/30" />
        <Dialog.Content className="fixed inset-y-0 right-0 z-[61] flex w-full max-w-[440px] flex-col border-l border-line-strong bg-raised shadow-float outline-none max-md:max-w-full">
          <div className="flex items-start justify-between gap-3 border-b border-gold/60 px-5 py-4">
            <div><Dialog.Title className="section-title">{title}</Dialog.Title>{description ? <Dialog.Description className="meta mt-1">{description}</Dialog.Description> : <Dialog.Description className="sr-only">{title}</Dialog.Description>}</div>
            <Dialog.Close className="btn btn-quiet btn-icon" aria-label="Close"><X size={16} strokeWidth={1.5} /></Dialog.Close>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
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
