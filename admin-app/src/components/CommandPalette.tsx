import { CalendarPlus, FilePlus2, ReceiptText, UserPlus, UserRound } from 'lucide-react'
import { useEffect, useState } from 'react'
import { get } from '../lib/api'
import { go } from '../lib/route'
import type { Lead } from '../lib/types'
import { NAV } from './Shell'
import { Command, CommandEmpty, CommandFooter, CommandGroup, CommandInput, CommandItem, CommandList } from './ui/command'
import { Modal } from './ui/dialog'

export function CommandPalette({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const [leads, setLeads] = useState<Lead[]>([])
  useEffect(() => { if (open) get<{ leads: Lead[] }>('action=crm_leads').then(r => setLeads(r.leads)).catch(() => setLeads([])) }, [open])
  const run = (to: string) => { onOpenChange(false); go(to) }
  return (
    <Modal open={open} onOpenChange={onOpenChange} title="Command palette" description="Jump to a page, open a lead or start something new." className="max-w-[560px]" hideTitle>
      <Command label="Command palette" loop>
        <CommandInput autoFocus placeholder="Search leads, jump to a page" />
        <CommandList>
          <CommandEmpty>Nothing matches.</CommandEmpty>
          <CommandGroup heading="Create">
            <CommandItem onSelect={() => run('pipeline?new=1')}><UserPlus size={16} strokeWidth={1.5} />New lead</CommandItem>
            <CommandItem onSelect={() => run('calendar?block=1')}><CalendarPlus size={16} strokeWidth={1.5} />Block dates</CommandItem>
            <CommandItem onSelect={() => run('booking')}><ReceiptText size={16} strokeWidth={1.5} />New manual booking and payment link</CommandItem>
            <CommandItem onSelect={() => run('registrations?tab=new')}><FilePlus2 size={16} strokeWidth={1.5} />New guest registration link</CommandItem>
          </CommandGroup>
          <CommandGroup heading="Go to">
            {NAV.map(n => <CommandItem key={n.to} value={'go ' + n.label} onSelect={() => run(n.to)}><n.icon size={16} strokeWidth={1.5} />{n.label}</CommandItem>)}
          </CommandGroup>
          {leads.length > 0 && (
            <CommandGroup heading="Leads">
              {leads.slice(0, 40).map(l => (
                <CommandItem key={l.id} value={`lead ${l.organisation?.name ?? ''} ${l.contact?.name ?? ''} ${l.contact?.email ?? ''}`} onSelect={() => run('record/lead/' + l.id)}>
                  <UserRound size={16} strokeWidth={1.5} className="text-ink-3" /><span className="truncate">{l.organisation?.name ?? l.contact?.name}</span><span className="meta ml-auto truncate">{l.contact?.name}</span>
                </CommandItem>))}
            </CommandGroup>)}
        </CommandList>
        <CommandFooter />
      </Command>
    </Modal>
  )
}
