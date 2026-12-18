import { DndContext, DragOverlay, KeyboardSensor, PointerSensor, useDraggable, useDroppable, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core'
import { ChevronLeft, ChevronRight, MoreHorizontal, Plus } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { m, T } from '../components/motion'
import { StepNav, StepPane, useSteps } from '../components/StepForm'
import { DropdownMenu, DropdownMenuContent, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from '../components/ui/dropdown-menu'
import { NativeSelect, Textarea } from '../components/ui/input'
import { SelectField } from '../components/ui/select'
import { Stepper } from '../components/ui/stepper'
import { ApiError, explain, get, post } from '../lib/api'
import { day, SEGMENTS, stageLabel } from '../lib/format'
import { go } from '../lib/route'
import type { Lead, SavedView, Stage } from '../lib/types'
import { Drawer, ErrorLine, Field, PageHeader, PriorityPill, Skeleton, TextField, useAsync, usePrompt, useToast } from '../ui'

const BLANK = { organisationName: '', contactName: '', email: '', phone: '', segment: '', priority: 'B', fitNotes: '' }
const LEAD_STEPS = ['Who', 'How to reach them', 'Fit']
export const PRIORITIES: [string, string][] = [['A', 'Priority A'], ['B', 'Priority B'], ['C', 'Priority C']]
export const SEGMENT_OPTIONS: [string, string][] = Object.entries(SEGMENTS)

// "New lead" has seven answers, so it runs as three short steps with a progress bar. The drawer keeps what was typed when you go back.
export function NewLeadDrawer({ open, onOpenChange, onCreated }: { open: boolean; onOpenChange: (o: boolean) => void; onCreated: (l: Lead) => void }) {
  const [f, setF] = useState(BLANK)
  const [err, setErr] = useState<string>(); const [dup, setDup] = useState<{ type: string; id: number } | null>(null); const [busy, setBusy] = useState(false)
  const s = useSteps(LEAD_STEPS.length)
  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF(v => ({ ...v, [k]: e.target.value }))
  const canNext = s.step === 1 ? !!(f.organisationName.trim() || f.contactName.trim()) : true
  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!s.last) { if (canNext) s.next(); return }
    setBusy(true); setErr(undefined); setDup(null)
    try { const r = await post<{ lead: Lead }>({ action: 'crm_lead_create', ...f }); onCreated(r.lead); onOpenChange(false); setF(BLANK); s.reset() }
    catch (x) { if (x instanceof ApiError && x.code === 'duplicate') setDup(x.data.existing); setErr(explain(x)) } finally { setBusy(false) }
  }
  return (
    <Drawer open={open} onOpenChange={onOpenChange} title="New lead" description="Duplicates are checked on organisation, email and phone.">
      <form onSubmit={submit} noValidate>
        <Stepper steps={LEAD_STEPS} current={s.step} reached={s.reached} onStep={s.go} className="mb-5" />
        <StepPane step={s.step}>
          <div className="space-y-4">
            {s.step === 1 && <>
              <TextField label="Organisation" value={f.organisationName} onChange={set('organisationName')} autoFocus />
              <TextField label="Contact person" value={f.contactName} onChange={set('contactName')} hint="Add an organisation, a contact person, or both." />
            </>}
            {s.step === 2 && <>
              <TextField label="Email" type="email" inputMode="email" autoComplete="off" value={f.email} onChange={set('email')} />
              <TextField label="WhatsApp or phone" type="tel" inputMode="tel" autoComplete="off" hint="Saved in international format, for example +234 800 000 0001." value={f.phone} onChange={set('phone')} />
            </>}
            {s.step === 3 && <>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Segment">{id => <NativeSelect id={id} value={f.segment} onChange={set('segment')}><option value="">Not set</option>{SEGMENT_OPTIONS.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</NativeSelect>}</Field>
                <Field label="Priority">{id => <NativeSelect id={id} value={f.priority} onChange={set('priority')}><option>A</option><option>B</option><option>C</option></NativeSelect>}</Field>
              </div>
              <Field label="Fit notes">{id => <Textarea id={id} value={f.fitNotes} onChange={set('fitNotes')} maxLength={1000} />}</Field>
              <ErrorLine msg={err} />
              {dup && <button type="button" className="btn" onClick={() => { onOpenChange(false); go(`record/${dup.type}/${dup.id}`) }}>Open the existing record</button>}
            </>}
          </div>
        </StepPane>
        <StepNav onBack={s.step > 1 ? s.back : undefined}>
          <button type="button" className="btn" onClick={() => onOpenChange(false)}>Cancel</button>
          {s.last ? <button className="btn btn-primary" disabled={busy || !(f.organisationName.trim() || f.contactName.trim())}>{busy ? 'Saving' : 'Add lead'}</button>
            : <button className="btn btn-primary" disabled={!canNext}>Next</button>}
        </StepNav>
      </form>
    </Drawer>
  )
}

function CardBody({ lead, stages, onMove, menu = true }: { lead: Lead; stages: Stage[]; onMove?: (id: number, to: string) => void; menu?: boolean }) {
  return (
    <>
      <div className="flex items-start justify-between gap-2">
        <p className="min-w-0 break-words font-medium line-clamp-2">{lead.organisation?.name ?? lead.contact?.name}</p>
        <span className="flex shrink-0 items-center gap-1">
          <PriorityPill p={lead.priority} />
          {menu && onMove && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button type="button" className="btn btn-quiet btn-icon -my-1 -mr-1 size-7 min-h-7 min-w-7" aria-label={`Move ${lead.organisation?.name ?? lead.contact?.name ?? 'lead'} to another stage`} onClick={e => e.stopPropagation()}><MoreHorizontal size={16} strokeWidth={1.5} /></button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" onClick={e => e.stopPropagation()}>
                <DropdownMenuLabel>Move to stage</DropdownMenuLabel>
                <DropdownMenuRadioGroup value={lead.stage} onValueChange={v => onMove(lead.id, v)}>
                  {stages.map(s => <DropdownMenuRadioItem key={s.code} value={s.code}>{s.label}</DropdownMenuRadioItem>)}
                </DropdownMenuRadioGroup>
              </DropdownMenuContent>
            </DropdownMenu>)}
        </span>
      </div>
      <p className="meta mt-0.5 break-words line-clamp-2">{lead.contact?.name}</p>
      <div className="mt-2 flex items-start justify-between gap-2"><span className="meta min-w-0 break-words">{SEGMENTS[lead.segment] ?? 'No segment'}</span><span className="meta num shrink-0 whitespace-nowrap">{lead.nextFollowUpOn ? day(lead.nextFollowUpOn) : ''}</span></div>
    </>
  )
}

function Card({ lead, stages, onMove }: { lead: Lead; stages: Stage[]; onMove: (id: number, to: string) => void }) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: lead.id })
  return (
    <div ref={setNodeRef} {...attributes} {...listeners} role="button" aria-roledescription="Draggable lead" tabIndex={0}
      onClick={() => go('record/lead/' + lead.id)}
      onKeyDown={e => { if (e.target !== e.currentTarget) return; if (e.key === 'Enter') go('record/lead/' + lead.id); else (listeners as any)?.onKeyDown?.(e) }}
      className={'cursor-grab touch-manipulation rounded-[10px] border border-line bg-raised p-3 transition-[border-color,opacity] duration-150 hover:border-line-strong ' + (isDragging ? 'opacity-40' : '')}>
      <CardBody lead={lead} stages={stages} onMove={onMove} />
    </div>
  )
}
function Column({ stage, leads, stages, onMove }: { stage: Stage; leads: Lead[]; stages: Stage[]; onMove: (id: number, to: string) => void }) {
  const { setNodeRef, isOver } = useDroppable({ id: stage.code })
  return (
    <section ref={setNodeRef} id={'stage-' + stage.code} aria-label={stage.label} className={'flex max-h-full w-[264px] shrink-0 flex-col rounded-[10px] border p-2 transition-colors duration-150 ' + (isOver ? 'border-gold bg-stone-2' : 'border-line bg-stone')}>
      <header className="flex items-center justify-between px-1 pb-2 pt-1"><h2 className="section-title">{stage.label}</h2><span className="num text-ink-3">{leads.length}</span></header>
      <div className="flex min-h-16 flex-col gap-2 overflow-y-auto">{leads.map(l => <Card key={l.id} lead={l} stages={stages} onMove={onMove} />)}</div>
    </section>
  )
}

const prefersReduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches

// The stage columns are 264 px wide (DESIGN.md), so seven do not fit at 1440 px. Instead of cutting one off, the board says it scrolls:
// a drawn scrollbar, fading edges, arrow buttons, a "stages a to b of n" line and a stage index that jumps to any column.
// The scroll area is a focusable region, so arrow keys scroll it too.
function Board({ cols, leadsBy, onMove, stages }: { cols: Stage[]; leadsBy: (code: string) => Lead[]; onMove: (id: number, to: string) => void; stages: Stage[] }) {
  const ref = useRef<HTMLDivElement>(null)
  const [edge, setEdge] = useState({ left: false, right: false, from: 1, to: cols.length })
  const measure = useCallback(() => {
    const el = ref.current; if (!el) return
    const kids = [...el.children] as HTMLElement[]
    // A stage counts as "in view" when all of it is. If none is (scrolled between two), report the one showing the most.
    const L = el.scrollLeft, R = L + el.clientWidth
    const full = kids.flatMap((k, i) => (k.offsetLeft >= L - 1 && k.offsetLeft + k.offsetWidth <= R + 1 ? [i + 1] : []))
    let from = full[0], to = full[full.length - 1]
    if (!full.length) {
      const shown = kids.map(k => Math.max(0, Math.min(R, k.offsetLeft + k.offsetWidth) - Math.max(L, k.offsetLeft)))
      from = to = shown.indexOf(Math.max(...shown)) + 1
    }
    setEdge(e => { const n = { left: L > 2, right: R < el.scrollWidth - 2, from, to }; return e.left === n.left && e.right === n.right && e.from === n.from && e.to === n.to ? e : n })
  }, [])
  useEffect(() => { measure(); const el = ref.current; if (!el) return; const ro = new ResizeObserver(measure); ro.observe(el); return () => ro.disconnect() }, [measure, cols.length])
  const by = (dx: number) => ref.current?.scrollBy({ left: dx, behavior: prefersReduced() ? 'auto' : 'smooth' })
  const jump = (code: string) => document.getElementById('stage-' + code)?.scrollIntoView({ behavior: prefersReduced() ? 'auto' : 'smooth', inline: 'start', block: 'nearest' })
  const hidden = edge.left || edge.right
  return (
    <>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <ul className="flex flex-wrap gap-1.5" aria-label="Jump to a stage">
          {cols.map(c => <li key={c.code}><button type="button" onClick={() => jump(c.code)} className="btn min-h-7 gap-1.5 px-2 text-[12px]">{c.label}<span className="num text-ink-3">{leadsBy(c.code).length}</span></button></li>)}
        </ul>
        <div className="flex items-center gap-2">
          <p className="meta" aria-live="polite">{hidden ? <>{edge.from === edge.to ? <>Stage <span className="num">{edge.from}</span></> : <>Stages <span className="num">{edge.from}</span> to <span className="num">{edge.to}</span></>} of <span className="num">{cols.length}</span>. {edge.right ? 'Scroll sideways for the rest.' : 'Scroll back for earlier stages.'}</> : <>All <span className="num">{cols.length}</span> stages shown.</>}</p>
          <button type="button" className="btn btn-icon" aria-label="Scroll stages left" disabled={!edge.left} onClick={() => by(-552)}><ChevronLeft size={16} strokeWidth={1.5} /></button>
          <button type="button" className="btn btn-icon" aria-label="Scroll stages right" disabled={!edge.right} onClick={() => by(552)}><ChevronRight size={16} strokeWidth={1.5} /></button>
        </div>
      </div>
      <div className="relative min-h-0 flex-1">
        <div ref={ref} onScroll={measure} tabIndex={0} role="region" aria-label="Pipeline stages. Scrolls sideways; use the arrow keys when this area is focused." className="scroll-x absolute inset-0 flex items-stretch gap-3 overflow-x-auto pb-3">
          {cols.map(s => <Column key={s.code} stage={s} leads={leadsBy(s.code)} stages={stages} onMove={onMove} />)}
        </div>
        <span aria-hidden className="pointer-events-none absolute inset-y-0 left-0 w-8 transition-opacity duration-200" style={{ opacity: edge.left ? 1 : 0, background: 'linear-gradient(to right, var(--color-ivory), transparent)' }} />
        <span aria-hidden className="pointer-events-none absolute inset-y-0 right-0 w-10 transition-opacity duration-200" style={{ opacity: edge.right ? 1 : 0, background: 'linear-gradient(to left, var(--color-ivory), transparent)' }} />
      </div>
    </>
  )
}

export function Pipeline({ params }: { params: URLSearchParams }) {
  const toast = useToast(); const askName = usePrompt()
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
  const allStages = stages.data?.stages ?? []
  const leadsBy = useCallback((code: string) => local.filter(l => l.stage === code), [local])

  async function moveLead(id: number, to: string) {
    const lead = local.find(l => l.id === id)
    if (!lead || lead.stage === to) return
    const before = local
    setLocal(ls => ls.map(l => l.id === id ? { ...l, stage: to } : l))
    try { await post({ action: 'crm_stage_update', id, stage: to }); toast(`Moved to ${stageLabel(to)}`) }
    catch (x) { setLocal(before); toast(explain(x), 'bad') }
  }
  function onEnd(e: DragEndEvent) { setDragging(null); const to = e.over && String(e.over.id); if (to) moveLead(Number(e.active.id), to) }
  const apply = (v: SavedView) => { setPriority(v.filters.priority || ''); setSegment(v.filters.segment || '') }
  async function saveView() {
    const name = await askName({ title: 'Save this view', body: 'Saves the current priority and segment filters to the pinned views.', label: 'View name', action: 'Save view' }); if (!name) return
    try { await post({ action: 'crm_saved_view_save', objectType: 'leads', name, viewKind: 'kanban', filters: { priority, segment } }); views.reload(); toast('View saved') } catch (x) { toast(explain(x), 'bad') }
  }

  return (
    <div className="flex min-h-[720px] flex-col md:min-h-[560px] md:h-[calc(100dvh-7rem)]">
      <PageHeader title="Pipeline" sub="Drag a card, or use its menu, to move it. Every move is written to the lead’s timeline."
        actions={<button className="btn btn-primary" onClick={() => setOpen(true)}><Plus size={16} strokeWidth={1.5} />New lead</button>} />
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <SelectField label="Saved views" value="" anyLabel="Saved views" onChange={id => { const v = views.data?.views.find(x => String(x.id) === id); if (v) apply(v) }} options={(views.data?.views ?? []).map(v => [String(v.id), v.name])} />
        <SelectField label="Priority" value={priority} onChange={setPriority} anyLabel="Any priority" options={PRIORITIES} />
        <SelectField label="Segment" value={segment} onChange={setSegment} anyLabel="Any segment" options={SEGMENT_OPTIONS} />
        <button className="btn" onClick={saveView}>Save view</button>
        <label className="ml-auto flex items-center gap-2"><input type="checkbox" checked={archived} onChange={e => setArchived(e.target.checked)} />Show archive (won, lost, do not contact)</label>
      </div>
      {leads.error || stages.error ? <ErrorLine msg="Could not load the pipeline. If this is a new database, run the portal migration first." /> : null}
      {leads.loading && !leads.data ? <Skeleton /> : (
        <DndContext sensors={sensors} onDragStart={e => setDragging(local.find(l => l.id === Number(e.active.id)) ?? null)} onDragEnd={onEnd} onDragCancel={() => setDragging(null)}>
          <Board cols={cols} leadsBy={leadsBy} onMove={moveLead} stages={allStages} />
          {/* The lifted card: scales up 3% and carries the floating shadow while dragged, then settles into the column (200 ms). */}
          <DragOverlay dropAnimation={prefersReduced() ? null : { duration: 200, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' }}>
            {dragging ? <m.div initial={{ scale: 1 }} animate={{ scale: 1.03 }} transition={T.fast} className="w-[248px] cursor-grabbing rounded-[10px] border border-line-strong bg-raised p-3 shadow-float"><CardBody lead={dragging} stages={allStages} menu={false} /></m.div> : null}
          </DragOverlay>
        </DndContext>)}
      <NewLeadDrawer open={open} onOpenChange={setOpen} onCreated={l => { leads.reload(); toast('Lead added'); go('record/lead/' + l.id) }} />
    </div>
  )
}
