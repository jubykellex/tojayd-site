// shadcn/ui Badge pattern (cva variants), retoned to the TOJAYD semantic pairs. Never a full pill: 6px radius.
import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from '../../lib/utils'

const badgeVariants = cva('inline-flex min-h-5 items-center gap-1 whitespace-nowrap rounded-[6px] px-2 text-[11px] font-medium leading-[14px]', {
  variants: { tone: { neutral: 'bg-neutral-bg text-neutral-fg', ok: 'bg-ok-bg text-ok-fg', warn: 'bg-warn-bg text-warn-fg', bad: 'bg-bad-bg text-bad-fg', info: 'bg-info-bg text-info-fg' } },
  defaultVariants: { tone: 'neutral' },
})
export type Tone = NonNullable<VariantProps<typeof badgeVariants>['tone']>
export function Badge({ tone, className, ...p }: React.HTMLAttributes<HTMLSpanElement> & VariantProps<typeof badgeVariants>) {
  return <span className={cn(badgeVariants({ tone }), className)} {...p} />
}
