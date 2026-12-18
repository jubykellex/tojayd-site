import { flexRender, getCoreRowModel, getSortedRowModel, useReactTable, type ColumnDef, type SortingState, type VisibilityState } from '@tanstack/react-table'
import { ArrowDown, ArrowUp, Columns3, Plus, Rows3 } from 'lucide-react'
import { useMemo, useState } from 'react'
import { explain, get, post } from '../lib/api'
import { ago, day, SEGMENTS } from '../lib/format'
import { go } from '../lib/route'
import type { Lead, SavedView } from '../lib/types'
import { Input } from '../components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '../components/ui/popover'
import { SelectField } from '../components/ui/select'
import { CardList, RecordCard, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../components/ui/table'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../components/ui/tabs'
import { Tooltip } from '../components/ui/tooltip'
import { Empty, ErrorLine, PageHeader, Panel, PriorityPill, Skeleton, StagePill, useAsync, useDebounced, usePrompt, useToast } from '../ui'
import { NewLeadDrawer, PRIORITIES, SEGMENT_OPTIONS } from './PipelineView'

type ContactRow = { id: number; name: string; email: string; phone: string; roleTitle: string; organisation: { id: number; name: string } | null; leadId: number | null }

const STAGE_OPTIONS: [string, string][] = ['new', 'drafted', 'sent', 'replied', 'qualified', 'hold', 'bounced', 'won', 'lost', 'do_not_contact'].map(c => [c, c.replace(/_/g, ' ').replace(/^./, x => x.toUpperCase())])
const COLUMN_LABELS: Record<string, string> = { organisation: 'Organisation', contact: 'Contact', stage: 'Stage', priority: 'Priority', segment: 'Segment', followUp: 'Follow-up', lastTouch: 'Last touch' }

export function Contacts() {
  const toast = useToast(); const askName = usePrompt()
  const [mode, setMode] = useState<'leads' | 'contacts'>('leads')
  const [search, setSearch] = useState(''); const q = useDebounced(search)
  const [stage, setStage] = useState(''); const [priority, setPriority] = useState(''); const [segment, setSegment] = useState(''); const [due, setDue] = useState(false); const [archived, setArchived] = useState(false)
  const [sorting, setSorting] = useState<SortingState>([{ id: 'lastTouch', desc: true }])
  const [vis, setVis] = useState<VisibilityState>({}); const [compact, setCompact] = useState(false)
  const [open, setOpen] = useState(false)
  const views = useAsync(() => get<{ views: SavedView[] }>('action=crm_saved_views&objectType=leads'), [])
  const leads = useAsync(() => get<{ leads: Lead[] }>(`action=crm_leads&search=${encodeURIComponent(q)}${stage ? '&stage=' + stage : ''}${priority ? '&priority=' + priority : ''}${segment ? '&segment=' + segment : ''}${due ? '&followUpDue=1' : ''}${archived ? '&archived=1' : ''}`), [q, stage, priority, segment, due, archived])
  const contacts = useAsync(() => get<{ contacts: ContactRow[] }>(`action=crm_contacts&search=${encodeURIComponent(q)}`), [q])

  const columns = useMemo<ColumnDef<Lead>[]>(() => [
    { id: 'organisation', header: 'Organisation', accessorFn: l => l.organisation?.name ?? '', cell: c => <span className="font-medium">{c.getValue<string>() || '—'}</span> },
    { id: 'contact', header: 'Contact', accessorFn: l => l.contact?.name ?? '', cell: c => <div><div>{c.getValue<string>()}</div><div className="meta num">{c.row.original.contact?.phone}</div></div> },
    { id: 'stage', header: 'Stage', accessorFn: l => l.stage, cell: c => <StagePill stage={c.getValue<string>()} /> },
    { id: 'priority', header: 'Priority', accessorFn: l => l.priority, cell: c => <PriorityPill p={c.getValue<string>()} /> },
    { id: 'segment', header: 'Segment', accessorFn: l => SEGMENTS[l.segment] ?? '', cell: c => c.getValue<string>() || <span className="text-ink-3">Not set</span> },
    { id: 'followUp', header: 'Follow-up', accessorFn: l => l.nextFollowUpOn ?? '', cell: c => <span className="num">{day(c.getValue<string>())}</span>, meta: { right: true } },
    { id: 'lastTouch', header: 'Last touch', accessorFn: l => l.lastTouchAt ?? '', cell: c => <span className="meta">{ago(c.getValue<string>() || null)}</span> },
  ], [])
  const table = useReactTable({ data: leads.data?.leads ?? [], columns, state: { sorting, columnVisibility: vis }, onSortingChange: setSorting, onColumnVisibilityChange: setVis, getCoreRowModel: getCoreRowModel(), getSortedRowModel: getSortedRowModel() })

  const apply = (v: SavedView) => { setStage(v.filters.stage || ''); setPriority(v.filters.priority || ''); setSegment(v.filters.segment || ''); setDue(v.filters.followUpDue === '1'); setSearch(v.filters.search || '') }
  async function saveView() {
    const name = await askName({ title: 'Save this view', body: 'Saves the current search, filters, sort and columns to the pinned views.', label: 'View name', action: 'Save view' }); if (!name) return
    try {
      await post({ action: 'crm_saved_view_save', objectType: 'leads', name, viewKind: 'table', filters: { search: q, stage, priority, segment, followUpDue: due ? '1' : '' }, sort: sorting[0] ?? {}, visibleColumns: Object.keys(COLUMN_LABELS).filter(k => vis[k] !== false) })
      views.reload(); toast('View saved')
    } catch (x) { toast(explain(x), 'bad') }
  }
  const rows = table.getRowModel().rows
  const rowH = compact ? 'h-8' : 'h-10'

  return (
    <Tabs value={mode} onValueChange={v => setMode(v as 'leads' | 'contacts')}>
      <PageHeader title="Contacts and leads" sub="Search, filter and save views. Open an entry to see its record."
        actions={<button className="btn btn-primary" onClick={() => setOpen(true)}><Plus size={16} strokeWidth={1.5} />New lead</button>} />
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <TabsList aria-label="Object" className="mb-0 gap-0 rounded-[8px] border border-line-strong p-0.5">
          {(['leads', 'contacts'] as const).map(m => <TabsTrigger key={m} value={m} className="h-7 rounded-[6px] border-b-0 data-[state=active]:bg-ink data-[state=active]:text-on-ink">{m === 'leads' ? 'Leads' : 'Contacts'}</TabsTrigger>)}
        </TabsList>
        <Input className="max-w-64" type="search" placeholder="Search name, email, phone" aria-label="Search" value={search} onChange={e => setSearch(e.target.value)} />
        {mode === 'leads' && <>
          <SelectField label="Saved views" value="" anyLabel="Saved views" onChange={id => { const v = views.data?.views.find(x => String(x.id) === id); if (v) apply(v) }} options={(views.data?.views ?? []).map(v => [String(v.id), v.name])} />
          <SelectField label="Stage" value={stage} onChange={setStage} anyLabel="Any stage" options={STAGE_OPTIONS} />
          <SelectField label="Priority" value={priority} onChange={setPriority} anyLabel="Any priority" options={PRIORITIES} />
          <SelectField label="Segment" value={segment} onChange={setSegment} anyLabel="Any segment" options={SEGMENT_OPTIONS} />
          <label className="flex min-h-8 items-center gap-2"><input type="checkbox" checked={due} onChange={e => setDue(e.target.checked)} />Follow-up due</label>
          <label className="flex min-h-8 items-center gap-2"><input type="checkbox" checked={archived} onChange={e => setArchived(e.target.checked)} />Archive</label>
          <div className="flex items-center gap-2 md:hidden">
            <SelectField label="Sort by" value={sorting[0]?.id ?? 'lastTouch'} onChange={id => setSorting([{ id, desc: sorting[0]?.desc ?? false }])} options={Object.entries(COLUMN_LABELS)} />
            <Tooltip label={sorting[0]?.desc ? 'Sorted high to low. Tap for low to high' : 'Sorted low to high. Tap for high to low'} side="bottom"><button className="btn btn-icon" aria-label={sorting[0]?.desc ? 'Sort order: descending. Switch to ascending' : 'Sort order: ascending. Switch to descending'} onClick={() => setSorting([{ id: sorting[0]?.id ?? 'lastTouch', desc: !(sorting[0]?.desc ?? true) }])}>{sorting[0]?.desc ? <ArrowDown size={16} strokeWidth={1.5} /> : <ArrowUp size={16} strokeWidth={1.5} />}</button></Tooltip>
          </div>
          <div className="ml-auto flex gap-2">
            <button className="btn" onClick={saveView}>Save view</button>
            <Tooltip label={compact ? 'Standard rows' : 'Compact rows'} side="bottom"><button className="btn btn-icon" aria-label={compact ? 'Standard rows' : 'Compact rows'} aria-pressed={compact} onClick={() => setCompact(c => !c)}><Rows3 size={16} strokeWidth={1.5} /></button></Tooltip>
            <Popover>
              <Tooltip label="Choose columns" side="bottom"><PopoverTrigger asChild><button className="btn btn-icon" aria-label="Choose columns"><Columns3 size={16} strokeWidth={1.5} /></button></PopoverTrigger></Tooltip>
              <PopoverContent>{table.getAllLeafColumns().map(c => <label key={c.id} className="flex h-8 items-center gap-2 px-2"><input type="checkbox" checked={c.getIsVisible()} onChange={c.getToggleVisibilityHandler()} />{COLUMN_LABELS[c.id]}</label>)}</PopoverContent>
            </Popover>
          </div>
        </>}
      </div>

      <TabsContent value={mode}><Panel className="overflow-hidden">
        {mode === 'leads' ? (
          leads.error ? <div className="p-4"><ErrorLine msg="Could not load leads. If this is a new database, run the portal migration first." /></div>
          : leads.loading && !leads.data ? <Skeleton rows={6} />
          : rows.length === 0 ? <Empty title="No leads match">Change the filters, or add the first lead.<div className="mt-3"><button className="btn btn-primary" onClick={() => setOpen(true)}>New lead</button></div></Empty>
          : (<>
            <CardList label="Leads">{rows.map(r => { const l = r.original; const on = (id: string) => vis[id] !== false
              // Title follows the Organisation column. Hidden: the contact name leads (and is not repeated below); no contact name: a plain lead number, so the card is always identifiable.
              const orgTitle = on('organisation'); const title = orgTitle ? (l.organisation?.name || '—') : (l.contact?.name || 'Lead ' + l.id)
              const contactIsTitle = !orgTitle && !!l.contact?.name; const showContact = on('contact') && !contactIsTitle && !!l.contact?.name
              const showPhone = on('contact') && !!l.contact?.phone
              return (
              <RecordCard key={r.id} onOpen={() => go('record/lead/' + l.id)}>
                <div className="flex items-start justify-between gap-3"><span className="min-w-0 font-medium">{title}</span>{on('stage') && <StagePill stage={l.stage} />}</div>
                {(showContact || showPhone) && <div className="mt-0.5">{showContact && l.contact?.name}{showPhone && <span className={'meta num ' + (showContact ? 'block' : '')}>{l.contact!.phone}</span>}</div>}
                <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
                  {on('priority') && <PriorityPill p={l.priority} />}
                  {on('segment') && <span className="meta">{SEGMENTS[l.segment] || 'Segment not set'}</span>}
                  {on('followUp') && <span className="meta">Follow-up <span className="num">{day(l.nextFollowUpOn) || 'not set'}</span></span>}
                  {on('lastTouch') && <span className="meta">Last touch {ago(l.lastTouchAt || null)}</span>}
                </div>
              </RecordCard>) })}</CardList>
            <div className="hidden md:block"><Table wrap="max-h-[calc(100dvh-18rem)]" className="min-w-[760px]">
              <TableHeader>{table.getHeaderGroups().map(hg => <tr key={hg.id}>{hg.headers.map(h => (
                <TableHead key={h.id} aria-sort={h.column.getIsSorted() === 'asc' ? 'ascending' : h.column.getIsSorted() === 'desc' ? 'descending' : 'none'}>
                  <button className="inline-flex items-center gap-1" onClick={h.column.getToggleSortingHandler()}>{flexRender(h.column.columnDef.header, h.getContext())}{h.column.getIsSorted() === 'asc' ? <ArrowUp size={12} /> : h.column.getIsSorted() === 'desc' ? <ArrowDown size={12} /> : null}</button>
                </TableHead>))}</tr>)}</TableHeader>
              <TableBody>{rows.map(r => (
                <TableRow key={r.id} tabIndex={0} className={'cursor-pointer ' + rowH} onClick={() => go('record/lead/' + r.original.id)} onKeyDown={e => e.key === 'Enter' && go('record/lead/' + r.original.id)}>
                  {r.getVisibleCells().map(c => <TableCell key={c.id}>{flexRender(c.column.columnDef.cell, c.getContext())}</TableCell>)}
                </TableRow>))}</TableBody>
            </Table></div></>)
        ) : (
          contacts.loading && !contacts.data ? <Skeleton rows={6} /> : (contacts.data?.contacts.length ?? 0) === 0 ? <Empty title="No contacts yet">Contacts are created with leads.</Empty> : (<>
            <CardList label="Contacts">{contacts.data!.contacts.map(c => (
              <RecordCard key={c.id} onOpen={() => go(c.leadId ? 'record/lead/' + c.leadId : 'record/contact/' + c.id)}>
                <span className="font-medium">{c.name}</span>
                {c.organisation?.name && <span className="block">{c.organisation.name}</span>}
                {c.email && <span className="meta block break-all">{c.email}</span>}
                {c.phone && <span className="meta num block">{c.phone}</span>}
              </RecordCard>))}</CardList>
            <div className="hidden md:block"><Table wrap="max-h-[calc(100dvh-18rem)]" className="min-w-[640px]">
              <TableHeader><tr><TableHead>Name</TableHead><TableHead>Organisation</TableHead><TableHead>Email</TableHead><TableHead>Phone</TableHead></tr></TableHeader>
              <TableBody>{contacts.data!.contacts.map(c => (
                <TableRow key={c.id} tabIndex={0} className={'cursor-pointer ' + rowH} onClick={() => go(c.leadId ? 'record/lead/' + c.leadId : 'record/contact/' + c.id)} onKeyDown={e => e.key === 'Enter' && go(c.leadId ? 'record/lead/' + c.leadId : 'record/contact/' + c.id)}>
                  <TableCell className="font-medium">{c.name}</TableCell><TableCell>{c.organisation?.name}</TableCell><TableCell>{c.email}</TableCell><TableCell className="num whitespace-nowrap">{c.phone}</TableCell></TableRow>))}</TableBody>
            </Table></div></>))}
      </Panel></TabsContent>
      <p className="meta mt-2 num">{mode === 'leads' ? rows.length + ' leads' : (contacts.data?.contacts.length ?? 0) + ' contacts'}</p>
      <NewLeadDrawer open={open} onOpenChange={setOpen} onCreated={l => { leads.reload(); contacts.reload(); go('record/lead/' + l.id) }} />
    </Tabs>
  )
}
