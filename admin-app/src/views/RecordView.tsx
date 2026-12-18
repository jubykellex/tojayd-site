import { CalendarPlus, MessageCircle, NotebookPen, Phone, ReceiptText } from 'lucide-react'
import { useState } from 'react'
import { explain, get, post } from '../lib/api'
import { day, ngn, SEGMENTS, stageLabel, when, STAY } from '../lib/format'
import { go } from '../lib/route'
import type { Activity, Lead } from '../lib/types'
import { Badge } from '../components/ui/badge'
import { NativeSelect } from '../components/ui/input'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../components/ui/tabs'
import { BookingPill, Empty, ErrorLine, PageHeader, Panel, PanelHead, PriorityPill, Skeleton, StagePill, useAsync, useToast } from '../ui'

type Rec = { type: string; record: any; bookings: { id: number; status: string; stay: string; checkIn: string; checkOut: string; agreedRoomTotalNgn: number }[]; activities: Activity[] }
const STAGES = ['new', 'drafted', 'sent', 'replied', 'qualified', 'hold', 'bounced', 'won', 'lost', 'do_not_contact']
const KIND_LABEL: Record<string, string> = { note: 'Note', call: 'Call', email: 'Email', website_enquiry: 'Website enquiry', booking: 'Booking', agent_note: 'Agent note', stage_change: 'Stage change', lead_created: 'Created', whatsapp_handoff_opened: 'WhatsApp opened', whatsapp_marked_sent: 'WhatsApp sent' }

// An attribute that edits in place: Enter saves, Escape cancels.
function Editable({ label, value, display, onSave, type = 'text', multiline }: { label: string; value: string; display?: string; onSave: (v: string) => Promise<void>; type?: string; multiline?: boolean }) {
  const [edit, setEdit] = useState(false); const [v, setV] = useState(value)
  const done = async () => { setEdit(false); if (v !== value) await onSave(v) }
  const common = { value: v, autoFocus: true, onChange: (e: any) => setV(e.target.value), onBlur: done, 'aria-label': label, className: 'input', onKeyDown: (e: React.KeyboardEvent) => { if (e.key === 'Escape') { setV(value); setEdit(false) } if (e.key === 'Enter' && !multiline) (e.target as HTMLElement).blur() } }
  return (
    <div className="px-4 py-2.5">
      <p className="meta">{label}</p>
      {edit ? (multiline ? <textarea {...common} /> : <input type={type} {...common} />)
        : <button className="mt-0.5 w-full rounded-[6px] border border-transparent px-1 py-0.5 text-left hover:border-line-strong" onClick={() => { setV(value); setEdit(true) }}>{(display ?? value) || <span className="text-ink-3">Add</span>}</button>}
    </div>
  )
}

export function Record({ type, id }: { type: string; id: number }) {
  const toast = useToast()
  const { data, error, loading, reload } = useAsync(() => get<Rec>(`action=crm_record&type=${type}&id=${id}`), [type, id])
  const [note, setNote] = useState(''); const [kind, setKind] = useState('note'); const [tab, setTab] = useState<'activity' | 'bookings'>('activity')
  if (error) return <><PageHeader title="Record" /><ErrorLine msg="That record could not be opened." /></>
  if (loading && !data) return <><PageHeader title="Record" /><Skeleton rows={6} /></>
  const r = data!.record
  const lead = type === 'lead' ? (r as Lead) : null
  const title = lead ? lead.organisation?.name ?? lead.contact?.name ?? 'Lead' : r.name
  const patch = (field: string) => async (v: string) => { try { await post({ action: 'crm_lead_update', id, [field]: v }); reload() } catch (x) { toast(explain(x), 'bad') } }
  async function move(stage: string) { try { await post({ action: 'crm_stage_update', id, stage }); toast('Moved to ' + stageLabel(stage)); reload() } catch (x) { toast(explain(x), 'bad') } }
  async function addNote(e: React.FormEvent) {
    e.preventDefault(); if (!note.trim()) return
    try { await post({ action: 'crm_touch_add', entityType: type, entityId: id, kind, summary: note.trim().slice(0, 200), body: note.trim().length > 200 ? note.trim() : '' }); setNote(''); reload() } catch (x) { toast(explain(x), 'bad') }
  }
  const groups = data!.activities.reduce<Record<string, Activity[]>>((g, a) => { const k = day(a.createdAt); (g[k] ||= []).push(a); return g }, {})

  return (
    <>
      <PageHeader title={title} sub={lead ? <span className="inline-flex items-center gap-2"><StagePill stage={lead.stage} /><PriorityPill p={lead.priority} />{lead.contact?.name}</span> : type}
        actions={lead ? <>
          <button className="btn" onClick={() => go(`booking?lead=${id}`)}><ReceiptText size={16} strokeWidth={1.5} />Create booking</button>
          <button className="btn" onClick={() => go(`booking?lead=${id}&compose=1`)}><MessageCircle size={16} strokeWidth={1.5} />WhatsApp</button>
          <button className="btn" onClick={() => { setKind('call'); setTab('activity'); document.getElementById('note')?.focus() }}><Phone size={16} strokeWidth={1.5} />Log call</button>
        </> : null} />
      <div className="grid gap-4 lg:grid-cols-[300px_1fr]">
        <Panel className="self-start">
          <PanelHead title="Attributes" />
          {lead ? (
            <div className="divide-y divide-line">
              <div className="px-4 py-2.5"><label htmlFor="stage" className="meta">Stage</label>
                <NativeSelect id="stage" className="mt-0.5" value={lead.stage} onChange={e => move(e.target.value)}>{STAGES.map(s => <option key={s} value={s}>{stageLabel(s)}</option>)}</NativeSelect></div>
              <Editable label="Priority" value={lead.priority} onSave={patch('priority')} />
              <div className="px-4 py-2.5"><label htmlFor="seg" className="meta">Segment</label>
                <NativeSelect id="seg" className="mt-0.5" value={lead.segment} onChange={e => patch('segment')(e.target.value)}><option value="">Not set</option>{Object.entries(SEGMENTS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</NativeSelect></div>
              <Editable label="Next follow-up" type="date" value={lead.nextFollowUpOn ?? ''} display={day(lead.nextFollowUpOn)} onSave={patch('nextFollowUpOn')} />
              <Editable label="Best channel" value={lead.channel} onSave={patch('channel')} />
              <Editable label="Fit notes" value={lead.fitNotes} onSave={patch('fitNotes')} multiline />
              <div className="px-4 py-2.5"><p className="meta">Contact</p><p>{lead.contact?.name}</p><p className="num text-ink-2">{lead.contact?.phone}</p><p className="text-ink-2">{lead.contact?.email}</p></div>
              <div className="px-4 py-2.5"><p className="meta">Organisation</p><p>{lead.organisation?.name ?? '—'}</p></div>
            </div>) : (
            <div className="divide-y divide-line">{Object.entries(r).filter(([k, v]) => typeof v === 'string' && k !== 'id' && v).map(([k, v]) => <div key={k} className="px-4 py-2.5"><p className="meta">{k.replace(/([A-Z])/g, ' $1').toLowerCase()}</p><p>{String(v)}</p></div>)}</div>)}
        </Panel>

        <Tabs value={tab} onValueChange={v => setTab(v as 'activity' | 'bookings')} className="min-w-0">
          <TabsList>
            {(['activity', 'bookings'] as const).map(t => <TabsTrigger key={t} value={t}>{t === 'activity' ? 'Activity timeline' : 'Bookings'}</TabsTrigger>)}
          </TabsList>
          <TabsContent value={tab}>
          {tab === 'activity' ? (
            <>
              <form onSubmit={addNote} className="panel mb-4 p-3">
                <div className="flex flex-wrap items-start gap-2">
                  <select aria-label="Type" className="input w-auto" value={kind} onChange={e => setKind(e.target.value)}><option value="note">Note</option><option value="call">Call</option><option value="email">Email</option><option value="agent_note">Agent note</option><option value="website_enquiry">Website enquiry</option></select>
                  <input id="note" className="input min-w-48 flex-1" placeholder="Log a note, call or email" value={note} onChange={e => setNote(e.target.value)} maxLength={2000} />
                  <button className="btn btn-primary" disabled={!note.trim()}><NotebookPen size={16} strokeWidth={1.5} />Add</button>
                </div>
              </form>
              {data!.activities.length === 0 ? <Empty title="Nothing logged yet" /> : Object.entries(groups).map(([d, items]) => (
                <section key={d} className="mb-4"><h3 className="meta mb-2">{d}</h3>
                  <ol className="panel divide-y divide-line">{items.map(a => (
                    <li key={a.id} className="flex items-start gap-3 px-4 py-3">
                      <Badge className="mt-0.5 shrink-0">{KIND_LABEL[a.kind] ?? a.kind}</Badge>
                      <div className="min-w-0 flex-1"><p>{a.summary}</p>{a.body && a.body !== a.summary && <p className="mt-1 whitespace-pre-wrap text-ink-2">{a.body}</p>}</div>
                      <span className="meta shrink-0 num">{when(a.createdAt)}<br />{a.actor === 'owner' ? 'J' : 'Agent'}</span>
                    </li>))}</ol></section>))}
            </>
          ) : (
            data!.bookings.length === 0 ? <Panel><Empty title="No bookings linked">Create a manual booking from this record and it shows here.<div className="mt-3"><button className="btn btn-primary" onClick={() => go(`booking?lead=${id}`)}><CalendarPlus size={16} strokeWidth={1.5} />Create booking</button></div></Empty></Panel> : (
              <Panel><ul className="divide-y divide-line">{data!.bookings.map(b => <li key={b.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3"><span>{STAY[b.stay]}, {day(b.checkIn)} to {day(b.checkOut)}</span><span className="flex items-center gap-3"><span className="num">{ngn(b.agreedRoomTotalNgn)}</span><BookingPill status={b.status} /></span></li>)}</ul></Panel>)
          )}
          </TabsContent>
        </Tabs>
      </div>
    </>
  )
}
