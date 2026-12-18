import { AlertTriangle, Check, Copy, ExternalLink, RefreshCw, X } from 'lucide-react'
import { StepNav, StepPane, useSteps } from '../components/StepForm'
import { ChoiceGroup } from '../components/ui/choice'
import { Stepper } from '../components/ui/stepper'
import { Badge } from '../components/ui/badge'
import { Textarea } from '../components/ui/input'
import { useEffect, useMemo, useState } from 'react'
import { ApiError, explain, get, post } from '../lib/api'
import { addDays, day, ngn, STAY, STAY_GUESTS, todayIso } from '../lib/format'
import type { Availability, Check as CheckT, Evaluation, Lead, Session } from '../lib/types'
import { BookingPill, Drawer, ErrorLine, Field, PageHeader, Panel, PanelHead, TextField, copyText, useDebounced, useToast } from '../ui'

type Created = { booking: { id: number; token: string; url: string; status: string; holdMinutes: number; chargeNgn: number; includesDeposit: boolean }; evaluation: Evaluation; payment: { mode: 'test' | 'live' | 'off'; ready: boolean } }
const pct = (bps?: number) => (bps ? bps / 100 + '%' : '0%')
const first = (n: string) => n.trim().split(/\s+/)[0] || 'there'
const BIZ = '0707 006 9822'

const TEMPLATES: Record<string, { label: string; build: (c: { name: string; stay: string; a: string; b: string; nights: number; room: string; deposit: string; includeDeposit: boolean; total: string; available: boolean | null; url: string; charge: string; hold: number }) => string }> = {
  quote: { label: 'Quote and availability', build: c => `Hello ${first(c.name)}, ${c.available === true ? `the ${c.stay} is free from ${c.a} to ${c.b}` : `here is a quote for the ${c.stay} from ${c.a} to ${c.b}`} (${c.nights} nights).${c.available === null ? ' I am still confirming that these dates are free and will come back to you.' : ''}\n\nRoom total: ${c.room}\nRefundable deposit: ${c.deposit}, ${c.includeDeposit ? 'included in the payment link' : 'paid separately'}.${c.includeDeposit ? `\nTotal to pay: ${c.total}` : ''}\n\nQuiet day and night, with 24/7 solar power. Reply here to go ahead, or call ${BIZ}.` },
  link: { label: 'Payment link', build: c => `Hello ${first(c.name)}, here is your payment link for the ${c.stay}, ${c.a} to ${c.b}:\n${c.url || '[create the booking first to get the link]'}\n\nAmount: ${c.charge}. We hold the dates for ${Math.round(c.hold / 60 * 10) / 10} hours while you pay. Questions? ${BIZ}.` },
  confirmed: { label: 'Stay confirmed', build: c => `Hello ${first(c.name)}, your payment has reached us and your stay is confirmed: ${c.stay}, ${c.a} to ${c.b}.\n\nCheck-in is from 2pm and check-out by 11am. We send the address and the self check-in keypad details the day before you arrive.` },
  before: { label: 'Day before check-in', build: c => `Hello ${first(c.name)}, see you tomorrow. Check-in is from 2pm, with self check-in on a keypad.\n\nAddress: {{address}}\n\nAny problem on the way, message ${BIZ}.` },
}

const STEPS = ['Guest and stay', 'Price and commission', 'Payment link', 'WhatsApp message']

export function Booking({ params, session }: { params: URLSearchParams; session: Session }) {
  const toast = useToast()
  const leadId = Number(params.get('lead')) || null
  const [f, setF] = useState({ guestName: '', guestPhone: '', guestEmail: '', stay: 'entire', checkIn: addDays(todayIso(), 14), checkOut: addDays(todayIso(), 17), guests: '2', agentCode: '', custom: false, customRoomTotalNgn: '', minNightsOverrideReason: '', floorOverrideReason: '', availabilityOverrideReason: '', holdMinutes: '120', includeDeposit: false })
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF(s => ({ ...s, [k]: e.target.type === 'checkbox' ? (e.target as HTMLInputElement).checked : e.target.value }))
  const [ev, setEv] = useState<Evaluation | null>(null); const [avRaw, setAvRaw] = useState<(Availability & { checkIn: string; checkOut: string }) | null>(null); const [evErr, setEvErr] = useState<string>()
  const [created, setCreated] = useState<Created | null>(null); const [err, setErr] = useState<string>(); const [busy, setBusy] = useState(false)
  const [paid, setPaid] = useState<boolean | null>(null); const [needOverride, setNeedOverride] = useState(false)
  const [sum, setSum] = useState(false)
  const s = useSteps(STEPS.length)

  // Opening from a lead's WhatsApp button lands straight on the message step.
  useEffect(() => { if (params.get('compose') === '1') s.jump(4) }, [params]) // eslint-disable-line react-hooks/exhaustive-deps
  // Prefill from a lead record.
  useEffect(() => { if (!leadId) return
    get<{ record: Lead }>(`action=crm_record&type=lead&id=${leadId}`).then(r => setF(v => ({ ...v, guestName: r.record.contact?.name ?? v.guestName, guestPhone: r.record.contact?.phone ?? '', guestEmail: r.record.contact?.email ?? '' }))).catch(() => {})
  }, [leadId])

  const payload = useMemo(() => ({
    stay: f.stay, checkIn: f.checkIn, checkOut: f.checkOut, guests: Number(f.guests) || 1, guestPhone: f.guestPhone, guestEmail: f.guestEmail, agentCode: f.agentCode.trim(),
    customRoomTotalNgn: f.custom && f.customRoomTotalNgn ? Number(f.customRoomTotalNgn) : null, floorOverrideReason: f.floorOverrideReason, minNightsOverrideReason: f.minNightsOverrideReason,
  }), [f.stay, f.checkIn, f.checkOut, f.guests, f.guestPhone, f.guestEmail, f.agentCode, f.custom, f.customRoomTotalNgn, f.floorOverrideReason, f.minNightsOverrideReason])
  const debounced = useDebounced(payload, 350)
  useEffect(() => {
    let live = true; setEvErr(undefined)
    post<{ evaluation: Evaluation; availability: Availability | null }>({ action: 'quote_calc', ...debounced }).then(r => { if (live) { setEv(r.evaluation); setAvRaw(r.availability && { ...r.availability, checkIn: debounced.checkIn, checkOut: debounced.checkOut }) } }, x => live && setEvErr(explain(x)))
    return () => { live = false }
  }, [debounced])

  async function create() {
    setBusy(true); setErr(undefined)
    try {
      const r = await post<Created>({ action: 'manual_booking_create', ...payload, guestName: f.guestName, holdMinutes: Number(f.holdMinutes) || 120, includeDeposit: f.includeDeposit, leadId, availabilityOverrideReason: needOverride ? f.availabilityOverrideReason : '' })
      setCreated(r); setPaid(false); toast('Booking held and payment link ready')
      setTimeout(() => document.getElementById('paylink')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50)
    } catch (x) { setErr(explain(x)); if (x instanceof ApiError && x.code === 'availability_unconfirmed') setNeedOverride(true); if (x instanceof ApiError && x.data.evaluation) setEv(x.data.evaluation) } finally { setBusy(false) }
  }
  async function refreshStatus() { if (!created) return; try { const r = await get<{ paid: boolean }>(`action=booking_status&id=${created.booking.id}`); setPaid(r.paid); toast(r.paid ? 'Paid' : 'Not paid yet') } catch (x) { toast(explain(x), 'bad') } }

  // Only trust availability for the dates now on the form; while a new check is in flight it is unknown, never 'free'.
  const av = avRaw && avRaw.checkIn === f.checkIn && avRaw.checkOut === f.checkOut ? avRaw : null
  const blocking = ev?.blocking ?? []
  const canCreate = !!ev?.canSave && f.guestName.trim().length >= 2 && !busy && !created && !(needOverride && f.availabilityOverrideReason.trim().length < 5)
  const shortStay = (ev?.needsMinNightsReason) || ev?.minNightsOverridden
  // Each step unlocks the next only when its own answers are good. The server still checks everything again on save.
  const canNext = s.step === 1 ? !!ev?.ok && f.guestName.trim().length >= 2 : s.step === 2 ? !!ev?.canSave : true
  const onSubmit = (e: React.FormEvent) => { e.preventDefault(); if (s.step < 3) { if (canNext) s.next() } else if (canCreate) create() }
  const startAnother = () => { setCreated(null); setPaid(null); setNeedOverride(false); setErr(undefined); s.reset() }
  const notices = <>{av && av.state === 'conflict' && <AvailabilityWarning av={av} />}{av && av.state === 'unconfirmed' && <AvailabilityUnconfirmed />}</>
  const ledger = evErr ? <div className="p-4"><ErrorLine msg={evErr} /></div> : !ev ? <p className="p-4 text-ink-3">Calculating</p> : !ev.ok ? (
    <p className="p-4 text-ink-2">{ev.blocking[0] === 'min_nights' ? 'One night is under the 2-night minimum.' : ev.error === 'too_many_guests' ? 'Too many guests for this stay.' : 'Check the stay and dates.'}</p>
  ) : <Ledger ev={ev} includeDeposit={f.includeDeposit} />
  const payNow = ev?.ok ? ngn((ev.agreedRoomTotalNgn ?? 0) + (f.includeDeposit ? (ev.depositNgn ?? 0) : 0)) : null

  return (
    <>
      <PageHeader title="Manual booking" sub={leadId ? 'Details filled from the lead.' : 'Quote, hold the dates, send a payment link and open WhatsApp.'} />
      <div className="grid items-start gap-4 lg:grid-cols-[1fr_380px]">
        <div className="min-w-0 space-y-4">
          <Stepper steps={STEPS} current={s.step} reached={s.reached} onStep={s.go} />
          {notices}
          <Panel className="p-4 sm:p-5">
            {s.step < 4 ? (
              <form onSubmit={onSubmit}>
                <StepPane step={s.step}>
                  {s.step === 1 && (
                    <div className="space-y-4">
                      <div className="grid gap-4 sm:grid-cols-2">
                        <TextField label="Guest name" value={f.guestName} onChange={set('guestName')} required autoComplete="off" />
                        <TextField label="WhatsApp or phone" type="tel" inputMode="tel" autoComplete="off" value={f.guestPhone} onChange={set('guestPhone')} placeholder="+234 800 000 0001" />
                        <TextField label="Email (optional)" type="email" inputMode="email" autoComplete="off" value={f.guestEmail} onChange={set('guestEmail')} />
                        <TextField label="Guests" type="number" inputMode="numeric" min={1} max={STAY_GUESTS[f.stay]} value={f.guests} onChange={set('guests')} />
                      </div>
                      <ChoiceGroup legend="Stay" value={f.stay} onChange={v => setF(x => ({ ...x, stay: v }))} options={Object.entries(STAY).map(([k, v]) => ({ value: k, label: v, sub: `Sleeps ${STAY_GUESTS[k]}` }))} />
                      <div className="grid gap-4 sm:grid-cols-2">
                        <TextField label="Check-in" type="date" value={f.checkIn} onChange={set('checkIn')} required />
                        <TextField label="Check-out" type="date" value={f.checkOut} onChange={set('checkOut')} min={addDays(f.checkIn, 1)} required />
                      </div>
                      {shortStay && <Field label="Reason for a stay under 2 nights" hint="The minimum is 2 nights on every date and channel. The reason is kept with the booking.">{id => <Textarea id={id} value={f.minNightsOverrideReason} onChange={set('minNightsOverrideReason')} maxLength={300} />}</Field>}
                    </div>)}
                  {s.step === 2 && (
                    <div className="space-y-4">
                      <TextField label="Agent code (optional)" value={f.agentCode} onChange={set('agentCode')} hint="Adds commission on the room rate only, never on the deposit." autoComplete="off" />
                      <label className="flex min-h-11 items-center gap-3"><input type="checkbox" checked={f.custom} onChange={set('custom')} />Set a custom room price for this stay</label>
                      {f.custom && <TextField label="Agreed room total in naira" type="number" inputMode="numeric" min={1000} step={1} value={f.customRoomTotalNgn} onChange={set('customRoomTotalNgn')} hint="For the whole stay, without the deposit." />}
                      {ev?.floorBreach && (
                        <div role="alert" className="rounded-[8px] border border-warn-fg/30 bg-warn-bg p-3 text-warn-fg">
                          <p className="flex items-center gap-2 font-semibold"><AlertTriangle size={16} strokeWidth={1.5} />Below the {ngn(ev.floorNgn)} net nightly floor</p>
                          <p className="mt-1">After commission this stay nets <span className="num">{ngn(ev.effectiveNetNightlyNgn)}</span> a night. You can still save it with a reason.</p>
                          <div className="mt-3 text-ink"><Field label="Reason (required)">{id => <Textarea id={id} value={f.floorOverrideReason} onChange={set('floorOverrideReason')} maxLength={300} />}</Field></div>
                        </div>)}
                    </div>)}
                  {s.step === 3 && (
                    <div className="space-y-4">
                      {!created ? <>
                        <div className="grid gap-4 sm:grid-cols-2">
                          <TextField label="Hold the dates for (minutes)" type="number" inputMode="numeric" min={15} max={10080} value={f.holdMinutes} onChange={set('holdMinutes')} />
                          <label className="flex min-h-11 items-center gap-3 sm:self-end"><input type="checkbox" checked={f.includeDeposit} onChange={set('includeDeposit')} />Include the deposit in the payment link</label>
                        </div>
                        {needOverride && <Field label="Platform calendars could not be read: reason to hold the dates anyway (required)" hint="Say how you checked, for example the Airbnb app. The reason is kept with the booking.">{id => <Textarea id={id} value={f.availabilityOverrideReason} onChange={set('availabilityOverrideReason')} maxLength={300} />}</Field>}
                        <ErrorLine msg={err} />
                        {!canCreate && blocking.length > 0 && <p className="meta">{blocking[0] === 'floor_reason_required' ? 'Add the floor reason to continue.' : blocking[0] === 'min_nights' ? 'Add a reason for a stay under 2 nights.' : 'Check the details.'}</p>}
                      </> : <PayLink created={created} paid={paid} onRefresh={refreshStatus} />}
                    </div>)}
                </StepPane>
                <StepNav onBack={s.step > 1 ? s.back : undefined} hint={s.step === 3 && !created ? 'Holding the dates creates the booking and its payment link. Nothing is sent to the guest.' : undefined}>
                  {s.step < 3 && <button className="btn btn-primary" disabled={!canNext}>Next: {STEPS[s.step]}</button>}
                  {s.step === 3 && !created && <>
                    <button type="button" className="btn" onClick={s.next}>Message only, no link</button>
                    <button className="btn btn-primary" disabled={!canCreate}>{busy ? 'Holding dates' : 'Hold dates and create payment link'}</button>
                  </>}
                  {s.step === 3 && created && <><button type="button" className="btn" onClick={startAnother}>Start another</button><button type="button" className="btn btn-primary" onClick={s.next}>Next: WhatsApp message</button></>}
                </StepNav>
              </form>
            ) : (
              <StepPane step={4}>
                <Composer id="compose" f={f} ev={ev} av={av} created={created} leadId={leadId} />
                <StepNav onBack={s.back}>{created && <button type="button" className="btn" onClick={startAnother}>Start another</button>}</StepNav>
              </StepPane>
            )}
          </Panel>
        </div>

        {/* Desktop: the ledger stays beside the form. */}
        <aside className="hidden lg:sticky lg:top-6 lg:block" aria-label="Quote">
          <Panel><PanelHead title="Quote and commission" />{ledger}</Panel>
        </aside>
      </div>
      <p className="meta mt-6">Payments: {session.payments === 'off' ? 'Paystack is not configured here, so the link will not take payment.' : session.payments === 'test' ? 'Paystack test mode.' : 'Paystack live mode.'}</p>

      {/* Phone and tablet: a compact summary stays above the tab bar (and the iPhone home-indicator inset); Details opens the full ledger.
          The spacer keeps the last line of the page clear of that bar when scrolled to the end. */}
      <div aria-hidden className="h-10 lg:hidden" />
      <div className="fixed inset-x-0 bottom-[calc(3.5rem+env(safe-area-inset-bottom))] z-40 border-t border-line-strong bg-raised px-4 py-2 lg:hidden">
        <div className="mx-auto flex max-w-[640px] items-center justify-between gap-3">
          {ev?.ok ? (
            <p className="min-w-0 leading-5"><span className="meta">Guest pays</span> <span className="num font-semibold">{payNow}</span><br />
              <span className="meta">Net a night</span> <span className={'num font-medium ' + (ev.floorApplies && ev.floorBreach ? 'text-warn-fg' : '')}>{ngn(ev.effectiveNetNightlyNgn)}</span></p>
          ) : <p className="meta">{evErr ? 'Quote unavailable' : 'Add the guest and dates to see the quote.'}</p>}
          <button type="button" className="btn shrink-0" onClick={() => setSum(true)}>Quote details</button>
        </div>
      </div>
      <Drawer open={sum} onOpenChange={setSum} title="Quote and commission">{ledger}</Drawer>
    </>
  )
}

const CLASH: Record<string, string> = { paid_booking: 'a paid booking', booking: 'a booking or a payment hold', block: 'a calendar block', ota: 'an Airbnb or Booking.com stay' }
function AvailabilityWarning({ av }: { av: Availability }) {
  return (
    <div role="alert" className="flex items-start gap-2 rounded-[8px] bg-warn-bg px-3 py-2 text-warn-fg">
      <AlertTriangle size={16} strokeWidth={1.5} className="mt-0.5 shrink-0" />
      <p><span className="font-medium">These dates are not free.</span> They overlap {av.summary.map(k => CLASH[k]).join(' and ')}{av.conflicts > 1 ? ` (${av.conflicts} in all)` : ''}. Check the calendar before you quote.</p>
    </div>
  )
}

function AvailabilityUnconfirmed() {
  return (
    <div role="alert" className="flex items-start gap-2 rounded-[8px] bg-warn-bg px-3 py-2 text-warn-fg">
      <AlertTriangle size={16} strokeWidth={1.5} className="mt-0.5 shrink-0" />
      <p><span className="font-medium">Availability could not be confirmed.</span> The Airbnb and Booking.com calendars could not be read, so do not tell the guest the dates are free. Check them by hand.</p>
    </div>
  )
}

function Ledger({ ev, includeDeposit }: { ev: Evaluation; includeDeposit: boolean }) {
  const Row = ({ k, v, strong, mono = true }: { k: string; v: string; strong?: boolean; mono?: boolean }) => <div className={'flex items-baseline justify-between gap-3 py-1.5 ' + (strong ? 'font-semibold' : '')}><dt className="text-ink-2">{k}</dt><dd className={mono ? 'num' : ''}>{v}</dd></div>
  const room = ev.floorApplies && ev.floorBreach
  return (
    <dl className="divide-y divide-line px-4 py-2">
      <div className="py-2">{ev.lines?.map((l, i) => <Row key={i} k={`${l.count} ${l.count === 1 ? 'night' : 'nights'}, ${l.label}`} v={ngn(l.ngn * l.count)} />)}{ev.discountPct ? <Row k={ev.discountLabel || 'Long-stay discount'} v={`−${ev.discountPct * 100}%`} /> : null}</div>
      <Row k="Rate card room total" v={ngn(ev.listRoomTotalNgn)} />
      {ev.customPrice && <Row k="Agreed room total" v={ngn(ev.agreedRoomTotalNgn)} strong />}
      <Row k={`Agent commission, ${pct(ev.commissionRateBps)}${ev.repeatGuest ? ' (repeat guest)' : ''}`} v={ev.commissionRateBps ? '−' + ngn(ev.commissionNgn) : 'No agent'} />
      <Row k="Net room total to Tojayd" v={ngn(ev.netRoomTotalNgn)} strong />
      <div className="py-2">
        <div className={'flex items-center justify-between gap-3 rounded-[8px] px-3 py-2 ' + (room ? 'bg-warn-bg text-warn-fg' : ev.floorApplies ? 'bg-ok-bg text-ok-fg' : 'bg-stone')}>
          <span className="flex items-center gap-2 font-medium">{room ? <AlertTriangle size={16} strokeWidth={1.5} /> : <Check size={16} strokeWidth={1.5} />}Net per night</span>
          <span className="num font-semibold">{ngn(ev.effectiveNetNightlyNgn)}</span>
        </div>
        <p className="hint">{ev.floorApplies ? `Floor for the entire home: ${ngn(ev.floorNgn)} a night, after commission.` : 'The net floor applies to the entire home.'}</p>
      </div>
      <Row k={includeDeposit ? 'Refundable deposit, included in the payment link' : 'Refundable deposit, paid separately'} v={ngn(ev.depositNgn)} />
      <div className="py-2"><div className="flex items-center justify-between gap-3 rounded-[8px] bg-stone px-3 py-2 font-semibold"><span>Guest pays via Paystack</span><span className="num">{ngn((ev.agreedRoomTotalNgn ?? 0) + (includeDeposit ? (ev.depositNgn ?? 0) : 0))}</span></div>
        <p className="hint">{includeDeposit ? 'Room and deposit in one payment.' : 'Room only. The deposit is paid separately.'}</p></div>
      <p className="meta py-2">Commission is worked out on the room rate only, never the deposit.</p>
    </dl>
  )
}

function PayLink({ created, paid, onRefresh }: { created: Created; paid: boolean | null; onRefresh: () => void }) {
  const toast = useToast(); const m = created.payment.mode
  return (
    <div id="paylink">
      <div className="mb-3 flex items-center justify-between gap-3"><h2 className="section-title">Payment link</h2><BookingPill status={paid ? 'paid' : 'pending_payment'} /></div>
      <div className="space-y-3">
        {m === 'off' && <p role="alert" className="rounded-[8px] bg-warn-bg p-3 text-warn-fg">Paystack is not configured on this environment. The booking is saved, but this link will not take payment.</p>}
        {m === 'test' && <p className="rounded-[8px] bg-info-bg p-3 text-info-fg">Paystack test mode: no real money moves.</p>}
        <div className="flex flex-wrap items-center gap-2">
          <input readOnly aria-label="Payment link" className="input num min-w-0 flex-1" value={created.booking.url} onFocus={e => e.currentTarget.select()} />
          <button type="button" className="btn" onClick={async () => { await copyText(created.booking.url); toast('Link copied') }}><Copy size={16} strokeWidth={1.5} />Copy</button>
          <a className="btn" href={created.booking.url} target="_blank" rel="noopener noreferrer"><ExternalLink size={16} strokeWidth={1.5} />Open</a>
          <button type="button" className="btn" onClick={onRefresh}><RefreshCw size={16} strokeWidth={1.5} />Check payment</button>
        </div>
        <p className="meta">The guest pays <span className="num">{ngn(created.booking.chargeNgn)}</span>{created.booking.includesDeposit ? ' (room and deposit)' : ' (room only; the deposit is paid separately)'}. Dates held for {created.booking.holdMinutes} minutes.</p>
      </div>
    </div>
  )
}

function Composer({ id, f, ev, av, created, leadId }: { id: string; f: { guestName: string; guestPhone: string; stay: string; checkIn: string; checkOut: string; includeDeposit: boolean }; ev: Evaluation | null; av: Availability | null; created: Created | null; leadId: number | null }) {
  const toast = useToast()
  const [tpl, setTpl] = useState(created ? 'link' : 'quote'); const [text, setText] = useState(''); const [edited, setEdited] = useState(false)
  const [checks, setChecks] = useState<CheckT[]>([]); const [opened, setOpened] = useState(false); const [err, setErr] = useState<string>()
  useEffect(() => { if (created) setTpl('link') }, [created])
  const ctx = { name: f.guestName, stay: STAY[f.stay], a: day(f.checkIn), b: day(f.checkOut), nights: ev?.nights ?? 0, room: ngn(ev?.agreedRoomTotalNgn), deposit: ngn(ev?.depositNgn), includeDeposit: f.includeDeposit, total: ngn((ev?.agreedRoomTotalNgn ?? 0) + (ev?.depositNgn ?? 0)), available: av ? av.available : null, url: created?.booking.url ?? '', charge: ngn(created?.booking.chargeNgn ?? ev?.agreedRoomTotalNgn), hold: created?.booking.holdMinutes ?? 120 }
  const built = TEMPLATES[tpl].build(ctx)
  const ctxKey = JSON.stringify(ctx) + tpl
  useEffect(() => { if (!edited) setText(built) }, [ctxKey, edited]) // eslint-disable-line react-hooks/exhaustive-deps
  const d = useDebounced({ text, id: created?.booking.id }, 350)
  useEffect(() => { let live = true; if (!d.text) { setChecks([]); return }
    post<{ checks: CheckT[] }>({ action: 'compliance_check', text: d.text, bookingId: d.id }).then(r => live && setChecks(r.checks), () => live && setChecks([])); return () => { live = false } }, [d])
  const allOk = checks.length > 0 && checks.every(c => c.ok)
  const hasPhone = f.guestPhone.trim().length > 6

  async function openWa() {
    setErr(undefined)
    try {
      const r = await post<{ url: string; checks: CheckT[] }>({ action: 'whatsapp_handoff', text, phone: f.guestPhone, bookingId: created?.booking.id, leadId })
      setChecks(r.checks); setOpened(true); window.open(r.url, '_blank', 'noopener,noreferrer')
    } catch (x) { setErr(explain(x)); if (x instanceof ApiError && x.data.checks) setChecks(x.data.checks) }
  }
  async function markSent() { try { await post({ action: 'whatsapp_mark_sent', leadId, bookingId: leadId ? undefined : created?.booking.id }); toast('Marked as sent'); setOpened(false) } catch (x) { toast(explain(x), 'bad') } }

  return (
    <div id={id}>
      <div>
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2"><h2 className="section-title">WhatsApp message</h2><span className="meta">Opens WhatsApp. You press Send.</span></div>
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2" role="group" aria-label="Template">
            {Object.entries(TEMPLATES).map(([k, t]) => <button type="button" key={k} aria-pressed={tpl === k} onClick={() => { setTpl(k); setEdited(false) }} className={'btn ' + (tpl === k ? 'bg-ink text-on-ink hover:bg-ink' : '')}>{t.label}</button>)}
          </div>
          <Field label="Message">{fid => <Textarea id={fid} className="min-h-40" value={text} onChange={e => { setText(e.target.value); setEdited(true) }} maxLength={4000} />}</Field>
          <ul className="flex flex-wrap gap-2" aria-label="Checks before opening">
            {checks.map(c => <li key={c.code}><Badge tone={c.ok ? 'ok' : 'bad'}>{c.ok ? <Check size={12} strokeWidth={2} /> : <X size={12} strokeWidth={2} />}{c.label}</Badge></li>)}
          </ul>
          <ErrorLine msg={err} />
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className="btn btn-primary" disabled={!allOk || !hasPhone} onClick={openWa}>Open in WhatsApp</button>
            {opened && <button type="button" className="btn" onClick={markSent}>Mark as sent</button>}
            {!hasPhone && <span className="meta">Add the guest’s phone number first.</span>}
            {hasPhone && !allOk && checks.length > 0 && <span className="meta">Fix the red checks to enable the button.</span>}
          </div>
          {opened && <p className="meta">Logged as opened, not sent. Press Send in WhatsApp, then mark it as sent here.</p>}
        </div>
      </div>
    </div>
  )
}
