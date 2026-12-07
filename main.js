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
  var lbFile=function(k){if(k==='living-portrait'||k==='master-portrait'||k==='shower-ensuite')return '/img/'+k+'-1080x1350.webp';return '/img/'+k+'-1600.webp';}; var show=function(i){idx=(i+set.length)%set.length; var k=set[idx][0]; lbImg.src=lbFile(k); lbImg.alt=set[idx][1]; lbCap.textContent=set[idx][1]; lbCt.textContent=(idx+1)+' of '+set.length; var n=new Image(); n.src=lbFile(set[(idx+1)%set.length][0]);};
  var openLb=function(list,i){set=list;lastFocus=document.activeElement;lb.hidden=false;lb.classList.add('open');document.body.style.overflow='hidden';show(i);$('#lbX').focus();track('gallery_open');};
  var closeLb=function(){lb.classList.remove('open');lb.hidden=true;document.body.style.overflow='';if(lastFocus)lastFocus.focus();};
  document.addEventListener('click',function(e){var b=e.target.closest('[data-lb]'); if(!b)return; e.preventDefault(); var h=b.closest('[data-photos]'); openLb(JSON.parse(h.getAttribute('data-photos')),+b.getAttribute('data-i'));});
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
  if(qs.get('checkin')&&/^\d{4}-\d{2}-\d{2}$/.test(qs.get('checkin')))ci.value=qs.get('checkin');
  if(qs.get('checkout')&&/^\d{4}-\d{2}-\d{2}$/.test(qs.get('checkout')))co.value=qs.get('checkout');
  ci.min=iso(today()); co.min=iso(addDays(today(),2));
  function stay(){ if(fixed) return fixed.value; var r=$('input[name=stay]:checked',w); return r?r.value:'entire'; }
  function fillGuests(){var max=P.STAYS[stay()].guests, cur=+gu.value||Math.min(2,max); gu.innerHTML='';
    for(var i=1;i<=max;i++){var o=document.createElement('option');o.value=i;o.textContent=i+(i===1?' guest':' guests');gu.appendChild(o);} gu.value=Math.min(cur,max);}
  function text(r){var s=P.STAYS[stay()], t='Hello Tojayd, I would like to book the '+s.name+'.';
    if(r&&r.ok){t+='\nCheck-in: '+dstr(ci.value)+' (from 2pm)\nCheck-out: '+dstr(co.value)+' (by 11am)\nNights: '+r.nights+'\nGuests: '+gu.value+'\nPrice shown on the website: '+fmt(r.total)+' ('+fmtN(r.totalNgn)+')'+(r.discount?' after the '+Math.round(r.discountPct*100)+'% long-stay discount':'')+', plus a refundable deposit of '+fmt(r.deposit)+' ('+fmtN(r.depositNgn)+').';}
    else if(ci.value&&co.value){t+='\nDates: '+ci.value+' to '+co.value+'\nGuests: '+gu.value;}
    else{t+='\nGuests: '+gu.value+'\nMy dates are: ';}
    if(agent)t+='\nAgent code: '+agent; if(src)t+='\nFound you via: '+src;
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
        if(r.discount)h+='<tr><td>'+r.discountLabel+(r.lines.some(function(l){return l.label.indexOf('24 Dec')>-1})?' (not on 24 Dec to 2 Jan nights)':'')+'</td><td>−'+fmt(r.discount)+'</td></tr>';
        h+='<tr class="tot"><td>Total</td><td>'+fmt(r.total)+'<small>'+fmtN(r.totalNgn)+'</small></td></tr>';
        h+='<tr class="dep"><td>Refundable caution deposit, paid separately</td><td>'+fmt(r.deposit)+'<br>'+fmtN(r.depositNgn)+'</td></tr></tbody></table>';
        if(!shown){shown=true;track('quote_shown',{stay:k,nights:r.nights,total:r.total});}
      } }
    q.innerHTML=h; req.href=waUrl(text(r)); LAST={stay:s.name,ci:ci.value,co:co.value,gu:gu.value,r:r};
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
});

/* ---------- backup form: opens WhatsApp with everything written out ---------- */
var nf=$('#nf');
if(nf) nf.addEventListener('submit',function(e){e.preventDefault(); if(nf.reportValidity&&!nf.reportValidity())return;
  var v=function(n){return (nf.elements[n]&&nf.elements[n].value||'').trim();}, L=LAST||{};
  var t='Hello Tojayd, booking request.\nName: '+v('name')+'\nEmail: '+v('email')+(v('phone')?'\nPhone: '+v('phone'):'')+(L.stay?'\nStay: '+L.stay:'')+(L.ci?'\nCheck-in: '+L.ci:'')+(L.co?'\nCheck-out: '+L.co:'')+(L.gu?'\nGuests: '+L.gu:'')
    +(L.r&&L.r.ok?'\nPrice shown: '+fmt(L.r.total)+' for '+L.r.nights+' nights, plus '+fmt(L.r.deposit)+' deposit':'')+(agent?'\nAgent code: '+agent:'')+(v('message')?'\nNote: '+v('message'):'');
  track('book_request_form'); window.open(waUrl(t),'_blank','noopener');});
})();
