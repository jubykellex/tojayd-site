// shadcn/ui Command over cmdk (the palette engine). Footer hints follow the 21st.dev command palette patterns.
import { Command as C } from 'cmdk'
import { Search } from 'lucide-react'
import { cn } from '../../lib/utils'

export const Command = ({ className, ...p }: React.ComponentProps<typeof C>) => <C className={cn(className)} {...p} />
export const CommandInput = ({ className, ...p }: React.ComponentProps<typeof C.Input>) => (
  <div className="flex items-center gap-2 border-b border-line px-3">
    <Search size={16} strokeWidth={1.5} className="shrink-0 text-ink-3" aria-hidden />
    <C.Input className={cn('h-11 w-full bg-transparent outline-none placeholder:text-ink-3', className)} {...p} />
    <span className="kbd" aria-hidden>Esc</span>
  </div>
)
export const CommandList = ({ className, ...p }: React.ComponentProps<typeof C.List>) => <C.List className={cn('max-h-[50vh] overflow-y-auto p-2', className)} {...p} />
export const CommandEmpty = (p: React.ComponentProps<typeof C.Empty>) => <C.Empty className="px-3 py-6 text-ink-3" {...p} />
export const CommandGroup = ({ className, ...p }: React.ComponentProps<typeof C.Group>) => (
  <C.Group className={cn('[&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:pb-1 [&_[cmdk-group-heading]]:pt-2 [&_[cmdk-group-heading]]:text-[12px] [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-ink-3', className)} {...p} />
)
export const CommandItem = ({ className, ...p }: React.ComponentProps<typeof C.Item>) => (
  <C.Item className={cn('flex h-9 cursor-pointer items-center gap-3 rounded-[8px] px-3 transition-colors duration-150 data-[selected=true]:bg-stone', className)} {...p} />
)
export const CommandFooter = () => (
  <div className="flex items-center gap-4 border-t border-line px-3 py-2 meta" aria-hidden>
    <span className="flex items-center gap-1.5"><span className="kbd">↑</span><span className="kbd">↓</span>move</span>
    <span className="flex items-center gap-1.5"><span className="kbd">↵</span>open</span>
  </div>
)
