/* Operations views for /admin/. Uses the same session key as admin.js. Never sends WhatsApp. */
(function(){
'use strict';
var $=function(s,r){return (r||document).querySelector(s)}, $$=function(s,r){return Array.prototype.slice.call((r||document).querySelectorAll(s))};
var esc=function(t){return String(t==null?'':t).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');};
var KEY='tojayd_admin';
var STAGES=[['new','New'],['drafted','Drafted'],['sent','Sent'],['replied','Replied'],['qualified','Qualified'],['hold','Hold'],['bounced','Bounced']];
var cache={leads:[],enquiries:[],drafts:[],blocks:[],commissions:[],inbox:[]};

function pw(){ return sessionStorage.getItem(KEY)||''; }
function api(method,query,body){
  return fetch('/api/admin/'+(query||''),{method:method,headers:Object.assign({'x-admin-key':pw()},body?{'Content-Type':'application/json'}:{}),body:body?JSON.stringify(body):undefined})
    .then(function(r){ return r.json().catch(function(){return {};}).then(function(j){ if(!r.ok) throw (j.error||('http_'+r.status)); return j; }); });
}
function day(iso){ if(!iso) return ''; return new Date(String(iso).slice(0,10)+'T00:00:00Z').toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'}); }
function wa(phone,text){ var n=String(phone||'').replace(/\D/g,''); return n?('https://wa.me/'+n+(text?'?text='+encodeURIComponent(text):'')):''; }
function opsErr(msg){ var e=$('[data-ops-err]'); if(!e) return; e.hidden=!msg; e.textContent=msg||''; }

function loadOps(){
  return api('GET','?action=ops').then(function(j){ cache=j; opsErr(''); renderPipe(); renderBlocks(); renderCommissions(); renderFollowups(); renderInbox(); },
    function(err){ opsErr('Could not load the operations views ('+err+').'); });
} 
function leadName(l){ return l.contact_name||l.full_name||l.org_name||('Lead '+l.id); }
function leadPhone(l){ return l.contact_phone||l.phone||''; }
function leadEmail(l){ return l.contact_email||l.email||''; }

function renderPipe(){
  var host=$('[data-pipe]'); if(!host) return;
  host.innerHTML=STAGES.map(function(s){
    var cards=(cache.leads||[]).filter(function(l){return l.stage===s[0];}).map(function(l){
      return '<article tabindex="0" data-lead="'+l.id+'"><p class="who">'+esc(leadName(l))+'</p><p class="meta">'+esc(leadPhone(l)||leadEmail(l)||l.org_name||'No contact yet')+'</p></article>';
    }).join('')||'<p class="small">None</p>';
    return '<section><h3>'+s[1]+'</h3>'+cards+'</section>';
  }).join('');
}
$('[data-pipe]')&&$('[data-pipe]').addEventListener('click',function(e){ var a=e.target.closest('[data-lead]'); if(a) openLead(+a.getAttribute('data-lead')); });
$('[data-pipe]')&&$('[data-pipe]').addEventListener('keydown',function(e){ var a=e.target.closest('[data-lead]'); if(a&&e.key==='Enter') openLead(+a.getAttribute('data-lead')); });

function openLead(id){
  var box=$('[data-lead-detail]'); box.innerHTML='<div class="card">Loading…</div>';
  api('GET','?action=lead&id='+id).then(function(j){
    var l=j.lead, phone=leadPhone(l);
    var moves=STAGES.filter(function(s){return s[0]!==l.stage;}).map(function(s){return '<button class="btn line" type="button" data-move="'+s[0]+'">Move to '+s[1]+'</button>';}).join('');
    var drafts=(j.drafts||[]).map(function(d){return '<div class="draft"><p class="small">'+esc(d.template_key||'Draft')+', not sent</p><pre>'+esc(d.body)+'</pre>'+(phone?'<a class="btn line" target="_blank" rel="noopener" href="'+esc(wa(phone,d.body))+'">Open WhatsApp</a>':'')+'</div>';}).join('');
    box.innerHTML='<div class="card"><h3>'+esc(leadName(l))+'</h3><p>'+esc(phone)+' '+esc(leadEmail(l))+'</p><p class="small">Stage: '+esc(l.stage)+'</p><div class="acts">'+
      (phone?'<a class="btn" target="_blank" rel="noopener" href="'+esc(wa(phone,'Hello '+String(leadName(l)).split(' ')[0]+', this is Tojayd Stays.'))+'">Open WhatsApp</a>':'')+moves+'</div>'+
      '<h3>Follow-up drafts</h3>'+(drafts||'<p class="small">No drafts yet.</p>')+'</div>';
    box.setAttribute('data-current',id);
  },function(){ box.innerHTML='<div class="card err">Could not load this lead.</div>'; });
}
$('[data-lead-detail]')&&$('[data-lead-detail]').addEventListener('click',function(e){
  var b=e.target.closest('[data-move]'); if(!b) return;
  var id=+$('[data-lead-detail]').getAttribute('data-current');
  api('POST','',{action:'lead_move',id:id,stage:b.getAttribute('data-move')}).then(function(){ loadOps(); openLead(id); });
});

function stepForm(form, prefix, lastLabel){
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
if(leadForm){
  var leadSteps=stepForm(leadForm,'lead');
  leadForm.addEventListener('submit',function(e){
    e.preventDefault();
    var f=leadForm, body={action:'lead_add'};
    ['fullName','phone','email','stay','checkIn','checkOut','organisation','channel','agent','notes'].forEach(function(k){ body[k]=f.elements[k].value; });
    api('POST','',body).then(function(){ leadSteps.reset(); loadOps(); },function(err){ opsErr('Could not save the lead ('+err+').'); });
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
var priceForm=$('[data-price-form]');
if(priceForm){
  stepForm(priceForm,'price');
  $('[data-price-check]').addEventListener('click',function(){
    api('POST','',Object.assign({action:'price_quote'},priceBody(priceForm))).then(function(q){
      $('[data-price-quote]').textContent='Rate card ₦'+Number(q.listRoomTotalNgn).toLocaleString('en-GB')+', agreed ₦'+Number(q.agreedRoomTotalNgn).toLocaleString('en-GB')+', commission ₦'+Number(q.commissionNgn).toLocaleString('en-GB')+', net ₦'+Number(q.effectiveNetNightlyNgn).toLocaleString('en-GB')+' a night.'+(q.floorBreach?' This is under the ₦105,000 net floor. A reason is required.':'');
    },function(err){ $('[data-price-quote]').textContent='Could not price this stay ('+err+').'; });
  });
  priceForm.addEventListener('submit',function(e){
    e.preventDefault(); var o=$('[data-price-out]');
    api('POST','',Object.assign({action:'price_save'},priceBody(priceForm))).then(function(j){
      o.hidden=false; o.innerHTML='Payment link: <span style="word-break:break-all">'+esc(j.url)+'</span>';
    },function(err){ o.hidden=false; o.textContent='Could not create the link ('+err+').'; });
  });
}

function renderCommissions(){
  var tb=$('[data-commissions]'); if(!tb) return;
  var rows=cache.commissions||[];
  if(!rows.length){ tb.innerHTML='<tr><td colspan="6">No agent commissions recorded yet.</td></tr>'; return; }
  tb.innerHTML=rows.map(function(r){ return '<tr><td>'+esc(r.agent_code)+'</td><td>'+esc(r.guest_name||'')+'</td><td>'+day(r.check_in)+' to '+day(r.check_out)+'</td><td>₦'+Number(r.agreed_room_total_ngn).toLocaleString('en-GB')+'</td><td>'+(Number(r.commission_rate_bps)/100)+'%</td><td>₦'+Number(r.commission_ngn).toLocaleString('en-GB')+'</td></tr>'; }).join('');
}

function renderFollowups(){
  var host=$('[data-followups]'); if(!host) return;
  var drafts=cache.drafts||[], enquiries=cache.enquiries||[];
  if(!drafts.length&&!enquiries.length){ host.innerHTML='<div class="card">No CRM drafts or open enquiries on this database yet.</div>'; return; }
  host.innerHTML=(enquiries.length?'<h3>Open enquiries</h3>'+enquiries.map(function(e){ return '<article class="card"><h3>'+esc(e.full_name||'Enquiry '+e.id)+'</h3><p class="small">'+esc(e.source||'')+' · '+esc(e.status||'')+(e.check_in?' · '+day(e.check_in):'')+'</p></article>'; }).join(''):'')+
    (drafts.length?'<h3>Drafts awaiting review</h3>'+drafts.map(function(d){ return '<article class="draft"><p class="small">'+esc(d.template_key||'Draft')+' · '+esc(d.status||'draft')+', not sent</p><pre>'+esc(d.body_text||'')+'</pre></article>'; }).join(''):'');
}
$('[data-followups]')&&$('[data-followups]').addEventListener('click',function(e){ var b=e.target.closest('[data-open-lead]'); if(b){ $$('[data-tab]').forEach(function(x){ if(x.getAttribute('data-tab')==='pipeline') x.click(); }); openLead(+b.getAttribute('data-open-lead')); } });

function renderInbox(){
  var host=$('[data-inbox]'); if(!host) return;
  var rows=cache.inbox||[];
  if(!rows.length){ host.innerHTML='<div class="card">No inbound WhatsApp messages stored. The webhook stays closed until Meta credentials are set.</div>'; return; }
  host.innerHTML=rows.map(function(m){ return '<article class="card"><p class="small">'+esc(m.from_e164||'')+' · '+esc(m.received_at||'')+'</p><p>'+esc(m.body||'')+'</p>'+(m.from_e164?'<a class="btn line" target="_blank" rel="noopener" href="'+esc(wa(m.from_e164,''))+'">Open WhatsApp</a>':'')+'</article>'; }).join('');
}

document.addEventListener('click',function(e){
  var tab=e.target.closest('[data-tab]'); if(!tab) return;
  var name=tab.getAttribute('data-tab');
  if(['pipeline','calendar','prices','commissions','followups','inbox'].indexOf(name)>=0) loadOps();
});
var app=$('[data-app]');
if(app){
  var obs=new MutationObserver(function(){ if(!app.hidden) loadOps(); });
  obs.observe(app,{attributes:true,attributeFilter:['hidden']});
}
})();
