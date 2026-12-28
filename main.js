/* Tojayd Stays v4 (5 Dec 2026): menu, WhatsApp links, lightbox, room tabs, booking widget, agent codes, analytics hooks. No dependencies. */
(function(){
'use strict';
var C=window.TOJAYD_CONFIG||{}, P=window.TojaydPricing, WA=String(C.WHATSAPP||'2347070069822').replace(/\D/g,'');
var $=function(s,r){return (r||document).querySelector(s)}, $$=function(s,r){return Array.prototype.slice.call((r||document).querySelectorAll(s))};
var reduce=window.matchMedia('(prefers-reduced-motion: reduce)').matches, saveData=navigator.connection&&navigator.connection.saveData;
var qs=new URLSearchParams(location.search);
/* agent code: from ?agent=, kept for this browser session */
var agent=(qs.get('agent')||'').replace(/[^\w-]/g,'').slice(0,20);
try{ if(agent) sessionStorage.setItem('tjAgent',agent); else agent=sessionStorage.getItem('tjAgent')||''; }catch(e){}
var src=(qs.get('utm_source')||'').replace(/[^\w-]/g,'').slice(0,20);
try{ if(src) sessionStorage.setItem('tjSrc',src); else src=sessionStorage.getItem('tjSrc')||''; }catch(e){}

/* first-party attribution: session only, no cookies, no third-party tracker */
function clipAttr(v,n){ return String(v||'').replace(/[\u0000-\u001f]/g,'').trim().slice(0,n); }
function readAttr(){
  var a={utm_source:'',utm_medium:'',utm_campaign:'',referrer:'',landing:''};
  try{ var raw=sessionStorage.getItem('tjAttr'); if(raw){ var p=JSON.parse(raw); if(p&&typeof p==='object') a=Object.assign(a,p); } }catch(e){}
  return a;
}
function saveAttr(a){ try{ sessionStorage.setItem('tjAttr',JSON.stringify(a)); }catch(e){} }
var ATTR=readAttr();
if(!ATTR.landing) ATTR.landing=clipAttr(location.pathname+(location.search||''),180);
if(!ATTR.referrer) ATTR.referrer=clipAttr(document.referrer,180);
['utm_source','utm_medium','utm_campaign'].forEach(function(k){
  var v=clipAttr(qs.get(k),80);
  if(v && !ATTR[k]) ATTR[k]=v;
});
if(!ATTR.utm_source && src) ATTR.utm_source=src;
saveAttr(ATTR);
window.tojaydAttr=function(){ return readAttr(); };
function attrNote(){
  var a=readAttr(), bits=[];
  if(a.utm_source) bits.push('utm_source='+a.utm_source);
  if(a.utm_medium) bits.push('utm_medium='+a.utm_medium);
  if(a.utm_campaign) bits.push('utm_campaign='+a.utm_campaign);
  if(a.referrer) bits.push('referrer='+a.referrer);
  if(a.landing) bits.push('landing='+a.landing);
  return bits.length?('Attribution: '+bits.join('; ')):'';
}
function conciergeList(){
  return $$('input[name=concierge]:checked').map(function(x){ return x.value; });
}
function conciergeNote(){
  var list=conciergeList();
  return list.length?('Concierge requests (no extra charge added): '+list.join('; ')):'';
}
function stayNotes(extra){
  extra=extra||'';
  var bits=[extra], c=conciergeNote(), a=attrNote();
  if(c && extra.indexOf('Concierge requests')<0) bits.push(c);
  if(a && extra.indexOf('Attribution:')<0) bits.push(a);
  return bits.filter(Boolean).join('\n').slice(0,1000);
}
window.tojaydStayNotes=stayNotes;
function enquiryPayload(base){
  var a=readAttr();
  base=base||{};
  base.utm_source=a.utm_source||'';
  base.utm_medium=a.utm_medium||'';
  base.utm_campaign=a.utm_campaign||'';
  base.referrer=a.referrer||'';
  base.landing=a.landing||'';
  base.message=stayNotes(base.message||'');
  return base;
}
window.tojaydEnquiryPayload=enquiryPayload;

/* ---------- analytics hooks (no keys shipped; see config.js) ---------- */
window.dataLayer=window.dataLayer||[];
function track(name,props){ props=props||{}; props.page=location.pathname; if(agent)props.agent=agent;
  window.dataLayer.push(Object.assign({event:name},props));
  try{ if(window.plausible) window.plausible(name,{props:props}); if(window.gtag) window.gtag('event',name,props); }catch(e){} }
window.tojaydTrack=track;
document.addEventListener('click',function(e){var a=e.target.closest('[data-ev]'); if(a) track(a.getAttribute('data-ev'),{href:a.getAttribute('href')||''});});
var A=C.ANALYTICS||{};
function loadScript(u,attrs){var s=document.createElement('script');s.src=u;s.defer=true;for(var k in (attrs||{}))s.setAttribute(k,attrs[k]);document.head.appendChild(s);}
if(A.PLAUSIBLE_DOMAIN){ /* cookieless: no consent banner needed */
  window.plausible=window.plausible||function(){(window.plausible.q=window.plausible.q||[]).push(arguments)};
  loadScript('https://plausible.io/js/script.js',{'data-domain':A.PLAUSIBLE_DOMAIN}); }
if(A.GA4_ID){ /* sets cookies: load only after consent */
  var consent=null; try{consent=localStorage.getItem('tjConsent')}catch(e){}
  var startGA=function(){loadScript('https://www.googletagmanager.com/gtag/js?id='+encodeURIComponent(A.GA4_ID));
    window.gtag=function(){window.dataLayer.push(arguments)}; window.gtag('js',new Date()); window.gtag('config',A.GA4_ID,{anonymize_ip:true});};
  if(consent==='yes') startGA();
  else if(consent!=='no'){ var b=document.createElement('div'); b.className='cookie'; b.setAttribute('role','region'); b.setAttribute('aria-label','Cookie notice');
    b.innerHTML='<p>We would like to use Google Analytics cookies to count visits and improve the site. Nothing is used for advertising. Message us on WhatsApp to ask what we hold.</p><div class="actions"><button class="btn" type="button" data-c="yes">Accept</button><button class="btn line" type="button" data-c="no">Decline</button></div>';
    document.body.appendChild(b);
    b.addEventListener('click',function(e){var v=e.target.getAttribute('data-c'); if(!v)return; try{localStorage.setItem('tjConsent',v)}catch(x){} b.remove(); if(v==='yes')startGA();}); }
}

/* ---------- Wave 1B: booking progress (defined before the enquiry form uses it) ---------- */
function setBookStep(n){
  var list=$('[data-book-steps]'); if(!list) return;
  var names={1:'Dates and space',2:'Guest details',3:'Confirm and pay'};
  $$('[data-book-step]',list).forEach(function(li){
    var s=+li.getAttribute('data-book-step');
    li.classList.toggle('is-done',s<n);
    if(s===n) li.setAttribute('aria-current','step'); else li.removeAttribute('aria-current');
  });
  var fill=$('[data-book-fill]'); if(fill) fill.style.transform='scaleX('+(n/3)+')';
  var lab=$('[data-book-step-label]'); if(lab) lab.textContent='Step '+n+' of 3';
  var compact=$('[data-book-compact]'); if(compact) compact.textContent='Step '+n+' of 3 · '+(names[n]||'');
}
window.tojaydBookStep=setBookStep;

/* ---------- WhatsApp links ---------- */
function waUrl(text){return 'https://wa.me/'+WA+(text?'?text='+encodeURIComponent(text):'');}
function waLinkText(ctx){ return 'Hello Tojayd, I would like to ask about '+(ctx||'a stay')+'.'+(agent?'\nAgent code: '+agent:'')+(src&&!/instagram/i.test(ctx||'')?'\nFound you via: '+src:'')+'\nMy dates are: '; }
$$('.wa-link').forEach(function(a){ a.href=waUrl(waLinkText(a.getAttribute('data-wa'))); });

/* ---------- menu ---------- */
var menu=$('.menu'), nav=$('#nav');
if(menu&&nav){ menu.addEventListener('click',function(){var o=nav.classList.toggle('open');menu.setAttribute('aria-expanded',o);});
  $$('a',nav).forEach(function(a){a.addEventListener('click',function(){nav.classList.remove('open');menu.setAttribute('aria-expanded','false');})});
  document.addEventListener('keydown',function(e){if(e.key==='Escape'&&nav.classList.contains('open')){nav.classList.remove('open');menu.setAttribute('aria-expanded','false');menu.focus();}}); }

/* ---------- hero video: after load, skipped on reduced motion or save-data ---------- */
var hv=$('#heroVideo');
if(hv&&!reduce&&!saveData){ window.addEventListener('load',function(){ setTimeout(function(){
  var base='/video/living-'+(window.matchMedia('(max-aspect-ratio: 1/1)').matches?'1080x1350':'1920x1080');
  [['webm','video/webm'],['mp4','video/mp4']].forEach(function(t){var s=document.createElement('source');s.src=base+'.'+t[0];s.type=t[1];hv.appendChild(s);});
  hv.load(); hv.addEventListener('playing',function(){hv.classList.add('on')},{once:true}); var p=hv.play(); if(p&&p.catch)p.catch(function(){});
 },400); }); }

/* ---------- room tabs ---------- */
var tabs=$$('[role=tab]');
function selTab(t,focus){tabs.forEach(function(x){var on=x===t;x.setAttribute('aria-selected',on);x.tabIndex=on?0:-1;var p=document.getElementById(x.getAttribute('aria-controls'));if(p)p.hidden=!on;}); if(focus)t.focus();}
tabs.forEach(function(t,i){t.addEventListener('click',function(){selTab(t)});
  t.addEventListener('keydown',function(e){var k=e.key, j=k==='ArrowRight'?i+1:k==='ArrowLeft'?i-1:k==='Home'?0:k==='End'?tabs.length-1:null;
    if(j!==null){e.preventDefault();selTab(tabs[(j+tabs.length)%tabs.length],true);}});});

/* ---------- lightbox ---------- */
var lb=$('#lb');
if(lb){ var lbImg=$('#lbImg'), lbCap=$('#lbCap'), lbCt=$('#lbCt'), set=[], idx=0, lastFocus=null;
  var lbFile=function(k){if(k==='living-portrait'||k==='master-portrait'||k==='shower-ensuite')return '/img/'+k+'-1080x1350.webp';return '/img/'+k+'-1600.webp';}; var show=function(i){idx=(i+set.length)%set.length; var k=set[idx][0]; lbImg.src=lbFile(k); lbImg.alt=set[idx][1]; lbCap.textContent=(typeof roomOf==='function'?roomOf(k)+' · ':'')+set[idx][1]; lbCt.textContent=(idx+1)+' / '+set.length; var n=new Image(); n.src=lbFile(set[(idx+1)%set.length][0]);};
  var openLb=function(list,i){set=list;lastFocus=document.activeElement;lb.hidden=false;lb.classList.remove('closing');requestAnimationFrame(function(){lb.classList.add('open');});document.body.style.overflow='hidden';show(i);$('#lbX').focus();track('gallery_open');};
  var closeLb=function(){lb.classList.add('closing');lb.classList.remove('open'); var done=function(){lb.hidden=true;lb.classList.remove('closing');document.body.style.overflow='';if(lastFocus)lastFocus.focus();}; if(reduce) done(); else setTimeout(done,150);};
  document.addEventListener('click',function(e){var b=e.target.closest('[data-lb]'); if(!b)return; e.preventDefault(); var h=b.closest('[data-photos]'); var al=b.querySelector('.all'); if(al&&al.offsetParent!==null&&window.openPhotoGrid){window.openPhotoGrid(h);return;} openLb(JSON.parse(h.getAttribute('data-photos')),+b.getAttribute('data-i'));});
  $('#lbX').onclick=closeLb; $('#lbPv').onclick=function(){show(idx-1)}; $('#lbNx').onclick=function(){show(idx+1)};
  lb.addEventListener('click',function(e){if(e.target===lb)closeLb()});
  document.addEventListener('keydown',function(e){if(!lb.classList.contains('open'))return;
    if(e.key==='Escape')closeLb(); else if(e.key==='ArrowRight')show(idx+1); else if(e.key==='ArrowLeft')show(idx-1);
    else if(e.key==='Tab'){var f=[$('#lbPv'),$('#lbNx'),$('#lbX')], a=f.indexOf(document.activeElement); e.preventDefault(); f[(a+(e.shiftKey?-1:1)+3)%3].focus();}});
  var sx=null; lb.addEventListener('touchstart',function(e){sx=e.touches[0].clientX},{passive:true});
  lb.addEventListener('touchend',function(e){if(sx===null)return;var dx=e.changedTouches[0].clientX-sx;if(Math.abs(dx)>40)show(idx+(dx<0?1:-1));sx=null;}); }

/* ---------- booking widget ---------- */
function fmt(n){return '£'+n.toLocaleString('en-GB')} function fmtN(n){return '₦'+n.toLocaleString('en-GB')}
function dstr(iso){var p=iso.split('-');return new Date(Date.UTC(+p[0],+p[1]-1,+p[2])).toLocaleDateString('en-GB',{weekday:'short',day:'numeric',month:'short',year:'numeric',timeZone:'UTC'})}
function today(){var d=new Date();return new Date(Date.UTC(d.getFullYear(),d.getMonth(),d.getDate()))}
function addDays(d,n){return new Date(d.getTime()+n*864e5)} function iso(d){return d.toISOString().slice(0,10)}
var LAST=null;
$$('[data-widget]').forEach(function(w){
  if(!P) return;
  var f=$('form',w), ci=f.elements.checkin, co=f.elements.checkout, gu=f.elements.guests, q=$('[data-quote]',w), req=$('[data-req]',w), from=$('[data-from]',w), also=$('[data-also]',w), shown=false;
  var fixed=$('.stay-fixed',w);
  var pre=(qs.get('stay')||'').toLowerCase(); var map={'entire-home':'entire','three-bedrooms':'three','two-bedrooms':'two','master-suite':'master'}; pre=map[pre]||pre;
  if(!fixed&&P.STAYS[pre]){var r0=$('input[name=stay][value='+pre+']',w); if(r0)r0.checked=true;}
  if(qs.get('checkin')&&/^\d{4}-\d{2}-\d{2}$/.test(qs.get('checkin'))){ci.value=qs.get('checkin'); ci.dispatchEvent(new Event('change',{bubbles:true}));}
  if(qs.get('checkout')&&/^\d{4}-\d{2}-\d{2}$/.test(qs.get('checkout'))){co.value=qs.get('checkout'); co.dispatchEvent(new Event('change',{bubbles:true}));}
  var nightsQs=parseInt(qs.get('nights'),10);
  if(!co.value&&ci.value&&nightsQs>=2) co.value=iso(addDays(new Date(ci.value+'T00:00:00Z'), nightsQs));
  if(ci.min!==undefined) ci.min=iso(today()); if(co.min!==undefined) co.min=iso(addDays(today(),2));
  function stay(){ if(fixed) return fixed.value; var r=$('input[name=stay]:checked',w); return r?r.value:'entire'; }
  var g0=parseInt(qs.get('guests'),10)||0;
  function fillGuests(){var max=P.STAYS[stay()].guests, cur=+gu.value||g0||Math.min(2,max); gu.innerHTML='';
    for(var i=1;i<=max;i++){var o=document.createElement('option');o.value=i;o.textContent=i+(i===1?' guest':' guests');gu.appendChild(o);} gu.value=Math.min(cur,max);}
  function text(r){var s=P.STAYS[stay()], t='Hello Tojayd, I would like to book the '+s.name+'.';
    if(r&&r.ok){t+='\nCheck-in: '+dstr(ci.value)+' (from 2pm)\nCheck-out: '+dstr(co.value)+' (by 11am)\nNights: '+r.nights+'\nGuests: '+gu.value+'\nPrice shown on the website: '+fmt(r.total)+' ('+fmtN(r.totalNgn)+')'+(r.discount?' after the '+Math.round(r.discountPct*100)+'% long-stay discount':'')+', plus a caution deposit of '+fmt(r.deposit)+' ('+fmtN(r.depositNgn)+').';}
    else if(ci.value&&co.value){t+='\nDates: '+ci.value+' to '+co.value+'\nGuests: '+gu.value;}
    else{t+='\nGuests: '+gu.value+'\nMy dates are: ';}
    if(agent)t+='\nAgent code: '+agent; if(src)t+='\nFound you via: '+src;
    var extra=stayNotes(''); if(extra) t+='\n'+extra;
    return t+'\nPlease confirm availability.';}
  function render(){var k=stay(), s=P.STAYS[k], r=null, h='';
    if(from) from.innerHTML='From <b class="num">'+fmt(s.gbp)+'</b> a night ('+fmtN(s.ngn)+'), Sunday to Thursday nights';
    if(ci.value){var mn=iso(addDays(new Date(ci.value+'T00:00:00Z'),P.minNights(ci.value)));co.min=mn;}
    if(!ci.value||!co.value){ h='<p class="msg">Choose your dates to see the full price, night by night. Minimum stay 2 nights. Check-in from 2pm, check-out by 11am.</p>'; }
    else if(ci.value<iso(today())){ r={ok:false,error:'Check-in cannot be in the past.'}; h='<p class="msg err" role="alert">'+r.error+'</p>'; }
    else{ r=P.quote(k,ci.value,co.value,+gu.value);
      if(!r.ok){ h='<p class="msg err" role="alert">'+r.error+'</p>'; }
      else{ h='<p class="msg">'+dstr(ci.value)+' to '+dstr(co.value)+', '+r.nights+' nights, '+gu.value+(+gu.value===1?' guest':' guests')+'</p><table><tbody>';
        r.lines.forEach(function(l){h+='<tr><td>'+l.label+', '+fmt(l.gbp)+' × '+l.count+'</td><td>'+fmt(l.gbp*l.count)+'</td></tr>'});
        if(r.discount)h+='<tr class="disc"><td>'+r.discountLabel+(r.lines.some(function(l){return l.label.indexOf('24 Dec')>-1})?' (not on 24 Dec to 2 Jan nights)':'')+'</td><td>−'+fmt(r.discount)+'</td></tr>';
        h+='<tr class="tot"><td>Total</td><td>'+fmt(r.total)+'<small>'+fmtN(r.totalNgn)+'</small></td></tr>';
        h+='<tr class="dep"><td>Caution deposit, paid separately</td><td>'+fmt(r.deposit)+'<br>'+fmtN(r.depositNgn)+'</td></tr></tbody></table>';
        if(!shown){shown=true;track('quote_shown',{stay:k,nights:r.nights,total:r.total});}
      } }
    q.innerHTML=h; req.href=waUrl(text(r)); LAST={stay:s.name,k:k,ci:ci.value,co:co.value,gu:gu.value,r:r};
    if(typeof refreshBookSum==='function') refreshBookSum();
    /* other ways to book */
    var links=[]; if(C.AIRBNB&&C.AIRBNB[k])links.push(['Book on Airbnb instead',C.AIRBNB[k],'airbnb_click']); if(C.BOOKING_COM&&k==='entire')links.push(['Book on Booking.com instead',C.BOOKING_COM,'bookingcom_click']);
    if(links.length){also.hidden=false; also.innerHTML='Prefer a platform?'+links.map(function(l){return '<a class="btn line" target="_blank" rel="noopener" data-ev="'+l[2]+'" href="'+l[1]+'">'+l[0]+'</a>'}).join('');} else also.hidden=true;
    /* Beds24 live availability, when configured */
    var b24=$('#b24'), fr=$('#b24frame');
    if(C.BEDS24_PROPID&&b24&&fr){var u='https://beds24.com/booking2.php?propid='+encodeURIComponent(C.BEDS24_PROPID); var rid=C.BEDS24_ROOMIDS&&C.BEDS24_ROOMIDS[k]; if(rid)u+='&roomid='+encodeURIComponent(rid);
      if(r&&r.ok)u+='&checkin='+ci.value+'&numnight='+r.nights+'&numadult='+gu.value; if(agent)u+='&referer='+encodeURIComponent(agent);
      b24.hidden=false; if(fr.getAttribute('data-u')!==u){fr.setAttribute('data-u',u);fr.src=u;}}
  }
  $$('input[name=stay]',w).forEach(function(x){x.addEventListener('change',function(){fillGuests();render();})});
  ci.addEventListener('change',function(){ if(ci.value){var mn=iso(addDays(new Date(ci.value+'T00:00:00Z'),P.minNights(ci.value))); if(!co.value||co.value<mn)co.value=mn;} render();});
  co.addEventListener('change',render); gu.addEventListener('change',render);
  fillGuests(); render();
  $$('input[name=concierge]').forEach(function(x){ x.addEventListener('change',render); });
});

/* ---------- enquiry form: one question per screen, then opens WhatsApp with everything written out ---------- */
/* Without JavaScript every field stays on the page (all three steps), so nothing is hidden for good. */
var nf=$('#nf');
if(nf){
  var steps=$$('.nf-s',nf), stepEl=$('[data-nf-step]',nf), barEl=$('[data-nf-bar]',nf), errEl=$('[data-nf-err]',nf),
      bBack=$('[data-nf-back]',nf), bNext=$('[data-nf-next]',nf), bSend=$('[data-nf-send]',nf), cur=0;
  var val=function(n){return (nf.elements[n]&&nf.elements[n].value||'').trim();};
  function nfError(field,msg){ errEl.textContent=msg; errEl.hidden=false;
    $$('[aria-invalid]',nf).forEach(function(x){x.removeAttribute('aria-invalid');x.removeAttribute('aria-describedby');});
    if(field){ field.setAttribute('aria-invalid','true'); errEl.id='nf-err'; field.setAttribute('aria-describedby','nf-err'); field.focus(); } }
  function nfClear(){ errEl.hidden=true; errEl.textContent=''; $$('[aria-invalid]',nf).forEach(function(x){x.removeAttribute('aria-invalid');x.removeAttribute('aria-describedby');}); }
  function nfCheck(i){
    if(i===0&&!val('name')){ nfError(nf.elements.name,'Please enter your full name.'); return false; }
    if(i===2){
      if(val('phone').replace(/\D/g,'').length<7){ nfError(nf.elements.phone,'Please enter a WhatsApp or phone number we can reach you on.'); return false; }
      if(val('email')&&!nf.elements.email.checkValidity()){ nfError(nf.elements.email,'That email address does not look right. Check it, or leave it blank.'); return false; }
    }
    return true; }
  function nfShow(i,move){
    cur=i; nfClear();
    steps.forEach(function(st,j){st.hidden=j!==i;});
    stepEl.textContent='Step '+(i+1)+' of '+steps.length; stepEl.hidden=false;
    barEl.hidden=false; $('i',barEl).style.transform='scaleX('+((i+1)/steps.length)+')';
    bBack.hidden=i===0; bNext.hidden=i===steps.length-1; bSend.hidden=i!==steps.length-1;
    var box=nf.closest('details');
    if(window.tojaydBookStep && box && box.open) window.tojaydBookStep(i===steps.length-1?3:2);
    if(move){ var f=$('input,textarea',steps[i]); if(f)f.focus(); } }
  nf.classList.add('nf-js'); nfShow(0,false);
  var nfBox=nf.closest('details');
  if(nfBox) nfBox.addEventListener('toggle',function(){ if(nfBox.open&&window.tojaydBookStep) window.tojaydBookStep(cur===steps.length-1?3:2); });
  nf.addEventListener('input',function(e){ var f=e.target;
    if(f.getAttribute('aria-invalid')!=='true')return;
    var ok=f.name==='name'?!!val('name'):f.name==='phone'?val('phone').replace(/\D/g,'').length>=7:f.name==='email'?(!val('email')||f.checkValidity()):true;
    if(ok)nfClear(); });
  bNext.addEventListener('click',function(){ if(nfCheck(cur)) nfShow(cur+1,true); });
  bBack.addEventListener('click',function(){ if(cur>0) nfShow(cur-1,true); });
  nf.addEventListener('keydown',function(e){ if(e.key!=='Enter'||e.target.tagName!=='INPUT'||cur===steps.length-1)return; e.preventDefault(); bNext.click(); });
  nf.addEventListener('submit',function(e){ e.preventDefault();
    if(cur<steps.length-1){ bNext.click(); return; }
    if(!nfCheck(0)){ nfShow(0,false); nfCheck(0); return; }
    if(!nfCheck(2)) return;
    nfClear();
    var L=LAST||{};
    var t='Hello Tojayd, booking request.\nName: '+val('name')+(val('email')?'\nEmail: '+val('email'):'')+'\nPhone: '+val('phone')+(L.stay?'\nStay: '+L.stay:'')+(L.ci?'\nCheck-in: '+L.ci:'')+(L.co?'\nCheck-out: '+L.co:'')+(L.gu?'\nGuests: '+L.gu:'')
      +(L.r&&L.r.ok?'\nPrice shown: '+fmt(L.r.total)+' for '+L.r.nights+' nights, plus '+fmt(L.r.deposit)+' deposit':'')+(agent?'\nAgent code: '+agent:'')+(val('message')?'\nNote: '+val('message'):'');
    var extra=stayNotes(''); if(extra) t+='\n'+extra;
    track('book_request_form');
    try{ fetch('/api/enquiry/',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(enquiryPayload({name:val('name'),phone:val('phone'),email:val('email'),message:val('message'),stay:L.k||'',checkIn:L.ci||'',checkOut:L.co||'',guests:L.gu||'',source:'book'}))}).catch(function(){}); }catch(x){}
    window.open(waUrl(t),'_blank','noopener'); });
}

/* ---------- Wave 2A: corporate / relocation enquiry, 3 steps ---------- */
var cf=$('#cf');
if(cf){
  var cSteps=$$('.nf-s',cf), cStepEl=$('[data-cf-step-label]',cf), cBar=$('[data-cf-bar]',cf), cErr=$('[data-cf-err]',cf),
      cOk=$('[data-cf-ok]',cf), cBack=$('[data-cf-back]',cf), cNext=$('[data-cf-next]',cf), cSend=$('[data-cf-send]',cf), cCur=0;
  function cField(n){ return cf.elements.namedItem(n); }
  var cVal=function(n){ var el=cField(n); return (el&&el.value||'').trim(); };
  function cError(field,msg){ cErr.textContent=msg; cErr.hidden=false;
    $$('[aria-invalid]',cf).forEach(function(x){x.removeAttribute('aria-invalid');x.removeAttribute('aria-describedby');});
    if(field&&field.setAttribute){ field.setAttribute('aria-invalid','true'); cErr.id='cf-err'; field.setAttribute('aria-describedby','cf-err'); field.focus(); } }
  function cClear(){ cErr.hidden=true; cErr.textContent=''; $$('[aria-invalid]',cf).forEach(function(x){x.removeAttribute('aria-invalid');x.removeAttribute('aria-describedby');}); }
  function cSetProgress(n){
    $$('[data-cf-step]').forEach(function(li){
      var s=+li.getAttribute('data-cf-step');
      li.classList.toggle('is-done',s<n);
      if(s===n) li.setAttribute('aria-current','step'); else li.removeAttribute('aria-current');
    });
  }
  function cCheck(i){
    if(i===0){
      if(cVal('company').length<2){ cError(cField('company'),'Please enter the company or household name.'); return false; }
      if(cVal('name').length<2){ cError(cField('name'),'Please enter the contact name.'); return false; }
      if(!cVal('email')||!cField('email').checkValidity()){ cError(cField('email'),'Please enter a work email we can reply to.'); return false; }
      if(cVal('phone').replace(/\D/g,'').length<7){ cError(cField('phone'),'Please enter a WhatsApp or phone number we can reach you on.'); return false; }
    }
    if(i===1){
      if(!cVal('staylength')){ cError(cField('staylength'),'Please choose the stay length.'); return false; }
      if(cVal('checkin')&&cVal('checkout')&&cVal('checkout')<=cVal('checkin')){ cError(cField('checkout'),'Check-out must be after check-in.'); return false; }
    }
    return true;
  }
  function cShow(i,move){
    cCur=i; cClear();
    cSteps.forEach(function(st,j){st.hidden=j!==i;});
    cStepEl.textContent='Step '+(i+1)+' of '+cSteps.length; cStepEl.hidden=false;
    cBar.hidden=false; $('i',cBar).style.transform='scaleX('+((i+1)/cSteps.length)+')';
    var cfFill=$('[data-cf-fill]'); if(cfFill) cfFill.style.transform='scaleX('+((i+1)/cSteps.length)+')';
    var cfLab=$('[data-cf-rail-label]'); if(cfLab) cfLab.textContent='Step '+(i+1)+' of '+cSteps.length;
    var cfNames=['Company and contact','Stay length, dates and rooms','Invoice, relocation needs and submit'];
    var cfCompact=$('[data-cf-compact]'); if(cfCompact) cfCompact.textContent='Step '+(i+1)+' of '+cSteps.length+' · '+cfNames[i];
    cBack.hidden=i===0; cNext.hidden=i===cSteps.length-1; cSend.hidden=i!==cSteps.length-1;
    cSetProgress(i+1);
    if(move){ var f=$('input,select,textarea',cSteps[i]); if(f)f.focus(); }
  }
  function cMessage(){
    return ['Source: corporate-stays','Company: '+cVal('company'),'Stay length: '+cVal('staylength'),
      'Invoice: '+cVal('invoice'), cVal('message')?('Needs: '+cVal('message')):''].filter(Boolean).join('\n');
  }
  function cWhatsApp(){
    var t='Hello Tojayd, corporate or relocation enquiry.\nCompany: '+cVal('company')+'\nName: '+cVal('name')+'\nEmail: '+cVal('email')+'\nPhone: '+cVal('phone')
      +'\nStay length: '+cVal('staylength')+'\nRooms: '+cVal('stay')+'\nGuests: '+cVal('guests')
      +(cVal('checkin')?'\nCheck-in: '+cVal('checkin'):'')+(cVal('checkout')?'\nCheck-out: '+cVal('checkout'):'')
      +'\nInvoice: '+cVal('invoice')+(cVal('message')?'\nNeeds: '+cVal('message'):'')+(agent?'\nAgent code: '+agent:'');
    var extra=attrNote(); if(extra) t+='\n'+extra;
    return t;
  }
  cf.classList.add('nf-js'); cShow(0,false);
  cf.addEventListener('input',function(e){ if(e.target.getAttribute('aria-invalid')==='true') cClear(); });
  cNext.addEventListener('click',function(){ if(cCheck(cCur)) cShow(cCur+1,true); });
  cBack.addEventListener('click',function(){ if(cCur>0) cShow(cCur-1,true); });
  cf.addEventListener('keydown',function(e){ if(e.key!=='Enter'||e.target.tagName!=='INPUT'||cCur===cSteps.length-1)return; e.preventDefault(); cNext.click(); });
  cf.addEventListener('submit',function(e){ e.preventDefault();
    if(cCur<cSteps.length-1){ cNext.click(); return; }
    if(!cCheck(0)){ cShow(0,false); cCheck(0); return; }
    if(!cCheck(1)){ cShow(1,false); cCheck(1); return; }
    cClear(); cOk.hidden=true;
    var payload=enquiryPayload({
      name:cVal('name'), phone:cVal('phone'), email:cVal('email'), message:cMessage(),
      stay:cVal('stay'), checkIn:cVal('checkin'), checkOut:cVal('checkout'), guests:cVal('guests'),
      source:'corporate-stays', company:cVal('company')
    });
    cSend.disabled=true;
    track('corporate_enquiry');
    fetch('/api/hooks/?kind=enquiry',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)})
      .then(function(r){ return r.json().then(function(j){ if(!r.ok) throw j; return j; }); })
      .then(function(){
        cSend.disabled=false;
        cOk.hidden=false;
        cOk.textContent='Thank you. We have your enquiry and will reply with availability and a written quote.';
        cf.querySelector('.nf-nav').hidden=true;
      })
      .catch(function(){
        cSend.disabled=false;
        window.open(waUrl(cWhatsApp()),'_blank','noopener');
      });
  });
}
/* ---------- v5: all-photos grid, grouped by room ---------- */
var ROOMS=[[/^(stairs|living-4)/,'Stairs and hall'],[/^(living|dining)/,'Living and kitchen'],[/^master/,'Master suite'],[/^bed2/,'Bedroom 2'],[/^(bed3|bedroom-small)/,'Bedroom 3'],[/^bed4/,'Bedroom 4'],[/^shower/,'Bathrooms']];
function roomOf(k){for(var i=0;i<ROOMS.length;i++)if(ROOMS[i][0].test(k))return ROOMS[i][1];return 'More photos';}
var NO960={'living-portrait':1,'master-portrait':1,'shower-ensuite':1};
if(lb&&$('[data-photos]')){
  var pg=document.createElement('div'); pg.className='pg'; pg.id='pg'; pg.hidden=true; pg.setAttribute('role','dialog'); pg.setAttribute('aria-modal','true'); pg.setAttribute('aria-labelledby','pg-h');
  pg.innerHTML='<div class="pg-top"><h2 id="pg-h">All photos</h2><button type="button" class="pg-x" aria-label="Close all photos">&times;</button></div><div class="pg-body"></div>';
  document.body.insertBefore(pg,lb); var pgBody=$('.pg-body',pg), pgBack=null;
  var closeGrid=function(){pg.classList.add('closing');pg.classList.remove('open'); var done=function(){pg.hidden=true;pg.classList.remove('closing');document.body.style.overflow='';if(pgBack)pgBack.focus();}; if(reduce) done(); else setTimeout(done,150);};
  window.openPhotoGrid=function(holder){
    var list=JSON.parse(holder.getAttribute('data-photos')), groups=[], by={};
    list.forEach(function(p,i){var r=roomOf(p[0]); if(!by[r]){by[r]=[];groups.push(r);} by[r].push(i);});
    var ORDER=['Living and kitchen','Master suite','Bedroom 2','Bedroom 3','Bedroom 4','Bathrooms','Stairs and hall','More photos']; groups.sort(function(a,b){return ORDER.indexOf(a)-ORDER.indexOf(b);});
    pgBody.innerHTML=''; $('#pg-h',pg).textContent='All '+list.length+' photos';
    groups.forEach(function(r){
      var h=document.createElement('h3'); h.textContent=r+' ('+by[r].length+')'; pgBody.appendChild(h);
      var g=document.createElement('div'); g.className='pg-grid'; pgBody.appendChild(g);
      by[r].forEach(function(i){var k=list[i][0], b=document.createElement('button'); b.type='button'; b.setAttribute('aria-label','Open photo '+(i+1)+': '+list[i][1]);
        var im=document.createElement('img'); im.loading='lazy'; im.decoding='async'; im.alt=''; im.src='/img/'+k+'-480.webp';
        if(!NO960[k]){im.srcset='/img/'+k+'-480.webp 480w, /img/'+k+'-960.webp 960w'; im.sizes='(max-width:860px) 50vw, 400px';}
        b.appendChild(im); b.addEventListener('click',function(){openLb(list,i);}); g.appendChild(b);});
    });
    pgBack=document.activeElement; pg.hidden=false; pg.classList.remove('closing'); requestAnimationFrame(function(){pg.classList.add('open');}); pg.scrollTop=0; document.body.style.overflow='hidden'; $('.pg-x',pg).focus(); track('gallery_grid_open');
  };
  $('.pg-x',pg).onclick=closeGrid;
  /* phones show three tiles and no "All photos" label, so add a full-width button under each gallery */
  $$('.gal[data-photos]').forEach(function(g){ var n=JSON.parse(g.getAttribute('data-photos')).length, b=document.createElement('button');
    b.type='button'; b.className='btn line gal-more'; b.textContent='Show all '+n+' photos'; b.addEventListener('click',function(){window.openPhotoGrid(g);}); g.parentNode.insertBefore(b,g.nextSibling); });
  document.addEventListener('keydown',function(e){if(e.key==='Escape'&&pg.classList.contains('open')&&!lb.classList.contains('open'))closeGrid();},true); /* capture: runs before the lightbox closes itself */
  /* closing the lightbox while the grid is open keeps the page locked behind the grid */
  $('#lbX').addEventListener('click',function(){if(pg.classList.contains('open'))document.body.style.overflow='hidden';});
  document.addEventListener('keydown',function(e){if(e.key==='Escape'&&pg.classList.contains('open'))setTimeout(function(){document.body.style.overflow='hidden';},0);});
}

/* ---------- v5: mobile booking bar steps aside while the booking box is on screen ---------- */
var mb=$('.mbar'), bk=$('#book');
if(mb&&bk&&'IntersectionObserver' in window){ new IntersectionObserver(function(es){es.forEach(function(x){mb.classList.toggle('away',x.isIntersecting);});},{threshold:0.15}).observe(bk); }

/* ---------- guest reviews: approved API rows, with config.js as a real-review fallback ---------- */
(function(){
  var secs=$$('[data-reviews]'), proofs=$$('[data-review-proof]'); if(!secs.length && !proofs.length) return;
  function starsEl(rating){
    var wrap=document.createElement('span'); wrap.className='rev-stars'; wrap.setAttribute('aria-hidden','true');
    var n=Math.max(0,Math.min(5,Number(rating)||0));
    for(var i=1;i<=5;i++){ var s=document.createElement('span'); s.textContent='★';
      if(n>=i) s.className='is-on'; else if(n>=i-0.5) s.className='is-half';
      wrap.appendChild(s); }
    return wrap;
  }
  var STAY_LABELS={entire:'Entire home',three:'3-Bedroom',two:'2-Bedroom',master:'Master suite'};
  function stayLine(r){
    var parts=[];
    if(r.verifiedStay) parts.push('Verified stay');
    if(r.stayOption&&STAY_LABELS[r.stayOption]) parts.push(STAY_LABELS[r.stayOption]);
    else if(r.stay) parts.push(r.stay);
    var mo=r.stayMonth||r.date; if(mo) parts.push(mo);
    return parts.join(' · ');
  }

  /* ---- inline photo lightbox ---- */
  var revLBEl=null;
  function closeRevLB(){ if(revLBEl&&revLBEl.parentNode){ revLBEl.parentNode.removeChild(revLBEl); revLBEl=null; } document.removeEventListener('keydown',revLbEsc); }
  function revLbEsc(e){ if(e.key==='Escape') closeRevLB(); }
  function openRevLB(src,alt){
    closeRevLB();
    var m=document.createElement('div'); m.className='rev-lb'; revLBEl=m;
    var d=document.createElement('div'); d.className='rev-lb-dialog'; d.setAttribute('role','dialog'); d.setAttribute('aria-modal','true'); d.setAttribute('aria-label',alt||'Guest photo');
    var cl=document.createElement('button'); cl.type='button'; cl.className='btn line rev-lb-close'; cl.textContent='Close'; cl.addEventListener('click',closeRevLB);
    var img=document.createElement('img'); img.src=src; img.alt=alt||'Guest review photo'; img.className='rev-lb-img';
    d.appendChild(cl); d.appendChild(img); m.appendChild(d);
    m.addEventListener('click',function(e){ if(e.target===m) closeRevLB(); });
    document.body.appendChild(m); requestAnimationFrame(function(){ m.classList.add('open'); }); document.addEventListener('keydown',revLbEsc);
    cl.focus();
  }

  function photoStrip(photos){
    if(!photos||!photos.length) return null;
    var strip=document.createElement('div'); strip.className='rev-photos';
    photos.forEach(function(p,i){
      var btn=document.createElement('button'); btn.type='button'; btn.className='rev-photo-btn'; btn.setAttribute('aria-label','View guest photo '+(i+1));
      var img=document.createElement('img'); img.src=p.url; img.alt='Guest photo '+(i+1); img.loading='lazy'; img.width=72; img.height=72;
      if(p.width&&p.height){ img.setAttribute('width',p.width<p.height?72:Math.round(72*p.width/p.height)); img.setAttribute('height',p.height<p.width?72:Math.round(72*p.height/p.width)); }
      btn.appendChild(img);
      btn.addEventListener('click',function(){ openRevLB(p.url,'Guest photo '+(i+1)); });
      strip.appendChild(btn);
    });
    return strip;
  }

  function card(r){
    var f=document.createElement('figure'); f.className='rev-card';
    var score=document.createElement('p'); score.className='rev-score';
    score.appendChild(starsEl(r.rating));
    var lab=document.createElement('span'); lab.className='rev-score-l';
    var bits=[]; if(r.scoreLabel||r.score) bits.push(r.scoreLabel||r.score);
    if(r.rating) bits.push(String(r.rating).replace(/\.0$/,'')+' out of 5');
    lab.textContent=bits.join(' · ');
    score.appendChild(lab); f.appendChild(score);
    var q=document.createElement('blockquote'); q.textContent=r.text||r.quote||''; f.appendChild(q);
    /* Photo strip */
    var ps=photoStrip(r.photos); if(ps) f.appendChild(ps);
    var c=document.createElement('figcaption');
    var nm=document.createElement('span'); nm.className='rev-name'; nm.textContent=r.name||''; c.appendChild(nm);
    var st=stayLine(r); if(st){ var ss=document.createElement('span'); ss.className='rev-stay'; ss.textContent=st; c.appendChild(ss); }
    if(r.source){ var so=document.createElement('span'); so.className='rev-src'; so.textContent=r.source; c.appendChild(so); }
    f.appendChild(c); return f;
  }
  function avgLabel(rows){
    var sum=rows.reduce(function(a,r){ return a+(Number(r.rating)||0); },0);
    var n=rows.filter(function(r){ return Number(r.rating); }).length;
    if(!n) return '';
    return (Math.round((sum/n)*10)/10)+' from '+n+' guest review'+(n===1?'':'s');
  }
  function paintProofs(rows){
    proofs.forEach(function(box){
      var avg=$('[data-proof-avg]',box), quote=$('[data-proof-quote]',box);
      if(!rows.length){ box.hidden=true; return; }
      var first=rows[0], label=avgLabel(rows);
      if(avg){ avg.hidden=!label; if(label) avg.textContent=label; }
      if(quote) quote.textContent=first.text||first.quote||'';
      box.hidden=false;
    });
  }
  function paint(list){
    var rows=(list||[]).filter(function(r){ return r && (r.text||r.quote) && r.name; });
    secs.forEach(function(sec){
      var box=$('[data-revs]',sec), avg=$('[data-revs-avg]',sec), hint=$('[data-revs-hint]',sec);
      if(!box) return;
      box.textContent='';
      if(!rows.length){ sec.hidden=true; return; }
      rows.forEach(function(r){ box.appendChild(card(r)); });
      box.setAttribute('data-count', String(rows.length));
      if(avg){
        var label=avgLabel(rows);
        if(label){ avg.hidden=false; avg.textContent=label; }
        else avg.hidden=true;
      }
      if(hint) hint.hidden=rows.length<2;
      sec.hidden=false;
    });
    paintProofs(rows);
  }
  var fallback=(C.REVIEWS||[]).map(function(r){ return { name:r.name, text:r.quote, stay:r.stay, stayMonth:r.date, source:r.source, rating:r.rating, scoreLabel:r.score }; });
  if(fallback.length) paint(fallback);
  fetch('/api/reviews/').then(function(r){ if(!r.ok) throw 0; return r.json(); }).then(function(j){
    var list=(j&&j.reviews)||[];
    if(list.length) paint(list);
    else if(!fallback.length) paint([]);
  }).catch(function(){ if(!fallback.length) paint([]); });
})();

/* ---------- v5: area map loads from OpenStreetMap only when asked ---------- */
$$('[data-map]').forEach(function(m){ var b=$('button',m); if(!b)return; b.addEventListener('click',function(){
  var f=document.createElement('iframe'); f.src=m.getAttribute('data-map'); f.title='Map of the Sangotedo area, Lagos'; f.loading='lazy'; f.referrerPolicy='no-referrer';
  m.innerHTML=''; m.appendChild(f); track('area_map_open'); }); });
/* ---------- Wave 1B: homepage sticky conversion bar, after the hero ---------- */
var cbar=$('#cbar'), hero=$('.hero6');
if(cbar&&hero){
  var setCbar=function(on){ cbar.hidden=false; cbar.classList.toggle('is-on',on); document.body.classList.toggle('cbar-on',on); };
  if('IntersectionObserver' in window){
    new IntersectionObserver(function(es){ es.forEach(function(x){ setCbar(!x.isIntersecting); }); },{threshold:0.05}).observe(hero);
  } else {
    var onScroll=function(){ setCbar(window.scrollY>hero.offsetHeight-80); };
    onScroll(); window.addEventListener('scroll',onScroll,{passive:true});
  }
}

/* ---------- Wave 1B: print the guest guide ---------- */
var printBtn=$('[data-print-guide]');
if(printBtn){ printBtn.addEventListener('click',function(){ $$('.guide-sec').forEach(function(d){ d.open=true; }); window.print(); track('guide_print'); }); }

/* ---------- v6: header turns solid once the hero is behind it ---------- */
var hdr=$('.hdr.over');
if(hdr){ var hs=function(){hdr.classList.toggle('solid',window.scrollY>40||(nav&&nav.classList.contains('open')));}; hs(); window.addEventListener('scroll',hs,{passive:true}); if(menu)menu.addEventListener('click',hs); }

/* ---------- v6: hero booking bar ---------- */
var qb=$('.qbar');
if(qb){ var qi=qb.elements.checkin, qo=qb.elements.checkout, qst=qb.elements.stay, qg=qb.elements.guests;
  qi.min=iso(today()); qo.min=iso(addDays(today(),2));
  qi.addEventListener('change',function(){ if(qi.value){ var m=iso(addDays(new Date(qi.value+'T00:00:00Z'),2)); qo.min=m; if(!qo.value||qo.value<m)qo.value=m; } });
  var cap=function(){ var max=P&&P.STAYS[qst.value]?P.STAYS[qst.value].guests:8; $$('option',qg).forEach(function(o){o.disabled=+o.value>max;}); if(+qg.value>max)qg.value=String(max); };
  qst.addEventListener('change',cap); cap();
  qb.addEventListener('submit',function(){ if(!qi.value)qi.disabled=true; if(!qo.value)qo.disabled=true; track('hero_quote',{stay:qst.value}); setTimeout(function(){qi.disabled=false;qo.disabled=false;},0); }); }

/* ---------- v6: room carousel buttons ---------- */
$$('[data-car]').forEach(function(b){ b.addEventListener('click',function(){ var c=$('.car'); if(!c)return; var s=c.querySelector('.slide'); var w=s?s.getBoundingClientRect().width+16:400;
  c.scrollBy({left:(+b.getAttribute('data-car'))*w*(window.innerWidth>1020?2:1),behavior:reduce?'auto':'smooth'}); }); });

/* ---------- v6: reveals on every page; groups come in one after another ---------- */
if(!reduce&&'IntersectionObserver' in window){ document.documentElement.classList.add('js-reveal');
  var one=$$('.sec-h, .city6-card, .band-t, main h2:not(.sec-h h2):not(.city6-card h2):not(.band-t h2)').filter(function(e){return !e.closest('.hero6,.hero,.qbar,.lb,footer');});
  var grp=$$('.bento, .amen, .steps6, .qas, .trust ul, .cards, .spec, .incl, .ticks, .others, .places, .facts-list');
  one.forEach(function(el){el.classList.add('rv');}); grp.forEach(function(el){el.classList.add('st');});
  var rio=new IntersectionObserver(function(es){es.forEach(function(x){if(x.isIntersecting){x.target.classList.add('in');rio.unobserve(x.target);}});},{rootMargin:'0px 0px -8% 0px'});
  var pend=one.concat(grp);
  var sweep=function(){ pend=pend.filter(function(el){ if(el.getBoundingClientRect().top<innerHeight*0.95){el.classList.add('in');rio.unobserve(el);return false;} return true; }); if(!pend.length)window.removeEventListener('scroll',sweep); };
  pend.forEach(function(el){rio.observe(el);}); sweep(); window.addEventListener('scroll',sweep,{passive:true}); }

/* ---------- Wave 3A: homepage gallery filters ---------- */
var filters=$('.gal-filters');
if(filters){
  var slides=$$('[data-home-gal] .slide');
  filters.addEventListener('click',function(e){
    var b=e.target.closest('[data-filter]'); if(!b) return;
    var f=b.getAttribute('data-filter');
    $$('[data-filter]',filters).forEach(function(x){ x.setAttribute('aria-pressed', x===b ? 'true' : 'false'); });
    var photos=[];
    slides.forEach(function(sl){
      var on=f==='all'||sl.getAttribute('data-cat')===f;
      sl.classList.toggle('is-out', !on);
      sl.hidden=!on;
      if(on){
        var btn=sl.querySelector('[data-lb]');
        var img=sl.querySelector('img');
        photos.push([sl.getAttribute('data-key')||'', (img&&img.alt)||'']);
        if(btn) btn.setAttribute('data-i', String(photos.length-1));
      }
    });
    var gal=$('[data-home-gal]');
    if(gal) gal.setAttribute('data-photos', JSON.stringify(photos));
    var car=$('.car'); if(car) car.scrollTo({left:0,behavior:reduce?'auto':'smooth'});
  });
}

/* ---------- Wave 3A: live booking summary ---------- */
function refreshBookSum(){
  var w=$('[data-widget]'); if(!w||!P) return;
  var f=$('form',w); if(!f) return;
  var stayEl=$('input[name=stay]:checked',w); var stay=stayEl?stayEl.value:(( $('.stay-fixed',w)||{}).value||'entire');
  var s=P.STAYS[stay]; if(!s) return;
  var ci=f.elements.checkin, co=f.elements.checkout, gu=f.elements.guests;
  var stayLab=$('[data-sum-stay]'); if(stayLab) stayLab.textContent=s.name+', sleeps '+s.guests;
  var totalLab=$('[data-sum-total]'), mbar=$('[data-mbar-total]'), cta=$('[data-mbar-cta]');
  var readyDates=$('[data-ready-dates]'), readyGuests=$('[data-ready-guests]'), readyStay=$('[data-ready-stay]');
  if(readyStay) readyStay.classList.add('is-on');
  if(readyGuests) readyGuests.classList.toggle('is-on', !!(gu&&gu.value));
  if(readyDates) readyDates.classList.toggle('is-on', !!(ci&&ci.value&&co&&co.value));
  if(ci&&co&&ci.value&&co.value){
    var r=P.quote(stay,ci.value,co.value,+(gu&&gu.value||2));
    if(r.ok){
      if(totalLab) totalLab.textContent=r.nights+' nights, '+fmt(r.total)+' ('+fmtN(r.totalNgn)+')';
      if(mbar) mbar.textContent=fmtN(r.totalNgn);
      if(cta) cta.textContent='Book and pay';
    } else {
      if(totalLab) totalLab.textContent=r.error||'Check your dates';
      if(mbar) mbar.textContent=r.error||'Check dates';
    }
  } else {
    if(totalLab) totalLab.textContent='From '+fmt(s.gbp)+' a night ('+fmtN(s.ngn)+')';
    if(mbar) mbar.textContent='From '+fmtN(s.ngn);
  }
}
document.addEventListener('change',function(e){ if(e.target&&e.target.closest&&e.target.closest('[data-widget], .qbar, [data-visualiser]')) refreshBookSum(); });
refreshBookSum();
})();
