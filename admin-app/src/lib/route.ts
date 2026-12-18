import { useEffect, useState } from 'react'

export type Route = { path: string[]; params: URLSearchParams }
const read = (): Route => {
  const raw = location.hash.replace(/^#\/?/, '')
  const [p, q] = raw.split('?')
  return { path: p.split('/').filter(Boolean), params: new URLSearchParams(q || '') }
}
export function useRoute(): Route {
  const [r, setR] = useState(read)
  useEffect(() => { const f = () => setR(read()); window.addEventListener('hashchange', f); return () => window.removeEventListener('hashchange', f) }, [])
  return r
}
export const go = (to: string) => { location.hash = '#/' + to.replace(/^\/+/, '') }
