// shadcn/ui Dialog over Radix, animated with Motion: the backdrop fades, the card fades and rises 8 px (150 to 200 ms).
// Used for confirmations, naming a saved view and the command palette. Centred with a flex wrapper, not a translate,
// because Motion owns the transform.
import * as Dialog from '@radix-ui/react-dialog'
import { AnimatePresence, m, T } from '../motion'
import { cn } from '../../lib/utils'

export function Modal({ open, onOpenChange, title, description, children, className, top = '14vh', hideTitle }: { open: boolean; onOpenChange: (o: boolean) => void; title: string; description?: string; children: React.ReactNode; className?: string; top?: string; hideTitle?: boolean }) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <AnimatePresence>
        {open && (
          <Dialog.Portal forceMount>
            <Dialog.Overlay asChild forceMount>
              <m.div key="overlay" className="fixed inset-0 z-[80] bg-ink/30" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={T.base} />
            </Dialog.Overlay>
            <div className="pointer-events-none fixed inset-0 z-[81] flex items-start justify-center px-3" style={{ paddingTop: top }}>
              <Dialog.Content asChild forceMount>
                <m.div key="card" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 8 }} transition={T.fast}
                  className={cn('pointer-events-auto w-full max-w-[440px] overflow-hidden rounded-[12px] border border-line-strong bg-raised shadow-float outline-none', className)}>
                  <Dialog.Title className={hideTitle ? 'sr-only' : 'section-title px-5 pt-4'}>{title}</Dialog.Title>
                  {description ? <Dialog.Description className={hideTitle ? 'sr-only' : 'meta px-5 pt-1'}>{description}</Dialog.Description> : <Dialog.Description className="sr-only">{title}</Dialog.Description>}
                  {children}
                </m.div>
              </Dialog.Content>
            </div>
          </Dialog.Portal>
        )}
      </AnimatePresence>
    </Dialog.Root>
  )
}
