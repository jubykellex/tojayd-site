import { Command } from 'cmdk'
import * as Dialog from '@radix-ui/react-dialog'
import { CalendarPlus, FilePlus2, Plus, ReceiptText, Search, UserPlus } from 'lucide-react'
import { useEffect, useState } from 'react'
import { get } from '../lib/api'
import { go } from '../lib/route'
import type { Lead } from '../lib/types'
import { NAV } from './Shell'

export function CommandPalette({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const [leads, setLeads] = useState<Lead[]>([])
  useEffect(() => { if (open) get<{ leads: Lead[] }>('action=crm_leads').then(r => setLeads(r.leads)).catch(() => setLeads([])) }, [open])
  const run = (to: string) => { onOpenChange(false); go(to) }
  const item = 'flex h-9 cursor-pointer items-center gap-3 rounded-[8px] px-3 data-[selected=true]:bg-stone'
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[80] bg-ink/30" />
        <Dialog.Content className="fixed left-1/2 top-[14vh] z-[81] w-[min(560px,calc(100vw-24px))] -translate-x-1/2 overflow-hidden rounded-[12px] border border-line-strong bg-raised shadow-float outline-none" aria-label="Command palette">
          <Dialog.Title className="sr-only">Command palette</Dialog.Title>
          <Dialog.Description className="sr-only">Jump to a page, open a lead or start something new.</Dialog.Description>
          <Command label="Command palette" loop>
            <div className="flex items-center gap-2 border-b border-line px-3"><Search size={16} strokeWidth={1.5} className="text-ink-3" /><Command.Input autoFocus placeholder="Search leads, jump to a page" className="h-11 w-full bg-transparent outline-none placeholder:text-ink-3" /><span className="kbd">Esc</span></div>
            <Command.List className="max-h-[50vh] overflow-y-auto p-2">
              <Command.Empty className="px-3 py-6 text-ink-3">Nothing matches.</Command.Empty>
              <Command.Group heading="Create">
                <Command.Item className={item} onSelect={() => run('pipeline?new=1')}><UserPlus size={16} strokeWidth={1.5} />New lead</Command.Item>
                <Command.Item className={item} onSelect={() => run('calendar?block=1')}><CalendarPlus size={16} strokeWidth={1.5} />Block dates</Command.Item>
                <Command.Item className={item} onSelect={() => run('booking')}><ReceiptText size={16} strokeWidth={1.5} />New manual booking and payment link</Command.Item>
                <Command.Item className={item} onSelect={() => run('registrations?tab=new')}><FilePlus2 size={16} strokeWidth={1.5} />New guest registration link</Command.Item>
              </Command.Group>
              <Command.Group heading="Go to">
                {NAV.map(n => <Command.Item key={n.to} value={'go ' + n.label} className={item} onSelect={() => run(n.to)}><n.icon size={16} strokeWidth={1.5} />{n.label}</Command.Item>)}
              </Command.Group>
              {leads.length > 0 && (
                <Command.Group heading="Leads">
                  {leads.slice(0, 40).map(l => (
                    <Command.Item key={l.id} value={`lead ${l.organisation?.name ?? ''} ${l.contact?.name ?? ''} ${l.contact?.email ?? ''}`} className={item} onSelect={() => run('record/lead/' + l.id)}>
                      <Plus size={16} strokeWidth={1.5} className="opacity-0" /><span className="truncate">{l.organisation?.name ?? l.contact?.name}</span><span className="meta ml-auto">{l.contact?.name}</span>
                    </Command.Item>))}
                </Command.Group>)}
            </Command.List>
          </Command>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
