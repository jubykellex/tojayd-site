/* Tojayd Stays: live availability calendar and "book and pay" (Paystack) for every booking widget.
   Works on top of main.js: it sets the same check-in and check-out fields, so the price table stays the single source.
   If the availability service is down, the widget falls back to the WhatsApp request, exactly as before. */
(function(){
'use strict';
var P=window.TojaydPricing; if(!P||!window.fetch) return;
var $=function(s,r){return (r||document).querySelector(s)}, $$=function(s,r){return Array.prototype.slice.call((r||document).querySelectorAll(s))};
var DAY=864e5, MON=['January','February','March','April','May','June','July','August','September','October','November','December'];
function iso(d){return d.toISOString().slice(0,10)} function add(s,n){return iso(new Date(Date.parse(s+'T00:00:00Z')+n*DAY))}
function todayIso(){var d=new Date();return iso(new Date(Date.UTC(d.getFullYear(),d.getMonth(),d.getDate())))}
function ngn(n){return '₦'+Number(n).toLocaleString('en-GB')}
function nights(a,b){var r=[];for(var d=a;d<b&&r.length<400;d=add(d,1))r.push(d);return r}
var ERR={taken:'Sorry, those dates have just been booked. Please choose other dates.',missing_details:'Please fill in your name, a valid email and your phone number.',
  not_agreed:'Please tick to agree to the house rules and policies.',past_date:'Check-in cannot be in the past.',busy:'We are busy right now. Please try again in a few minutes, or book on WhatsApp.',
  below_floor:'We cannot take this booking online at that price. Please message us on WhatsApp and we will sort out the rate with you.',
  availability_unconfirmed:"We can't confirm availability for those dates right now. Please try again in a few minutes, or book on WhatsApp.",
  booking_unavailable:'Online booking is briefly unavailable. No payment has been taken. Please try again later, or book on WhatsApp.',
  payment_unavailable:'Online payment is not available right now. Please book on WhatsApp.',payments_off:'Online payment is not switched on yet. Please book on WhatsApp.'};

fetch('/api/availability/').then(function(r){if(!r.ok)throw 0;return r.json()}).then(function(A){
  var blocked={}; A.blocked.forEach(function(n){blocked[n]=1});
  $$('[data-widget]').forEach(function(w){ setup(w,A,blocked); });
}).catch(function(){ /* keep the WhatsApp flow */ });

function setup(w,A,blocked){
  var f=$('form',w), ci=f.elements.checkin, co=f.elements.checkout, gu=f.elements.guests, acts=$('.actions',w);
  function stay(){var x=$('.stay-fixed',w); if(x) return x.value; var r=$('input[name=stay]:checked',w); return r?r.value:'entire';}
  var first=todayIso().slice(0,7)+'-01', view=first, picking=false;

  /* calendar */
  var cal=document.createElement('div'); cal.className='cal'; cal.setAttribute('aria-label','Availability calendar');
  cal.innerHTML='<div class="cal-top"><button type="button" class="cal-nav" data-d="-1" aria-label="Previous month"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" stroke-width="1.5"/></svg></button>'+
    '<p class="cal-hint" aria-live="polite"></p><button type="button" class="cal-nav" data-d="1" aria-label="Next month"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7" fill="none" stroke="currentColor" stroke-width="1.5"/></svg></button></div>'+
    '<div class="cal-months"></div><p class="cal-sum" aria-live="polite" hidden></p><p class="cal-key"><span class="k-free"></span>Available <span class="k-off"></span>Booked <span class="k-sel"></span>Your stay</p>';
  f.parentNode.insertBefore(cal,f.nextSibling);
  var months=$('.cal-months',cal), hint=$('.cal-hint',cal), sum=$('.cal-sum',cal);
  function dl(s){var d=new Date(s+'T00:00:00Z');return ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][d.getUTCDay()]+' '+d.getUTCDate()+' '+MON[d.getUTCMonth()].slice(0,3);}
  function month(start){
    var y=+start.slice(0,4), m=+start.slice(5,7)-1, d0=new Date(Date.UTC(y,m,1)), pad=(d0.getUTCDay()+6)%7, len=new Date(Date.UTC(y,m+1,0)).getUTCDate(), t=todayIso();
    var h='<div class="cal-m"><h3>'+MON[m]+' '+y+'</h3><div class="cal-g" role="grid"><span>Mo</span><span>Tu</span><span>We</span><span>Th</span><span>Fr</span><span>Sa</span><span>Su</span>';
    for(var i=0;i<pad;i++) h+='<i></i>';
    for(var d=1;d<=len;d++){var s=iso(new Date(Date.UTC(y,m,d))), past=s<t, off=!!blocked[s], c='';
      // a booked night can still be a check-out morning
      var canOut=picking&&ci.value&&s>ci.value&&!nights(ci.value,s).some(function(n){return blocked[n]});
      if(s===t) c+=' t'; if(ci.value&&s===ci.value) c+=' s'; if(co.value&&s===co.value) c+=' e'; if(ci.value&&co.value&&s>ci.value&&s<co.value) c+=' in';
      var dis=past||(off&&!canOut);
      h+='<button type="button" class="d'+(off?' off':'')+c+'" data-day="'+s+'"'+(dis?' disabled':'')+' aria-label="'+d+' '+MON[m]+(off?', booked':'')+'">'+d+'</button>';}
    return h+'</div></div>';
  }
  function draw(){ var nx=add(view,32).slice(0,7)+'-01'; months.innerHTML=month(view)+month(nx);
    $('[data-d="-1"]',cal).disabled=view<=first;
    hint.textContent=!ci.value||co.value&&!picking?'Choose your check-in date':'Now choose your check-out date'; if(ci.value&&co.value&&!picking) hint.textContent='Your dates are set. Tap a date to start again.';
    var n=ci.value&&co.value&&!picking?nights(ci.value,co.value).length:0; sum.hidden=!n; cal.classList.toggle('has-range',!!n);
    if(n) sum.innerHTML=dl(ci.value)+' <span aria-hidden="true">&rarr;</span><span class="vh"> to </span> '+dl(co.value)+' <b>'+n+(n===1?' night':' nights')+'</b>'; }
  cal.addEventListener('click',function(e){
    var n=e.target.closest('.cal-nav'); if(n){ view=add(view,(+n.getAttribute('data-d'))*31).slice(0,7)+'-01'; if(view<first)view=first; return draw(); }
    var b=e.target.closest('[data-day]'); if(!b||b.disabled) return; var s=b.getAttribute('data-day');
    if(!picking||!ci.value||s<=ci.value){ ci.value=s; co.value=''; picking=true; }
    else { co.value=s; picking=false; if(nights(ci.value,co.value).length<P.minNights(ci.value)) co.value=add(ci.value,P.minNights(ci.value)); }
    ci.dispatchEvent(new Event('change')); if(!picking) co.dispatchEvent(new Event('change'));
    draw(); check();
  });
  /* hover preview while choosing check-out (pattern from 21st's date range picker) */
  function preview(s){ cal.classList.toggle('has-pv',!!s); $$('.d',months).forEach(function(b){ var v=b.getAttribute('data-day'); b.classList.toggle('pv',!!s&&v>ci.value&&v<s); b.classList.toggle('pe',!!s&&v===s); }); }
  months.addEventListener('mouseover',function(e){ var b=e.target.closest('[data-day]'); if(!picking||!ci.value||!b||b.disabled||b.getAttribute('data-day')<=ci.value) return preview(''); preview(b.getAttribute('data-day')); });
  months.addEventListener('mouseleave',function(){ preview(''); });
  /* keyboard: arrows move by day or week, Page Up and Page Down by month */
  months.addEventListener('keydown',function(e){ var b=e.target.closest('[data-day]'); if(!b) return; var s=b.getAttribute('data-day'), k=e.key, d={ArrowLeft:-1,ArrowRight:1,ArrowUp:-7,ArrowDown:7}[k], t;
    if(d) t=add(s,d); else if(k==='PageDown') t=add(s,31).slice(0,8)+s.slice(8); else if(k==='PageUp') t=add(s,-31).slice(0,8)+s.slice(8); else return;
    e.preventDefault(); if(t<todayIso()) return;
    var shownMonths=[view.slice(0,7),add(view,32).slice(0,7)];
    if(shownMonths.indexOf(t.slice(0,7))<0){ view=t.slice(0,7)+'-01'; if(view<first) view=first; draw(); }
    var nb=$('[data-day="'+t+'"]',months); if(nb&&!nb.disabled) nb.focus(); });
  // main.js fills check-out automatically when check-in changes; respect it unless the guest is mid-pick
  ci.addEventListener('change',function(){ if(picking&&co.value&&document.activeElement===ci) picking=false; setTimeout(function(){draw();check();},0); });
  co.addEventListener('change',function(){ setTimeout(function(){draw();check();},0); }); gu.addEventListener('change',check);
  $$('input[name=stay]',w).forEach(function(x){x.addEventListener('change',check)});
  if(ci.value) view=ci.value.slice(0,7)+'-01'; if(view<first) view=first;

  /* book and pay */
  var pay=document.createElement('div'); pay.className='pay'; pay.hidden=true;
  pay.innerHTML='<p class="avail ok" data-avail></p>'+
    (A.payOnline?'<button type="button" class="btn pay-go" data-open>Book and pay now</button>'+
    '<ul class="book-reass" data-reass-pay hidden></ul>'+
    '<form class="pay-f" data-pf hidden novalidate><h3>Your details</h3>'+
    '<label class="fld"><span>Full name</span><input name="name" autocomplete="name" required></label>'+
    '<label class="fld"><span>Email, for your receipt</span><input type="email" name="email" autocomplete="email" required></label>'+
    '<label class="fld"><span>WhatsApp number, with country code</span><input type="tel" name="phone" autocomplete="tel" required></label>'+
    '<label class="chk"><input type="checkbox" name="agree" required><span>I agree to the <a class="tlink" href="/policies/" target="_blank">house rules and policies</a>, including the refundable caution deposit, paid separately.</span></label>'+
    '<button type="submit" class="btn" data-paybtn>Pay securely</button><p class="err" role="alert" data-perr hidden></p>'+
    '<p class="small">You pay on Paystack\'s secure page by card, bank transfer or USSD, in naira. Your dates are held for '+A.holdMinutes+' minutes while you pay. After payment you get a link to register your guests and upload ID.'+(A.testMode?' <b>Test mode: no real money is taken.</b>':'')+'</p>'+
    '<p class="small">How we use your details: see our <a class="tlink" href="/privacy/" target="_blank">privacy notice</a>.</p></form>':'');
  acts.parentNode.insertBefore(pay,acts);
  var wa=$('[data-req]',w); if(A.payOnline&&wa) wa.classList.add('line');
  var note=$('.note',w); if(A.payOnline&&note) note.textContent='Book and pay online now, or send a request on WhatsApp and pay once we confirm. Only pay through this website, the Tojayd Paystack link or our business account, never an agent or an individual. Naira prices are our naira rates.';
  var reass=$('[data-reass]',w), reassPay=$('[data-reass-pay]',pay);
  if(A.payOnline&&reass&&reassPay){ reassPay.innerHTML=reass.innerHTML; reassPay.hidden=false; reass.hidden=true; }
  function step(n){ if(window.tojaydBookStep) window.tojaydBookStep(n); }
  var av=$('[data-avail]',pay), pf=$('[data-pf]',pay), open=$('[data-open]',pay);
  if(open) open.addEventListener('click',function(){ pf.hidden=false; open.hidden=true; pf.elements.name.focus(); step(2); });

  function liveAvail(kind, text){
    var live=$('[data-avail-live]', w) || $('[data-avail-live]');
    var ready=$('[data-ready-avail]');
    if(ready) ready.classList.toggle('is-on', kind==='ok');
    if(!live) return;
    live.hidden=false; live.className='avail-live'+(kind?(' '+kind):'');
    live.innerHTML='<svg class="i" aria-hidden="true"><use href="/assets/icons.svg#'+(kind==='ok'?'i-check':(kind==='no'?'i-x':'i-clock'))+'"/></svg>'+text;
    requestAnimationFrame(function(){ live.classList.add('is-in'); });
  }
  function check(){
    var k=stay(), a=ci.value, b=co.value; if(!a||!b||b<=a){ pay.hidden=true; liveAvail('', ''); var live=$('[data-avail-live]'); if(live){ live.hidden=true; live.classList.remove('is-in'); } return; }
    liveAvail('', 'Checking dates...');
    var taken=nights(a,b).filter(function(n){return blocked[n]}), r=P.quote(k,a,b,+gu.value);
    pay.hidden=false; av.className='avail '+(taken.length?'no':'ok');
    if(taken.length){ av.textContent='Some of these nights are already booked. Please choose other dates.'; liveAvail('no','Some of these nights are already booked'); if(open)open.hidden=true; if(pf)pf.hidden=true; step(1); return; }
    if(!r.ok){ pay.hidden=true; step(1); liveAvail('no', r.error||'Check your dates'); return; }
    av.textContent='These dates are available.';
    liveAvail('ok','These dates are available');
    if(open){ if(pf.hidden){ open.hidden=false; step(1); } open.textContent='Book and pay '+ngn(r.totalNgn); $('[data-paybtn]',pay).textContent='Pay '+ngn(r.totalNgn)+' securely'; }
  }
  if(pf) pf.addEventListener('submit',function(e){ e.preventDefault(); var er=$('[data-perr]',pf), btn=$('[data-paybtn]',pf); er.hidden=true;
    if(pf.reportValidity&&!pf.reportValidity()) return;
    btn.disabled=true; var old=btn.textContent; btn.textContent='Opening secure payment…'; step(3);
    try{
      var picked=[].slice.call(document.querySelectorAll('input[name=concierge]:checked'));
      if(picked.length){
        var payload={name:pf.elements.name.value,email:pf.elements.email.value,phone:pf.elements.phone.value,
          stay:stay(),checkIn:ci.value,checkOut:co.value,guests:+gu.value,source:'book',
          message:''};
        if(window.tojaydEnquiryPayload) payload=window.tojaydEnquiryPayload(payload);
        fetch('/api/hooks/?kind=enquiry',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)}).catch(function(){});
      }
    }catch(x){}
    fetch('/api/pay/',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({stay:stay(),checkIn:ci.value,checkOut:co.value,guests:+gu.value,
      name:pf.elements.name.value,email:pf.elements.email.value,phone:pf.elements.phone.value,agree:pf.elements.agree.checked})})
    .then(function(r){return r.json().then(function(j){if(!r.ok)throw j;return j})})
    .then(function(j){ try{window.plausible&&plausible('pay_started')}catch(x){} location.href=j.url; })
    .catch(function(j){ btn.disabled=false; btn.textContent=old; step(2); er.hidden=false; er.textContent=(j&&(ERR[j.error]||j.message))||'Something went wrong. Please try again, or book on WhatsApp.';
      if(j&&j.error==='taken'){ fetch('/api/availability/').then(function(r){return r.json()}).then(function(A2){blocked={};A2.blocked.forEach(function(n){blocked[n]=1});draw();check();}); } });
  });
  draw(); check();
}
})();
