// shadcn/ui Tooltip over Radix. Fades in at 150 ms; used for the icon-only controls (collapsed rail, table toolbar).
import * as TooltipPrimitive from '@radix-ui/react-tooltip'
import { cn } from '../../lib/utils'

export const TooltipProvider = ({ children }: { children: React.ReactNode }) => <TooltipPrimitive.Provider delayDuration={300} skipDelayDuration={150}>{children}</TooltipPrimitive.Provider>
export function Tooltip({ label, children, side = 'right' }: { label: string; children: React.ReactElement; side?: 'top' | 'right' | 'bottom' | 'left' }) {
  return (
    <TooltipPrimitive.Root>
      <TooltipPrimitive.Trigger asChild>{children}</TooltipPrimitive.Trigger>
      <TooltipPrimitive.Portal>
        <TooltipPrimitive.Content side={side} sideOffset={6} className={cn('pop z-[90] rounded-[6px] bg-ink px-2 py-1 text-[12px] font-medium leading-4 text-on-ink')}>{label}</TooltipPrimitive.Content>
      </TooltipPrimitive.Portal>
    </TooltipPrimitive.Root>
  )
}
