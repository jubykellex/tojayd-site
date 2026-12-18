import { DndContext, DragOverlay, KeyboardSensor, PointerSensor, useDraggable, useDroppable, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core'
import { Plus } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { ApiError, explain, get, post } from '../lib/api'
import { day, SEGMENTS, stageLabel } from '../lib/format'
import { go } from '../lib/route'
import type { Lead, SavedView, Stage } from '../lib/types'
import { Drawer, ErrorLine, Field, PageHeader, PriorityPill, Skeleton, TextField, useAsync, useToast } from '../ui'

export function NewLeadDrawer({ open, onOpenChange, onCreated }: { open: boolean; onOpenChange: (o: boolean) => void; onCreated: (l: Lead) => void }) {
  const [f, setF] = useState({ organisationName: '', contactName: '', email: '', phone: '', segment: '', priority: 'B', fitNotes: '' })
  const [err, setErr] = useState<string>(); const [dup, setDup] = useState<{ type: string; id: number } | null>(null); const [busy, setBusy] = useState(false)
  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF(s => ({ ...s, [k]: e.target.value }))
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setErr(undefined); setDup(null)
    try { const r = await post<{ lead: Lead }>({ action: 'crm_lead_create', ...f }); onCreated(r.lead); onOpenChange(false); setF({ organisationName: '', contactName: '', email: '', phone: '', segment: '', priority: 'B', fitNotes: '' }) }
    catch (x) { if (x instanceof ApiError && x.code === 'duplicate') setDup(x.data.existing); setErr(explain(x)) } finally { setBusy(false) }
  }
  return (
    <Drawer open={open} onOpenChange={onOpenChange} title="New lead" description="Duplicates are checked on organisation, email and phone.">
      <form onSubmit={submit} className="space-y-4">
        <TextField label="Organisation" value={f.organisationName} onChange={set('organisationName')} />
        <TextField label="Contact person" value={f.contactName} onChange={set('contactName')} />
        <TextField label="Email" type="email" value={f.email} onChange={set('email')} />
        <TextField label="WhatsApp or phone" hint="Saved in international format, for example +234 800 000 0001." value={f.phone} onChange={set('phone')} />
        <div className="grid grid-cols-2 gap-3">
          <Field label="Segment">{id => <select id={id} className="input" value={f.segment} onChange={set('segment')}><option value="">Not set</option>{Object.entries(SEGMENTS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>}</Field>
          <Field label="Priority">{id => <select id={id} className="input" value={f.priority} onChange={set('priority')}><option>A</option><option>B</option><option>C</option></select>}</Field>
        </div>
        <Field label="Fit notes">{id => <textarea id={id} className="input" value={f.fitNotes} onChange={set('fitNotes')} maxLength={1000} />}</Field>
        <ErrorLine msg={err} />
        {dup && <button type="button" className="btn" onClick={() => { onOpenChange(false); go(`record/${dup.type}/${dup.id}`) }}>Open the existing record</button>}
        <div className="flex gap-2"><button className="btn btn-primary" disabled={busy || !(f.organisationName || f.contactName)}>{busy ? 'Saving' : 'Add lead'}</button><button type="button" className="btn" onClick={() => onOpenChange(false)}>Cancel</button></div>
      </form>
    </Drawer>
  )
}

function Card({ lead, overlay }: { lead: Lead; overlay?: boolean }) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: lead.id })
  return (
    <div ref={setNodeRef} {...attributes} {...listeners} role="button" aria-roledescription="Draggable lead" tabIndex={0}
      onClick={() => !overlay && go('record/lead/' + lead.id)} onKeyDown={e => { if (e.key === 'Enter') go('record/lead/' + lead.id) }}
      className={'cursor-grab touch-manipulation rounded-[10px] border border-line bg-raised p-3 hover:border-line-strong ' + (isDragging ? 'opacity-40' : '') + (overlay ? ' shadow-float' : '')}>
      <div className="flex items-start justify-between gap-2"><p className="truncate font-medium">{lead.organisation?.name ?? lead.contact?.name}</p><PriorityPill p={lead.priority} /></div>
      <p className="meta mt-0.5 truncate">{lead.contact?.name}</p>
      <div className="mt-2 flex items-center justify-between gap-2"><span className="meta truncate">{SEGMENTS[lead.segment] ?? 'No segment'}</span><span className="meta num">{lead.nextFollowUpOn ? day(lead.nextFollowUpOn) : ''}</span></div>
    </div>
  )
}
function Column({ stage, leads, count }: { stage: Stage; leads: Lead[]; count: number }) {
  const { setNodeRef, isOver } = useDroppable({ id: stage.code })
  return (
    <section ref={setNodeRef} aria-label={stage.label} className={'flex max-h-full w-[264px] shrink-0 flex-col rounded-[10px] border p-2 ' + (isOver ? 'border-gold bg-stone-2' : 'border-line bg-stone')}>
      <header className="flex items-center justify-between px-1 pb-2 pt-1"><h2 className="section-title">{stage.label}</h2><span className="num text-ink-3">{count}</span></header>
      <div className="flex min-h-16 flex-col gap-2 overflow-y-auto">{leads.map(l => <Card key={l.id} lead={l} />)}</div>
    </section>
  )
}

export function Pipeline({ params }: { params: URLSearchParams }) {
  const toast = useToast()
  const stages = useAsync(() => get<{ stages: Stage[] }>('action=crm_stages'), [])
  const views = useAsync(() => get<{ views: SavedView[] }>('action=crm_saved_views&objectType=leads'), [])
  const [priority, setPriority] = useState(''); const [segment, setSegment] = useState(''); const [archived, setArchived] = useState(false)
  const leads = useAsync(() => get<{ leads: Lead[] }>(`action=crm_leads${archived ? '&archived=1' : ''}${priority ? '&priority=' + priority : ''}${segment ? '&segment=' + segment : ''}`), [archived, priority, segment])
  const [local, setLocal] = useState<Lead[]>([]); const [dragging, setDragging] = useState<Lead | null>(null)
  const [open, setOpen] = useState(false)
  useEffect(() => { if (leads.data) setLocal(leads.data.leads) }, [leads.data])
  useEffect(() => { if (params.get('new')) setOpen(true) }, [params])
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }), useSensor(KeyboardSensor))
  const cols = useMemo(() => (stages.data?.stages ?? []).filter(s => archived ? s.terminal : !s.terminal), [stages.data, archived])

  async function onEnd(e: DragEndEvent) {
    setDragging(null)
    const id = Number(e.active.id), to = e.over && String(e.over.id)
    const lead = local.find(l => l.id === id)
    if (!lead || !to || lead.stage === to) return
    const before = local
    setLocal(ls => ls.map(l => l.id === id ? { ...l, stage: to } : l))
    try { await post({ action: 'crm_stage_update', id, stage: to }); toast(`Moved to ${stageLabel(to)}`) }
    catch (x) { setLocal(before); toast(explain(x), 'bad') }
  }
  const apply = (v: SavedView) => { setPriority(v.filters.priority || ''); setSegment(v.filters.segment || '') }
  async function saveView() {
    const name = window.prompt('Name this view'); if (!name) return
    try { await post({ action: 'crm_saved_view_save', objectType: 'leads', name, viewKind: 'kanban', filters: { priority, segment } }); views.reload(); toast('View saved') } catch (x) { toast(explain(x), 'bad') }
  }

  return (
    <div className="flex h-[calc(100vh-9rem)] min-h-[480px] flex-col md:h-[calc(100vh-7rem)]">
      <PageHeader title="Pipeline" sub="Drag a card to move it. Every move is written to the lead’s timeline."
        actions={<><button className="btn btn-primary" onClick={() => setOpen(true)}><Plus size={16} strokeWidth={1.5} />New lead</button></>} />
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <select aria-label="Saved views" className="input w-auto" value="" onChange={e => { const v = views.data?.views.find(x => String(x.id) === e.target.value); if (v) apply(v) }}>
          <option value="">Saved views</option>{views.data?.views.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}
        </select>
        <select aria-label="Priority" className="input w-auto" value={priority} onChange={e => setPriority(e.target.value)}><option value="">Any priority</option><option>A</option><option>B</option><option>C</option></select>
        <select aria-label="Segment" className="input w-auto" value={segment} onChange={e => setSegment(e.target.value)}><option value="">Any segment</option>{Object.entries(SEGMENTS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        <button className="btn" onClick={saveView}>Save view</button>
        <label className="ml-auto flex items-center gap-2"><input type="checkbox" checked={archived} onChange={e => setArchived(e.target.checked)} />Show archive (won, lost, do not contact)</label>
      </div>
      {leads.error || stages.error ? <ErrorLine msg="Could not load the pipeline. If this is a new database, run the portal migration first." /> : null}
      {leads.loading && !leads.data ? <Skeleton /> : (
        <DndContext sensors={sensors} onDragStart={e => setDragging(local.find(l => l.id === Number(e.active.id)) ?? null)} onDragEnd={onEnd} onDragCancel={() => setDragging(null)}>
          <div className="flex min-h-0 flex-1 items-stretch gap-3 overflow-x-auto pb-3">
            {cols.map(s => { const ls = local.filter(l => l.stage === s.code); return <Column key={s.code} stage={s} leads={ls} count={ls.length} /> })}
          </div>
          <DragOverlay>{dragging ? <Card lead={dragging} overlay /> : null}</DragOverlay>
        </DndContext>)}
      <NewLeadDrawer open={open} onOpenChange={setOpen} onCreated={l => { leads.reload(); toast('Lead added'); go('record/lead/' + l.id) }} />
    </div>
  )
}
