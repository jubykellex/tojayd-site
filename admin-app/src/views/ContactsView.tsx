import { flexRender, getCoreRowModel, getSortedRowModel, useReactTable, type ColumnDef, type SortingState, type VisibilityState } from '@tanstack/react-table'
import { ArrowDown, ArrowUp, Columns3, Plus, Rows3 } from 'lucide-react'
import { useMemo, useState } from 'react'
import { explain, get, post } from '../lib/api'
import { ago, day, SEGMENTS } from '../lib/format'
import { go } from '../lib/route'
import type { Lead, SavedView } from '../lib/types'
import { Empty, ErrorLine, PageHeader, Panel, PriorityPill, Skeleton, StagePill, useAsync, useDebounced, useToast } from '../ui'
import { NewLeadDrawer } from './PipelineView'

type ContactRow = { id: number; name: string; email: string; phone: string; roleTitle: string; organisation: { id: number; name: string } | null; leadId: number | null }

const COLUMN_LABELS: Record<string, string> = { organisation: 'Organisation', contact: 'Contact', stage: 'Stage', priority: 'Priority', segment: 'Segment', followUp: 'Follow-up', lastTouch: 'Last touch' }

export function Contacts() {
  const toast = useToast()
  const [mode, setMode] = useState<'leads' | 'contacts'>('leads')
  const [search, setSearch] = useState(''); const q = useDebounced(search)
  const [stage, setStage] = useState(''); const [priority, setPriority] = useState(''); const [segment, setSegment] = useState(''); const [due, setDue] = useState(false); const [archived, setArchived] = useState(false)
  const [sorting, setSorting] = useState<SortingState>([{ id: 'lastTouch', desc: true }])
  const [vis, setVis] = useState<VisibilityState>({}); const [compact, setCompact] = useState(false); const [colMenu, setColMenu] = useState(false)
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
    const name = window.prompt('Name this view'); if (!name) return
    try {
      await post({ action: 'crm_saved_view_save', objectType: 'leads', name, viewKind: 'table', filters: { search: q, stage, priority, segment, followUpDue: due ? '1' : '' }, sort: sorting[0] ?? {}, visibleColumns: Object.keys(COLUMN_LABELS).filter(k => vis[k] !== false) })
      views.reload(); toast('View saved')
    } catch (x) { toast(explain(x), 'bad') }
  }
  const rows = table.getRowModel().rows
  const rowH = compact ? 'h-8' : 'h-10'

  return (
    <>
      <PageHeader title="Contacts and leads" sub="Search, filter and save views. Click a row to open its record."
        actions={<button className="btn btn-primary" onClick={() => setOpen(true)}><Plus size={16} strokeWidth={1.5} />New lead</button>} />
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div role="tablist" aria-label="Object" className="flex rounded-[8px] border border-line-strong">
          {(['leads', 'contacts'] as const).map(m => <button key={m} role="tab" aria-selected={mode === m} onClick={() => setMode(m)} className={'h-8 px-3 first:rounded-l-[7px] last:rounded-r-[7px] ' + (mode === m ? 'bg-ink text-on-ink' : 'hover:bg-stone')}>{m === 'leads' ? 'Leads' : 'Contacts'}</button>)}
        </div>
        <input className="input max-w-64" type="search" placeholder="Search name, email, phone" aria-label="Search" value={search} onChange={e => setSearch(e.target.value)} />
        {mode === 'leads' && <>
          <select aria-label="Saved views" className="input w-auto" value="" onChange={e => { const v = views.data?.views.find(x => String(x.id) === e.target.value); if (v) apply(v) }}><option value="">Saved views</option>{views.data?.views.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}</select>
          <select aria-label="Stage" className="input w-auto" value={stage} onChange={e => setStage(e.target.value)}><option value="">Any stage</option>{['new', 'drafted', 'sent', 'replied', 'qualified', 'hold', 'bounced', 'won', 'lost', 'do_not_contact'].map(s => <option key={s} value={s}>{s.replace(/_/g, ' ').replace(/^./, c => c.toUpperCase())}</option>)}</select>
          <select aria-label="Priority" className="input w-auto" value={priority} onChange={e => setPriority(e.target.value)}><option value="">Any priority</option><option>A</option><option>B</option><option>C</option></select>
          <select aria-label="Segment" className="input w-auto" value={segment} onChange={e => setSegment(e.target.value)}><option value="">Any segment</option>{Object.entries(SEGMENTS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
          <label className="flex items-center gap-2"><input type="checkbox" checked={due} onChange={e => setDue(e.target.checked)} />Follow-up due</label>
          <label className="flex items-center gap-2"><input type="checkbox" checked={archived} onChange={e => setArchived(e.target.checked)} />Archive</label>
          <div className="relative ml-auto flex gap-2">
            <button className="btn" onClick={saveView}>Save view</button>
            <button className="btn btn-icon" aria-label={compact ? 'Standard rows' : 'Compact rows'} aria-pressed={compact} onClick={() => setCompact(c => !c)}><Rows3 size={16} strokeWidth={1.5} /></button>
            <button className="btn btn-icon" aria-label="Choose columns" aria-expanded={colMenu} onClick={() => setColMenu(o => !o)}><Columns3 size={16} strokeWidth={1.5} /></button>
            {colMenu && <div className="absolute right-0 top-9 z-20 w-48 rounded-[10px] border border-line-strong bg-raised p-2 shadow-float">{table.getAllLeafColumns().map(c => <label key={c.id} className="flex h-8 items-center gap-2 px-2"><input type="checkbox" checked={c.getIsVisible()} onChange={c.getToggleVisibilityHandler()} />{COLUMN_LABELS[c.id]}</label>)}</div>}
          </div>
        </>}
      </div>

      <Panel className="overflow-hidden">
        {mode === 'leads' ? (
          leads.error ? <div className="p-4"><ErrorLine msg="Could not load leads. If this is a new database, run the portal migration first." /></div>
          : leads.loading && !leads.data ? <Skeleton rows={6} />
          : rows.length === 0 ? <Empty title="No leads match">Change the filters, or add the first lead.<div className="mt-3"><button className="btn btn-primary" onClick={() => setOpen(true)}>New lead</button></div></Empty>
          : (
            <div className="max-h-[calc(100vh-18rem)] overflow-auto">
              <table className="w-full min-w-[760px] border-collapse">
                <thead>{table.getHeaderGroups().map(hg => <tr key={hg.id}>{hg.headers.map(h => (
                  <th key={h.id} className="th" aria-sort={h.column.getIsSorted() === 'asc' ? 'ascending' : h.column.getIsSorted() === 'desc' ? 'descending' : 'none'}>
                    <button className="inline-flex items-center gap-1" onClick={h.column.getToggleSortingHandler()}>{flexRender(h.column.columnDef.header, h.getContext())}{h.column.getIsSorted() === 'asc' ? <ArrowUp size={12} /> : h.column.getIsSorted() === 'desc' ? <ArrowDown size={12} /> : null}</button>
                  </th>))}</tr>)}</thead>
                <tbody>{rows.map(r => (
                  <tr key={r.id} tabIndex={0} className={'row-hover cursor-pointer ' + rowH} onClick={() => go('record/lead/' + r.original.id)} onKeyDown={e => e.key === 'Enter' && go('record/lead/' + r.original.id)}>
                    {r.getVisibleCells().map(c => <td key={c.id} className="td">{flexRender(c.column.columnDef.cell, c.getContext())}</td>)}
                  </tr>))}</tbody>
              </table>
            </div>)
        ) : (
          contacts.loading && !contacts.data ? <Skeleton rows={6} /> : (contacts.data?.contacts.length ?? 0) === 0 ? <Empty title="No contacts yet">Contacts are created with leads.</Empty> : (
            <div className="max-h-[calc(100vh-18rem)] overflow-auto">
              <table className="w-full min-w-[640px] border-collapse">
                <thead><tr><th className="th">Name</th><th className="th">Organisation</th><th className="th">Email</th><th className="th">Phone</th></tr></thead>
                <tbody>{contacts.data!.contacts.map(c => (
                  <tr key={c.id} tabIndex={0} className={'row-hover cursor-pointer ' + rowH} onClick={() => go(c.leadId ? 'record/lead/' + c.leadId : 'record/contact/' + c.id)} onKeyDown={e => e.key === 'Enter' && go(c.leadId ? 'record/lead/' + c.leadId : 'record/contact/' + c.id)}>
                    <td className="td font-medium">{c.name}</td><td className="td">{c.organisation?.name}</td><td className="td">{c.email}</td><td className="td num">{c.phone}</td></tr>))}</tbody>
              </table>
            </div>))}
      </Panel>
      <p className="meta mt-2 num">{mode === 'leads' ? rows.length + ' leads' : (contacts.data?.contacts.length ?? 0) + ' contacts'}</p>
      <NewLeadDrawer open={open} onOpenChange={setOpen} onCreated={l => { leads.reload(); contacts.reload(); go('record/lead/' + l.id) }} />
    </>
  )
}
