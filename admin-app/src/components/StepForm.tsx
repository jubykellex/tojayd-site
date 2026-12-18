// Shared bits for short, stepped forms (any form with more than three answers). The form's own state lives in the parent,
// so going back never loses what was typed. Enter on a step moves on; only the last step submits.
import { useCallback, useState, type ReactNode } from 'react'
import { AnimatePresence, m, T } from './motion'

export function useSteps(count: number) {
  const [step, setStep] = useState(1); const [reached, setReached] = useState(1)
  const go = useCallback((n: number) => { if (n >= 1 && n <= count) setStep(n) }, [count])
  const next = useCallback(() => { const k = Math.min(count, step + 1); setStep(k); setReached(r => Math.max(r, k)) }, [count, step])
  const back = useCallback(() => setStep(s => Math.max(1, s - 1)), [])
  const jump = useCallback((n: number) => { setStep(n); setReached(r => Math.max(r, n)) }, [])
  const reset = useCallback(() => { setStep(1); setReached(1) }, [])
  return { step, reached, go, next, back, jump, reset, last: step === count, count }
}

// Fades and rises 6 px between steps (150 ms). Reduced motion keeps the fade only.
export function StepPane({ step, children }: { step: number; children: ReactNode }) {
  return (
    <AnimatePresence mode="wait" initial={false}>
      <m.div key={step} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={T.fast}>{children}</m.div>
    </AnimatePresence>
  )
}

export function StepNav({ onBack, children, hint }: { onBack?: () => void; children: ReactNode; hint?: ReactNode }) {
  return (
    <div className="mt-5 border-t border-line pt-4">
      {hint && <p className="meta mb-3">{hint}</p>}
      <div className="flex items-center justify-between gap-2">
        {onBack ? <button type="button" className="btn" onClick={onBack}>Back</button> : <span />}
        <div className="flex flex-wrap items-center justify-end gap-2">{children}</div>
      </div>
    </div>
  )
}
