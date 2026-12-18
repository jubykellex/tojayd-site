// shadcn/ui DropdownMenu over Radix, trimmed to what the portal uses (radio items for "Move to stage").
import * as M from '@radix-ui/react-dropdown-menu'
import { Check } from 'lucide-react'
import { cn } from '../../lib/utils'

export const DropdownMenu = M.Root
export const DropdownMenuTrigger = M.Trigger
export const DropdownMenuRadioGroup = M.RadioGroup
export const DropdownMenuContent = ({ className, sideOffset = 4, ...p }: React.ComponentProps<typeof M.Content>) => (
  <M.Portal><M.Content sideOffset={sideOffset} className={cn('pop z-[70] min-w-44 rounded-[10px] border border-line-strong bg-raised p-1 shadow-float', className)} {...p} /></M.Portal>
)
const item = 'relative flex h-8 cursor-pointer select-none items-center gap-2 rounded-[6px] pl-8 pr-2 outline-none data-[disabled]:opacity-45 data-[highlighted]:bg-stone'
export const DropdownMenuLabel = ({ className, ...p }: React.ComponentProps<typeof M.Label>) => <M.Label className={cn('px-2 py-1.5 text-[12px] font-medium leading-4 text-ink-3', className)} {...p} />
export const DropdownMenuItem = ({ className, ...p }: React.ComponentProps<typeof M.Item>) => <M.Item className={cn(item, 'pl-2', className)} {...p} />
export const DropdownMenuRadioItem = ({ className, children, ...p }: React.ComponentProps<typeof M.RadioItem>) => (
  <M.RadioItem className={cn(item, className)} {...p}>
    <span className="absolute left-2 flex size-4 items-center justify-center"><M.ItemIndicator><Check size={14} strokeWidth={1.5} /></M.ItemIndicator></span>{children}
  </M.RadioItem>
)
export const DropdownMenuSeparator = ({ className, ...p }: React.ComponentProps<typeof M.Separator>) => <M.Separator className={cn('-mx-1 my-1 h-px bg-line', className)} {...p} />
