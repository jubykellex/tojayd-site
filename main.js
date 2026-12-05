(function(){
'use strict';
var C=window.TOJAYD_CONFIG||{}, P=window.TojaydPricing, WA=(C.WHATSAPP||'2347070069822').replace(/\D/g,'');
var $=function(s,r){return (r||document).querySelector(s)}, $$=function(s,r){return Array.prototype.slice.call((r||document).querySelectorAll(s))};
var reduce=window.matchMedia('(prefers-reduced-motion: reduce)').matches;
var saveData=navigator.connection&&navigator.connection.saveData;
var agent=(new URLSearchParams(location.search).get('agent')||'').replace(/[^\w-]/g,'').slice(0,20);
function waUrl(text){return 'https://wa.me/'+WA+(text?'?text='+encodeURIComponent(text):'');}
function fmt(n){return '£'+n.toLocaleString('en-GB')}
function fmtN(n){return '₦'+n.toLocaleString('en-GB')}
function dstr(iso){var p=iso.split('-');return new Date(Date.UTC(+p[0],+p[1]-1,+p[2])).toLocaleDateString('en-GB',{weekday:'short',day:'numeric',month:'short',year:'numeric',timeZone:'UTC'})}

/* header + sticky bar */
var hdr=$('#hdr'), sticky=$('#sticky'), hero=$('.hero'), book=$('#book');
function onScroll(){var y=window.scrollY, h=hero.offsetHeight;
  hdr.classList.toggle('solid',y>h-90||document.body.classList.contains('menu-open'));
  var br=book.getBoundingClientRect(), inBook=br.top<window.innerHeight&&br.bottom>0;
  var show=y>h*0.85&&!inBook; sticky.classList.toggle('show',show); sticky.setAttribute('aria-hidden',show?'false':'true');
  $$('a',sticky).forEach(function(a){a.tabIndex=show?0:-1});}
window.addEventListener('scroll',onScroll,{passive:true}); onScroll();
var menu=$('.menu'), nav=$('#nav');
menu.addEventListener('click',function(){var o=nav.classList.toggle('open');menu.setAttribute('aria-expanded',o);document.body.classList.toggle('menu-open',o);onScroll();});
$$('a',nav).forEach(function(a){a.addEventListener('click',function(){nav.classList.remove('open');menu.setAttribute('aria-expanded','false');document.body.classList.remove('menu-open');})});

/* videos: load after first paint; skip on reduced motion / save-data */
function setVideo(v,base){
  if(reduce||saveData) return;
  var s1=document.createElement('source'); s1.src=base+'.webm'; s1.type='video/webm';
  var s2=document.createElement('source'); s2.src=base+'.mp4'; s2.type='video/mp4';
  v.appendChild(s1); v.appendChild(s2); v.load();
  v.addEventListener('playing',function(){v.classList.add('on')},{once:true});
  var p=v.play(); if(p&&p.catch)p.catch(function(){});
}
window.addEventListener('load',function(){
  setTimeout(function(){
    var hv=$('#heroVideo'), portrait=window.matchMedia('(max-aspect-ratio: 1/1)').matches;
    setVideo(hv,'video/living-'+(portrait?'1080x1350':'1920x1080'));
  },300);
});
var loops=$$('video.loop');
if('IntersectionObserver' in window){
  var vo=new IntersectionObserver(function(es){es.forEach(function(e){var v=e.target;
    if(e.isIntersecting){ if(!v.dataset.loaded){v.dataset.loaded=1;var mob=window.matchMedia('(max-width:700px)').matches&&v.dataset.srcp;if(mob)v.poster=v.dataset.srcp+'-poster.webp';setVideo(v,mob?v.dataset.srcp:v.dataset.src);} else if(!reduce){var p=v.play();if(p&&p.catch)p.catch(function(){});} }
    else if(v.dataset.loaded){v.pause();}
  })},{rootMargin:'200px'});
  loops.forEach(function(v){vo.observe(v)});
  var ro=new IntersectionObserver(function(es){es.forEach(function(e){if(e.isIntersecting){e.target.classList.add('in');ro.unobserve(e.target)}})},{rootMargin:'0px 0px -8% 0px'});
  $$('.rv').forEach(function(el){ro.observe(el)});
}else{$$('.rv').forEach(function(el){el.classList.add('in')})}
$$('video.loop').forEach(function(v){v.addEventListener('playing',function(){v.style.opacity=1})});

/* tabs */
var tabs=$$('[role=tab]');
function selTab(t,focus){tabs.forEach(function(x){var on=x===t;x.setAttribute('aria-selected',on);x.tabIndex=on?0:-1;$('#'+x.getAttribute('aria-controls')).hidden=!on;}); if(focus)t.focus();}
tabs.forEach(function(t,i){t.addEventListener('click',function(){selTab(t)});
  t.addEventListener('keydown',function(e){var k=e.key, j=k==='ArrowRight'?i+1:k==='ArrowLeft'?i-1:k==='Home'?0:k==='End'?tabs.length-1:null;
    if(j!==null){e.preventDefault();selTab(tabs[(j+tabs.length)%tabs.length],true);}});});

/* lightbox */
var lb=$('#lb'), lbImg=$('#lbImg'), lbCap=$('#lbCap'), lbCt=$('#lbCt'), set=[], idx=0, lastFocus=null;
function show(i){idx=(i+set.length)%set.length; var k=set[idx][0];
  lbImg.src='img/'+k+'-1600.webp'; lbImg.alt=set[idx][1]; lbCap.textContent=set[idx][1]; lbCt.textContent=(idx+1)+' / '+set.length;
  var n=new Image(); n.src='img/'+set[(idx+1)%set.length][0]+'-1600.webp';}
function openLb(list,i){set=list;lastFocus=document.activeElement;lb.classList.add('open');document.body.style.overflow='hidden';show(i);$('#lbX').focus();}
function closeLb(){lb.classList.remove('open');document.body.style.overflow='';if(lastFocus)lastFocus.focus();}
document.addEventListener('click',function(e){var b=e.target.closest('[data-lb]'); if(!b)return; e.preventDefault();
  var holder=b.closest('[data-photos]'); openLb(JSON.parse(holder.dataset.photos),+b.dataset.i);});
$('#lbX').onclick=closeLb; $('#lbPv').onclick=function(){show(idx-1)}; $('#lbNx').onclick=function(){show(idx+1)};
lb.addEventListener('click',function(e){if(e.target===lb)closeLb()});
document.addEventListener('keydown',function(e){if(!lb.classList.contains('open'))return;
  if(e.key==='Escape')closeLb(); else if(e.key==='ArrowRight')show(idx+1); else if(e.key==='ArrowLeft')show(idx-1);
  else if(e.key==='Tab'){var f=[$('#lbPv'),$('#lbNx'),$('#lbX')], a=f.indexOf(document.activeElement); e.preventDefault(); f[(a+(e.shiftKey?-1:1)+3)%3].focus();}});
var sx=null; lb.addEventListener('touchstart',function(e){sx=e.touches[0].clientX},{passive:true});
lb.addEventListener('touchend',function(e){if(sx===null)return;var dx=e.changedTouches[0].clientX-sx;if(Math.abs(dx)>40)show(idx+(dx<0?1:-1));sx=null;});

/* booking widget */
var ci=$('#ci'), co=$('#co'), gu=$('#gu'), q=$('#quote');
function today(){var d=new Date();return new Date(Date.UTC(d.getFullYear(),d.getMonth(),d.getDate()))}
function addDays(d,n){return new Date(d.getTime()+n*864e5)}
function iso(d){return d.toISOString().slice(0,10)}
ci.min=iso(today()); co.min=iso(addDays(today(),2));
function stay(){var r=$('input[name=stay]:checked');return r?r.value:'entire'}
function fillGuests(){var max=P.STAYS[stay()].guests, cur=+gu.value||Math.min(2,max); gu.innerHTML='';
  for(var i=1;i<=max;i++){var o=document.createElement('option');o.value=i;o.textContent=i+(i===1?' guest':' guests');gu.appendChild(o);} gu.value=Math.min(cur,max);}
function waText(r){var s=P.STAYS[stay()];
  var t='Hello Tojayd, I would like to book the '+s.name+'.';
  if(r&&r.ok){t+='\nCheck-in: '+dstr(ci.value)+' (from 2pm)\nCheck-out: '+dstr(co.value)+' (by 11am)\nNights: '+r.nights+'\nGuests: '+gu.value+'\nPrice shown on the website: '+fmt(r.total)+' (≈ '+fmtN(r.totalNgn)+')'+(r.discount?' after the '+r.discountLabel.toLowerCase()+' discount':'')+', plus a refundable deposit of '+fmt(r.deposit)+'.';}
  else if(ci.value&&co.value){t+='\nDates: '+ci.value+' to '+co.value+'\nGuests: '+gu.value;}
  else{t+='\nGuests: '+gu.value+'\nMy dates are: ';}
  if(agent)t+='\nAgent code: '+agent;
  return t+'\nPlease confirm availability.';}
function render(){var s=P.STAYS[stay()], k=stay(), r=null, h='';
  if(ci.value){var mn=addDays(new Date(ci.value+'T00:00:00Z'),P.minNights(ci.value));co.min=iso(mn);}
  h+='<p class="eyebrow">Your stay</p><h3>'+s.name+'</h3><p class="sub">Sleeps up to '+s.guests+' · '+s.bedrooms+(s.bedrooms>1?' bedrooms':' bedroom')+', all en suite</p>';
  if(!ci.value||!co.value){
    h+='<p class="msg">From <b>'+fmt(s.gbp)+'</b> a night (≈ '+fmtN(s.ngn)+') Sunday to Thursday. Choose your dates to see the full price.</p>';
  }else{
    r=P.quote(k,ci.value,co.value,+gu.value);
    if(!r.ok){h+='<p class="msg err" role="alert">'+r.error+'</p>';}
    else{
      h+='<p class="sub" style="margin-top:-10px">'+dstr(ci.value)+' → '+dstr(co.value)+' · '+r.nights+' nights · '+gu.value+(+gu.value===1?' guest':' guests')+'</p><table><tbody>';
      r.lines.forEach(function(l){h+='<tr><td>'+l.label+' · '+fmt(l.gbp)+' × '+l.count+'</td><td>'+fmt(l.gbp*l.count)+'</td></tr>'});
      if(r.discount)h+='<tr class="disc"><td>'+r.discountLabel+(r.lines.some(function(l){return l.label.indexOf('24 Dec')>-1})?' (not on 24 Dec–2 Jan nights)':'')+'</td><td>−'+fmt(r.discount)+'</td></tr>';
      h+='<tr class="tot"><td>Total</td><td>'+fmt(r.total)+'<small>≈ '+fmtN(r.totalNgn)+'</small></td></tr>';
      h+='<tr class="dep"><td>Refundable caution deposit, paid separately</td><td>'+fmt(r.deposit)+' · '+fmtN(r.depositNgn)+'</td></tr></tbody></table>';
    }
  }
  h+='<div class="actions"><a class="btn light" style="background:var(--ink);color:var(--paper);border-color:var(--ink)" id="reqWa" href="'+waUrl(waText(r))+'" target="_blank" rel="noopener">Request to book on WhatsApp</a>'
    +'<button type="button" class="btn ghost" id="reqForm">Send the request by form instead</button></div>'
    +'<p class="note">Nothing is charged now. We confirm availability and the total in writing. Your booking is confirmed when payment reaches the Tojayd business account. Naira figures are a reference.</p>';
  q.innerHTML=h;
  $('#reqForm').onclick=function(){$('#nfStay').value=s.name;$('#nfCi').value=ci.value;$('#nfCo').value=co.value;$('#nfGu').value=gu.value;
    $('#nfQuote').value=r&&r.ok?fmt(r.total)+' for '+r.nights+' nights + '+fmt(r.deposit)+' deposit':'';var fb=$('#formBox');fb.open=true;fb.scrollIntoView({behavior:reduce?'auto':'smooth',block:'start'});};
  // Beds24 + OTA slots
  if(C.BEDS24_PROPID){var b=$('#b24'),f=$('#b24frame'),u='https://beds24.com/booking2.php?propid='+encodeURIComponent(C.BEDS24_PROPID);
    var rid=C.BEDS24_ROOMIDS&&C.BEDS24_ROOMIDS[k]; if(rid)u+='&roomid='+encodeURIComponent(rid);
    if(r&&r.ok)u+='&checkin='+ci.value+'&numnight='+r.nights+'&numadult='+gu.value;
    if(agent)u+='&referer='+encodeURIComponent(agent)+'&agent='+encodeURIComponent(agent);
    b.hidden=false; if(f.dataset.u!==u){f.dataset.u=u;f.src=u;}}
  var links=[]; if(C.AIRBNB&&C.AIRBNB[k])links.push(['Airbnb',C.AIRBNB[k]]); if(C.BOOKING_COM)links.push(['Booking.com',C.BOOKING_COM]);
  var ota=$('#ota'); if(links.length){ota.hidden=false;$('#otaLinks').innerHTML=links.map(function(l){return '<a class="btn line-light" target="_blank" rel="noopener" href="'+l[1]+'">'+l[0]+'</a>'}).join('');} else ota.hidden=true;
}
$$('input[name=stay]').forEach(function(x){x.addEventListener('change',function(){fillGuests();render();})});
ci.addEventListener('change',function(){ if(ci.value){var mn=iso(addDays(new Date(ci.value+'T00:00:00Z'),P.minNights(ci.value))); if(!co.value||co.value<mn)co.value=mn;} render();});
co.addEventListener('change',render); gu.addEventListener('change',render);
$$('[data-stay]').forEach(function(a){a.addEventListener('click',function(){var r=$('input[name=stay][value='+a.dataset.stay+']');if(r){r.checked=true;fillGuests();render();}})});
$$('.wa-link').forEach(function(a){var s=a.dataset.waStay; a.href=waUrl('Hello Tojayd, I would like to ask about '+(s?'the '+s:'a stay')+'.'+(agent?'\nAgent code: '+agent:'')+'\nMy dates are: ');});
if(agent)$('#nfAgent').value=agent;
fillGuests(); render();
})();
