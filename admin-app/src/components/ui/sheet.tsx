// shadcn/ui Sheet (side drawer) over Radix Dialog, animated with Motion. The backdrop fades, the panel slides in from its edge
// and back out, 200 to 240 ms ease-out. With reduced motion the slide is dropped and only the fade remains (MotionConfig).
import * as Dialog from '@radix-ui/react-dialog'
import { X } from 'lucide-react'
import { AnimatePresence, m, T } from '../motion'

export function Sheet({ open, onOpenChange, title, description, children }: { open: boolean; onOpenChange: (o: boolean) => void; title: string; description?: string; children: React.ReactNode }) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <AnimatePresence>
        {open && (
          <Dialog.Portal forceMount>
            <Dialog.Overlay asChild forceMount>
              <m.div key="overlay" className="fixed inset-0 z-[60] bg-ink/30" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={T.base} />
            </Dialog.Overlay>
            <Dialog.Content asChild forceMount>
              <m.div key="panel" initial={{ x: '100%', opacity: 0 }} animate={{ x: 0, opacity: 1 }} exit={{ x: '100%', opacity: 0 }} transition={T.slow}
                className="fixed inset-y-0 right-0 z-[61] flex w-full max-w-[440px] flex-col border-l border-line-strong bg-raised shadow-float outline-none max-md:max-w-full">
                <div className="flex items-start justify-between gap-3 border-b border-gold/60 px-5 py-4">
                  <div><Dialog.Title className="section-title">{title}</Dialog.Title>{description ? <Dialog.Description className="meta mt-1">{description}</Dialog.Description> : <Dialog.Description className="sr-only">{title}</Dialog.Description>}</div>
                  <Dialog.Close className="btn btn-quiet btn-icon" aria-label="Close"><X size={16} strokeWidth={1.5} /></Dialog.Close>
                </div>
                <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>
              </m.div>
            </Dialog.Content>
          </Dialog.Portal>
        )}
      </AnimatePresence>
    </Dialog.Root>
  )
}
