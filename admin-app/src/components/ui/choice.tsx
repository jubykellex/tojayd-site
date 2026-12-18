// A radio group drawn as large tap targets (a choice of four, such as the stay size). Real radio inputs, so keyboard and screen readers work.
import { useId } from 'react'
import { cn } from '../../lib/utils'

export function ChoiceGroup({ legend, value, onChange, options, className }: { legend: string; value: string; onChange: (v: string) => void; options: { value: string; label: string; sub?: string }[]; className?: string }) {
  const name = useId()
  return (
    <fieldset className={cn('m-0 min-w-0 border-0 p-0', className)}>
      <legend className="label">{legend}</legend>
      <div className="grid grid-cols-2 gap-2">
        {options.map(o => (
          <label key={o.value} className={cn('flex min-h-14 cursor-pointer flex-col justify-center rounded-[10px] border px-3 py-2 transition-colors duration-150 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-gold-text',
            value === o.value ? 'border-ink bg-stone' : 'border-line-strong bg-raised hover:bg-subtle')}>
            <input type="radio" name={name} value={o.value} checked={value === o.value} onChange={() => onChange(o.value)} className="sr-only" />
            <span className="font-medium">{o.label}</span>{o.sub && <span className="meta">{o.sub}</span>}
          </label>
        ))}
      </div>
    </fieldset>
  )
}
