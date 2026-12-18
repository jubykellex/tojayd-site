import { AnimatePresence, LazyMotion, MotionConfig } from 'motion/react'
import type { ReactNode } from 'react'

export { AnimatePresence }
export * as m from 'motion/react-m'

// One ease-out curve and three durations (seconds) for the whole portal. All within 150 to 300 ms.
export const EASE = [0.16, 1, 0.3, 1] as const
export const T = { fast: { duration: 0.15, ease: EASE }, base: { duration: 0.2, ease: EASE }, slow: { duration: 0.24, ease: EASE } }

// LazyMotion with the small DOM feature set, fetched after first paint, keeps Motion out of the entry chunk.
// reducedMotion="user": when the OS asks for less motion, transforms (slide, rise, scale) snap and only opacity still fades.
export function MotionRoot({ children }: { children: ReactNode }) {
  return <LazyMotion features={() => import('./motion-features').then(r => r.default)} strict><MotionConfig reducedMotion="user">{children}</MotionConfig></LazyMotion>
}
