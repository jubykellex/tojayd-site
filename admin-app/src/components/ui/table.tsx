// shadcn/ui Table structure (via 21st.dev, MIT), with the DESIGN.md data table specs: 36px sticky header, hairline rows, quiet hover.
import { forwardRef, useCallback, useEffect, useRef, useState } from 'react'
import { cn } from '../../lib/utils'

// The scroller is a focusable region with a drawn scrollbar (.scroll-x), edge fades and a plain-words hint that appears only while columns are off-screen.
export const Table = forwardRef<HTMLTableElement, React.HTMLAttributes<HTMLTableElement> & { wrap?: string }>(({ className, wrap, ...p }, ref) => {
  const box = useRef<HTMLDivElement>(null)
  const [edge, setEdge] = useState({ left: false, right: false })
  const measure = useCallback(() => {
    const el = box.current; if (!el) return
    setEdge({ left: el.scrollLeft > 2, right: el.scrollLeft + el.clientWidth < el.scrollWidth - 2 })
  }, [])
  useEffect(() => { measure(); const el = box.current; if (!el) return; const ro = new ResizeObserver(measure); ro.observe(el); if (el.firstElementChild) ro.observe(el.firstElementChild); return () => ro.disconnect() }, [measure])
  const fade = (side: 'left' | 'right', on: boolean) => <span aria-hidden className={cn('pointer-events-none absolute inset-y-0 z-10 w-8 transition-opacity duration-200', side === 'left' ? 'left-0' : 'right-0')} style={{ opacity: on ? 1 : 0, background: `linear-gradient(to ${side === 'left' ? 'right' : 'left'}, var(--color-raised), transparent)` }} />
  return (
    <div>
      <div className="relative">
        <div ref={box} onScroll={measure} tabIndex={edge.left || edge.right ? 0 : undefined} role="region" aria-label="Table. Scrolls sideways when columns do not fit." className={cn('scroll-x relative w-full overflow-auto', wrap)}>
          <table ref={ref} className={cn('w-full caption-bottom border-collapse', className)} {...p} />
        </div>
        {fade('left', edge.left)}{fade('right', edge.right)}
      </div>
      {(edge.left || edge.right) && <p className="meta border-t border-line px-3 py-1.5" aria-live="polite">More columns off to the side. Swipe or scroll sideways.</p>}
    </div>
  )
})
Table.displayName = 'Table'
export const TableHeader = ({ className, ...p }: React.HTMLAttributes<HTMLTableSectionElement>) => <thead className={cn(className)} {...p} />
export const TableBody = ({ className, ...p }: React.HTMLAttributes<HTMLTableSectionElement>) => <tbody className={cn(className)} {...p} />
export const TableRow = ({ className, ...p }: React.HTMLAttributes<HTMLTableRowElement>) => <tr className={cn('row-hover', className)} {...p} />
export const TableHead = ({ className, ...p }: React.ThHTMLAttributes<HTMLTableCellElement>) => (
  <th className={cn('sticky top-0 h-9 whitespace-nowrap border-b border-line-strong bg-raised px-3 text-left align-middle text-[12px] font-medium leading-4 text-ink-3', className)} {...p} />
)
export const TableCell = ({ className, ...p }: React.TdHTMLAttributes<HTMLTableCellElement>) => <td className={cn('border-b border-line px-3 align-middle', className)} {...p} />

// Below md the tables are replaced by one stacked card per row (the table is display:none there, so screen readers meet the data once).
export const CardList = ({ label, className, ...p }: React.HTMLAttributes<HTMLUListElement> & { label: string }) => <ul aria-label={label} className={cn('m-0 list-none p-0 md:hidden', className)} {...p} />
export function RecordCard({ onOpen, selected, className, children }: { onOpen?: () => void; selected?: boolean; className?: string; children: React.ReactNode }) {
  const body = 'block w-full min-w-0 break-words px-4 py-3 text-left'
  return (
    <li className={cn('border-b border-line last:border-b-0', selected && 'bg-stone', className)}>
      {onOpen
        ? <div role="button" tabIndex={0} className={cn(body, 'row-hover min-h-11 cursor-pointer')} onClick={onOpen} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpen() } }}>{children}</div>
        : <div className={body}>{children}</div>}
    </li>
  )
}
