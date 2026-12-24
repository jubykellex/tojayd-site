/* Operations views for /admin/. Uses the same session key as admin.js. Never sends WhatsApp. */
(function(){
'use strict';
var $=function(s,r){return (r||document).querySelector(s)}, $$=function(s,r){return Array.prototype.slice.call((r||document).querySelectorAll(s))};
var esc=function(t){return String(t==null?'':t).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');};
var KEY='tojayd_admin';
var P=window.TojaydPipeline||{};
var STAGES=P.STAGES||[['new','New'],['contacted','Contacted'],['quoted','Quoted'],['booked','Booked'],['lost','Lost']];
var cache={leads:[],enquiries:[],drafts:[],blocks:[],commissions:[],inbox:[],cards:[],rules:[],postStay:[]};
var pipeState={q:'',source:'all',view:'kanban'};
var followView='drafts';
var overview=null;
var Rev=window.TojaydRevenue||{};

function pw(){ return sessionStorage.getItem(KEY)||''; }
function api(method,query,body){
  return fetch('/api/admin/'+(query||''),{method:method,headers:Object.assign({'x-admin-key':pw()},body?{'Content-Type':'application/json'}:{}),body:body?JSON.stringify(body):undefined})
    .then(function(r){ return r.json().catch(function(){return {};}).then(function(j){ if(!r.ok) throw (j.error||('http_'+r.status)); return j; }); });
}
function day(iso){ if(!iso) return ''; return new Date(String(iso).slice(0,10)+'T00:00:00Z').toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'}); }
function naira(n){ return '₦'+Math.round(Number(n)||0).toLocaleString('en-GB'); }
function wa(phone,text){ var n=String(phone||'').replace(/\D/g,''); return n?('https://wa.me/'+n+(text?'?text='+encodeURIComponent(text):'')):''; }
function opsErr(msg){ var e=$('[data-ops-err]'); if(!e) return; e.hidden=!msg; e.textContent=msg||''; }
function copyText(text, btn){
  var done=function(){ if(btn) btn.textContent='Copied'; };
  if(navigator.clipboard) navigator.clipboard.writeText(text).then(done,function(){ window.prompt('Copy this message:', text); });
  else window.prompt('Copy this message:', text);
}
function jump(tab, id){
  var btn=$$('[data-tab]').filter(function(x){ return x.getAttribute('data-tab')===tab; })[0];
  if(btn) btn.click();
  if(tab==='list' && id) setTimeout(function(){ var row=$('tr[data-id="'+id+'"]'); if(row) row.click(); }, 250);
  if(tab==='pipeline' && id) setTimeout(function(){ openCard('lead', id); }, 250);
}

function loadOverview(){
  var err=$('[data-overview-err]');
  return api('GET','?action=overview').then(function(j){ overview=j; if(err){ err.hidden=true; err.textContent=''; } renderOverview(); },
    function(ex){ if(err){ err.hidden=false; err.textContent='Could not load the overview ('+ex+').'; } });
}
function renderOverview(){
  if(!overview) return;
  var k=overview.kpis||{}, host=$('[data-kpis]');
  if(host){
    host.innerHTML=[
      ['Confirmed revenue this month', naira(k.revenueMtdNgn), 'All time '+naira(k.revenueAllNgn)],
      ['Paid bookings', String(k.paidBookings||0), 'Confirmed stays on the books'],
      ['Active pipeline', String(k.pipelineCount||0), 'Estimated '+naira(k.pipelineValueNgn)],
      ['Follow-up drafts', String(k.pendingDrafts||0), 'Waiting for you to copy'],
      ['Check-ins, next 14 days', String(k.upcomingCheckins||0), 'Arrivals still ahead'],
      ['Open turnover issues', String(k.openTurnoverIssues||0), 'Flags that still need a look']
    ].map(function(x){ return '<article class="kpi"><p class="lab">'+esc(x[0])+'</p><p class="val">'+esc(x[1])+'</p><p class="sub">'+esc(x[2])+'</p></article>'; }).join('');
  }
  var mix=overview.mix||{channel:{},stay:{}}, mixHost=$('[data-mix]');
  if(mixHost){
    var ch=mix.channel||{}, st=mix.stay||{};
    var chMax=Math.max(1, (ch.paystack&&ch.paystack.revenueNgn)||0, (ch.manual&&ch.manual.revenueNgn)||0, (ch.ota&&ch.ota.revenueNgn)||0);
    var stMax=Math.max(1, (st.entire&&st.entire.revenueNgn)||0, (st.three&&st.three.revenueNgn)||0, (st.two&&st.two.revenueNgn)||0, (st.master&&st.master.revenueNgn)||0);
    function row(label, item, max, forest){ item=item||{count:0,revenueNgn:0}; var pct=Math.round((item.revenueNgn||0)/max*100); return '<p class="small" style="margin:10px 0 0">'+esc(label)+' · '+esc(String(item.count||0))+' · '+naira(item.revenueNgn)+'</p><div class="bar'+(forest?' forest':'')+'"><i style="width:'+pct+'%"></i></div>'; }
    mixHost.innerHTML='<article class="mix-card"><h3>Channel mix</h3>'+row('Direct Paystack', ch.paystack, chMax, true)+row('Manual or WhatsApp', ch.manual, chMax)+row('OTA blocks', ch.ota, chMax)+'</article>'+
      '<article class="mix-card"><h3>Stay mix</h3>'+row('Entire home', st.entire, stMax, true)+row('3 bedrooms', st.three, stMax)+row('2 bedrooms', st.two, stMax)+row('Master suite', st.master, stMax)+'</article>';
  }
  var qh=$('[data-queue]');
  if(qh){
    var items=overview.queue||[];
    qh.innerHTML=items.length?items.map(function(it){
      return '<article class="queue-card"><h3>'+esc(it.title)+'</h3><p class="small">'+esc(it.detail)+'</p><button class="btn" type="button" data-jump-tab="'+esc(it.tab)+'" data-jump-id="'+esc(it.id||'')+'">Open</button></article>';
    }).join(''):'<article class="queue-card"><h3>Nothing waiting</h3><p class="small">No drafts, unverified IDs, arrival packs or turnover flags need you just now.</p></article>';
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
    loadRules(),
    loadPostStay()
  ]).then(function(){ showFollowView(); }).catch(function(err){ opsErr('Could not load the operations views ('+err+').'); });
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
    }, function(err){ if(out){ out.hidden=false; out.className='err'; out.textContent='Could not export the CSV ('+err+').'; } });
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
  api('POST','',{action:'pricing_rule_toggle',id:+b.getAttribute('data-rule-toggle'),active:b.getAttribute('data-active')==='1'}).then(loadRules,function(err){ var n=$('[data-rule-err]'); if(n){ n.hidden=false; n.textContent='Could not update the rule ('+err+').'; } });
});
$('[data-rule-form]')&&$('[data-rule-form]').addEventListener('submit',function(e){
  e.preventDefault(); var f=this, err=$('[data-rule-err]'); err.hidden=true;
  api('POST','',{action:'pricing_rule_save',name:f.elements.name.value,stayOption:f.elements.stayOption.value,startDate:f.elements.startDate.value,endDate:f.elements.endDate.value,weekendUpliftPct:f.elements.weekendUpliftPct.value,seasonalAdjustPct:f.elements.seasonalAdjustPct.value,extendedStayDiscountPct:f.elements.extendedStayDiscountPct.value,minNights:f.elements.minNights.value,weekendOnly:f.elements.weekendOnly.checked,active:true})
    .then(function(){ f.reset(); f.elements.minNights.value='2'; loadRules(); }, function(ex){ err.hidden=false; err.textContent='Could not save the rule ('+ex+').'; });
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
  var opts={stay:f.elements.stay.value,checkIn:f.elements.checkIn.value,checkOut:f.elements.checkOut.value,weekendUpliftPct:f.elements.weekendUpliftPct.value,seasonalAdjustPct:f.elements.seasonalAdjustPct.value,extendedStayDiscountPct:f.elements.extendedStayDiscountPct.value,rules:f.elements.applyRules.checked?cache.rules:[]};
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
      '<div class="draft"><p class="small">Review request draft, from 24 hours after check-out, not sent</p><pre>'+esc(g.reviewDraft)+'</pre><button class="btn line" type="button" data-copy-post>Copy review request</button></div>'+
      '<div class="draft"><p class="small">Repeat direct-booking invite, not sent</p><pre>'+esc(g.repeatDraft)+'</pre><button class="btn" type="button" data-copy-post>Copy repeat invite</button></div></article>';
  }).join('');
}
function showFollowView(){
  var drafts=$('[data-followups]'), post=$('[data-poststay]');
  if(drafts) drafts.hidden=followView!=='drafts';
  if(post) post.hidden=followView!=='poststay';
  $$('[data-follow]').forEach(function(b){ b.setAttribute('aria-pressed', String(b.getAttribute('data-follow')===followView)); });
}
$('[data-follow-filter]')&&$('[data-follow-filter]').addEventListener('click',function(e){
  var b=e.target.closest('[data-follow]'); if(!b) return;
  followView=b.getAttribute('data-follow'); showFollowView();
  if(followView==='poststay') loadPostStay();
});
$('[data-poststay]')&&$('[data-poststay]').addEventListener('click',function(e){
  var b=e.target.closest('[data-copy-post]'); if(!b) return;
  var pre=b.parentNode.querySelector('pre'); copyText(pre?pre.textContent:'', b);
});
function visibleCards(){ return P.filterCards?P.filterCards(cache.cards,{q:pipeState.q,source:pipeState.source}):cache.cards; }
function cardMeta(c){
  var bits=[P.stayLabel?P.stayLabel(c.stay):c.stay, c.checkIn?day(c.checkIn):'', c.phone||c.email||c.org||''].filter(Boolean);
  return bits.join(' · ')||'No contact yet';
}
function cardActs(c){
  var next=P.nextStage?P.nextStage(c.stage):null;
  return '<div class="acts card-acts">'+
    (next?'<button class="btn" type="button" data-advance="'+esc(c.kind)+'" data-id="'+c.id+'" data-stage="'+next+'">Move to '+(STAGES.filter(function(s){return s[0]===next;})[0]||[next,next])[1]+'</button>':'')+
    '<button class="btn line" type="button" data-quote="'+esc(c.kind)+'" data-id="'+c.id+'">Quote and pay link</button>'+
    '<button class="btn line" type="button" data-copy-wa="'+esc(c.kind)+'" data-id="'+c.id+'">Copy WhatsApp draft</button></div>';
}
function findCard(kind,id){ return (cache.cards||[]).filter(function(c){ return c.kind===kind && Number(c.id)===Number(id); })[0]; }

function renderPipe(){
  var cards=visibleCards(), host=$('[data-pipe]'), table=$('[data-pipe-table]');
  if(host){
    host.hidden=pipeState.view!=='kanban';
    host.innerHTML=STAGES.map(function(s){
      var list=cards.filter(function(c){ return c.stage===s[0]; }).map(function(c){
        return '<article tabindex="0" data-kind="'+esc(c.kind)+'" data-card="'+c.id+'"><p class="who">'+esc(c.name)+'</p><p class="meta">'+esc(cardMeta(c))+'</p>'+cardActs(c)+'</article>';
      }).join('')||'<p class="small">None</p>';
      return '<section><h3>'+s[1]+'</h3>'+list+'</section>';
    }).join('');
  }
  if(table){
    table.hidden=pipeState.view!=='table';
    table.innerHTML='<table><thead><tr><th>Name</th><th>Stage</th><th>Source</th><th class="hide-sm">Stay</th><th class="hide-sm">Dates</th><th class="hide-sm"></th></tr></thead><tbody>'+
      (cards.map(function(c){ return '<tr data-kind="'+esc(c.kind)+'" data-card="'+c.id+'"><td>'+esc(c.name)+'<br><span class="small">'+esc(c.phone||c.email||'')+'</span></td><td>'+esc(c.stage)+'</td><td>'+esc(P.sourceBucket?P.sourceBucket(c.source,c.channel):c.source)+'</td><td class="hide-sm">'+esc(P.stayLabel?P.stayLabel(c.stay):c.stay)+'</td><td class="hide-sm">'+(c.checkIn?day(c.checkIn)+' to '+day(c.checkOut):'')+'</td><td class="hide-sm">'+cardActs(c)+'</td></tr>'; }).join('')||'<tr><td colspan="6">No matching records.</td></tr>')+
      '</tbody></table>';
  }
}
function onPipeClick(e){
  var adv=e.target.closest('[data-advance]');
  if(adv){ e.stopPropagation(); moveCard(adv.getAttribute('data-advance'), +adv.getAttribute('data-id'), adv.getAttribute('data-stage')); return; }
  var quote=e.target.closest('[data-quote]');
  if(quote){ e.stopPropagation(); fillQuote(findCard(quote.getAttribute('data-quote'), quote.getAttribute('data-id'))); return; }
  var copy=e.target.closest('[data-copy-wa]');
  if(copy){ e.stopPropagation(); var card=findCard(copy.getAttribute('data-copy-wa'), copy.getAttribute('data-id')); copyText(P.whatsappDraft?P.whatsappDraft(card||{}):'', copy); return; }
  var a=e.target.closest('[data-card]'); if(a) openCard(a.getAttribute('data-kind'), +a.getAttribute('data-card'));
}
$('[data-pipe]')&&$('[data-pipe]').addEventListener('click',onPipeClick);
$('[data-pipe-table]')&&$('[data-pipe-table]').addEventListener('click',onPipeClick);
$('[data-pipe]')&&$('[data-pipe]').addEventListener('keydown',function(e){ var a=e.target.closest('[data-card]'); if(a&&e.key==='Enter') openCard(a.getAttribute('data-kind'), +a.getAttribute('data-card')); });
$('[data-pipe-q]')&&$('[data-pipe-q]').addEventListener('input',function(){ pipeState.q=this.value; renderPipe(); });
$('[data-pipe-source]')&&$('[data-pipe-source]').addEventListener('click',function(e){
  var b=e.target.closest('[data-source]'); if(!b) return;
  pipeState.source=b.getAttribute('data-source');
  $$('[data-source]').forEach(function(x){ x.setAttribute('aria-pressed', String(x===b)); });
  renderPipe();
});
$$('[data-pipe-view]').forEach(function(b){ b.addEventListener('click',function(){
  pipeState.view=b.getAttribute('data-pipe-view');
  $$('[data-pipe-view]').forEach(function(x){ x.setAttribute('aria-pressed', String(x===b)); });
  renderPipe();
}); });

function moveCard(kind,id,stage){
  var body=kind==='enquiry'?{action:'enquiry_move',id:id,stage:stage}:{action:'lead_move',id:id,stage:stage};
  api('POST','',body).then(function(){ loadOps(); openCard(kind,id); loadOverview(); }, function(err){ opsErr('Could not move this record ('+err+').'); });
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

function openCard(kind,id){
  if(kind==='enquiry') return openEnquiry(id);
  return openLead(id);
}
function openEnquiry(id){
  var box=$('[data-lead-detail]'); box.innerHTML='<div class="card">Loading…</div>';
  api('GET','?action=enquiry&id='+id).then(function(j){
    var c=j.enquiry, phone=c.phone;
    var next=P.nextStage?P.nextStage(c.stage):null;
    var drafts=(j.drafts||[]).map(function(d){return '<div class="draft"><p class="small">'+esc(d.template_key||'Draft')+', not sent</p><pre>'+esc(d.body)+'</pre><button class="btn line" type="button" data-copy-body>Copy draft</button></div>';}).join('');
    box.innerHTML='<div class="card"><h3>'+esc(c.name)+'</h3><p>'+esc(phone)+' '+esc(c.email)+'</p><p class="small">Stage: '+esc(c.stage)+(c.checkIn?' · '+day(c.checkIn)+' to '+day(c.checkOut):'')+'</p><div class="acts">'+
      (next?'<button class="btn" type="button" data-advance="enquiry" data-id="'+c.id+'" data-stage="'+next+'">Move to '+next+'</button>':'')+
      '<button class="btn line" type="button" data-quote="enquiry" data-id="'+c.id+'">Quote and pay link</button>'+
      '<button class="btn line" type="button" data-copy-wa="enquiry" data-id="'+c.id+'">Copy WhatsApp draft</button>'+
      (phone?'<a class="btn line" target="_blank" rel="noopener" href="'+esc(wa(phone,P.whatsappDraft?P.whatsappDraft(c):''))+'">Open WhatsApp</a>':'')+
      '</div><h3>Follow-up drafts</h3>'+(drafts||'<p class="small">No drafts yet.</p>')+'</div>';
    box.setAttribute('data-current-kind','enquiry'); box.setAttribute('data-current',id);
    if(!findCard('enquiry',id)) cache.cards.push(c);
  },function(){ box.innerHTML='<div class="card err">Could not load this enquiry.</div>'; });
}
function openLead(id){
  var box=$('[data-lead-detail]'); box.innerHTML='<div class="card">Loading…</div>';
  api('GET','?action=lead&id='+id).then(function(j){
    var l=j.lead, phone=l.contact_phone||l.phone||'';
    var card=findCard('lead',id)||{kind:'lead',id:id,name:l.contact_name||l.org_name,phone:phone,email:l.contact_email,notes:l.fit_notes,stage:P.leadStage?P.leadStage(l.stage):l.stage};
    var next=P.nextStage?P.nextStage(card.stage):null;
    var drafts=(j.drafts||[]).map(function(d){return '<div class="draft"><p class="small">'+esc(d.template_key||'Draft')+', not sent</p><pre>'+esc(d.body)+'</pre><button class="btn line" type="button" data-copy-body>Copy draft</button></div>';}).join('');
    box.innerHTML='<div class="card"><h3>'+esc(card.name)+'</h3><p>'+esc(phone)+' '+esc(l.contact_email||'')+'</p><p class="small">Stage: '+esc(card.stage)+'</p><div class="acts">'+
      (next?'<button class="btn" type="button" data-advance="lead" data-id="'+id+'" data-stage="'+next+'">Move to '+next+'</button>':'')+
      '<button class="btn line" type="button" data-quote="lead" data-id="'+id+'">Quote and pay link</button>'+
      '<button class="btn line" type="button" data-copy-wa="lead" data-id="'+id+'">Copy WhatsApp draft</button>'+
      (phone?'<a class="btn line" target="_blank" rel="noopener" href="'+esc(wa(phone,P.whatsappDraft?P.whatsappDraft(card):''))+'">Open WhatsApp</a>':'')+
      '</div><h3>Follow-up drafts</h3>'+(drafts||'<p class="small">No drafts yet.</p>')+'</div>';
    box.setAttribute('data-current-kind','lead'); box.setAttribute('data-current',id);
  },function(){ box.innerHTML='<div class="card err">Could not load this lead.</div>'; });
}
$('[data-lead-detail]')&&$('[data-lead-detail]').addEventListener('click',function(e){
  var copy=e.target.closest('[data-copy-body]');
  if(copy){ var pre=copy.parentNode.querySelector('pre'); copyText(pre?pre.textContent:'', copy); return; }
  onPipeClick(e);
});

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
function openLeadModal(){ var m=$('[data-lead-modal]'); if(m){ m.hidden=false; if(leadSteps) leadSteps.reset(); } }
function closeLeadModal(){ var m=$('[data-lead-modal]'); if(m) m.hidden=true; }
$('[data-open-lead-modal]')&&$('[data-open-lead-modal]').addEventListener('click',openLeadModal);
$('[data-close-lead-modal]')&&$('[data-close-lead-modal]').addEventListener('click',closeLeadModal);
$('[data-lead-modal]')&&$('[data-lead-modal]').addEventListener('click',function(e){ if(e.target===this) closeLeadModal(); });
if(leadForm){
  leadForm.addEventListener('submit',function(e){
    e.preventDefault();
    var f=leadForm, body={action:'lead_add'};
    ['fullName','phone','email','stay','checkIn','checkOut','organisation','channel','agent','notes','budget','source'].forEach(function(k){ body[k]=f.elements[k]?f.elements[k].value:''; });
    api('POST','',body).then(function(){ closeLeadModal(); loadOps(); loadOverview(); },function(err){ opsErr('Could not save the lead ('+err+').'); });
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
  api('POST','',{action:'block_add',checkIn:f.elements.checkIn.value,checkOut:f.elements.checkOut.value,blockType:f.elements.blockType.value,notes:f.elements.notes.value})
    .then(function(){ f.reset(); loadOps(); },function(ex){ err.hidden=false; err.textContent=ex==='taken'?'Those dates already have a booking or a block.':'Could not block those dates ('+ex+').'; });
});
$('[data-blocks]')&&$('[data-blocks]').addEventListener('click',function(e){
  var b=e.target.closest('[data-release]'); if(!b) return;
  api('POST','',{action:'block_release',id:+b.getAttribute('data-release')}).then(loadOps);
});

function priceBody(f){
  return {stay:f.elements.stay.value,checkIn:f.elements.checkIn.value,checkOut:f.elements.checkOut.value,name:f.elements.name.value,phone:f.elements.phone.value,email:f.elements.email.value,agent:f.elements.agent.value,repeatGuest:f.elements.repeatGuest.checked,amountNgn:f.elements.amountNgn.value,note:f.elements.note.value,floorReason:f.elements.floorReason.value};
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
    '<div class="acts"><button class="btn line" type="button" data-copy-url>Copy link</button><button class="btn" type="button" data-copy-quote>Copy WhatsApp quote</button></div>';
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
      showQuoteOut(o,j,{name:body.name,stay:body.stay,checkIn:body.checkIn,checkOut:body.checkOut,totalNgn:j.quote&&j.quote.agreedRoomTotalNgn,url:j.url});
    },function(err){ o.hidden=false; o.textContent='Could not create the link ('+err+').'; });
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
    (drafts.length?'<h3>Drafts awaiting review</h3>'+drafts.map(function(d){ return '<article class="draft"><p class="small">'+esc(d.template_key||'Draft')+' · '+esc(d.status||'draft')+', not sent</p><pre>'+esc(d.body_text||'')+'</pre><button class="btn line" type="button" data-copy-draft>Copy draft</button></article>'; }).join(''):'');
}
$('[data-followups]')&&$('[data-followups]').addEventListener('click',function(e){
  var d=e.target.closest('[data-copy-draft]'); if(d){ var pre=d.parentNode.querySelector('pre'); copyText(pre?pre.textContent:'', d); return; }
  var b=e.target.closest('[data-open-enquiry], [data-open-lead]');
  if(b){ jump('pipeline'); if(b.hasAttribute('data-open-enquiry')) openEnquiry(+b.getAttribute('data-open-enquiry')); else openLead(+b.getAttribute('data-open-lead')); }
});

function renderInbox(){
  var host=$('[data-inbox]'); if(!host) return;
  var rows=cache.inbox||[];
  if(!rows.length){ host.innerHTML='<div class="card">No inbound WhatsApp messages stored. The webhook stays closed until Meta credentials are set.</div>'; return; }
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
  if(name==='followups') showFollowView();
  if(name==='overview'){ var m=$('[data-export-form] input[name=month]'); if(m && !m.value) m.value=monthNow(); }
});
var app=$('[data-app]');
if(app){
  var obs=new MutationObserver(function(){ if(!app.hidden){ loadOverview(); loadOps(); } });
  obs.observe(app,{attributes:true,attributeFilter:['hidden']});
}

window.TojaydOps={ loadOverview:loadOverview, loadOps:loadOps, jump:jump };
})();
