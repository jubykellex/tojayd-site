import { clsx, type ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'

// shadcn/ui helper: merge conditional class names, letting later Tailwind classes win.
export const cn = (...inputs: ClassValue[]) => twMerge(clsx(inputs))
