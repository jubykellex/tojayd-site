// The Tojayd guest agreement texts, shared by the web form and the signed PDF.
// Edit wording here; the source copy in tojayd-hq/docs/launch/long-stay-agreement.md should match.
'use strict';

const OWNER = 'Oluwafunke Aderinde, trading as Tojayd Stays';
const LONG_STAY_NIGHTS = 28;

const STAYS = {
  entire: 'Entire home (4 bedrooms)',
  three: '3 bedrooms',
  two: '2 bedrooms',
  master: 'Master suite',
};

// Statements every guest ticks (short and long stays).
const HOUSE_POINTS = [
  'The ID I send is genuine and my own, and you may check it.',
  'Only the guests named on this form will stay overnight. I will not sublet or share the house.',
  'No parties, events or anything illegal in the house or the compound.',
  "I will follow the estate's security rules and respect the neighbours.",
  'I am responsible for any damage during the stay, and it may be taken from the caution deposit.',
];
const LONG_POINT = 'I have read the long-stay agreement and I sign it below.';

const DECLARATION = 'I confirm that the information on this form is true and complete, and I agree to the Tojayd house rules and policies at tojaydlagos.com/policies.';

// The long-stay licence. Lines: "## " heading, "n.n " clause, "- " bullet, anything else a paragraph.
const LONG_STAY = `## 1. The parties
1.1 **The owner:** ${OWNER}, Sangotedo, Lagos. WhatsApp +234 707 006 9822, email tojaydlagos@gmail.com ("the owner", "we", "us").
1.2 **The guest:** the lead guest named in Schedule 1 ("the guest", "you"). The guest is responsible for everyone staying under this agreement.
## 2. What this agreement is
2.1 This agreement gives the guest a personal permission (a licence) to occupy the accommodation described in Schedule 1 as furnished, serviced accommodation for the period in Schedule 1.
2.2 It does not create a tenancy or a lease, and it does not give the guest any interest in the property. The owner keeps keys and the right of access set out in clause 9.
2.3 The licence is personal to the guest. It cannot be transferred, sublet or shared with anyone not named in Schedule 1.
## 3. The accommodation
3.1 The accommodation is the part of the house at Tojayd Stays, Sangotedo, Lagos described in Schedule 1, with the living room and kitchen, and the furniture, fittings and equipment recorded in the inventory at check-in (Schedule 2).
3.2 Rooms that are not part of the booking stay locked and are not part of this agreement.
3.3 Included in the fee: electricity from the solar system, water, Wi-Fi, a clean of the shared areas every 2 weeks, and any estate service charge.
## 4. Length of stay
4.1 The stay starts at 2pm on the arrival date and ends at 11am on the departure date shown in Schedule 1.
4.2 The stay does not renew on its own. Any extension must be agreed in writing (WhatsApp or email is enough) and paid for in advance.
## 5. Fees and payment
5.1 The guest pays the fee shown in Schedule 1. For stays of up to 3 months the full fee is paid before arrival. For longer stays, each month is paid in advance, at least 7 days before it starts.
5.2 Payment is made only through the Tojayd Paystack link or the Tojayd business account. Never pay an agent or an individual. A payment counts only when it has reached us and we have confirmed it in writing.
5.3 If a payment is more than 3 days late, we may end the agreement under clause 12.
## 6. Caution deposit
6.1 The guest pays the caution deposit shown in Schedule 1 before arrival, separately from the fee.
6.2 We return the deposit within 7 days of check-out, less the reasonable cost of putting right any damage, missing items, extra cleaning beyond normal use, or unpaid sums. We will send photos and an itemised list of any deduction.
6.3 The deposit is not a payment towards the last nights of the stay.
## 7. Who may stay
7.1 Only the people named in Schedule 1 may stay overnight. The total number of guests must not exceed the number in Schedule 1.
7.2 Day visitors are welcome, but the guest is responsible for them, and they must follow the estate's security rules.
7.3 Every adult staying must have shown valid photo ID to the owner.
## 8. The guest's responsibilities
The guest agrees to:
- use the accommodation as a private home only, not for business with visitors, events or filming without our written agreement;
- hold no parties or events, and do nothing illegal in the house or compound;
- follow the estate's security rules, the house guide and the house rules in Schedule 3, and respect the neighbours;
- keep the accommodation clean and in the condition it was handed over, apart from fair wear and tear;
- tell us within 24 hours about any damage, fault or leak;
- not change the locks, redecorate, move furniture between rooms or make any alteration;
- follow the house guide on using the solar system, and not run heavy-load appliances other than those provided;
- not keep pets without our written agreement;
- pay for damage caused during the stay by the guest or anyone they let in.
## 9. The owner's responsibilities and access
9.1 We will hand over the accommodation clean, safe and with the items in the inventory in working order, and repair faults not caused by the guest as soon as we reasonably can.
9.2 We respect the guest's privacy. There are no cameras inside the house; the only camera is at the gate.
9.3 We may enter at reasonable times, with at least 24 hours' notice by WhatsApp, for cleaning, inspection, repairs or maintenance of the solar system. In an emergency (for example fire, flood or a security threat) we may enter without notice and will tell the guest as soon as possible.
## 10. Check-in and check-out
10.1 At check-in we will go through the condition of the accommodation and the inventory (Schedule 2) with the guest, with dated photos, and record the keys handed over.
10.2 At check-out the guest returns all keys and cards, leaves the accommodation in the same condition, and removes their belongings. We will check the accommodation against the inventory.
10.3 Belongings left behind are kept for 14 days. After that we may dispose of them.
## 11. Ending the stay early: by the guest
11.1 The guest may leave early by giving 14 days' notice in writing.
11.2 Fees already paid for nights after the guest leaves are refunded only if we re-let those nights, less any costs of re-letting.
## 12. Ending the stay early: by the owner
12.1 We may end this agreement by written notice if the guest:
- does not pay on time (clause 5.3);
- lets anyone not named in Schedule 1 stay overnight, or sublets;
- holds a party or event, or uses the accommodation for anything illegal;
- causes serious damage, or threatens or harms neighbours, staff or estate security;
- gave false information or false ID.
12.2 The notice will give the guest 48 hours to leave. Fees for nights after the guest leaves are refunded, less any costs caused by the breach.
12.3 If the guest does not leave, we will use only lawful means to recover the accommodation.
## 13. Liability
13.1 The guest's belongings are at their own risk. We recommend travel or contents insurance.
13.2 We are not responsible for short interruptions to power, water or internet caused by weather, the internet provider or other events outside our reasonable control, but we will act quickly to restore them.
13.3 Nothing in this agreement limits liability for death or injury caused by negligence.
## 14. Personal data
14.1 We use the guest's details and ID only to confirm who is staying, for estate security, to manage this agreement, and where the law requires it.
14.2 We share the guest's name and car registration with the estate gate, and nothing else unless the law requires it.
14.3 We delete copies of ID 30 days after check-out, unless they are needed for a damage or deposit claim, in which case we delete them when the claim is settled.
## 15. Notices
Notices under this agreement may be sent by WhatsApp or email to the numbers and addresses in clause 1 and Schedule 1, and count as received on the day they are sent.
## 16. Law and disputes
16.1 This agreement is governed by the laws of Lagos State and of the Federal Republic of Nigeria.
16.2 If there is a disagreement, both sides will first try to settle it by talking. If that fails, either side may refer it to mediation at the Lagos Multi-Door Courthouse before going to court.
## 17. Signing electronically
17.1 Both sides agree that signing this agreement electronically, by typing their name and drawing their signature on the Tojayd website, is as binding as signing on paper.
17.2 This agreement, its schedules and the Tojayd house rules and policies at tojaydlagos.com/policies form the whole agreement. If they conflict, this agreement applies. Changes must be in writing and agreed by both sides.
## Schedule 2: Inventory and condition
Completed together at check-in, with dated photos, and checked at check-out.
## Schedule 3: House rules
- Check-in from 2pm, check-out by 11am.
- No parties or events.
- Only the guests named in Schedule 1 stay overnight.
- Follow the estate's security rules and respect the neighbours.
- Follow the house guide on the solar system and appliances.
- Report any damage or fault within 24 hours.`;

// Parse the agreement into blocks: {t:'h'|'clause'|'li'|'p', text, n?}
function longStayBlocks() {
  return LONG_STAY.split('\n').map(l => {
    if (l.startsWith('## ')) return { t: 'h', text: l.slice(3) };
    if (l.startsWith('- ')) return { t: 'li', text: l.slice(2) };
    const m = l.match(/^(\d+\.\d+)\s+(.*)$/);
    if (m) return { t: 'clause', n: m[1], text: m[2] };
    return { t: 'p', text: l };
  });
}

function nights(checkIn, checkOut) {
  return Math.round((Date.parse(checkOut) - Date.parse(checkIn)) / 864e5);
}
function isLongStay(checkIn, checkOut) { return nights(checkIn, checkOut) >= LONG_STAY_NIGHTS; }

module.exports = { OWNER, STAYS, HOUSE_POINTS, LONG_POINT, DECLARATION, LONG_STAY_NIGHTS, longStayBlocks, nights, isLongStay };
