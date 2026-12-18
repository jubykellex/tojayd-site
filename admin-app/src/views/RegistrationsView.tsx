// The guest registration tools of the old /admin/ page, kept whole: invite links, ID viewing, countersigning, signed PDF,
// deleting ID copies, cancelling a link, website bookings, payment links, the test email and the calendar link for the platforms.
import { useEffect, useRef, useState } from 'react'
import { ApiError, explain, fetchBlobUrl, get, post } from '../lib/api'
import { day, ngn, STAY, when } from '../lib/format'
import type { Invite, WebBooking } from '../lib/types'
import { BookingPill, Empty, ErrorLine, Field, PageHeader, Panel, PanelHead, Skeleton, TextField, copyText, useAsync, useToast } from '../ui'

const OWNER = 'Oluwafunke Aderinde'
const STATUS: Record<string, [string, string]> = { sent: ['', 'Waiting for guest'], submitted: ['pill-warn', 'Signed by guest'], verified: ['pill-ok', 'Countersigned'], cancelled: ['pill-bad', 'Cancelled'] }
const FILE_LABEL: Record<string, string> = { photo_id: 'Photo ID', passport: 'Passport photo page', visa: 'Visa or permit', selfie: 'Selfie', employment: 'Company letter', other: 'Other' }
const guestLink = (token: string) => location.origin + '/guest-details/?b=' + token

function waLink(phone: string, link: string, name: string, stay: string, a: string, b: string) {
  const text = `Hello${name ? ' ' + name.split(' ')[0] : ''}, thank you for booking Tojayd Stays (${STAY[stay]}, ${day(a)} to ${day(b)}).\n\nBefore check-in, please fill in your guest details, upload your ID and sign here. It takes about 5 minutes:\n${link}\n\nWe send the address and door code the day before you arrive, once this is done. Any questions, just reply here.`
  return 'https://wa.me/' + phone.replace(/\D/g, '') + '?text=' + encodeURIComponent(text)
}
const Kv = ({ rows }: { rows: [string, unknown][] }) => (
  <dl className="grid gap-x-4 gap-y-1 sm:grid-cols-[minmax(130px,30%)_1fr]">
    {rows.filter(([, v]) => v !== '' && v != null && v !== false).map(([k, v]) => <div key={k} className="contents"><dt className="text-ink-3">{k}</dt><dd className="whitespace-pre-wrap break-words">{String(v)}</dd></div>)}
  </dl>
)

export function Registrations({ params }: { params: URLSearchParams }) {
  const [tab, setTab] = useState<'list' | 'new' | 'web'>((params.get('tab') as any) || 'list')
  useEffect(() => { const t = params.get('tab'); if (t === 'new' || t === 'web' || t === 'list') setTab(t) }, [params])
  return (
    <>
      <PageHeader title="Guest registrations" sub="Guest details, ID uploads and signatures. Guests still register on the guest details page." />
      <div role="tablist" className="mb-4 flex gap-1 border-b border-line">
        {([['list', 'Registrations'], ['new', 'New booking link'], ['web', 'Website bookings']] as const).map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={'-mb-px h-9 border-b-2 px-3 ' + (tab === k ? 'border-gold font-semibold' : 'border-transparent text-ink-2')}>{l}</button>)}
      </div>
      {tab === 'list' ? <List /> : tab === 'new' ? <NewLink /> : <Web />}
    </>
  )
}

function List() {
  const list = useAsync(() => get<{ invites: Invite[] }>('action=list'), [])
  const [sel, setSel] = useState<number | null>(null)
  return (
    <>
      <Panel className="overflow-hidden">
        {list.loading && !list.data ? <Skeleton rows={5} /> : list.error ? <div className="p-4"><ErrorLine msg="Could not load registrations." /></div> : !list.data?.invites.length ? <Empty title="No registrations yet">Use New booking link to send one.</Empty> : (
          <div className="overflow-x-auto"><table className="w-full min-w-[640px] border-collapse">
            <thead><tr><th className="th">Ref</th><th className="th">Guest</th><th className="th">Stay</th><th className="th">Dates</th><th className="th">Status</th><th className="th">ID</th></tr></thead>
            <tbody>{list.data.invites.map(i => (
              <tr key={i.id} tabIndex={0} className={'row-hover h-12 cursor-pointer ' + (sel === i.id ? 'bg-stone' : '')} onClick={() => setSel(i.id)} onKeyDown={e => e.key === 'Enter' && setSel(i.id)}>
                <td className="td num">TJ-{i.id}</td><td className="td">{i.guest_name || i.guest_name_hint || '(not filled in)'}{i.long && <span className="meta block">Long stay</span>}{i.overlap_flag && <span className="meta block font-semibold text-gold-text">Overlap: check</span>}</td><td className="td">{STAY[i.stay_option]}</td>
                <td className="td num">{day(i.check_in)} to {day(i.check_out)}</td><td className="td"><span className={'pill ' + STATUS[i.status][0]}>{STATUS[i.status][1]}</span></td><td className="td">{i.ids_deleted_at ? 'Deleted' : i.files + (i.files === 1 ? ' file' : ' files')}</td></tr>))}</tbody>
          </table></div>)}
      </Panel>
      {sel && <Detail key={sel} id={sel} onChanged={list.reload} />}
    </>
  )
}

function Thumb({ file }: { file: { id: number; kind: string; mime: string; size: number } }) {
  const [url, setUrl] = useState<string>(); const [bad, setBad] = useState(false); const made = useRef<string | undefined>(undefined)
  useEffect(() => { fetchBlobUrl(file.id).then(u => { made.current = u; setUrl(u) }, () => setBad(true)); return () => { if (made.current) URL.revokeObjectURL(made.current) } }, [file.id])
  return (
    <figure className="m-0 w-[200px]">
      <div className="flex h-[150px] w-[200px] items-center justify-center overflow-hidden rounded-[8px] border border-line bg-stone">
        {bad ? <span className="meta">Could not load</span> : !url ? <span className="meta">Loading</span> : file.mime === 'application/pdf' ? <a className="btn" href={url} target="_blank" rel="noopener noreferrer">Open PDF</a> : <a href={url} target="_blank" rel="noopener noreferrer"><img src={url} alt="Uploaded document" className="h-[150px] w-[200px] object-cover" /></a>}
      </div>
      <figcaption className="meta mt-1">{FILE_LABEL[file.kind] || file.kind}, <span className="num">{Math.round(file.size / 1024)} KB</span></figcaption>
    </figure>
  )
}

function Detail({ id, onChanged }: { id: number; onChanged: () => void }) {
  const toast = useToast()
  const d = useAsync(() => get<{ invite: any; files: { id: number; kind: string; mime: string; size: number }[] }>('action=get&id=' + id), [id])
  const [err, setErr] = useState<string>(); const [busy, setBusy] = useState(false)
  if (d.loading && !d.data) return <Panel className="mt-4"><Skeleton rows={4} /></Panel>
  if (!d.data) return <Panel className="mt-4"><div className="p-4"><ErrorLine msg="Could not load this registration." /></div></Panel>
  const i = d.data.invite, det = i.details || {}, link = guestLink(i.token), files = d.data.files
  const run = async (action: string, ask: string) => {
    if (!confirm(ask)) return; setBusy(true); setErr(undefined)
    try { await post({ action, id, name: OWNER }); toast('Done'); d.reload(); onChanged() } catch (x) { setErr(explain(x)) } finally { setBusy(false) }
  }
  const st = STATUS[i.status]
  return (
    <div className="mt-4 space-y-4">
      <h2 className="section-title flex flex-wrap items-center gap-2">TJ-{i.id}: {det.name || i.guest_name_hint || 'Guest'} <span className={'pill ' + st[0]}>{st[1]}</span></h2>
      {det.overlap_flag && (
        <Panel className="space-y-1 border-l-2 border-l-gold p-4">
          <h3 className="section-title" role="status">Check for a double booking</h3>
          <p>{det.overlap_note || 'These dates overlap a booking that is already paid or confirmed.'}</p>
          <p className="meta">Compare the dates with the website bookings tab and the platform calendars, then decide which stay stands.</p>
        </Panel>)}
      <Panel className="space-y-3 p-4">
        <Kv rows={[['Stay', STAY[i.stay_option]], ['Dates', day(i.check_in) + ' to ' + day(i.check_out)], ['Booked via', i.channel + (i.agent_code ? ' (' + i.agent_code + ')' : '')], ['Total fee', i.fee_text], ['Deposit', i.deposit_text], ['Payment', i.payment_text], ['Guest link', link]]} />
        <div className="flex flex-wrap gap-2">
          <button className="btn" onClick={async () => { await copyText(link); toast('Link copied') }}>Copy guest link</button>
          {i.guest_phone_hint && i.status === 'sent' && <a className="btn" target="_blank" rel="noopener noreferrer" href={waLink(i.guest_phone_hint, link, i.guest_name_hint || '', i.stay_option, i.check_in, i.check_out)}>Send link on WhatsApp</a>}
        </div>
      </Panel>
      {(i.status === 'submitted' || i.status === 'verified') && (
        <Panel className="space-y-4 p-4">
          <div><h3 className="section-title mb-2">Lead guest</h3><Kv rows={[['Full name', det.name], ['Nigerian', det.ng === 'yes' ? 'Yes' : 'No'], ['Nationality', det.nationality], ['Date of birth', day(det.dob)], ['WhatsApp', det.phone], ['Email', det.email], ['Home address', det.address]]} /></div>
          <div><h3 className="section-title mb-2">Who is staying</h3><Kv rows={[['Adults', det.adults], ['Children', det.children], ['Other guests', det.others], ['Day visitors', det.visitors === 'yes' ? 'Yes: ' + det.visitorsWho : 'No'], ['Car', det.car]]} /></div>
          <div><h3 className="section-title mb-2">Purpose</h3><Kv rows={[['Purpose', det.purpose === 'Other' ? 'Other: ' + det.purposeOther : det.purpose], ['Company', det.company], ['Visited Nigeria before', det.ng === 'no' ? (det.been === 'yes' ? 'Yes' : 'No') : ''], ['Paying', det.payer], ['Payer name', det.payerName], ['Job', det.job], ['Proof of employment', det.proof ? 'Can provide' : '']]} /></div>
          <div><h3 className="section-title mb-2">Emergency contact</h3><Kv rows={[['Name', det.ecName], ['Phone', det.ecPhone]]} /></div>
          <div><h3 className="section-title mb-2">Signed</h3><Kv rows={[['Guest signed', i.signed_name + ', ' + when(i.signed_at)], ['Device address', i.signed_ip], ['Owner countersigned', i.owner_signed_name ? i.owner_signed_name + ', ' + when(i.owner_signed_at) : 'Not yet'], ['ID on WhatsApp instead', det.idOnWhatsApp ? 'Yes, check the chat' : '']]} /></div>
        </Panel>)}
      <Panel className="p-4">
        <h3 className="section-title mb-3">ID documents</h3>
        {i.ids_deleted_at ? <p className="meta">Deleted {when(i.ids_deleted_at)}.</p> : files.length ? <div className="flex flex-wrap gap-4">{files.map(f => <Thumb key={f.id} file={f} />)}</div> : <p className="meta">None uploaded.</p>}
      </Panel>
      <div className="flex flex-wrap gap-2">
        {(i.status === 'submitted' || i.status === 'verified') && <a className="btn btn-primary" href={'/api/document/?b=' + i.token} target="_blank" rel="noopener noreferrer">Signed PDF</a>}
        {(i.status === 'submitted' || i.status === 'verified') && <a className="btn" href={'/api/document/?b=' + i.token + '&dl=1'}>Download PDF</a>}
        {i.status === 'submitted' && <button className="btn btn-primary" disabled={busy} onClick={() => run('countersign', `Countersign this agreement as ${OWNER}? This marks the guest as checked.`)}>Countersign as {OWNER}</button>}
        {!i.ids_deleted_at && files.length > 0 && <button className="btn" disabled={busy} onClick={() => run('delete_ids', 'Delete the ID copies for this guest now? This cannot be undone.')}>Delete ID copies</button>}
        {i.status !== 'cancelled' && i.status !== 'verified' && <button className="btn" disabled={busy} onClick={() => run('cancel', 'Cancel this link? The guest will no longer be able to use it, and any uploads are deleted.')}>Cancel this link</button>}
      </div>
      <ErrorLine msg={err} />
    </div>
  )
}

function NewLink() {
  const [f, setF] = useState({ stay: 'entire', channel: 'direct', agent: '', checkIn: '', checkOut: '', guestName: '', guestPhone: '', fee: '', deposit: '', payment: '' })
  const [out, setOut] = useState<{ id: number; token: string } | null>(null); const [err, setErr] = useState<string>(); const toast = useToast()
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF(s => ({ ...s, [k]: e.target.value }))
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setErr(undefined)
    if (f.checkOut <= f.checkIn) return setErr('Departure must be after arrival.')
    try { setOut(await post<{ id: number; token: string }>({ action: 'create', ...f })) } catch (x) { setErr(explain(x)) }
  }
  const link = out ? guestLink(out.token) : ''
  return (
    <div className="grid items-start gap-4 lg:grid-cols-[1fr_360px]">
      <form onSubmit={submit} className="panel space-y-4 p-4">
        <p className="meta">Fill in the stay, then send the link to the guest. They fill in their details, upload ID and sign online.</p>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Stay">{id => <select id={id} className="input" value={f.stay} onChange={set('stay')}>{Object.entries(STAY).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>}</Field>
          <Field label="Booked via">{id => <select id={id} className="input" value={f.channel} onChange={set('channel')}><option value="direct">Direct</option><option value="airbnb">Airbnb</option><option value="booking">Booking.com</option><option value="agent">Agent</option></select>}</Field>
          <TextField label="Arrival" type="date" value={f.checkIn} onChange={set('checkIn')} required />
          <TextField label="Departure" type="date" value={f.checkOut} onChange={set('checkOut')} required />
          <TextField label="Agent code" value={f.agent} onChange={set('agent')} />
          <TextField label="Guest name (as you know it)" value={f.guestName} onChange={set('guestName')} />
          <TextField label="Guest WhatsApp, with country code" type="tel" value={f.guestPhone} onChange={set('guestPhone')} placeholder="+86 …" />
          <TextField label="Total fee" value={f.fee} onChange={set('fee')} placeholder="e.g. ₦12,600,000" />
          <TextField label="Caution deposit" value={f.deposit} onChange={set('deposit')} placeholder="e.g. ₦100,000" />
          <TextField label="Payment schedule (long stays)" value={f.payment} onChange={set('payment')} placeholder="e.g. In full before arrival" />
        </div>
        <ErrorLine msg={err} /><button className="btn btn-primary">Create link</button>
      </form>
      {out && <Panel className="space-y-3 p-4"><h3 className="section-title">Link for TJ-{out.id}</h3><p className="num break-all rounded-[8px] bg-stone p-3">{link}</p>
        <div className="flex flex-wrap gap-2"><button className="btn" onClick={async () => { await copyText(link); toast('Link copied') }}>Copy link</button>
          {f.guestPhone && <a className="btn btn-primary" target="_blank" rel="noopener noreferrer" href={waLink(f.guestPhone, link, f.guestName, f.stay, f.checkIn, f.checkOut)}>Send on WhatsApp</a>}</div>
        <p className="meta">WhatsApp opens with the message written. Nothing is sent until you press Send.</p></Panel>}
    </div>
  )
}

function Web() {
  const toast = useToast()
  const data = useAsync(() => get<{ bookings: WebBooking[]; calendar: string }>('action=bookings'), [])
  const [mail, setMail] = useState(''); const [mailOut, setMailOut] = useState<string>()
  const [pl, setPl] = useState({ stay: 'entire', name: '', checkIn: '', checkOut: '', amountNgn: '', note: '' }); const [plOut, setPlOut] = useState<string>(); const [plErr, setPlErr] = useState<string>()
  async function sendMail(e: React.FormEvent) { e.preventDefault(); setMailOut('Sending')
    try { const j = await post<{ ok: boolean; to: string; from: string; error?: string }>({ action: 'test_email', to: mail }); setMailOut(j.ok ? `Sent to ${j.to} from ${j.from}. Check the inbox and spam.` : 'Not sent: ' + j.error) } catch (x) { setMailOut('Not sent: ' + explain(x)) } }
  async function makeLink(e: React.FormEvent) { e.preventDefault(); setPlErr(undefined)
    try { const j = await post<{ url: string }>({ action: 'paylink', ...pl }); setPlOut(j.url); data.reload() } catch (x) { setPlErr(x instanceof ApiError && x.code === 'bad_amount' ? 'Check the amount.' : explain(x)) } }
  return (
    <div className="space-y-4">
      <Panel className="overflow-hidden">
        <PanelHead title="Website bookings" right={<span className="meta">Waiting to pay holds the dates for 30 minutes.</span>} />
        {data.loading && !data.data ? <Skeleton /> : !data.data?.bookings.length ? <Empty title="No website bookings yet" /> : (
          <div className="overflow-x-auto"><table className="w-full min-w-[720px] border-collapse"><thead><tr><th className="th">Ref</th><th className="th">Guest</th><th className="th">Stay</th><th className="th">Dates</th><th className="th">Status</th><th className="th text-right">Amount</th></tr></thead>
            <tbody>{data.data.bookings.map(b => (
              <tr key={b.id} className="align-top"><td className="td py-2 num">{b.pay_ref || '(link)'}{b.link_token && b.status !== 'paid' && <span className="meta num block break-all">{location.origin + '/pay/?b=' + b.link_token}</span>}</td>
                <td className="td py-2">{b.guest_name}<span className="meta block">{b.email} {b.phone}</span></td><td className="td py-2">{STAY[b.stay_option]}</td><td className="td py-2 num">{day(b.check_in)} to {day(b.check_out)}</td>
                <td className="td py-2"><BookingPill status={b.status} />{/TEST PRICE/.test(b.notes || '') && <span className="meta block">TEST PRICE (preview)</span>}{b.status === 'refund_due' && /CHECK:/.test(b.notes || '') && <span className="meta block">Calendar feed down: check calendars, then confirm or refund</span>}</td><td className="td py-2 text-right num">{ngn(b.amount)}{b.paid_at && <span className="meta block">{when(b.paid_at)}</span>}</td></tr>))}</tbody></table></div>)}
      </Panel>
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel><PanelHead title="Calendar link for Airbnb, Booking.com and Vrbo" />
          <div className="space-y-3 p-4"><p className="meta">Import this link once on each platform, so a website booking blocks those dates there too. Keep it private.</p>
            <p className="num break-all rounded-[8px] bg-stone p-3">{data.data?.calendar ?? 'Loading'}</p>
            <button className="btn" disabled={!data.data} onClick={async () => { await copyText(data.data!.calendar); toast('Calendar link copied') }}>Copy calendar link</button></div></Panel>
        <Panel><PanelHead title="Send a test email" />
          <form onSubmit={sendMail} className="space-y-3 p-4"><TextField label="Send to (leave empty for the business inbox)" type="email" value={mail} onChange={e => setMail(e.target.value)} /><button className="btn">Send test email</button>{mailOut && <p role="status" className="meta">{mailOut}</p>}</form></Panel>
      </div>
      <Panel><PanelHead title="Create a payment link for an agreed amount" />
        <form onSubmit={makeLink} className="space-y-4 p-4"><p className="meta">For a corporate or long-stay rate, or a platform guest paying at the property. For a held booking with commission and the net floor check, use Manual booking.</p>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Stay">{id => <select id={id} className="input" value={pl.stay} onChange={e => setPl({ ...pl, stay: e.target.value })}>{Object.entries(STAY).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>}</Field>
            <TextField label="Guest name" value={pl.name} onChange={e => setPl({ ...pl, name: e.target.value })} />
            <TextField label="Amount in naira" type="number" min={100} value={pl.amountNgn} onChange={e => setPl({ ...pl, amountNgn: e.target.value })} required />
            <TextField label="Check-in" type="date" value={pl.checkIn} onChange={e => setPl({ ...pl, checkIn: e.target.value })} required />
            <TextField label="Check-out" type="date" value={pl.checkOut} onChange={e => setPl({ ...pl, checkOut: e.target.value })} required />
            <TextField label="Note the guest sees (optional)" value={pl.note} maxLength={200} onChange={e => setPl({ ...pl, note: e.target.value })} />
          </div>
          <ErrorLine msg={plErr} /><button className="btn btn-primary">Create payment link</button>
          {plOut && <div className="flex flex-wrap items-center gap-2"><span className="num break-all">{plOut}</span><button type="button" className="btn" onClick={async () => { await copyText(plOut); toast('Link copied') }}>Copy link</button></div>}
        </form></Panel>
    </div>
  )
}
