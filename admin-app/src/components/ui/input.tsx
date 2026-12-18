// shadcn/ui Input, Textarea and Label, restyled with the portal's own control tokens (.input in tokens.css).
// NativeSelect stays a real <select> on purpose: phones open their own large picker for it.
import { forwardRef } from 'react'
import { cn } from '../../lib/utils'

export const Input = forwardRef<HTMLInputElement, React.ComponentProps<'input'>>(({ className, type, ...p }, ref) => (
  <input ref={ref} type={type} className={cn('input', type === 'number' || type === 'date' ? 'num' : '', className)} {...p} />
))
Input.displayName = 'Input'
export const Textarea = forwardRef<HTMLTextAreaElement, React.ComponentProps<'textarea'>>(({ className, ...p }, ref) => <textarea ref={ref} className={cn('input', className)} {...p} />)
Textarea.displayName = 'Textarea'
export const NativeSelect = forwardRef<HTMLSelectElement, React.ComponentProps<'select'>>(({ className, ...p }, ref) => <select ref={ref} className={cn('input', className)} {...p} />)
NativeSelect.displayName = 'NativeSelect'
export const Label = ({ className, ...p }: React.ComponentProps<'label'>) => <label className={cn('label', className)} {...p} />
