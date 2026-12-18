// shadcn/ui Select over Radix, used for filter bars. Radix items cannot carry an empty value, so "no filter" maps to a sentinel.
import * as S from '@radix-ui/react-select'
import { Check, ChevronDown } from 'lucide-react'
import { cn } from '../../lib/utils'

const ANY = '__any'
export function SelectField({ value, onChange, options, anyLabel, label, className }: { value: string; onChange: (v: string) => void; options: [string, string][]; anyLabel?: string; label: string; className?: string }) {
  return (
    <S.Root value={value === '' && anyLabel ? ANY : value} onValueChange={v => onChange(v === ANY ? '' : v)}>
      <S.Trigger aria-label={label} className={cn('input inline-flex w-auto items-center justify-between gap-2 text-left data-[placeholder]:text-ink-3', className)}>
        <S.Value /><S.Icon><ChevronDown size={14} strokeWidth={1.5} className="text-ink-3" /></S.Icon>
      </S.Trigger>
      <S.Portal>
        <S.Content position="popper" sideOffset={4} className="pop z-[70] max-h-72 min-w-[var(--radix-select-trigger-width)] overflow-hidden rounded-[10px] border border-line-strong bg-raised shadow-float">
          <S.Viewport className="p-1">
            {anyLabel && <Opt value={ANY}>{anyLabel}</Opt>}
            {options.map(([v, l]) => <Opt key={v} value={v}>{l}</Opt>)}
          </S.Viewport>
        </S.Content>
      </S.Portal>
    </S.Root>
  )
}
const Opt = ({ value, children }: { value: string; children: React.ReactNode }) => (
  <S.Item value={value} className="relative flex h-8 cursor-pointer select-none items-center rounded-[6px] pl-8 pr-3 outline-none data-[highlighted]:bg-stone">
    <span className="absolute left-2 flex size-4 items-center justify-center"><S.ItemIndicator><Check size={14} strokeWidth={1.5} /></S.ItemIndicator></span>
    <S.ItemText>{children}</S.ItemText>
  </S.Item>
)
