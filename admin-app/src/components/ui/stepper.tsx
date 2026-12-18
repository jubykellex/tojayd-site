// Stepper after the Origin UI "progress" stepper (21st.dev, MIT): a segmented bar plus "Step N of M".
// Segments are real buttons, so a person can go back to any step they have already reached without losing what they typed.
import { cn } from '../../lib/utils'

export function Stepper({ steps, current, reached, onStep, className }: { steps: string[]; current: number; reached: number; onStep: (n: number) => void; className?: string }) {
  return (
    <nav aria-label="Progress" className={cn('space-y-2', className)}>
      <p className="flex items-baseline justify-between gap-3" aria-live="polite">
        <span className="num font-medium text-ink-2">Step {current} of {steps.length}</span>
        <span className="font-semibold">{steps[current - 1]}</span>
      </p>
      <ol className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${steps.length}, minmax(0, 1fr))` }}>
        {steps.map((s, i) => {
          const n = i + 1, done = n < current, here = n === current, can = n <= reached
          return (
            <li key={s}>
              <button type="button" disabled={!can} onClick={() => onStep(n)} aria-current={here ? 'step' : undefined} aria-label={`Step ${n} of ${steps.length}: ${s}${done ? ', done' : ''}`}
                className="group block w-full text-left disabled:cursor-not-allowed">
                <span className={cn('block h-1.5 rounded-[3px] transition-colors duration-200', here ? 'bg-ink' : done ? 'bg-gold' : 'bg-stone-2')} />
                <span className={cn('mt-1.5 hidden truncate text-[12px] font-medium leading-4 sm:block', here ? 'text-ink' : can ? 'text-ink-2' : 'text-ink-3')}>{s}</span>
              </button>
            </li>
          )
        })}
      </ol>
    </nav>
  )
}
