/* Operations views for /admin/. Uses the same session key as admin.js. Never sends WhatsApp. */
(function(){
'use strict';
var $=function(s,r){return (r||document).querySelector(s)}, $$=function(s,r){return Array.prototype.slice.call((r||document).querySelectorAll(s))};
var esc=function(t){return String(t==null?'':t).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');};
var KEY='tojayd_admin';
var P=window.TojaydPipeline||{};
var Ready=window.TojaydReadiness||{};
var Exec=window.TojaydExecutive||{};
var Flows=window.TojaydFlows||{};
var Dates=window.TojaydDates||{};
var STAGES=P.STAGES||[['new','New'],['contacted','Contacted'],['quoted','Quoted'],['booked','Booked'],['lost','Lost']];
var cache={leads:[],enquiries:[],drafts:[],blocks:[],commissions:[],inbox:[],cards:[],rules:[],postStay:[],bookings:[],invites:[],readiness:[],checkinSent:{},idWhatsApp:{},ownerSignoff:{},accounts:[]};
var pipeState={q:'',source:'all',view:'kanban',saved:'all'};
var accountState={q:'',sort:'spend'};
var ownerReport=null;
var webView='all';
try{ pipeState.saved=sessionStorage.getItem('tojayd_pipe_view')||'all'; webView=sessionStorage.getItem('tojayd_web_view')||'all'; }catch(e){}
var followView='drafts';
var overview=null, insights=null, selected=null;
var Rev=window.TojaydRevenue||{};
var Charts=window.TojaydCharts||{};
var reduceMotion=window.matchMedia&&window.matchMedia('(prefers-reduced-motion: reduce)').matches;
var toastTimer=0, paletteIndex=0, paletteItems=[], lastFocus=null, drawerFocus=null;

function pw(){ return sessionStorage.getItem(KEY)||''; }
function api(method,query,body){
  return fetch('/api/admin/'+(query||''),{method:method,headers:Object.assign({'x-admin-key':pw()},body?{'Content-Type':'application/json'}:{}),body:body?JSON.stringify(body):undefined})
    .then(function(r){ return r.json().catch(function(){return {};}).then(function(j){ if(!r.ok) throw (j.error||('http_'+r.status)); return j; }); });
}
function day(iso){ if(!iso) return ''; return new Date(String(iso).slice(0,10)+'T00:00:00Z').toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'}); }
function naira(n){ return '₦'+Math.round(Number(n)||0).toLocaleString('en-GB'); }
function wa(phone,text){ var n=String(phone||'').replace(/\D/g,''); return n?('https://wa.me/'+n+(text?'?text='+encodeURIComponent(text):'')):''; }
function opsErr(msg){ var e=$('[data-ops-err]'); if(!e) return; e.hidden=!msg; e.textContent=msg||''; }
function ico(name){ return '<svg class="ico" width="16" height="16" aria-hidden="true"><use href="#i-'+name+'"/></svg>'; }
function toast(msg, kind){
  var el=$('[data-toast]'); if(!el) return;
  el.hidden=false; el.textContent=msg||''; el.classList.toggle('err', kind==='err');
  requestAnimationFrame(function(){ el.classList.add('show'); });
  clearTimeout(toastTimer);
  toastTimer=setTimeout(function(){ el.classList.remove('show'); setTimeout(function(){ el.hidden=true; }, reduceMotion?0:160); }, 4000);
}
window.TojaydToast=toast;
function copyText(text, btn){
  var done=function(){ if(btn) btn.textContent='Copied'; toast('Copied'); };
  if(navigator.clipboard) navigator.clipboard.writeText(text).then(done,function(){ window.prompt('Copy this message:', text); });
  else window.prompt('Copy this message:', text);
}
function jump(tab, id){
  var btn=$$('[data-tab]').filter(function(x){ return x.getAttribute('data-tab')===tab; })[0];
  if(btn) btn.click();
  if(tab==='list' && id) setTimeout(function(){ var row=$('tr[data-id="'+id+'"]'); if(row) row.click(); }, 250);
  if(tab==='pipeline' && id) setTimeout(function(){
    var raw=String(id), kind=raw.indexOf('enquiry:')===0?'enquiry':'lead', nid=Number(raw.replace(/^enquiry:/,''))||id;
    var hit=(cache.cards||[]).filter(function(c){ return Number(c.id)===Number(nid); })[0];
    openCard(hit?hit.kind:kind, nid);
  }, 250);
  if(tab==='web' && id) setTimeout(function(){ openBooking(id); }, 250);
}

function loadInsights(){
  return api('GET','?action=insights').then(function(j){ insights=j; if(Charts.renderOverview) Charts.renderOverview(j); },
    function(){ insights=null; if(Charts.renderOverview) Charts.renderOverview({monthly:[],funnel:[],occupancy:[],mix:{}}); });
}
function loadOverview(){
  var err=$('[data-overview-err]');
  return api('GET','?action=overview').then(function(j){ overview=j; if(err){ err.hidden=true; err.textContent=''; } renderOverview(); return Promise.all([loadInsights(), loadReadiness()]); },
    function(ex){ if(err){ err.hidden=false; err.textContent='Could not load the overview ('+ex+').'; } });
}
function loadReadiness(){
  return api('GET','?action=readiness').then(function(j){
    cache.readiness=j.arrivals||[]; cache.checkinSent=j.checkinSent||{};
    cache.idWhatsApp=j.idWhatsApp||{}; cache.ownerSignoff=j.ownerSignoff||{};
    if(j.invites && j.invites.length) cache.invites=j.invites;
    try{
      var local=JSON.parse(sessionStorage.getItem('tojayd_checkin_sent')||'{}');
      Object.keys(local).forEach(function(k){ if(local[k] && !cache.checkinSent[k]) cache.checkinSent[k]=true; });
    }catch(e){}
    cache.readiness=(cache.readiness||[]).map(function(a){
      if(cache.checkinSent[a.id]||cache.checkinSent[String(a.id)]){
        a.checkinSent=true;
        if(a.segments){ a.segments=a.segments.map(function(s){ return s.key==='checkin'?Object.assign({},s,{ready:true}):s; }); }
        a.readyCount=(a.segments||[]).filter(function(s){ return s.ready; }).length;
        a.scoreLabel=a.readyCount+' of 4 ready';
        a.pill=a.readyCount===4?'Ready':(a.readyCount>=2?'In progress':'Needs attention');
      }
      return a;
    });
    renderReadiness(); applyWebView(); renderViewPills(); renderFilterCount();
  }, function(){ cache.readiness=[]; renderReadiness(); });
}
function scoreOf(card){
  if(card && card.score && card.score.priority) return card.score;
  var scored=Ready.scoreLead?Ready.scoreLead(card||{}):{priority:'Standard',explanation:'',sla:{overdue:false,label:''},valueNgn:0};
  if(card && card.priorityOverride) scored=Object.assign({}, scored, {priority: card.priorityOverride});
  return scored;
}
function scoreHtml(card){
  var s=scoreOf(card);
  var pr=(s.priority||'Standard').toLowerCase();
  return '<div class="score-row"><span class="score-pill '+esc(pr)+'">'+esc(s.priority||'Standard')+'</span>'+
    (s.sla&&s.sla.overdue?'<span class="sla-flag">Reply overdue</span>':'')+
    '</div><p class="score-line">'+esc(s.explanation||'')+'</p>';
}
function renderViewPills(){
  var pipeHost=$('[data-pipe-views]'), webHost=$('[data-web-views]');
  if(pipeHost && Ready.PIPELINE_VIEWS){
    var counts=Ready.pipelineViewCounts?Ready.pipelineViewCounts(cache.cards||[]):{};
    pipeHost.innerHTML=Ready.PIPELINE_VIEWS.map(function(v){
      return '<button type="button" data-pipe-saved="'+esc(v[0])+'" aria-pressed="'+(pipeState.saved===v[0])+'">'+esc(v[1])+'<span class="count">'+(counts[v[0]]||0)+'</span></button>';
    }).join('');
  }
  if(webHost && Ready.BOOKING_VIEWS){
    var bcounts=Ready.bookingViewCounts?Ready.bookingViewCounts(cache.bookings||[],{invites:cache.invites,today:Ready.todayLagos&&Ready.todayLagos()}):{};
    webHost.innerHTML=Ready.BOOKING_VIEWS.map(function(v){
      return '<button type="button" data-web-saved="'+esc(v[0])+'" aria-pressed="'+(webView===v[0])+'">'+esc(v[1])+'<span class="count">'+(bcounts[v[0]]||0)+'</span></button>';
    }).join('');
  }
}
function setPipeView(view){
  pipeState.saved=view||'all';
  try{ sessionStorage.setItem('tojayd_pipe_view', pipeState.saved); }catch(e){}
  renderViewPills(); renderPipe(); renderFilterCount();
}
function setWebView(view){
  webView=view||'all';
  try{ sessionStorage.setItem('tojayd_web_view', webView); }catch(e){}
  renderViewPills(); applyWebView();
}
function applyWebView(){
  var rows=$$('[data-web] tr[data-web-id]');
  if(!rows.length) return;
  var ctx={invites:cache.invites,today:Ready.todayLagos&&Ready.todayLagos()};
  rows.forEach(function(tr){
    var id=+tr.getAttribute('data-web-id');
    var b=(cache.bookings||[]).filter(function(x){ return Number(x.id)===id; })[0];
    var show=!b || !Ready.matchesBookingView || Ready.matchesBookingView(b, webView, ctx);
    tr.hidden=!show;
  });
}
function reminderDraft(arrival){
  return Ready.checkinReminderDraft?Ready.checkinReminderDraft(arrival):'';
}
function renderReadiness(){
  var boards=$$('[data-readiness]');
  if(!boards.length) return;
  var rows=cache.readiness||[];
  var html=rows.length?rows.map(function(a){
    var segs=(a.segments||[]).map(function(s){ return '<i class="'+(s.ready?'on':'')+'" title="'+esc(s.label)+'"></i>'; }).join('');
    var labels=(a.segments||[]).map(function(s){ return '<span class="'+(s.ready?'on':'')+'">'+esc(s.label)+'</span>'; }).join('');
    return '<article class="ready-card" data-ready-id="'+a.id+'"><h3>'+esc(a.guest)+'</h3>'+
      '<p class="ready-meta">'+esc(a.stayName||a.stay||'')+' · '+day(a.checkIn)+' to '+day(a.checkOut)+'</p>'+
      '<p><span class="ready-pill">'+esc(a.scoreLabel||'')+'</span> <span class="pill">'+esc(a.pill||'')+'</span>'+
      (a.ownerSigned?' <span class="pill verified">Owner signed</span>':'')+'</p>'+
      '<div class="ready-bar" aria-hidden="true">'+segs+'</div><div class="ready-segs">'+labels+'</div>'+
      (a.idWhatsAppNote?'<p class="small">'+esc(a.idWhatsAppNote)+'</p>':'')+
      '<label class="fld"><span>Verification note (optional)</span><input class="id-note" data-id-note="'+a.id+'" maxlength="200" placeholder="Passport checked via WhatsApp" value="'+esc(a.idWhatsAppNote||'')+'"></label>'+
      '<div class="acts">'+
      '<button class="btn" type="button" data-open-ready="'+a.id+'">Open '+ico('chevron-right')+'</button>'+
      '<button class="btn line" type="button" data-copy-ready="'+a.id+'">'+ico('copy')+' Copy check-in reminder</button>'+
      '<button class="btn line" type="button" data-toggle-checkin="'+a.id+'" data-sent="'+(a.checkinSent?'1':'0')+'">'+(a.checkinSent?'Mark check-in not sent':'Mark check-in sent')+'</button>'+
      '<button class="btn line" type="button" data-toggle-id-wa="'+a.id+'" data-invite="'+(a.inviteId||'')+'" data-verified="'+(a.idWhatsAppVerified?'1':'0')+'">'+(a.idWhatsAppVerified?'Clear WhatsApp ID check':'Mark ID verified on WhatsApp')+'</button>'+
      '<button class="btn line" type="button" data-owner-signoff="'+a.id+'" data-invite="'+(a.inviteId||'')+'" data-signed="'+(a.ownerSigned?'1':'0')+'">'+(a.ownerSigned?'Clear owner sign-off':'Owner sign-off')+'</button>'+
      '</div><p class="small">Draft only. Nothing is sent from this page.</p></article>';
  }).join(''):'<article class="empty-card ready-card"><h3>No upcoming arrivals</h3><p class="small">Paid and confirmed stays in the next 30 days will show here. Paid test booking 4 is left out.</p><button class="btn" type="button" data-jump-tab="web">Open website bookings</button></article>';
  boards.forEach(function(host){ host.innerHTML=html; });
}
function renderOverview(){
  if(!overview) return;
  var k=overview.kpis||{}, host=$('[data-kpis]');
  if(host){
    var sparks=overview.sparks||{};
    var deltas=overview.deltas||{};
    host.innerHTML=[
      ['Confirmed revenue this month', naira(k.revenueMtdNgn), 'All time '+naira(k.revenueAllNgn), 'tag', sparks.revenue, deltas.revenueMtd],
      ['Paid bookings', String(k.paidBookings||0), 'Confirmed stays on the books', 'calendar', sparks.paidBookings, deltas.paidBookings],
      ['Active pipeline', String(k.pipelineCount||0), 'Estimated '+naira(k.pipelineValueNgn), 'columns-3', sparks.pipeline, null],
      ['Follow-up drafts', String(k.pendingDrafts||0), 'Waiting for you to copy', 'list-checks', sparks.drafts, null],
      ['Check-ins, next 14 days', String(k.upcomingCheckins||0), 'Arrivals still ahead', 'clipboard-check', sparks.checkins, null],
      ['Open turnover issues', String(k.openTurnoverIssues||0), 'Flags that still need a look', 'clipboard-list', sparks.turnover, null]
    ].map(function(x){
      var spark=Charts.sparkline?Charts.sparkline(x[4]||[]):'';
      var delta=Charts.deltaBadge?Charts.deltaBadge(x[5]):'';
      return '<article class="kpi"><p class="lab">'+ico(x[3])+esc(x[0])+'</p><p class="val">'+esc(x[1])+'</p><p class="sub">'+esc(x[2])+'</p>'+spark+delta+'</article>';
    }).join('');
  }
  var qh=$('[data-queue]');
  if(qh){
    var items=overview.queue||[];
    qh.innerHTML=items.length?items.map(function(it){
      return '<article class="queue-card"><h3>'+esc(it.title)+'</h3><p class="small">'+esc(it.detail)+'</p><button class="btn" type="button" data-jump-tab="'+esc(it.tab)+'" data-jump-id="'+esc(it.id||'')+'">Open '+ico('chevron-right')+'</button></article>';
    }).join(''):'<article class="empty-card queue-card"><h3>Nothing waiting</h3><p class="small">No drafts, unverified IDs, arrival packs or turnover flags need you just now.</p><button class="btn" type="button" data-jump-tab="pipeline" data-empty-lead="1">Add first lead</button></article>';
  }
}
$('[data-queue]')&&$('[data-queue]').addEventListener('click',function(e){
  var b=e.target.closest('[data-jump-tab]'); if(!b) return;
  jump(b.getAttribute('data-jump-tab'), b.getAttribute('data-jump-id'));
});

function loadOps(){
  return Promise.all([
    api('GET','?action=ops').then(function(j){ cache.leads=j.leads||[]; cache.enquiries=j.enquiries||[]; cache.drafts=j.drafts||[]; cache.blocks=j.blocks||[]; cache.commissions=j.commissions||[]; cache.inbox=j.inbox||[]; opsErr(''); renderBlocks(); renderCommissions(); renderFollowups(); renderInbox(); }),
    api('GET','?action=pipeline').then(function(j){ cache.cards=j.cards||[]; renderPipe(); }, function(){ cache.cards=[]; renderPipe(); }),
    api('GET','?action=bookings').then(function(j){ cache.bookings=j.bookings||[]; applyWebView(); renderViewPills(); }, function(){ cache.bookings=[]; }),
    api('GET','?action=list').then(function(j){
      if(!(cache.invites||[]).some(function(i){ return i.booking_id || i.email; })) cache.invites=j.invites||[];
      applyWebView(); renderViewPills();
    }, function(){ if(!(cache.invites||[]).length) cache.invites=[]; }),
    loadRules(),
    loadPostStay(),
    loadReadiness(),
    loadAccounts()
  ]).then(function(){ showFollowView(); renderViewPills(); applyWebView(); renderAccounts(); }).catch(function(err){ opsErr('Could not load the operations views ('+err+').'); });
}
function monthNow(){ return new Date(Date.now()+36e5).toISOString().slice(0,7); }
function loadRules(){
  return api('GET','?action=pricing-rules').then(function(j){ cache.rules=j.rules||[]; renderRules(j); }, function(){ cache.rules=[]; renderRules({tableReady:false,rules:[]}); });
}
function loadPostStay(){
  return api('GET','?action=post-stay').then(function(j){ cache.postStay=j.guests||[]; renderPostStay(); }, function(){ cache.postStay=[]; renderPostStay(); });
}
function downloadCsv(month){
  var out=$('[data-export-out]');
  return fetch('/api/admin/?action=export-csv&month='+encodeURIComponent(month),{headers:{'x-admin-key':pw()}})
    .then(function(r){ if(!r.ok) return r.json().catch(function(){return {};}).then(function(j){ throw (j.error||('http_'+r.status)); }); return r.blob(); })
    .then(function(blob){
      var a=document.createElement('a'); a.href=URL.createObjectURL(blob); a.download='tojayd-owner-'+month+'.csv'; document.body.appendChild(a); a.click(); a.remove();
      if(out){ out.hidden=false; out.textContent='Downloaded the owner CSV for '+month+'. Paid test booking 4 is left out.'; }
      toast('Exported owner CSV');
    }, function(err){ if(out){ out.hidden=false; out.className='err'; out.textContent='Could not export the CSV ('+err+').'; } toast('Could not export the CSV','err'); });
}
var exportForm=$('[data-export-form]');
if(exportForm){
  if(exportForm.elements.month && !exportForm.elements.month.value) exportForm.elements.month.value=monthNow();
  exportForm.addEventListener('submit',function(e){ e.preventDefault(); downloadCsv(exportForm.elements.month.value); });
}
function renderRules(meta){
  var tb=$('[data-rules]'), note=$('[data-rules-note]'); if(!tb) return;
  if(note) note.textContent=meta&&meta.tableReady===false?'The pricing rules table is not on this database yet. The simulator still uses the rate card. Saving a rule will try to create the table.':'Saved rules stay in this portal. The live checkout rate card does not change.';
  var rows=cache.rules||[];
  if(!rows.length){ tb.innerHTML='<tr><td colspan="7">No saved pricing rules yet.</td></tr>'; return; }
  tb.innerHTML=rows.map(function(r){
    var bits=[];
    if(r.weekendUpliftPct!=null) bits.push('Weekend '+r.weekendUpliftPct+'%');
    if(r.seasonalAdjustPct!=null) bits.push('Seasonal '+r.seasonalAdjustPct+'%');
    if(r.extendedStayDiscountPct!=null) bits.push('Extended '+r.extendedStayDiscountPct+'%');
    if(r.weekendOnly) bits.push('Weekend nights only');
    return '<tr><td>'+esc(r.name)+'</td><td>'+day(r.startDate)+' to '+day(r.endDate)+'</td><td>'+esc(r.stayOption?((P.stayLabel&&P.stayLabel(r.stayOption))||r.stayOption):'Every stay')+'</td><td class="hide-sm">'+esc(bits.join(', ')||'Minimum stay only')+'</td><td>'+esc(String(r.minNights||2))+'</td><td>'+(r.active?'Active':'Inactive')+'</td><td><button class="btn line" type="button" data-rule-toggle="'+r.id+'" data-active="'+(r.active?'0':'1')+'">'+(r.active?'Switch off':'Switch on')+'</button></td></tr>';
  }).join('');
}
$('[data-rules]')&&$('[data-rules]').addEventListener('click',function(e){
  var b=e.target.closest('[data-rule-toggle]'); if(!b) return;
  api('POST','',{action:'pricing_rule_toggle',id:+b.getAttribute('data-rule-toggle'),active:b.getAttribute('data-active')==='1'}).then(function(){ toast('Saved'); loadRules(); },function(err){ var n=$('[data-rule-err]'); if(n){ n.hidden=false; n.textContent='Could not update the rule ('+err+').'; } toast('Could not update the rule','err'); });
});
$('[data-rule-form]')&&$('[data-rule-form]').addEventListener('submit',function(e){
  e.preventDefault(); var f=this, err=$('[data-rule-err]'); err.hidden=true;
  api('POST','',{action:'pricing_rule_save',name:f.elements.name.value,stayOption:f.elements.stayOption.value,startDate:(Dates.ukToIso&&Dates.ukToIso(f.elements.startDate.value))||f.elements.startDate.value,endDate:(Dates.ukToIso&&Dates.ukToIso(f.elements.endDate.value))||f.elements.endDate.value,weekendUpliftPct:f.elements.weekendUpliftPct.value,seasonalAdjustPct:f.elements.seasonalAdjustPct.value,extendedStayDiscountPct:f.elements.extendedStayDiscountPct.value,minNights:f.elements.minNights.value,weekendOnly:f.elements.weekendOnly.checked,active:true})
    .then(function(){ f.reset(); f.elements.minNights.value='2'; toast('Saved'); loadRules(); }, function(ex){ err.hidden=false; err.textContent='Could not save the rule ('+ex+').'; toast('Could not save the rule','err'); });
});
function renderSim(sim){
  var host=$('[data-sim-out]'); if(!host) return;
  host.hidden=false;
  var rows=(sim.lines||[]).map(function(n){ return '<tr><td>'+day(n.date)+'</td><td>'+esc(n.label)+'</td><td>'+naira(n.ngn)+'</td></tr>'; }).join('');
  host.innerHTML='<div class="sim-kpis">'+
    '<article class="kpi"><p class="lab">Nights</p><p class="val">'+esc(String(sim.nights))+'</p><p class="sub">'+(sim.minStayOk?'Minimum stay met':'Needs '+sim.minNights+' nights')+'</p></article>'+
    '<article class="kpi"><p class="lab">ADR</p><p class="val">'+naira(sim.adrNgn)+'</p><p class="sub">Average daily rate</p></article>'+
    '<article class="kpi"><p class="lab">Stay total</p><p class="val">'+naira(sim.totalNgn)+'</p><p class="sub">'+(sim.discountNgn?('Discount '+naira(sim.discountNgn)):'No extended-stay discount')+'</p></article>'+
    '<article class="kpi"><p class="lab">Direct saving vs 15% OTA</p><p class="val">'+naira(sim.directSavingsNgn)+'</p><p class="sub">OTA commission would be '+naira(sim.otaCommissionNgn)+'</p></article>'+
    '</div><p class="small">The live checkout rate card is unchanged. This is a planning figure only.</p>'+
    '<div class="table-wrap"><table class="sim-table"><thead><tr><th>Night</th><th>Rate note</th><th>Nightly</th></tr></thead><tbody>'+rows+'</tbody></table></div>';
}
$('[data-sim-form]')&&$('[data-sim-form]').addEventListener('submit',function(e){
  e.preventDefault(); var f=this, err=$('[data-sim-err]'); err.hidden=true;
  var opts={stay:f.elements.stay.value,checkIn:(Dates.ukToIso&&Dates.ukToIso(f.elements.checkIn.value))||f.elements.checkIn.value,checkOut:(Dates.ukToIso&&Dates.ukToIso(f.elements.checkOut.value))||f.elements.checkOut.value,weekendUpliftPct:f.elements.weekendUpliftPct.value,seasonalAdjustPct:f.elements.seasonalAdjustPct.value,extendedStayDiscountPct:f.elements.extendedStayDiscountPct.value,rules:f.elements.applyRules.checked?cache.rules:[]};
  var local=Rev.simulateStay?Rev.simulateStay(opts):null;
  if(local&&local.ok) renderSim(local);
  api('POST','',Object.assign({action:'rate_simulate',applyRules:f.elements.applyRules.checked},opts)).then(renderSim,function(ex){
    if(local&&local.ok) return;
    err.hidden=false; err.textContent=typeof ex==='string'?ex:'Could not simulate this stay.';
  });
});
function renderPostStay(){
  var host=$('[data-poststay-list]'); if(!host) return;
  var rows=cache.postStay||[];
  if(!rows.length){ host.innerHTML='<div class="card">No paid guests checked out in the last 1 to 30 days.</div>'; return; }
  host.innerHTML=rows.map(function(g){
    return '<article class="card"><h3>'+esc(g.guest_name)+'</h3><p class="small">'+esc(g.stayName||'')+' · checked out '+day(g.check_out)+' · '+esc(String(g.daysSinceCheckout))+' day'+(g.daysSinceCheckout===1?'':'s')+' ago</p>'+
      '<div class="draft"><p class="small">Review request draft, from 24 hours after check-out, not sent</p><pre>'+esc(g.reviewDraft)+'</pre><button class="btn line" type="button" data-copy-post>'+ico('copy')+' Copy review request</button></div>'+
      '<div class="draft"><p class="small">Repeat direct-booking invite, not sent</p><pre>'+esc(g.repeatDraft)+'</pre><button class="btn" type="button" data-copy-post>'+ico('copy')+' Copy repeat invite</button></div></article>';
  }).join('');
}
function showFollowView(){
  var drafts=$('[data-followups]'), post=$('[data-poststay]'), flows=$('[data-flows]');
  if(drafts) drafts.hidden=followView!=='drafts';
  if(post) post.hidden=followView!=='poststay';
  if(flows) flows.hidden=followView!=='flows';
  $$('[data-follow]').forEach(function(b){ b.setAttribute('aria-pressed', String(b.getAttribute('data-follow')===followView)); });
  if(followView==='flows') renderFlows();
}
function renderFlows(){
  var host=$('[data-flow-list]'); if(!host || !Flows.FLOWS) return;
  var arrival=(cache.readiness||[])[0]||{};
  var lead=(cache.cards||[])[0]||{};
  var booking=(cache.bookings||[]).filter(function(b){ return Ready.isTestBooking? !Ready.isTestBooking(b): Number(b.id)!==4; })[0]||{};
  var invite=Ready.matchInvite?Ready.matchInvite(booking, cache.invites):null;
  host.innerHTML=Flows.FLOWS.map(function(f){
    var opts={
      name: arrival.guest || booking.guest_name || lead.name,
      guest: arrival.guest || booking.guest_name,
      stay: arrival.stay || booking.stay_option || lead.stay,
      checkIn: arrival.checkIn || booking.check_in || lead.checkIn,
      checkOut: arrival.checkOut || booking.check_out || lead.checkOut,
      token: (invite && invite.token) || arrival.token || '',
      origin: location.origin,
      segments: arrival.segments,
      idVerified: !!(arrival.segments && arrival.segments.filter(function(s){ return s.key==='id' && s.ready; }).length),
      sla: lead.score && lead.score.sla
    };
    if(f[0]==='lead_ack'){ opts.name=lead.name; opts.stay=lead.stay; opts.checkIn=lead.checkIn; opts.checkOut=lead.checkOut; }
    var gate=f[0]==='day_before' && Flows.dayBeforeGate?Flows.dayBeforeGate(opts):{held:false,warning:''};
    return '<article class="flow-card"><h3>'+esc(f[1])+'</h3>'+(gate.held?'<p class="flow-warn">'+esc(gate.warning)+'</p>':'')+
      '<pre>'+esc(Flows.draftFor(f[0], opts))+'</pre><button class="btn line" type="button" data-copy-flow>'+ico('copy')+' Copy draft</button>'+
      '<p class="small">Draft only. Nothing is sent from this page.</p></article>';
  }).join('');
}
$('[data-follow-filter]')&&$('[data-follow-filter]').addEventListener('click',function(e){
  var b=e.target.closest('[data-follow]'); if(!b) return;
  followView=b.getAttribute('data-follow'); showFollowView();
  if(followView==='poststay') loadPostStay();
  if(followView==='flows') renderFlows();
});
$('[data-flows]')&&$('[data-flows]').addEventListener('click',function(e){
  var b=e.target.closest('[data-copy-flow]'); if(!b) return;
  var pre=b.parentNode.querySelector('pre'); copyText(pre?pre.textContent:'', b);
});
$('[data-poststay]')&&$('[data-poststay]').addEventListener('click',function(e){
  var b=e.target.closest('[data-copy-post]'); if(!b) return;
  var pre=b.parentNode.querySelector('pre'); copyText(pre?pre.textContent:'', b);
});
function visibleCards(){
  var cards=P.filterCards?P.filterCards(cache.cards,{q:pipeState.q,source:pipeState.source}):cache.cards;
  return Ready.filterPipeline?Ready.filterPipeline(cards, pipeState.saved):cards;
}
function activeFilterCount(){
  var n=0;
  if(pipeState.q) n++;
  if(pipeState.source && pipeState.source!=='all') n++;
  if(pipeState.saved && pipeState.saved!=='all') n++;
  return n;
}
function renderFilterCount(){
  var pill=$('[data-filter-count]'); if(!pill) return;
  var n=activeFilterCount();
  pill.hidden=!n; pill.textContent=String(n);
}
function cardMeta(c){
  var bits=[P.stayLabel?P.stayLabel(c.stay):c.stay, c.checkIn?day(c.checkIn):'', c.phone||c.email||c.org||''].filter(Boolean);
  return bits.join(' · ')||'No contact yet';
}
function stageLabel(stage){ return (STAGES.filter(function(s){return s[0]===stage;})[0]||[stage,stage])[1]; }
function cardMenu(c){
  var moves=STAGES.filter(function(s){ return s[0]!==c.stage; }).map(function(s){
    return '<button type="button" data-advance="'+esc(c.kind)+'" data-id="'+c.id+'" data-stage="'+s[0]+'">Move to '+esc(s[1])+'</button>';
  }).join('');
  return '<div class="card-menu"><button class="btn line" type="button" data-card-menu aria-label="More actions" aria-expanded="false">'+ico('more-horizontal')+'</button>'+
    '<div class="card-menu-list" hidden><p class="small" style="margin:4px 8px">Move to...</p>'+moves+
    '<button type="button" data-quote="'+esc(c.kind)+'" data-id="'+c.id+'">Quote and pay link</button>'+
    '<button type="button" data-copy-wa="'+esc(c.kind)+'" data-id="'+c.id+'">Copy WhatsApp draft</button></div></div>';
}
function cardActs(c){ return cardMenu(c); }
function findCard(kind,id){ return (cache.cards||[]).filter(function(c){ return c.kind===kind && Number(c.id)===Number(id); })[0]; }

function selectedMonth(){
  return (($('[data-export-form] input[name=month]')||{}).value)||monthNow();
}
function nairaPlain(n){ return naira(n); }
function pctLabel(n){ return (Math.round((Number(n)||0)*10)/10).toLocaleString('en-GB')+'%'; }
function renderOwnerReport(report){
  var host=$('[data-owner-report]'); if(!host) return;
  if(!report || !report.ok){ host.innerHTML='<p class="err">Could not build the owner report for this month.</p>'; return; }
  var mix=report.mix||{};
  var stays=['entire','three','two','master'].map(function(k){
    var row=mix[k]||{};
    return '<div class="mix-row"><span>'+esc(row.label||Exec.stayLabel(k))+'</span><span>'+esc(String(row.count||0))+' stays · '+esc(String(row.nights||0))+' nights · '+nairaPlain(row.revenueNgn)+'</span></div>';
  }).join('');
  var pipe=report.pipeline||{};
  host.innerHTML='<article class="owner-sheet" data-print-keep>'+
    '<p class="owner-meta small">Tojayd Stays · Sangotedo, Lagos · '+esc(report.monthLabel||report.month)+'</p>'+
    '<p class="small">Paid stays only. Paid test booking 4 is left out of revenue, occupancy, ADR, RevPAR and lifetime spend. Figures use nights that fall in this month.</p>'+
    '<div class="owner-kpis">'+
      '<article class="kpi"><p class="lab">Total revenue</p><p class="val">'+nairaPlain(report.revenueNgn)+'</p><p class="sub">Paid stays in this month</p></article>'+
      '<article class="kpi"><p class="lab">Paid bookings</p><p class="val">'+esc(String(report.paidBookings||0))+'</p><p class="sub">'+esc(String(report.paidNights||0))+' paid nights</p></article>'+
      '<article class="kpi"><p class="lab">Occupancy</p><p class="val">'+esc(pctLabel(report.occupancyPct))+'</p><p class="sub">Paid nights / '+esc(String(report.daysInMonth||0))+' days</p></article>'+
      '<article class="kpi"><p class="lab">ADR</p><p class="val">'+nairaPlain(report.adrNgn)+'</p><p class="sub">Revenue / paid nights</p></article>'+
      '<article class="kpi"><p class="lab">RevPAR</p><p class="val">'+nairaPlain(report.revparNgn)+'</p><p class="sub">Revenue / days in month</p></article>'+
      '<article class="kpi"><p class="lab">Direct share</p><p class="val">'+esc(pctLabel(report.directSharePct))+'</p><p class="sub">OTA '+esc(pctLabel(report.otaSharePct))+'</p></article>'+
    '</div>'+
    '<h3>Direct vs OTA share</h3>'+
    '<div class="share-row"><span>Direct</span><span>'+esc(String((report.direct||{}).count||0))+' bookings · '+nairaPlain((report.direct||{}).revenueNgn)+' · '+esc(pctLabel(report.directSharePct))+'</span></div>'+
    '<div class="share-row"><span>OTA</span><span>'+esc(String((report.ota||{}).count||0))+' bookings · '+nairaPlain((report.ota||{}).revenueNgn)+' · '+esc(pctLabel(report.otaSharePct))+'</span></div>'+
    '<h3>Configuration mix</h3>'+stays+
    '<h3>Pipeline enquiries and conversion</h3>'+
    '<div class="share-row"><span>Enquiries this month</span><span>'+esc(String(pipe.enquiries||0))+'</span></div>'+
    '<div class="share-row"><span>Booked</span><span>'+esc(String(pipe.booked||0))+'</span></div>'+
    '<div class="share-row"><span>Lost</span><span>'+esc(String(pipe.lost||0))+'</span></div>'+
    '<div class="share-row"><span>Conversion</span><span>'+esc(pctLabel(pipe.conversionPct))+'</span></div>'+
    '<p class="small">Check-in from 2pm, check-out by 11am. Minimum stay is 2 nights. +234 707 006 9822.</p>'+
    '</article>';
}
function openOwnerReport(month){
  month=month||selectedMonth();
  var modal=$('[data-owner-modal]'); if(!modal) return;
  lastFocus=document.activeElement;
  modal.hidden=false; modal.classList.remove('closing');
  var host=$('[data-owner-report]');
  if(ownerReport && ownerReport.month===month && ownerReport.ok) renderOwnerReport(ownerReport);
  else if(host) host.innerHTML='<p class="small">Loading the monthly owner summary.</p>';
  requestAnimationFrame(function(){ modal.classList.add('open'); });
  var close=$('[data-close-owner-modal]'); if(close) close.focus();
  api('GET','?action=owner-report&month='+encodeURIComponent(month)).then(function(j){
    ownerReport=j; renderOwnerReport(j);
  }, function(){
    var local=Exec.monthlyOwnerReport?Exec.monthlyOwnerReport({month:month,bookings:cache.bookings,cards:cache.cards}):null;
    ownerReport=local; renderOwnerReport(local);
  });
}
function closeOwnerReport(){
  var modal=$('[data-owner-modal]'); if(!modal || modal.hidden) return;
  modal.classList.remove('open');
  setTimeout(function(){ modal.hidden=true; if(lastFocus&&lastFocus.focus) lastFocus.focus(); }, reduceMotion?0:200);
}
function printOwnerReport(){
  document.body.classList.add('print-report');
  window.print();
  setTimeout(function(){ document.body.classList.remove('print-report'); }, 300);
}
function renderShortcuts(){
  var host=$('[data-shortcut-list]'); if(!host) return;
  var rows=Exec.SHORTCUTS||[
    ['Command palette','Cmd+K / Ctrl+K'],
    ['Close drawer or modal','Esc'],
    ['Navigate 30-day occupancy strip','Left / Right'],
    ['Navigate palette results','Up / Down'],
    ['Keyboard shortcuts','?']
  ];
  host.innerHTML=rows.map(function(r){ return '<div><dt>'+esc(r[0])+'</dt><dd><kbd>'+esc(r[1])+'</kbd></dd></div>'; }).join('');
}
function openShortcuts(){
  var modal=$('[data-shortcuts-modal]'); if(!modal) return;
  lastFocus=document.activeElement;
  renderShortcuts();
  modal.hidden=false;
  requestAnimationFrame(function(){ modal.classList.add('open'); });
  var close=$('[data-close-shortcuts]'); if(close) close.focus();
}
function closeShortcuts(){
  var modal=$('[data-shortcuts-modal]'); if(!modal || modal.hidden) return;
  modal.classList.remove('open');
  setTimeout(function(){ modal.hidden=true; if(lastFocus&&lastFocus.focus) lastFocus.focus(); }, reduceMotion?0:200);
}
function typingTarget(el){
  if(!el) return false;
  var tag=String(el.tagName||'').toLowerCase();
  return tag==='input'||tag==='textarea'||tag==='select'||el.isContentEditable;
}
function localAccounts(){
  if(!Exec.rollupAccounts) return [];
  return Exec.rollupAccounts({bookings:cache.bookings,cards:cache.cards,enquiries:cache.enquiries,leads:cache.leads});
}
function loadAccounts(){
  return api('GET','?action=accounts').then(function(j){ cache.accounts=j.accounts||[]; renderAccounts(); }, function(){ cache.accounts=localAccounts(); renderAccounts(); });
}
function visibleAccounts(){
  var rows=cache.accounts&&cache.accounts.length?cache.accounts:localAccounts();
  rows=Exec.filterAccounts?Exec.filterAccounts(rows, accountState.q):rows;
  return Exec.sortAccounts?Exec.sortAccounts(rows, accountState.sort):rows;
}
function renderAccounts(){
  var host=$('[data-account-table]'); if(!host) return;
  var rows=visibleAccounts();
  host.innerHTML='<table><thead><tr><th>Account / guest</th><th>Type</th><th>Stays / enquiries</th><th>Lifetime paid spend</th><th class="hide-sm">Last activity</th><th></th></tr></thead><tbody>'+
    (rows.map(function(a,i){
      return '<tr data-account="'+i+'"><td>'+esc(a.name||'Account')+'<br><span class="small">'+esc(a.email||a.phone||a.org||'')+'</span></td><td>'+esc(a.type||'Lead')+'</td><td>'+esc(String(a.staysEnquiries||a.recordCount||0))+'</td><td>'+nairaPlain(a.lifetimeSpendNgn)+'</td><td class="hide-sm">'+esc(a.lastActivity?day(a.lastActivity):'')+'</td><td><div class="account-acts"><button class="btn line" type="button" data-open-account="'+i+'">Open</button><button class="btn line" type="button" data-copy-account="'+i+'">'+ico('copy')+' Copy WhatsApp draft</button></div></td></tr>';
    }).join('')||'<tr><td colspan="6">No matching accounts.</td></tr>')+
    '</tbody></table>';
}
function openAccount(account){
  if(!account) return;
  if(account.openKind==='booking'){ openBooking(account.openId); return; }
  if(account.openKind==='enquiry'||account.openKind==='lead'){ openCard(account.openKind, account.openId); return; }
  openDrawer(account.name||'Account', '<p>'+esc(account.email||'')+' '+esc(account.phone||'')+'</p><p class="small">'+esc(account.type||'')+' · '+nairaPlain(account.lifetimeSpendNgn)+'</p><div class="draft"><p class="small">WhatsApp follow-up draft, not sent</p><pre>'+esc(account.followUpDraft||'')+'</pre><button class="btn line" type="button" data-copy-body>'+ico('copy')+' Copy draft</button></div><p class="small">Nothing is sent from this drawer.</p>');
}
function showAccountsView(){
  pipeState.view='accounts';
  $$('[data-pipe-view]').forEach(function(x){ x.setAttribute('aria-pressed', String(x.getAttribute('data-pipe-view')==='accounts')); });
  renderPipe();
  loadAccounts();
}
function renderPipe(){
  var cards=visibleCards(), host=$('[data-pipe]'), table=$('[data-pipe-table]'), accounts=$('[data-accounts]');
  if(accounts) accounts.hidden=pipeState.view!=='accounts';
  if(pipeState.view==='accounts') renderAccounts();
  if(host){
    host.hidden=pipeState.view!=='kanban';
    host.innerHTML=STAGES.map(function(s){
      var list=cards.filter(function(c){ return c.stage===s[0]; }).map(function(c){
        return '<article tabindex="0" draggable="false" data-kind="'+esc(c.kind)+'" data-card="'+c.id+'" data-stage="'+esc(c.stage)+'"><p class="who">'+esc(c.name)+'</p><p class="meta card-date">'+esc(cardMeta(c))+'</p>'+scoreHtml(c)+cardMenu(c)+'</article>';
      }).join('')||'<div class="empty-card"><h3>None in '+esc(s[1])+'</h3><p class="small">Move a card here, or add a lead.</p><button class="btn line" type="button" data-open-lead-modal>Add first lead</button></div>';
      return '<section data-drop-stage="'+s[0]+'"><h3>'+s[1]+'</h3>'+list+'</section>';
    }).join('');
  }
  renderFilterCount();
  if(table){
    table.hidden=pipeState.view!=='table';
    table.innerHTML='<table><thead><tr><th>Name</th><th>Stage</th><th>Score</th><th>Source</th><th class="hide-sm">Stay</th><th class="hide-sm">Dates</th><th class="hide-sm"></th></tr></thead><tbody>'+
      (cards.map(function(c){ return '<tr data-kind="'+esc(c.kind)+'" data-card="'+c.id+'"><td>'+esc(c.name)+'<br><span class="small">'+esc(c.phone||c.email||'')+'</span></td><td>'+esc(c.stage)+'</td><td>'+scoreHtml(c)+'</td><td>'+esc(P.sourceBucket?P.sourceBucket(c.source,c.channel):c.source)+'</td><td class="hide-sm">'+esc(P.stayLabel?P.stayLabel(c.stay):c.stay)+'</td><td class="hide-sm card-date">'+(c.checkIn?day(c.checkIn)+' to '+day(c.checkOut):'')+'</td><td class="hide-sm">'+cardMenu(c)+'</td></tr>'; }).join('')||'<tr><td colspan="7"><div class="empty-card"><h3>No matching records</h3><p class="small">Clear filters or add the first lead.</p><button class="btn" type="button" data-open-lead-modal>Add first lead</button></div></td></tr>')+
      '</tbody></table>';
  }
}
function closeMenus(){ $$('.card-menu-list').forEach(function(m){ m.hidden=true; }); $$('[data-card-menu]').forEach(function(b){ b.setAttribute('aria-expanded','false'); }); }
function onPipeClick(e){
  var menuBtn=e.target.closest('[data-card-menu]');
  if(menuBtn){
    e.stopPropagation();
    var list=menuBtn.parentNode.querySelector('.card-menu-list');
    var open=list && list.hidden;
    closeMenus();
    if(list){ list.hidden=!open; menuBtn.setAttribute('aria-expanded', String(open)); }
    return;
  }
  var adv=e.target.closest('[data-advance]');
  if(adv){ e.stopPropagation(); closeMenus(); moveCard(adv.getAttribute('data-advance'), +adv.getAttribute('data-id'), adv.getAttribute('data-stage')); return; }
  var quote=e.target.closest('[data-quote]');
  if(quote){ e.stopPropagation(); closeMenus(); fillQuote(findCard(quote.getAttribute('data-quote'), quote.getAttribute('data-id'))); return; }
  var copy=e.target.closest('[data-copy-wa]');
  if(copy){ e.stopPropagation(); closeMenus(); var card=findCard(copy.getAttribute('data-copy-wa'), copy.getAttribute('data-id')); copyText(P.whatsappDraft?P.whatsappDraft(card||{}):'', copy); return; }
  var a=e.target.closest('[data-card]'); if(a) openCard(a.getAttribute('data-kind'), +a.getAttribute('data-card'));
}
$('[data-pipe]')&&$('[data-pipe]').addEventListener('click',onPipeClick);
$('[data-pipe-table]')&&$('[data-pipe-table]').addEventListener('click',onPipeClick);
$('[data-pipe]')&&$('[data-pipe]').addEventListener('keydown',function(e){ var a=e.target.closest('[data-card]'); if(a&&e.key==='Enter') openCard(a.getAttribute('data-kind'), +a.getAttribute('data-card')); });
$('[data-pipe-q]')&&$('[data-pipe-q]').addEventListener('input',function(){ pipeState.q=this.value; renderPipe(); renderFilterCount(); });
$('[data-pipe-views]')&&$('[data-pipe-views]').addEventListener('click',function(e){
  var b=e.target.closest('[data-pipe-saved]'); if(!b) return;
  setPipeView(b.getAttribute('data-pipe-saved'));
});
$('[data-web-views]')&&$('[data-web-views]').addEventListener('click',function(e){
  var b=e.target.closest('[data-web-saved]'); if(!b) return;
  setWebView(b.getAttribute('data-web-saved'));
});
$('[data-pipe-source]')&&$('[data-pipe-source]').addEventListener('click',function(e){
  var b=e.target.closest('[data-source]'); if(!b) return;
  pipeState.source=b.getAttribute('data-source');
  $$('[data-source]').forEach(function(x){ x.setAttribute('aria-pressed', String(x===b)); });
  renderPipe(); renderFilterCount();
});
$('[data-pipe-filters-toggle]')&&$('[data-pipe-filters-toggle]').addEventListener('click',function(){
  var box=$('[data-pipe-filters]'); if(!box) return;
  var open=!box.classList.contains('open');
  box.classList.toggle('open', open);
  this.setAttribute('aria-expanded', String(open));
});
$$('[data-pipe-view]').forEach(function(b){ b.addEventListener('click',function(){
  pipeState.view=b.getAttribute('data-pipe-view');
  $$('[data-pipe-view]').forEach(function(x){ x.setAttribute('aria-pressed', String(x===b)); });
  renderPipe();
}); });
document.addEventListener('click',function(e){ if(!e.target.closest('.card-menu')) closeMenus(); });

function moveCard(kind,id,stage, opts){
  opts=opts||{};
  var card=findCard(kind,id), prev=card?card.stage:null;
  if(card){ card.stage=stage; renderPipe(); }
  var body=kind==='enquiry'?{action:'enquiry_move',id:id,stage:stage}:{action:'lead_move',id:id,stage:stage};
  api('POST','',body).then(function(){ toast('Moved to '+stageLabel(stage)); loadOps(); if(!opts.silent) openCard(kind,id); loadOverview(); }, function(err){
    if(card && prev){ card.stage=prev; renderPipe(); }
    opsErr('Could not move this record ('+err+').');
    toast('Could not move this record','err');
  });
}
function fillQuote(card){
  if(!card) return;
  jump('prices');
  var f=$('[data-price-form]'); if(!f) return;
  if(card.stay) f.elements.stay.value=card.stay;
  if(card.checkIn) f.elements.checkIn.value=card.checkIn;
  if(card.checkOut) f.elements.checkOut.value=card.checkOut;
  if(card.name) f.elements.name.value=card.name;
  if(card.phone) f.elements.phone.value=card.phone;
  if(card.email) f.elements.email.value=card.email;
  var n=$('[data-new]');
  if(n){
    if(card.stay) n.elements.stay.value=card.stay;
    if(card.checkIn) n.elements.checkIn.value=card.checkIn;
    if(card.checkOut) n.elements.checkOut.value=card.checkOut;
    if(card.name) n.elements.guestName.value=card.name;
    if(card.phone) n.elements.guestPhone.value=card.phone;
  }
}

function stepper(stage){
  var lost=stage==='lost';
  return '<div class="stepper" aria-label="Pipeline stage">'+STAGES.filter(function(s){return s[0]!=='lost';}).map(function(s){
    return '<span class="'+(s[0]===stage?'on':'')+'">'+esc(s[1])+'</span>';
  }).join('')+(lost?'<span class="lost on">Lost</span>':'<span>Lost</span>')+'</div>';
}
function timeline(items){
  var rows=(items||[]).filter(function(x){ return x && x.when; });
  if(!rows.length) return '<p class="small">No dated events yet.</p>';
  return '<ol class="timeline">'+rows.map(function(x){ return '<li><b>'+esc(x.label)+'</b><br><span class="small">'+esc(x.when)+(x.detail?' · '+esc(x.detail):'')+'</span></li>'; }).join('')+'</ol>';
}
function activityItems(base, extra){
  var rows=(base||[]).concat(extra||[]);
  return rows.filter(function(x){ return x && (x.when || x.label); }).sort(function(a,b){ return String(a.when||'').localeCompare(String(b.when||'')); });
}
function quickEdit(kind, card){
  card=card||{};
  var stage=card.stage||'new';
  var pr=(card.priorityOverride|| (card.score&&card.score.priority) || 'Standard');
  return '<form class="quick-edit" data-quick-edit="'+esc(kind)+'" data-id="'+esc(card.id)+'">'+
    '<label>Stage <select name="stage">'+STAGES.map(function(s){ return '<option value="'+s[0]+'"'+(s[0]===stage?' selected':'')+'>'+esc(s[1])+'</option>'; }).join('')+'</select></label>'+
    '<label>Priority <select name="priority"><option'+(pr==='High'?' selected':'')+'>High</option><option'+(pr==='Warm'?' selected':'')+'>Warm</option><option'+(pr==='Standard'?' selected':'')+'>Standard</option></select></label>'+
    '<label>Internal notes <textarea name="notes" maxlength="1000">'+esc(card.notes||'')+'</textarea></label>'+
    '<button class="btn" type="submit">Save changes</button></form>';
}
function flowDraftsHtml(opts){
  if(!Flows.FLOWS) return '';
  opts=opts||{};
  return '<h3>WhatsApp flow drafts</h3><p class="small">Draft only. Copy and send yourself. Nothing is sent from this drawer.</p>'+
    Flows.FLOWS.map(function(f){
      var gate=f[0]==='day_before' && Flows.dayBeforeGate?Flows.dayBeforeGate(opts):{held:false,warning:''};
      var body=Flows.draftFor?Flows.draftFor(f[0], opts):'';
      return '<div class="draft"><p class="small">'+esc(f[1])+', not sent</p>'+(gate.held?'<p class="flow-warn">'+esc(gate.warning)+'</p>':'')+'<pre>'+esc(body)+'</pre><button class="btn line" type="button" data-copy-body>'+ico('copy')+' Copy draft</button></div>';
    }).join('');
}
function trapFocus(root, e){
  if(e.key!=='Tab' || !root) return;
  var nodes=$$('a,button,input,select,textarea,[tabindex]:not([tabindex="-1"])', root).filter(function(n){ return !n.disabled && n.offsetParent!==null; });
  if(!nodes.length) return;
  var first=nodes[0], last=nodes[nodes.length-1];
  if(e.shiftKey && document.activeElement===first){ e.preventDefault(); last.focus(); }
  else if(!e.shiftKey && document.activeElement===last){ e.preventDefault(); first.focus(); }
}
function openDrawer(title, html){
  var d=$('[data-drawer]'), back=$('[data-drawer-back]'), body=$('[data-drawer-body]');
  if(!d||!body) return;
  drawerFocus=document.activeElement;
  $('[data-drawer-title]').textContent=title||'Record';
  body.innerHTML=html||'';
  d.hidden=false; back.hidden=false;
  requestAnimationFrame(function(){ d.classList.add('open'); back.classList.add('open'); });
  var close=$('[data-close-drawer]'); if(close) close.focus();
}
function closeDrawer(){
  var d=$('[data-drawer]'), back=$('[data-drawer-back]');
  if(!d) return;
  d.classList.remove('open'); if(back) back.classList.remove('open');
  setTimeout(function(){ d.hidden=true; if(back) back.hidden=true; if(drawerFocus&&drawerFocus.focus) drawerFocus.focus(); }, reduceMotion?0:250);
}
$('[data-close-drawer]')&&$('[data-close-drawer]').addEventListener('click',closeDrawer);
$('[data-drawer-back]')&&$('[data-drawer-back]').addEventListener('click',closeDrawer);

function openCard(kind,id){
  if(kind==='enquiry') return openEnquiry(id);
  return openLead(id);
}
function draftBlock(drafts){
  return (drafts||[]).map(function(d){return '<div class="draft"><p class="small">Draft — not sent · '+esc(d.template_key||'Draft')+'</p><pre>'+esc(d.body)+'</pre><button class="btn line" type="button" data-copy-body>'+ico('copy')+' Copy draft</button></div>';}).join('')||'<p class="small">No drafts yet.</p>';
}
function recordActs(kind, id, phone, card){
  var next=P.nextStage?P.nextStage(card.stage):null;
  return '<div class="acts">'+
    (next?'<button class="btn" type="button" data-advance="'+esc(kind)+'" data-id="'+id+'" data-stage="'+next+'">Move to '+esc(stageLabel(next))+'</button>':'')+
    '<button class="btn line" type="button" data-quote="'+esc(kind)+'" data-id="'+id+'">Quote and pay link</button>'+
    '<button class="btn line" type="button" data-copy-wa="'+esc(kind)+'" data-id="'+id+'">'+ico('copy')+' Copy WhatsApp draft</button>'+
    (phone?'<a class="btn line" target="_blank" rel="noopener" href="'+esc(wa(phone,P.whatsappDraft?P.whatsappDraft(card):''))+'">Open WhatsApp</a>':'')+
    '</div>';
}
function openEnquiry(id){
  openDrawer('Enquiry','<div class="card">Loading…</div>');
  api('GET','?action=enquiry&id='+id).then(function(j){
    var c=j.enquiry, phone=c.phone;
    selected={kind:'enquiry',id:id,card:c};
    if(!findCard('enquiry',id)) cache.cards.push(c);
    var events=[{label:'Created', when:c.receivedAt?day(c.receivedAt):''}];
    (j.events||[]).forEach(function(ev){ events.push({label:(ev.from_stage?ev.from_stage+' to ':'')+(ev.to_stage||'Updated'), when:ev.created_at?day(ev.created_at):'', detail:ev.actor||''}); });
    (j.drafts||[]).forEach(function(d){ events.push({label:'Drafted message', when:d.due_on?day(d.due_on):'', detail:d.template_key||'Draft'}); });
    if(c.stage==='quoted'||c.stage==='booked') events.push({label:'Quoted', when:c.checkIn?day(c.checkIn):'Quoted'});
    if(c.stage==='booked') events.push({label:'Booked', when:c.checkIn?day(c.checkIn):'Booked'});
    openDrawer(c.name, '<p>'+esc(phone)+' '+esc(c.email)+'</p><p class="small card-date">'+(c.checkIn?day(c.checkIn)+' to '+day(c.checkOut):'Dates not set')+'</p>'+
      scoreHtml(c)+stepper(c.stage)+quickEdit('enquiry', c)+'<h3>Activity timeline</h3>'+timeline(activityItems(events))+'<h3>Notes</h3><p>'+esc(c.notes||'None')+'</p>'+
      recordActs('enquiry', c.id, phone, c)+flowDraftsHtml({name:c.name,stay:c.stay,checkIn:c.checkIn,checkOut:c.checkOut,sla:scoreOf(c).sla,origin:location.origin})+'<h3>Follow-up drafts</h3>'+draftBlock(j.drafts));
  },function(){ openDrawer('Enquiry','<div class="card err">Could not load this enquiry.</div>'); });
}
function openLead(id){
  openDrawer('Lead','<div class="card">Loading…</div>');
  api('GET','?action=lead&id='+id).then(function(j){
    var l=j.lead, phone=l.contact_phone||l.phone||'';
    var card=findCard('lead',id)||{kind:'lead',id:id,name:l.contact_name||l.org_name,phone:phone,email:l.contact_email,notes:l.fit_notes,stage:P.leadStage?P.leadStage(l.stage):l.stage};
    selected={kind:'lead',id:id,card:card};
    if(j.priorityOverride) card.priorityOverride=j.priorityOverride;
    var events=(j.events||[]).map(function(ev){ return {label:(ev.from_stage?ev.from_stage+' to ':'')+(ev.to_stage||'Updated'), when:ev.created_at?day(ev.created_at):'', detail:ev.actor||''}; });
    if(l.created_at) events.unshift({label:'Created', when:day(l.created_at)});
    (j.drafts||[]).forEach(function(d){ events.push({label:'Drafted message', when:(d.created_at||d.due_on)?day(d.created_at||d.due_on):'', detail:d.template_key||'Draft'}); });
    openDrawer(card.name, '<p>'+esc(phone)+' '+esc(l.contact_email||'')+'</p>'+scoreHtml(card)+stepper(card.stage)+
      quickEdit('lead', card)+'<h3>Activity timeline</h3>'+timeline(activityItems(events))+'<h3>Notes</h3><p>'+esc(card.notes||l.fit_notes||'None')+'</p>'+
      recordActs('lead', id, phone, card)+flowDraftsHtml({name:card.name,stay:card.stay,checkIn:card.checkIn,checkOut:card.checkOut,sla:scoreOf(card).sla,origin:location.origin})+'<h3>Follow-up drafts</h3>'+draftBlock(j.drafts));
  },function(){ openDrawer('Lead','<div class="card err">Could not load this lead.</div>'); });
}
function openBooking(id){
  var b=(cache.bookings||[]).filter(function(x){ return Number(x.id)===Number(id); })[0];
  if(!b){ toast('Booking not loaded yet','err'); return; }
  selected={kind:'booking',id:id,card:b};
  var pay=b.link_token?(location.origin+'/pay/?b='+b.link_token):'';
  var ready=(cache.readiness||[]).filter(function(a){ return Number(a.id)===Number(id); })[0];
  if(!ready && Ready.arrivalReadiness && Ready.isPaid && Ready.isPaid(b) && !Ready.isTestBooking(b)){
    ready=Ready.arrivalReadiness(b,{invites:cache.invites,turnover:[],checkinSent:cache.checkinSent,idWhatsApp:cache.idWhatsApp,ownerSignoff:cache.ownerSignoff});
  }
  var invite=Ready.matchInvite?Ready.matchInvite(b, cache.invites):null;
  var events=[];
  if(b.created_at) events.push({label:'Created', when:day(b.created_at)});
  if(b.paid_at) events.push({label:'Payment recorded', when:day(b.paid_at)});
  if(ready && ready.idWhatsAppVerified) events.push({label:'ID verified on WhatsApp', when:ready.idWhatsAppNote||'Checked'});
  if(ready && ready.ownerSigned) events.push({label:'Owner sign-off', when:ready.ownerSignedAt?day(ready.ownerSignedAt):'Signed'});
  if(ready && ready.checkinSent) events.push({label:'Check-in marked sent', when:'Noted'});
  openDrawer(b.guest_name||('Booking '+id),
    '<p class="small">'+esc(b.pay_ref||'')+'</p><p>'+esc(b.email||'')+' '+esc(b.phone||'')+'</p>'+
    '<p class="card-date">'+esc((P.stayLabel&&P.stayLabel(b.stay_option))||b.stay_option)+' · '+day(b.check_in)+' to '+day(b.check_out)+'</p>'+
    '<p class="num">'+naira(b.amount)+' · '+esc(b.status||'')+'</p>'+
    (function(){
      if(!ready) return '';
      var segs=(ready.segments||[]).map(function(s){ return '<i class="'+(s.ready?'on':'')+'"></i>'; }).join('');
      return '<p><span class="ready-pill">'+esc(ready.scoreLabel)+'</span> <span class="pill">'+esc(ready.pill)+'</span>'+(ready.ownerSigned?' <span class="pill verified">Owner signed</span>':'')+'</p>'+
        '<div class="ready-bar" aria-hidden="true">'+segs+'</div>'+
        '<label class="fld"><span>Verification note (optional)</span><input class="id-note" data-id-note="'+id+'" maxlength="200" placeholder="Passport checked via WhatsApp" value="'+esc(ready.idWhatsAppNote||'')+'"></label>'+
        '<div class="acts"><button class="btn line" type="button" data-copy-ready="'+id+'">'+ico('copy')+' Copy check-in reminder</button>'+
        '<button class="btn line" type="button" data-toggle-checkin="'+id+'" data-sent="'+(ready.checkinSent?'1':'0')+'">'+(ready.checkinSent?'Mark check-in not sent':'Mark check-in sent')+'</button>'+
        '<button class="btn line" type="button" data-toggle-id-wa="'+id+'" data-invite="'+(ready.inviteId||'')+'" data-verified="'+(ready.idWhatsAppVerified?'1':'0')+'">'+(ready.idWhatsAppVerified?'Clear WhatsApp ID check':'Mark ID verified on WhatsApp')+'</button>'+
        '<button class="btn line" type="button" data-owner-signoff="'+id+'" data-invite="'+(ready.inviteId||'')+'" data-signed="'+(ready.ownerSigned?'1':'0')+'">'+(ready.ownerSigned?'Clear owner sign-off':'Owner sign-off')+'</button></div>';
    }())+
    '<h3>Activity timeline</h3>'+timeline(activityItems(events))+
    flowDraftsHtml({name:b.guest_name,stay:b.stay_option,checkIn:b.check_in,checkOut:b.check_out,token:invite&&invite.token,origin:location.origin,idVerified:ready&&ready.segments&&ready.segments.filter(function(s){return s.key==='id'&&s.ready;}).length,segments:ready&&ready.segments})+
    (pay?'<p class="link">'+esc(pay)+'</p><div class="acts"><button class="btn line" type="button" data-copy-pay="'+esc(pay)+'">'+ico('copy')+' Copy payment link</button></div>':'')+
    '<p class="small">Nothing is sent from this drawer.</p>');
  api('GET','?action=activity&kind=booking&id='+id).then(function(j){
    if(!j || !j.events) return;
    var host=$('[data-drawer-body] .timeline');
    if(!host) return;
    var items=(j.events||[]).map(function(ev){ return {label:ev.label, when:ev.when?day(ev.when):''}; });
    host.outerHTML=timeline(activityItems(items));
  }, function(){});
}
$('[data-drawer-body]')&&$('[data-drawer-body]').addEventListener('submit',function(e){
  var form=e.target.closest('[data-quick-edit]'); if(!form) return;
  e.preventDefault();
  var kind=form.getAttribute('data-quick-edit'), id=+form.getAttribute('data-id');
  api('POST','',{action:'record_patch',kind:kind,id:id,stage:form.elements.stage.value,priority:form.elements.priority.value,notes:form.elements.notes.value})
    .then(function(){ toast('Saved'); loadOps(); openCard(kind,id); }, function(err){ toast('Could not save this record ('+err+')','err'); });
});
$('[data-drawer-body]')&&$('[data-drawer-body]').addEventListener('click',function(e){
  var copy=e.target.closest('[data-copy-body]');
  if(copy){ var pre=copy.parentNode.querySelector('pre'); copyText(pre?pre.textContent:'', copy); return; }
  var pay=e.target.closest('[data-copy-pay]');
  if(pay){ copyText(pay.getAttribute('data-copy-pay'), pay); return; }
  var readyCopy=e.target.closest('[data-copy-ready]');
  if(readyCopy){
    var arrival=(cache.readiness||[]).filter(function(a){ return Number(a.id)===Number(readyCopy.getAttribute('data-copy-ready')); })[0];
    copyText(reminderDraft(arrival||{}), readyCopy); return;
  }
  onPipeClick(e);
});
window.TojaydOpenBooking=openBooking;
window.TojaydOpenDrawer=openDrawer;
window.TojaydCloseDrawer=closeDrawer;

function stepForm(form, prefix){
  var step=1, max=3;
  function show(){
    for(var i=1;i<=max;i++){ var f=$('[data-'+prefix+'-s="'+i+'"]',form); if(f) f.hidden=i!==step; }
    $('[data-'+prefix+'-step]',form).textContent='Step '+step+' of '+max;
    $('[data-'+prefix+'-bar]',form).style.width=(step/max*100)+'%';
    $('[data-'+prefix+'-back]',form).hidden=step===1;
    $('[data-'+prefix+'-next]',form).hidden=step===max;
    var save=$('[data-'+prefix+'-save]',form); if(save) save.hidden=step!==max;
    var check=$('[data-'+prefix+'-check]',form); if(check) check.hidden=step!==max;
  }
  $('[data-'+prefix+'-next]',form).addEventListener('click',function(){ if(step<max){ step++; show(); } });
  $('[data-'+prefix+'-back]',form).addEventListener('click',function(){ if(step>1){ step--; show(); } });
  show();
  return { reset:function(){ step=1; show(); form.reset(); } };
}

var leadForm=$('[data-lead-form]');
var leadSteps=leadForm?stepForm(leadForm,'lead'):null;
function openLeadModal(){
  var m=$('[data-lead-modal]'); if(!m) return;
  lastFocus=document.activeElement;
  m.hidden=false; if(leadSteps) leadSteps.reset();
  requestAnimationFrame(function(){ m.classList.add('open'); });
  var first=$('input', m); if(first) first.focus();
}
function closeLeadModal(){
  var m=$('[data-lead-modal]'); if(!m) return;
  m.classList.remove('open');
  setTimeout(function(){ m.hidden=true; if(lastFocus&&lastFocus.focus) lastFocus.focus(); }, reduceMotion?0:200);
}
$('[data-open-lead-modal]')&&$('[data-open-lead-modal]').addEventListener('click',openLeadModal);
$('[data-close-lead-modal]')&&$('[data-close-lead-modal]').addEventListener('click',closeLeadModal);
$('[data-lead-modal]')&&$('[data-lead-modal]').addEventListener('click',function(e){ if(e.target===this) closeLeadModal(); });
if(leadForm){
  leadForm.addEventListener('submit',function(e){
    e.preventDefault();
    var f=leadForm, body={action:'lead_add'};
    ['fullName','phone','email','stay','checkIn','checkOut','organisation','channel','agent','notes','budget','source'].forEach(function(k){ body[k]=f.elements[k]?f.elements[k].value:''; });
    if(Dates.ukToIso){ body.checkIn=Dates.ukToIso(body.checkIn)||body.checkIn; body.checkOut=Dates.ukToIso(body.checkOut)||body.checkOut; }
    api('POST','',body).then(function(){ closeLeadModal(); toast('Saved'); loadOps(); loadOverview(); },function(err){ opsErr('Could not save the lead ('+err+').'); toast('Could not save the lead','err'); });
  });
}

function renderBlocks(){
  var tb=$('[data-blocks]'); if(!tb) return;
  var rows=cache.blocks||[];
  if(!rows.length){ tb.innerHTML='<tr><td colspan="4">No owner blocks.</td></tr>'; return; }
  tb.innerHTML=rows.map(function(b){ return '<tr><td>'+day(b.check_in)+' to '+day(b.check_out)+'</td><td>'+esc(b.block_type)+'</td><td>'+esc(b.notes||'')+'</td><td><button class="btn line" type="button" data-release="'+b.id+'">Release</button></td></tr>'; }).join('');
}
$('[data-block-form]')&&$('[data-block-form]').addEventListener('submit',function(e){
  e.preventDefault(); var f=this, err=$('[data-block-err]'); err.hidden=true;
  api('POST','',{action:'block_add',checkIn:(Dates.ukToIso&&Dates.ukToIso(f.elements.checkIn.value))||f.elements.checkIn.value,checkOut:(Dates.ukToIso&&Dates.ukToIso(f.elements.checkOut.value))||f.elements.checkOut.value,blockType:f.elements.blockType.value,notes:f.elements.notes.value})
    .then(function(){ f.reset(); toast('Saved'); loadOps(); },function(ex){ err.hidden=false; err.textContent=ex==='taken'?'Those dates already have a booking or a block.':'Could not block those dates ('+ex+').'; toast('Could not block those dates','err'); });
});
$('[data-blocks]')&&$('[data-blocks]').addEventListener('click',function(e){
  var b=e.target.closest('[data-release]'); if(!b) return;
  api('POST','',{action:'block_release',id:+b.getAttribute('data-release')}).then(function(){ toast('Saved'); loadOps(); });
});

function priceBody(f){
  return {stay:f.elements.stay.value,checkIn:(Dates.ukToIso&&Dates.ukToIso(f.elements.checkIn.value))||f.elements.checkIn.value,checkOut:(Dates.ukToIso&&Dates.ukToIso(f.elements.checkOut.value))||f.elements.checkOut.value,name:f.elements.name.value,phone:f.elements.phone.value,email:f.elements.email.value,agent:f.elements.agent.value,repeatGuest:f.elements.repeatGuest.checked,amountNgn:f.elements.amountNgn.value,note:f.elements.note.value,floorReason:f.elements.floorReason.value};
}
function commissionPreview(){
  var f=priceForm; if(!f) return;
  var agent=f.elements.agent.value.trim(), repeat=f.elements.repeatGuest.checked;
  var rate=!agent?0:(repeat?5:10);
  $('[data-commission-preview]').textContent=agent?('Agent '+agent+': '+rate+'% of the room total. The deposit is never included.'):'No agent attached. Commission is ₦0.';
}
function showQuoteOut(host, j, extra){
  host.hidden=false;
  var draft=j.whatsappDraft||(P.quoteMessage?P.quoteMessage(extra||{}):'');
  host.innerHTML='<p><b>Payment link:</b> <span style="word-break:break-all">'+esc(j.url)+'</span></p>'+
    (j.commission&&j.commission.agent?'<p class="small">Commission for '+esc(j.commission.agent)+': '+naira(j.commission.amountNgn)+' ('+(Number(j.commission.rateBps)/100)+'%). Net '+naira(j.commission.netNgn)+'.</p>':'')+
    '<p class="small">WhatsApp quote, ready to copy. Nothing is sent from this page.</p><pre class="quote-box">'+esc(draft)+'</pre>'+
    '<div class="acts"><button class="btn line" type="button" data-copy-url>'+ico('copy')+' Copy link</button><button class="btn" type="button" data-copy-quote>'+ico('copy')+' Copy WhatsApp quote</button></div>';
  $('[data-copy-url]',host).onclick=function(){ copyText(j.url, this); };
  $('[data-copy-quote]',host).onclick=function(){ copyText(draft, this); };
}
var priceForm=$('[data-price-form]');
if(priceForm){
  stepForm(priceForm,'price');
  priceForm.addEventListener('input',commissionPreview);
  $('[data-price-check]').addEventListener('click',function(){
    api('POST','',Object.assign({action:'price_quote'},priceBody(priceForm))).then(function(q){
      $('[data-price-quote]').textContent='Rate card '+naira(q.listRoomTotalNgn)+', agreed '+naira(q.agreedRoomTotalNgn)+', commission '+naira(q.commissionNgn)+', net '+naira(q.effectiveNetNightlyNgn)+' a night.'+(q.floorBreach?' This is under the ₦105,000 net floor. A reason is required.':'');
      $('[data-commission-preview]').textContent=q.commissionRateBps?('Commission '+(q.commissionRateBps/100)+'%: '+naira(q.commissionNgn)+'. Net '+naira(q.netRoomTotalNgn)+'.'):'No agent attached. Commission is ₦0.';
    },function(err){ $('[data-price-quote]').textContent='Could not price this stay ('+err+').'; });
  });
  priceForm.addEventListener('submit',function(e){
    e.preventDefault(); var o=$('[data-price-out]'), body=priceBody(priceForm);
    api('POST','',Object.assign({action:'price_save'},body)).then(function(j){
      toast('Saved');
      showQuoteOut(o,j,{name:body.name,stay:body.stay,checkIn:body.checkIn,checkOut:body.checkOut,totalNgn:j.quote&&j.quote.agreedRoomTotalNgn,url:j.url});
    },function(err){ o.hidden=false; o.textContent='Could not create the link ('+err+').'; toast('Could not create the link','err'); });
  });
}

function renderCommissions(){
  var tb=$('[data-commissions]'); if(!tb) return;
  var rows=cache.commissions||[];
  if(!rows.length){ tb.innerHTML='<tr><td colspan="6">No agent commissions recorded yet.</td></tr>'; return; }
  tb.innerHTML=rows.map(function(r){ return '<tr><td>'+esc(r.agent_code)+'</td><td>'+esc(r.guest_name||'')+'</td><td>'+day(r.check_in)+' to '+day(r.check_out)+'</td><td>'+naira(r.agreed_room_total_ngn)+'</td><td>'+(Number(r.commission_rate_bps)/100)+'%</td><td>'+naira(r.commission_ngn)+'</td></tr>'; }).join('');
}

function renderFollowups(){
  var host=$('[data-followups]'); if(!host) return;
  var drafts=cache.drafts||[], enquiries=cache.enquiries||[];
  if(!drafts.length&&!enquiries.length){ host.innerHTML='<div class="card">No CRM drafts or open enquiries on this database yet.</div>'; return; }
  host.innerHTML=(enquiries.length?'<h3>Open enquiries</h3>'+enquiries.map(function(e){ return '<article class="card"><h3>'+esc(e.full_name||'Enquiry '+e.id)+'</h3><p class="small">'+esc(e.source||'')+' · '+esc(e.status||'')+(e.check_in?' · '+day(e.check_in):'')+'</p><button class="btn line" type="button" data-open-enquiry="'+e.id+'">Open enquiry</button></article>'; }).join(''):'')+
    (drafts.length?'<h3>Drafts awaiting review</h3>'+drafts.map(function(d){ return '<article class="draft"><p class="small">'+esc(d.template_key||'Draft')+' · '+esc(d.status||'draft')+', not sent</p><pre>'+esc(d.body_text||'')+'</pre><button class="btn line" type="button" data-copy-draft>'+ico('copy')+' Copy draft</button></article>'; }).join(''):'');
}
$('[data-followups]')&&$('[data-followups]').addEventListener('click',function(e){
  var d=e.target.closest('[data-copy-draft]'); if(d){ var pre=d.parentNode.querySelector('pre'); copyText(pre?pre.textContent:'', d); return; }
  var b=e.target.closest('[data-open-enquiry], [data-open-lead]');
  if(b){ jump('pipeline'); if(b.hasAttribute('data-open-enquiry')) openEnquiry(+b.getAttribute('data-open-enquiry')); else openLead(+b.getAttribute('data-open-lead')); }
});

function renderInbox(){
  var host=$('[data-inbox]'); if(!host) return;
  var rows=cache.inbox||[];
  if(!rows.length){ host.innerHTML='<div class="card">'+ico('message-circle')+' No inbound WhatsApp messages stored. The webhook stays closed until Meta credentials are set.</div>'; return; }
  host.innerHTML=rows.map(function(m){ return '<article class="card"><p class="small">'+esc(m.from_e164||'')+' · '+esc(m.received_at||'')+'</p><p>'+esc(m.body||'')+'</p>'+(m.from_e164?'<a class="btn line" target="_blank" rel="noopener" href="'+esc(wa(m.from_e164,''))+'">Open WhatsApp</a>':'')+'</article>'; }).join('');
}

$('[data-more-tabs]')&&$('[data-more-tabs]').addEventListener('click',function(){
  var tabs=$('.work > .tabs'); if(!tabs) return;
  tabs.classList.toggle('open');
  this.setAttribute('aria-pressed', String(tabs.classList.contains('open')));
  if(!tabs.classList.contains('open')) this.setAttribute('aria-pressed','false');
});

document.addEventListener('click',function(e){
  var tab=e.target.closest('[data-tab]'); if(!tab) return;
  var name=tab.getAttribute('data-tab');
  if(name==='overview') loadOverview();
  if(['pipeline','calendar','prices','commissions','followups','inbox'].indexOf(name)>=0) loadOps();
  if(name==='web'){ loadReadiness(); setTimeout(applyWebView, 300); renderViewPills(); }
  if(name==='followups') showFollowView();
  if(name==='overview'){ var m=$('[data-export-form] input[name=month]'); if(m && !m.value) m.value=monthNow(); }
});

/* ---- command palette ---- */
var SECTIONS=[
  ['overview','Overview'],['pipeline','Pipeline'],['followups','Follow-ups'],['list','Guest registrations'],
  ['web','Website bookings'],['prices','Prices'],['new','New booking link'],['calendar','Calendar'],
  ['commissions','Commissions'],['inbox','WhatsApp'],['turnover','Turnover checks'],['team','Team']
];
function paletteHay(item){ return String(item.label+' '+(item.meta||'')+' '+(item.kind||'')).toLowerCase(); }
function buildPalette(q){
  q=String(q||'').trim().toLowerCase();
  var items=[];
  SECTIONS.forEach(function(s){ items.push({group:'Go to', label:s[1], meta:'Section', run:function(){ jump(s[0]); }}); });
  items.push({group:'Actions', label:'Add lead', meta:'Opens the lead form', run:function(){ jump('pipeline'); openLeadModal(); }});
  items.push({group:'Actions', label:'Export monthly CSV', meta:monthNow(), run:function(){ downloadCsv(($('[data-export-form] input[name=month]')||{}).value||monthNow()); }});
  items.push({group:'Actions', label:'Owner Report', meta:selectedMonth(), run:function(){ jump('overview'); openOwnerReport(selectedMonth()); }});
  items.push({group:'Actions', label:'Repeat guests and corporate accounts', meta:'Pipeline accounts', run:function(){ jump('pipeline'); showAccountsView(); }});
  items.push({group:'Actions', label:'Keyboard shortcuts', meta:'?', run:openShortcuts});
  items.push({group:'Actions', label:'Copy quote or payment link', meta:selected?('Selected '+(selected.card&& (selected.card.name||selected.card.guest_name)||selected.kind)):'Select a record first', run:copySelectedLink});
  items.push({group:'Actions', label:'Lock', meta:'Sign out of the portal', run:function(){ var b=$('[data-logout]'); if(b) b.click(); }});
  (Ready.PIPELINE_VIEWS||[]).forEach(function(v){
    items.push({group:'Views', label:v[1], meta:'Pipeline saved view', run:function(){ jump('pipeline'); setPipeView(v[0]); }});
  });
  (Ready.BOOKING_VIEWS||[]).forEach(function(v){
    items.push({group:'Views', label:v[1], meta:'Website bookings saved view', run:function(){ jump('web'); setWebView(v[0]); }});
  });
  (cache.cards||[]).forEach(function(c){
    items.push({group:c.kind==='enquiry'?'Enquiries':'Leads', label:c.name, meta:(c.stage||'')+' · '+(c.phone||c.email||''), run:function(){ jump('pipeline'); openCard(c.kind, c.id); }});
  });
  (cache.bookings||[]).forEach(function(b){
    items.push({group:'Bookings', label:b.guest_name||('Booking '+b.id), meta:(b.pay_ref||'')+' · '+(b.status||''), run:function(){ jump('web', b.id); }});
  });
  if(q) items=items.filter(function(it){ return paletteHay(it).indexOf(q)>=0; });
  return items.slice(0,40);
}
function copySelectedLink(){
  if(!selected){ toast('Select a record first','err'); return; }
  if(selected.kind==='booking' && selected.card && selected.card.link_token){ copyText(location.origin+'/pay/?b='+selected.card.link_token); return; }
  if(selected.card){ fillQuote(selected.card); toast('Quote form filled. Create the payment link, then copy it.'); return; }
  toast('No payment link on this record','err');
}
function renderPalette(){
  var host=$('[data-palette-list]'); if(!host) return;
  paletteItems=buildPalette(($('[data-palette-q]')||{}).value);
  if(paletteIndex>=paletteItems.length) paletteIndex=Math.max(0, paletteItems.length-1);
  host.innerHTML=paletteItems.map(function(it,i){
    return '<button type="button" class="palette-item" role="option" data-pal="'+i+'" aria-selected="'+(i===paletteIndex)+'"><span>'+esc(it.label)+'<br><span class="small">'+esc(it.group)+(it.meta?' · '+it.meta:'')+'</span></span>'+ico('chevron-right')+'</button>';
  }).join('')||'<p class="small" style="padding:12px">No matches.</p>';
}
function openPalette(){
  var p=$('[data-palette]'); if(!p) return;
  lastFocus=document.activeElement;
  p.hidden=false; p.classList.remove('closing');
  paletteIndex=0; renderPalette();
  requestAnimationFrame(function(){ p.classList.add('open'); });
  var q=$('[data-palette-q]'); if(q){ q.value=''; q.focus(); }
}
function closePalette(){
  var p=$('[data-palette]'); if(!p || p.hidden) return;
  p.classList.remove('open'); p.classList.add('closing');
  setTimeout(function(){ p.hidden=true; p.classList.remove('closing'); if(lastFocus&&lastFocus.focus) lastFocus.focus(); }, reduceMotion?0:150);
}
function runPalette(i){
  var it=paletteItems[i]; if(!it) return;
  closePalette();
  setTimeout(function(){ it.run(); }, reduceMotion?0:160);
}
$('[data-open-palette]')&&$('[data-open-palette]').addEventListener('click',openPalette);
$('[data-palette-back]')&&$('[data-palette-back]').addEventListener('click',closePalette);
$('[data-palette-q]')&&$('[data-palette-q]').addEventListener('input',function(){ paletteIndex=0; renderPalette(); });
$('[data-palette-list]')&&$('[data-palette-list]').addEventListener('click',function(e){
  var b=e.target.closest('[data-pal]'); if(b) runPalette(+b.getAttribute('data-pal'));
});
document.addEventListener('keydown',function(e){
  var meta=e.metaKey||e.ctrlKey;
  if(meta && String(e.key).toLowerCase()==='k'){ e.preventDefault(); var p=$('[data-palette]'); if(p && !p.hidden) closePalette(); else openPalette(); return; }
  var pal=$('[data-palette]');
  if(pal && !pal.hidden){
    if(e.key==='Escape'){ e.preventDefault(); closePalette(); return; }
    if(e.key==='ArrowDown'){ e.preventDefault(); paletteIndex=Math.min(paletteItems.length-1, paletteIndex+1); renderPalette(); return; }
    if(e.key==='ArrowUp'){ e.preventDefault(); paletteIndex=Math.max(0, paletteIndex-1); renderPalette(); return; }
    if(e.key==='Enter'){ e.preventDefault(); runPalette(paletteIndex); return; }
    trapFocus(pal.querySelector('.palette-dialog'), e);
    return;
  }
  var drawer=$('[data-drawer]');
  if(drawer && !drawer.hidden){
    if(e.key==='Escape'){ e.preventDefault(); closeDrawer(); return; }
    trapFocus(drawer, e);
  }
  var modal=$('[data-lead-modal]');
  if(modal && !modal.hidden){
    if(e.key==='Escape'){ e.preventDefault(); closeLeadModal(); return; }
    trapFocus(modal.querySelector('.dialog'), e);
    return;
  }
  var owner=$('[data-owner-modal]');
  if(owner && !owner.hidden){
    if(e.key==='Escape'){ e.preventDefault(); closeOwnerReport(); return; }
    trapFocus(owner.querySelector('.dialog'), e);
    return;
  }
  var keys=$('[data-shortcuts-modal]');
  if(keys && !keys.hidden){
    if(e.key==='Escape'){ e.preventDefault(); closeShortcuts(); return; }
    trapFocus(keys.querySelector('.dialog'), e);
    return;
  }
  if((e.key==='?' || (e.key==='/' && e.shiftKey)) && !typingTarget(e.target) && !e.metaKey && !e.ctrlKey && !e.altKey){
    e.preventDefault(); openShortcuts();
  }
});

/* ---- drag and drop ---- */
var drag=null;
function startDrag(article, x, y){
  var clone=article.cloneNode(true);
  clone.classList.add('drag-clone');
  clone.removeAttribute('tabindex');
  document.body.appendChild(clone);
  article.classList.add('dragging');
  drag={article:article, clone:clone, kind:article.getAttribute('data-kind'), id:+article.getAttribute('data-card'), stage:article.getAttribute('data-stage')};
  moveClone(x,y);
}
function moveClone(x,y){
  if(!drag) return;
  drag.clone.style.left=(x+8)+'px'; drag.clone.style.top=(y+8)+'px';
  $$('.pipe section').forEach(function(s){ s.classList.remove('drop-on'); });
  var el=document.elementFromPoint(x,y);
  var col=el&&el.closest('[data-drop-stage]');
  if(col) col.classList.add('drop-on');
}
function endDrag(x,y){
  if(!drag) return;
  var el=document.elementFromPoint(x,y);
  var col=el&&el.closest('[data-drop-stage]');
  var stage=col&&col.getAttribute('data-drop-stage');
  drag.article.classList.remove('dragging');
  if(drag.clone&&drag.clone.parentNode) drag.clone.parentNode.removeChild(drag.clone);
  $$('.pipe section').forEach(function(s){ s.classList.remove('drop-on'); });
  var moved=drag;
  drag=null;
  if(stage && stage!==moved.stage) moveCard(moved.kind, moved.id, stage, {silent:true});
}
$('[data-pipe]')&&$('[data-pipe]').addEventListener('pointerdown',function(e){
  var article=e.target.closest('article[data-card]'); if(!article) return;
  if(e.target.closest('.card-menu,button,a')) return;
  var startX=e.clientX, startY=e.clientY, timer=0, started=false;
  var touch=e.pointerType==='touch';
  function begin(){ started=true; startDrag(article, startX, startY); }
  if(touch) timer=setTimeout(begin, 250);
  function move(ev){
    if(!started && !touch && (Math.abs(ev.clientX-startX)>4 || Math.abs(ev.clientY-startY)>4)) begin();
    if(!started && touch && (Math.abs(ev.clientX-startX)>8 || Math.abs(ev.clientY-startY)>8)){ clearTimeout(timer); cleanup(); return; }
    if(started){ ev.preventDefault(); moveClone(ev.clientX, ev.clientY); }
  }
  function up(ev){ clearTimeout(timer); if(started) endDrag(ev.clientX, ev.clientY); cleanup(); }
  function cleanup(){ document.removeEventListener('pointermove', move); document.removeEventListener('pointerup', up); document.removeEventListener('pointercancel', up); }
  document.addEventListener('pointermove', move);
  document.addEventListener('pointerup', up);
  document.addEventListener('pointercancel', up);
});

var app=$('[data-app]');
if(app){
  var obs=new MutationObserver(function(){
    if(!app.hidden){
      var sb=$('[data-open-palette]'); if(sb) sb.hidden=false;
      $$('[data-open-shortcuts]').forEach(function(btn){ btn.hidden=false; });
      loadOverview(); loadOps(); loadAccounts();
    } else {
      $$('[data-open-shortcuts]').forEach(function(btn){ btn.hidden=true; });
    }
  });
  obs.observe(app,{attributes:true,attributeFilter:['hidden']});
}

document.addEventListener('click',function(e){
  var open=e.target.closest('[data-open-ready]');
  if(open){ openBooking(+open.getAttribute('data-open-ready')); return; }
  var copy=e.target.closest('[data-copy-ready]');
  if(copy){
    var arrival=(cache.readiness||[]).filter(function(a){ return Number(a.id)===Number(copy.getAttribute('data-copy-ready')); })[0];
    copyText(reminderDraft(arrival||{}), copy);
    return;
  }
  var emptyTab=e.target.closest('[data-empty-tab], [data-jump-tab]');
  if(emptyTab && emptyTab.hasAttribute('data-empty-tab')){
    jump(emptyTab.getAttribute('data-empty-tab'));
    if(emptyTab.hasAttribute('data-empty-lead')) setTimeout(openLeadModal, 200);
    return;
  }
  if(e.target.closest('[data-open-lead-modal]') && e.target.closest('.empty-card, .ready-board, [data-pipe], [data-pipe-table], [data-queue]')){
    openLeadModal(); return;
  }
  var idWa=e.target.closest('[data-toggle-id-wa]');
  if(idWa){
    var bid=+idWa.getAttribute('data-toggle-id-wa'), verified=idWa.getAttribute('data-verified')!=='1';
    var noteEl=$('[data-id-note="'+bid+'"]');
    api('POST','',{action:'id_whatsapp_verify',id:bid,bookingId:bid,inviteId:idWa.getAttribute('data-invite')||'',verified:verified,note:noteEl?noteEl.value:''}).then(function(){
      toast(verified?'ID marked verified on WhatsApp.':'Cleared the WhatsApp ID check.');
      loadReadiness().then(function(){ if(selected && selected.kind==='booking') openBooking(bid); });
    }, function(err){ toast('Could not update ID verification ('+err+')','err'); });
    return;
  }
  var sign=e.target.closest('[data-owner-signoff]');
  if(sign){
    var sid=+sign.getAttribute('data-owner-signoff'), signed=sign.getAttribute('data-signed')!=='1';
    api('POST','',{action:'owner_signoff',id:sid,bookingId:sid,inviteId:sign.getAttribute('data-invite')||'',signed:signed,name:'Owner'}).then(function(){
      toast(signed?'Owner sign-off saved.':'Cleared owner sign-off.');
      loadReadiness().then(function(){ if(selected && selected.kind==='booking') openBooking(sid); });
    }, function(err){ toast('Could not save owner sign-off ('+err+')','err'); });
    return;
  }
  var tog=e.target.closest('[data-toggle-checkin]');
  if(tog){
    var id=+tog.getAttribute('data-toggle-checkin'), sent=tog.getAttribute('data-sent')!=='1';
    api('POST','',{action:'checkin_sent',id:id,sent:sent}).then(function(){
      cache.checkinSent=cache.checkinSent||{};
      if(sent) cache.checkinSent[String(id)]=new Date().toISOString(); else delete cache.checkinSent[String(id)];
      toast(sent?'Marked check-in sent. Nothing was sent.':'Cleared the check-in sent note.');
      loadReadiness();
    }, function(){
      try{
        var local=JSON.parse(sessionStorage.getItem('tojayd_checkin_sent')||'{}');
        if(sent) local[String(id)]=true; else delete local[String(id)];
        sessionStorage.setItem('tojayd_checkin_sent', JSON.stringify(local));
      }catch(err){}
      toast('Saved on this device. Nothing was sent.');
      loadReadiness();
    });
  }
});
var webBody=$('[data-web]');
if(webBody && window.MutationObserver){
  new MutationObserver(function(){ applyWebView(); renderViewPills(); }).observe(webBody,{childList:true});
}

$('[data-open-owner-report]')&&$('[data-open-owner-report]').addEventListener('click',function(){ openOwnerReport(selectedMonth()); });
$('[data-close-owner-modal]')&&$('[data-close-owner-modal]').addEventListener('click',closeOwnerReport);
$('[data-owner-modal]')&&$('[data-owner-modal]').addEventListener('click',function(e){ if(e.target===this) closeOwnerReport(); });
$('[data-print-owner]')&&$('[data-print-owner]').addEventListener('click',printOwnerReport);
$$('[data-open-shortcuts]').forEach(function(btn){ btn.addEventListener('click',openShortcuts); });
$('[data-close-shortcuts]')&&$('[data-close-shortcuts]').addEventListener('click',closeShortcuts);
$('[data-shortcuts-modal]')&&$('[data-shortcuts-modal]').addEventListener('click',function(e){ if(e.target===this) closeShortcuts(); });
$('[data-account-q]')&&$('[data-account-q]').addEventListener('input',function(){ accountState.q=this.value; renderAccounts(); });
$('[data-account-sort]')&&$('[data-account-sort]').addEventListener('click',function(e){
  var b=e.target.closest('[data-account-sort-by]'); if(!b) return;
  accountState.sort=b.getAttribute('data-account-sort-by');
  $$('[data-account-sort-by]').forEach(function(x){ x.setAttribute('aria-pressed', String(x===b)); });
  renderAccounts();
});
$('[data-account-table]')&&$('[data-account-table]').addEventListener('click',function(e){
  var open=e.target.closest('[data-open-account]');
  if(open){ openAccount(visibleAccounts()[+open.getAttribute('data-open-account')]); return; }
  var copy=e.target.closest('[data-copy-account]');
  if(copy){
    var acc=visibleAccounts()[+copy.getAttribute('data-copy-account')];
    copyText((acc&&acc.followUpDraft)|| (Exec.followUpDraft?Exec.followUpDraft(acc||{}):''), copy);
  }
});
$('[data-open-accounts]')&&$('[data-open-accounts]').addEventListener('click',function(){ jump('pipeline'); showAccountsView(); });

window.TojaydOps={ loadOverview:loadOverview, loadOps:loadOps, jump:jump, toast:toast, openDrawer:openDrawer, openBooking:openBooking, cache:cache, setPipeView:setPipeView, setWebView:setWebView, openOwnerReport:openOwnerReport, openShortcuts:openShortcuts };
})();
