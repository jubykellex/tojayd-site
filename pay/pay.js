/* Payment link: shows the stay and the agreed amount, then sends the guest to Paystack. */
(function(){
'use strict';
var qs=new URLSearchParams(location.search), tok=qs.get('b')||'', card=document.querySelector('[data-card]'), h=document.querySelector('[data-h]'), lede=document.querySelector('[data-lede]');
var esc=function(t){return String(t==null?'':t).replace(/[&<>"]/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]})};
function day(s){return new Date(s+'T00:00:00Z').toLocaleDateString('en-GB',{weekday:'short',day:'numeric',month:'long',year:'numeric',timeZone:'UTC'})}
var ERR={missing_details:'Please fill in your name, a valid email and your phone number.',not_agreed:'Please tick to agree to the house rules and policies.',
  taken:'Sorry, these dates are no longer available. Please message us on WhatsApp.',already_paid:'This link has already been paid.',payment_unavailable:'Payment is not available right now. Please try again shortly.',
  availability_unconfirmed:"We can't confirm availability for those dates right now. Please try again in a few minutes, or book on WhatsApp.",
  booking_unavailable:'Online booking is briefly unavailable. No payment has been taken. Please try again later, or book on WhatsApp.'};
function bad(msg){ h.textContent='This payment link is not available'; lede.textContent=msg; card.innerHTML='<p>Please message us on <a class="tlink" href="https://wa.me/2347070069822" target="_blank" rel="noopener">WhatsApp +234 707 006 9822</a> for a new link.</p>'; }
if(!/^[\w-]{20,40}$/.test(tok)) return bad('The link looks incomplete.');
fetch('/api/pay/?link='+encodeURIComponent(tok)).then(function(r){return r.json().then(function(j){if(!r.ok)throw j;return j})}).then(function(v){
  if(v.paid){ h.textContent='Already paid'; lede.textContent='This stay has been paid. Thank you.'; card.innerHTML='<p>Reference: '+esc(v.ref)+'</p>'; return; }
  var ngn='₦'+Number(v.amountNgn).toLocaleString('en-GB');
  card.innerHTML='<dl style="margin-top:0"><dt>Stay</dt><dd>'+esc(v.stay)+'</dd><dt>Check-in</dt><dd>'+day(v.checkIn)+', from 2pm</dd><dt>Check-out</dt><dd>'+day(v.checkOut)+', by 11am</dd>'+
    (v.note?'<dt>Note</dt><dd>'+esc(v.note)+'</dd>':'')+'<dt>Amount</dt><dd><b style="font:600 1.6rem/1 var(--serif)">'+ngn+'</b></dd></dl>'+
    '<form class="pay-f" novalidate><h3>Your details</h3><label class="fld"><span>Full name</span><input name="name" autocomplete="name" required value="'+esc(v.name)+'"></label>'+
    '<label class="fld"><span>Email, for your receipt</span><input type="email" name="email" autocomplete="email" required></label>'+
    '<label class="fld"><span>WhatsApp number, with country code</span><input type="tel" name="phone" autocomplete="tel" required></label>'+
    '<label class="chk"><input type="checkbox" name="agree" required><span>I agree to the <a class="tlink" href="/policies/" target="_blank">house rules and policies</a>.</span></label>'+
    '<button type="submit" class="btn">Pay '+ngn+' securely</button><p class="err" role="alert" hidden></p>'+
    '<p class="small">You pay on Paystack\'s secure page by card, bank transfer or USSD. After payment you get a link to register your guests and upload ID.</p></form>';
  var f=card.querySelector('form'), er=f.querySelector('.err'), btn=f.querySelector('button');
  f.addEventListener('submit',function(e){ e.preventDefault(); er.hidden=true; if(f.reportValidity&&!f.reportValidity())return; btn.disabled=true; var old=btn.textContent; btn.textContent='Opening secure payment…';
    fetch('/api/pay/',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({link:tok,name:f.elements.name.value,email:f.elements.email.value,phone:f.elements.phone.value,agree:f.elements.agree.checked})})
    .then(function(r){return r.json().then(function(j){if(!r.ok)throw j;return j})}).then(function(j){ location.href=j.url; })
    .catch(function(j){ btn.disabled=false; btn.textContent=old; er.hidden=false; er.textContent=(j&&ERR[j.error])||'Something went wrong. Please try again.'; }); });
}).catch(function(){ bad('It may have been cancelled or already used.'); });
})();
