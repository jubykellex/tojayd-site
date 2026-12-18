// shadcn/ui Popover over Radix (column chooser).
import * as PopoverPrimitive from '@radix-ui/react-popover'
import { cn } from '../../lib/utils'

export const Popover = PopoverPrimitive.Root
export const PopoverTrigger = PopoverPrimitive.Trigger
export const PopoverContent = ({ className, align = 'end', sideOffset = 6, ...p }: React.ComponentProps<typeof PopoverPrimitive.Content>) => (
  <PopoverPrimitive.Portal>
    <PopoverPrimitive.Content align={align} sideOffset={sideOffset} className={cn('pop z-[70] w-52 rounded-[10px] border border-line-strong bg-raised p-2 shadow-float outline-none', className)} {...p} />
  </PopoverPrimitive.Portal>
)
