// shadcn/ui Tabs over Radix: brass underline marks the active tab. Roving focus and arrow keys come from Radix.
import * as T from '@radix-ui/react-tabs'
import { cn } from '../../lib/utils'

export const Tabs = T.Root
export const TabsList = ({ className, ...p }: React.ComponentProps<typeof T.List>) => <T.List className={cn('mb-4 flex gap-1 overflow-x-auto border-b border-line', className)} {...p} />
export const TabsTrigger = ({ className, ...p }: React.ComponentProps<typeof T.Trigger>) => (
  <T.Trigger className={cn('-mb-px h-9 shrink-0 border-b-2 border-transparent px-3 font-medium text-ink-2 transition-colors duration-150 hover:text-ink data-[state=active]:border-gold data-[state=active]:font-semibold data-[state=active]:text-ink', className)} {...p} />
)
export const TabsContent = ({ className, ...p }: React.ComponentProps<typeof T.Content>) => <T.Content className={cn('outline-none focus-visible:outline-2', className)} {...p} />
