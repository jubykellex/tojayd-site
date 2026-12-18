export type Session = { authenticated: boolean; env: string; production: boolean; payments: 'test' | 'live' | 'off'; target: string | null; phase2: { agents: string } }
export type Lead = {
  id: number; stage: string; segment: string; priority: 'A' | 'B' | 'C'; channel: string; fitNotes: string
  nextFollowUpOn: string | null; lastTouchAt: string | null; createdAt: string
  organisation: { id: number; name: string } | null
  contact: { id: number; name: string; email: string; phone: string } | null
}
export type Stage = { code: string; label: string; position: number; terminal: boolean }
export type Activity = { id: number; kind: string; summary: string; body: string; actor: string; createdAt: string }
export type SavedView = { id: number; objectType: string; name: string; viewKind: 'table' | 'kanban'; filters: Record<string, string>; sort: Record<string, unknown>; visibleColumns: string[]; pinned: boolean }
export type Booking = { id: number; kind: 'direct' | 'hold'; status: string; stay: string; guest: string; checkIn: string; checkOut: string; amountNgn: number | null; holdUntil: string | null }
export type Block = { id: number; checkIn: string; checkOut: string; blockType: string; label: string; notes: string }
export type Feed = { from: string; to: string; bookings: Booking[]; blocks: Block[]; ota: string[] }
export type Evaluation = {
  ok: boolean; canSave: boolean; blocking: string[]; error?: string; nights?: number; stayName?: string
  lines?: { label: string; ngn: number; count: number }[]; discountPct?: number; discountLabel?: string
  listRoomTotalNgn?: number; agreedRoomTotalNgn?: number; customPrice?: boolean; depositNgn?: number
  commissionRateBps?: number; commissionNgn?: number; netRoomTotalNgn?: number; effectiveNetNightlyNgn?: number
  floorNgn: number; floorApplies?: boolean; floorBreach?: boolean; needsFloorReason?: boolean; needsMinNightsReason?: boolean
  minNightsOverridden?: boolean; repeatGuest?: boolean; agentCode?: string | null
}
export type Availability = { available: boolean | null; state: 'free' | 'conflict' | 'unconfirmed'; conflicts: number; summary: ('paid_booking' | 'booking' | 'block' | 'ota')[] }
export type Check = { code: string; label: string; ok: boolean }
export type Invite = {
  id: number; token: string; stay_option: string; channel: string; check_in: string; check_out: string; status: 'sent' | 'submitted' | 'verified' | 'cancelled'
  guest_name: string | null; guest_name_hint: string | null; signed_at: string | null; owner_signed_at: string | null; ids_deleted_at: string | null; files: number; long: boolean; overlap_flag?: boolean
}
export type WebBooking = { id: number; link_token: string | null; stay_option: string; guest_name: string | null; email: string | null; phone: string | null; check_in: string; check_out: string; amount: number; status: string; pay_ref: string | null; paid_at: string | null; notes: string | null }
