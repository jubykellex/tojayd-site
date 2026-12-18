import { ChevronLeft, ChevronRight, Plus } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { ApiError, explain, get, post } from '../lib/api'
import { addDays, day, dayShort, isoDay, ngn, STAY, todayIso } from '../lib/format'
import type { Block, Booking, Feed } from '../lib/types'
import { StepNav, StepPane, useSteps } from '../components/StepForm'
import { NativeSelect, Input, Textarea } from '../components/ui/input'
import { Stepper } from '../components/ui/stepper'
import { BookingPill, Drawer, ErrorLine, Field, PageHeader, Panel, PanelHead, Skeleton, useAsync, useConfirm, useToast } from '../ui'

const TYPES: Record<string, string> = { owner_stay: 'Owner stay', maintenance: 'Maintenance or solar check', direct_hold: 'Direct hold', offline_booking: 'Private offline booking' }
type Item = { kind: 'paid' | 'hold' | 'block' | 'ota'; label: string; start: string; end: string }

export function Calendar({ params }: { params: URLSearchParams }) {
  const toast = useToast()
  const [month, setMonth] = useState(() => { const t = todayIso(); return t.slice(0, 8) + '01' })
  const first = new Date(month + 'T00:00:00Z'), startOffset = (first.getUTCDay() + 6) % 7   // Monday first
  const gridStart = addDays(month, -startOffset), gridEnd = addDays(gridStart, 42)
  const feed = useAsync(() => get<Feed>(`action=calendar_feed&from=${gridStart}&to=${gridEnd}`), [gridStart])
  const [open, setOpen] = useState(false); const [range, setRange] = useState({ checkIn: todayIso(), checkOut: addDays(todayIso(), 1) })
  useEffect(() => { if (params.get('block')) setOpen(true) }, [params])

  const items = useMemo<Item[]>(() => {
    if (!feed.data) return []
    const f = feed.data
    return [
      ...f.bookings.map((b: Booking): Item => ({ kind: b.kind === 'hold' ? 'hold' : 'paid', label: (b.guest || STAY[b.stay]) + (b.kind === 'hold' ? ' (hold)' : ''), start: b.checkIn, end: b.checkOut })),
      ...f.blocks.map((b: Block): Item => ({ kind: 'block', label: b.label, start: b.checkIn, end: b.checkOut })),
    ]
  }, [feed.data])
  const ota = useMemo(() => new Set(feed.data?.ota ?? []), [feed.data])
  const cells = Array.from({ length: 42 }, (_, i) => addDays(gridStart, i))
  const monthName = first.toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' })
  const shiftMonth = (n: number) => setMonth(isoDay(new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + n, 1))))
  const openFor = (d: string) => { setRange({ checkIn: d, checkOut: addDays(d, 1) }); setOpen(true) }
  const tone = (k: Item['kind']) => k === 'paid' ? 'bg-ok-bg text-ok-fg border-ok-fg/25' : k === 'hold' ? 'bg-warn-bg text-warn-fg border-warn-fg/25' : k === 'block' ? 'bg-stone-2 text-ink-2 border-line-strong' : 'bg-info-bg text-info-fg border-info-fg/25'

  return (
    <>
      <PageHeader title="Booking calendar" sub="One house, one calendar. Any booking or block locks all four stay sizes."
        actions={<button className="btn btn-primary" onClick={() => { setRange({ checkIn: todayIso(), checkOut: addDays(todayIso(), 1) }); setOpen(true) }}><Plus size={16} strokeWidth={1.5} />Block dates</button>} />
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <button className="btn btn-icon" aria-label="Previous month" onClick={() => shiftMonth(-1)}><ChevronLeft size={16} strokeWidth={1.5} /></button>
          <h2 className="section-title min-w-36 text-center" aria-live="polite">{monthName}</h2>
          <button className="btn btn-icon" aria-label="Next month" onClick={() => shiftMonth(1)}><ChevronRight size={16} strokeWidth={1.5} /></button>
          <button className="btn" onClick={() => setMonth(todayIso().slice(0, 8) + '01')}>Today</button>
        </div>
        <ul className="meta flex flex-wrap items-center gap-3" aria-label="Legend">
          {([['paid', 'Paid'], ['hold', 'Hold'], ['block', 'Owner block'], ['ota', 'Platform']] as const).map(([k, l]) => <li key={k} className="flex items-center gap-1.5"><span className={'inline-block h-3 w-5 rounded-[3px] border ' + tone(k)} />{l}</li>)}
        </ul>
      </div>
      {feed.error ? <ErrorLine msg="Could not load the calendar. If this is a new database, run the portal migration first." /> : null}
      <Panel className="overflow-hidden">
        <div className="grid grid-cols-7 border-b border-line-strong bg-raised">{['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(d => <div key={d} className="meta px-2 py-2">{d}</div>)}</div>
        {feed.loading && !feed.data ? <Skeleton rows={5} /> : (
          <div className="grid grid-cols-7">
            {cells.map(d => {
              const inMonth = d.slice(0, 7) === month.slice(0, 7)
              const here = items.filter(i => d >= i.start && d < i.end)
              const isOta = ota.has(d)
              return (
                <button key={d} onClick={() => openFor(d)} aria-label={`${day(d)}${here.length ? ': ' + here.map(h => h.label).join(', ') : isOta ? ': booked on a platform' : ': free'}. Block dates from here`}
                  className={'relative flex min-h-[64px] flex-col items-stretch gap-1 border-b border-r border-line p-1 text-left transition-colors duration-150 hover:bg-stone md:min-h-[92px] md:p-1.5 ' + (inMonth ? '' : 'bg-stone/60 text-ink-3 ') + (d === todayIso() ? 'ring-1 ring-inset ring-gold' : '')}>
                  <span className="num">{Number(d.slice(8))}</span>
                  {here.map((h, i) => <span key={i} className={'break-words rounded-[4px] border px-1 text-[11px] leading-4 max-md:h-2 max-md:overflow-hidden max-md:text-transparent ' + tone(h.kind)}>{d === h.start || d === gridStart || d.endsWith('-01') ? h.label : ' '}</span>)}
                  {isOta && here.length === 0 && <span className={'break-words rounded-[4px] border px-1 text-[11px] leading-4 max-md:h-2 max-md:overflow-hidden max-md:text-transparent ' + tone('ota')}>Platform</span>}
                </button>)
            })}
          </div>)}
      </Panel>
      <p className="meta mt-3 max-w-2xl">Airbnb, Booking.com and Vrbo read the website calendar link on a schedule, so a block here reaches them after their next refresh. If a date must close right now, also block it on the platform by hand. Nothing here changes a platform setting.</p>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Panel>
          <PanelHead title="Owner blocks" />
          {feed.data?.blocks.length ? <ul className="divide-y divide-line">{feed.data.blocks.map(b => <BlockRow key={b.id} b={b} onDone={() => { feed.reload(); toast('Block released') }} />)}</ul> : <p className="px-4 py-4 text-ink-3">No owner blocks in view.</p>}
        </Panel>
        <Panel>
          <PanelHead title="Bookings and holds in view" />
          {feed.data?.bookings.length ? <ul className="divide-y divide-line">{feed.data.bookings.map(b => <li key={b.id} className="flex items-center justify-between gap-3 px-4 py-2.5"><span>{b.guest || 'Guest'}<br /><span className="meta">{STAY[b.stay]}, {dayShort(b.checkIn)} to {dayShort(b.checkOut)}</span></span><span className="flex items-center gap-2"><span className="num">{ngn(b.amountNgn)}</span><BookingPill status={b.status} /></span></li>)}</ul> : <p className="px-4 py-4 text-ink-3">No bookings in view.</p>}
        </Panel>
      </div>
      <BlockDrawer open={open} onOpenChange={setOpen} range={range} onDone={() => { setOpen(false); feed.reload(); toast('Dates blocked') }} />
    </>
  )
}

function BlockRow({ b, onDone }: { b: Block; onDone: () => void }) {
  const toast = useToast(); const confirm = useConfirm(); const [busy, setBusy] = useState(false)
  async function release() { if (!(await confirm({ title: 'Release these dates?', body: `${day(b.checkIn)} to ${day(b.checkOut)} open for booking again.`, action: 'Release dates' }))) return; setBusy(true); try { await post({ action: 'calendar_block_release', id: b.id }); onDone() } catch (x) { toast(explain(x), 'bad') } finally { setBusy(false) } }
  return <li className="flex items-center justify-between gap-3 px-4 py-2.5"><span>{b.label}<br /><span className="meta">{day(b.checkIn)} to {day(b.checkOut)}{b.notes ? ', ' + b.notes : ''}</span></span><button className="btn" onClick={release} disabled={busy}>Release</button></li>
}

const BLOCK_STEPS = ['Dates', 'Reason and note']

// Block dates has four answers (two dates, a reason, a note), so it runs as two short steps.
function BlockDrawer({ open, onOpenChange, range, onDone }: { open: boolean; onOpenChange: (o: boolean) => void; range: { checkIn: string; checkOut: string }; onDone: () => void }) {
  const [f, setF] = useState({ ...range, blockType: 'owner_stay', notes: '', availabilityOverrideReason: '' }); const [needOverride, setNeedOverride] = useState(false); const [err, setErr] = useState<string>(); const [busy, setBusy] = useState(false)
  const s = useSteps(BLOCK_STEPS.length)
  useEffect(() => { setF(v => ({ ...v, ...range })); setErr(undefined); s.reset() }, [range, open]) // eslint-disable-line react-hooks/exhaustive-deps
  const datesOk = !!f.checkIn && !!f.checkOut && f.checkOut > f.checkIn
  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!s.last) { if (datesOk) s.next(); return }
    setBusy(true); setErr(undefined)
    try { await post({ action: 'calendar_block_create', ...f }); onDone() } catch (x) { setErr(explain(x)); if (x instanceof ApiError && x.code === 'availability_unconfirmed') setNeedOverride(true) } finally { setBusy(false) }
  }
  return (
    <Drawer open={open} onOpenChange={onOpenChange} title="Block dates" description="Check-out day stays free. A block cannot overlap a booking, a platform stay or another block.">
      <form onSubmit={submit}>
        <Stepper steps={BLOCK_STEPS} current={s.step} reached={s.reached} onStep={s.go} className="mb-5" />
        <StepPane step={s.step}>
          <div className="space-y-4">
            {s.step === 1 && <>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Check-in">{id => <Input id={id} type="date" required value={f.checkIn} onChange={e => setF({ ...f, checkIn: e.target.value })} />}</Field>
                <Field label="Check-out">{id => <Input id={id} type="date" required value={f.checkOut} min={addDays(f.checkIn, 1)} onChange={e => setF({ ...f, checkOut: e.target.value })} />}</Field>
              </div>
              {!datesOk && <p className="meta">Check-out must be after check-in.</p>}
            </>}
            {s.step === 2 && <>
              <Field label="Reason">{id => <NativeSelect id={id} value={f.blockType} onChange={e => setF({ ...f, blockType: e.target.value })}>{Object.entries(TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</NativeSelect>}</Field>
              <Field label="Internal note" hint="Only you see this. Leave out guest details.">{id => <Textarea id={id} maxLength={300} value={f.notes} onChange={e => setF({ ...f, notes: e.target.value })} />}</Field>
              {needOverride && <Field label="Platform calendars could not be read: reason to block anyway (required)" hint="Say how you checked. The reason is kept with the block.">{id => <Textarea id={id} maxLength={300} value={f.availabilityOverrideReason} onChange={e => setF({ ...f, availabilityOverrideReason: e.target.value })} />}</Field>}
              <ErrorLine msg={err} />
            </>}
          </div>
        </StepPane>
        <StepNav onBack={s.step > 1 ? s.back : undefined}>
          <button type="button" className="btn" onClick={() => onOpenChange(false)}>Cancel</button>
          {s.last ? <button className="btn btn-primary" disabled={busy || (needOverride && f.availabilityOverrideReason.trim().length < 5)}>{busy ? 'Blocking' : 'Block dates'}</button>
            : <button className="btn btn-primary" disabled={!datesOk}>Next: Reason and note</button>}
        </StepNav>
      </form>
    </Drawer>
  )
}
