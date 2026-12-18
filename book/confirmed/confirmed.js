/* After Paystack: confirm the payment on our server (it asks Paystack directly), then show the next step. */
(function(){
'use strict';
var qs=new URLSearchParams(location.search), ref=qs.get('reference')||qs.get('trxref')||'', card=document.querySelector('[data-card]'),
  h=document.querySelector('[data-h]'), lede=document.querySelector('[data-lede]');
var esc=function(t){return String(t==null?'':t).replace(/[&<>"]/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]})};
function day(s){return new Date(s+'T00:00:00Z').toLocaleDateString('en-GB',{weekday:'short',day:'numeric',month:'long',year:'numeric',timeZone:'UTC'})}
var wa='https://wa.me/2347070069822?text='+encodeURIComponent('Hello Tojayd, I have just paid online. Payment reference: '+ref);
function problem(msg){ h.textContent='We could not confirm your payment yet'; lede.textContent=msg;
  card.innerHTML='<p>If money has left your account, please do not pay again. Message us with your reference and we will sort it out straight away.</p><p><b>Reference:</b> '+esc(ref||'not shown')+'</p><p><a class="btn" href="'+wa+'" target="_blank" rel="noopener">Message us on WhatsApp</a></p>'; }
if(!/^TJW-[0-9A-F]{12}$/.test(ref)) return problem('This page needs the payment reference from Paystack.');
var tries=0;
(function go(){ fetch('/api/pay/?ref='+encodeURIComponent(ref)).then(function(r){return r.json().then(function(j){return {ok:r.ok,j:j}})}).then(function(x){
  var j=x.j;
  if(x.ok&&j.paid){ h.textContent='Your booking is confirmed'; lede.textContent='Thank you, '+(j.name||'').split(' ')[0]+'. Your payment has reached us.';
    card.innerHTML='<h2 style="font-size:var(--fs-h3);margin:0">One more step: register your guests</h2><p>Before arrival, please fill in your details, upload a photo of your passport or ID and sign the house rules. It takes about 5 minutes, and we send the address and door code once it is done.</p>'+
      '<p><a class="btn" href="'+esc(j.register)+'">Register your guests</a></p><dl><dt>Stay</dt><dd>'+esc(j.stay)+'</dd><dt>Check-in</dt><dd>'+day(j.checkIn)+', from 2pm</dd><dt>Check-out</dt><dd>'+day(j.checkOut)+', by 11am</dd>'+
      '<dt>Paid</dt><dd>₦'+Number(j.amountNgn).toLocaleString('en-GB')+'</dd><dt>Reference</dt><dd>'+esc(j.ref)+'</dd></dl><p class="small">Paystack has emailed your receipt. Keep this page or the registration link; you can come back to it. Questions: <a class="tlink" href="'+wa+'" target="_blank" rel="noopener">WhatsApp +234 707 006 9822</a>.</p>';
    try{window.plausible&&plausible('booking_paid')}catch(e){}
  } else if(x.ok&&j.refundDue){ h.textContent='Payment received, but your booking is not confirmed'; lede.textContent='We have your payment, but we could not secure those dates for you.';
    card.innerHTML='<p>Your booking is <b>not confirmed</b>. Please do not pay again. We will refund you, and we are happy to help you find other dates.</p><p><b>Reference:</b> '+esc(j.ref||ref)+'</p><p><a class="btn" href="'+wa+'" target="_blank" rel="noopener">Message us on WhatsApp</a></p>';
  } else if(x.ok&&!j.paid&&tries++<4){ setTimeout(go,2500); }
  else if(x.ok&&!j.paid){ problem('Paystack says the payment is '+(j.state||'not complete')+'.'); }
  else problem('Something went wrong while checking.');
}).catch(function(){ if(tries++<4) setTimeout(go,2500); else problem('We could not reach our booking system.'); }); })();
})();
