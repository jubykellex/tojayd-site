// shadcn/ui Table structure (via 21st.dev, MIT), with the DESIGN.md data table specs: 36px sticky header, hairline rows, quiet hover.
import { forwardRef } from 'react'
import { cn } from '../../lib/utils'

export const Table = forwardRef<HTMLTableElement, React.HTMLAttributes<HTMLTableElement> & { wrap?: string }>(({ className, wrap, ...p }, ref) => (
  <div className={cn('relative w-full overflow-auto', wrap)}><table ref={ref} className={cn('w-full caption-bottom border-collapse', className)} {...p} /></div>
))
Table.displayName = 'Table'
export const TableHeader = ({ className, ...p }: React.HTMLAttributes<HTMLTableSectionElement>) => <thead className={cn(className)} {...p} />
export const TableBody = ({ className, ...p }: React.HTMLAttributes<HTMLTableSectionElement>) => <tbody className={cn(className)} {...p} />
export const TableRow = ({ className, ...p }: React.HTMLAttributes<HTMLTableRowElement>) => <tr className={cn('row-hover', className)} {...p} />
export const TableHead = ({ className, ...p }: React.ThHTMLAttributes<HTMLTableCellElement>) => (
  <th className={cn('sticky top-0 h-9 whitespace-nowrap border-b border-line-strong bg-raised px-3 text-left align-middle text-[12px] font-medium leading-4 text-ink-3', className)} {...p} />
)
export const TableCell = ({ className, ...p }: React.TdHTMLAttributes<HTMLTableCellElement>) => <td className={cn('border-b border-line px-3 align-middle', className)} {...p} />
