import { get } from '../lib/api'
import { addDays, ago, dayShort, STAY, stageLabel, todayIso } from '../lib/format'
import { go } from '../lib/route'
import type { Booking, Block, Session } from '../lib/types'
import { Empty, ErrorLine, PageHeader, Panel, PanelHead, Skeleton, useAsync } from '../ui'

type Dash = { stageCounts: Record<string, number>; followUpsDue: number; recent: { id: number; entityType: string; entityId: number; kind: string; summary: string; createdAt: string }[]; occupancy: { from: string; to: string; bookings: Booking[]; blocks: Block[] } }
const ACTIVE = ['new', 'drafted', 'sent', 'replied', 'qualified', 'hold', 'bounced']

function Stat({ label, value, to }: { label: string; value: number | string; to?: string }) {
  const inner = <><p className="meta">{label}</p><p className="num mt-1 text-[26px] font-semibold leading-8">{value}</p></>
  return to ? <a href={'#/' + to} className="panel block p-4 hover:bg-stone">{inner}</a> : <div className="panel p-4">{inner}</div>
}

export function Dashboard({ session }: { session: Session }) {
  const { data, error, loading } = useAsync(() => get<Dash>('action=dashboard'), [])
  const from = data?.occupancy.from ?? todayIso()
  const days = Array.from({ length: 14 }, (_, i) => addDays(from, i))
  const state = (d: string) => {
    const bk = data?.occupancy.bookings.find(b => d >= b.checkIn && d < b.checkOut)
    if (bk) return { kind: bk.status === 'paid' || bk.status === 'confirmed' || bk.status === 'registered' ? 'paid' : 'hold', label: STAY[bk.stay] + (bk.guest ? ', ' + bk.guest : '') }
    const bl = data?.occupancy.blocks.find(b => d >= b.checkIn && d < b.checkOut)
    return bl ? { kind: 'block', label: bl.label } : { kind: 'free', label: 'Free' }
  }
  const booked = days.filter(d => state(d).kind !== 'free').length
  const active = data ? ACTIVE.reduce((n, s) => n + (data.stageCounts[s] || 0), 0) : 0
  const holds = data?.occupancy.bookings.filter(b => b.kind === 'hold').length ?? 0
  return (
    <>
      <PageHeader title="Dashboard" sub="Pipeline, follow-ups and the next 14 nights at Sangotedo." />
      {error ? <ErrorLine msg="Could not load the dashboard. If this is a new database, the portal migration may not have run." /> : null}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Active leads" value={loading ? '' : active} to="pipeline" />
        <Stat label="Follow-ups due" value={loading ? '' : data?.followUpsDue ?? 0} to="contacts" />
        <Stat label="Nights held, next 14" value={loading ? '' : booked} to="calendar" />
        <Stat label="Holds waiting to pay" value={loading ? '' : holds} to="calendar" />
      </div>

      <Panel className="mt-4">
        <PanelHead title="Next 14 nights" right={<a href="#/calendar" className="btn btn-quiet">Open calendar</a>} />
        {loading ? <Skeleton rows={2} /> : (
          <div className="overflow-x-auto p-4">
            <ol className="grid min-w-[640px] gap-1" style={{ gridTemplateColumns: 'repeat(14, minmax(0, 1fr))' }}>
              {days.map(d => { const s = state(d); return (
                <li key={d} title={dayShort(d) + ': ' + s.label} className="text-center">
                  <p className="meta num">{dayShort(d).replace(/ \w+$/, '')}</p>
                  <div className={'mt-1 h-9 rounded-[6px] border ' + (s.kind === 'paid' ? 'border-ok-fg/30 bg-ok-bg' : s.kind === 'hold' ? 'border-warn-fg/30 bg-warn-bg' : s.kind === 'block' ? 'border-line-strong bg-stone-2' : 'border-line bg-raised')} />
                  <span className="sr-only">{s.label}</span>
                </li>) })}
            </ol>
            <p className="meta mt-3">Green is paid, amber is a hold, stone is an owner block. Any booking locks every stay size.</p>
          </div>)}
      </Panel>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Panel>
          <PanelHead title="Pipeline by stage" />
          {loading ? <Skeleton /> : (
            <ul className="divide-y divide-line">
              {ACTIVE.map(s => (
                <li key={s}><button onClick={() => go('pipeline')} className="row-hover flex h-10 w-full items-center justify-between px-4"><span>{stageLabel(s)}</span><span className="num">{data?.stageCounts[s] ?? 0}</span></button></li>))}
            </ul>)}
        </Panel>
        <Panel>
          <PanelHead title="Recent activity" />
          {loading ? <Skeleton /> : data?.recent.length ? (
            <ul className="divide-y divide-line">
              {data.recent.map(a => (
                <li key={a.id}><button onClick={() => a.entityType !== 'booking' && go(`record/${a.entityType}/${a.entityId}`)} className="row-hover flex w-full items-start justify-between gap-3 px-4 py-2.5 text-left"><span>{a.summary}</span><span className="meta shrink-0">{ago(a.createdAt)}</span></button></li>))}
            </ul>) : <Empty title="No activity yet">Add a lead from the pipeline and its history shows here.</Empty>}
        </Panel>
      </div>

      <Panel className="mt-4">
        <PanelHead title="Scheduled agents" right={<span className="pill">Phase 2</span>} />
        <div className="px-4 py-3"><p>{session.phase2.agents}</p><p className="meta mt-1">Approvals and the agent run log arrive with phase 2. Until then every message is one you open and send yourself.</p></div>
      </Panel>
    </>
  )
}
