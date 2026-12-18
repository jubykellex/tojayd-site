import { useState } from 'react'
import { explain, post } from '../lib/api'
import { ErrorLine } from '../ui'

export function Login({ onDone, notice }: { onDone: () => void; notice?: string }) {
  const [pw, setPw] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string>()
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setErr(undefined)
    try { await post({ action: 'login', password: pw }); setPw(''); onDone() }
    catch (x) { setErr(explain(x)) } finally { setBusy(false) }
  }
  return (
    <div className="flex min-h-full items-center justify-center px-4 py-10">
      <div className="w-full max-w-sm">
        <img src="/logo/lockup-plum.png" alt="TOJAYD" width={509} height={112} className="mb-6 h-8 w-auto" />
        <div className="mb-5 border-b border-gold/60 pb-4"><h1 className="page-title">Admin sign-in</h1><p className="meta mt-1">Owner access only.</p></div>
        <form onSubmit={submit} className="panel space-y-4 p-5">
          <input type="text" name="username" value="owner" autoComplete="username" readOnly tabIndex={-1} aria-hidden="true" className="sr-only" />
          <div><label htmlFor="pw" className="label">Password</label><input id="pw" name="password" type="password" autoComplete="current-password" enterKeyHint="go" autoCapitalize="off" autoCorrect="off" spellCheck={false} required autoFocus value={pw} onChange={e => setPw(e.target.value)} className="input min-h-11 text-base" /></div>
          <button className="btn btn-primary min-h-11 w-full" disabled={busy || !pw}>{busy ? 'Checking' : 'Open admin'}</button>
          <ErrorLine msg={err || notice} />
        </form>
      </div>
    </div>
  )
}
