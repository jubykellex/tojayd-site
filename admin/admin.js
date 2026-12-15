/* Tojayd owner page: booking links, registrations, ID review, countersigning. Talks to /api/admin/ with the owner password. */
(function(){
'use strict';
var $=function(s,r){return (r||document).querySelector(s)}, $$=function(s,r){return Array.prototype.slice.call((r||document).querySelectorAll(s))};
var esc=function(t){return String(t==null?'':t).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');};
var KEY='tojayd_admin', pw=sessionStorage.getItem(KEY)||'', blobUrls=[];
var STAY={entire:'Entire home',three:'3 bedrooms',two:'2 bedrooms',master:'Master suite'};
var LABEL={photo_id:'Photo ID',passport:'Passport photo page',visa:'Visa or permit',selfie:'Selfie',employment:'Company letter',other:'Other'};
var STATUS={sent:'Waiting for guest',submitted:'Signed by guest',verified:'Countersigned',cancelled:'Cancelled'};
var OWNER='Oluwafunke Aderinde';

function api(method,query,body){
  return fetch('/api/admin/'+(query||''),{method:method,headers:Object.assign({'x-admin-key':pw},body?{'Content-Type':'application/json'}:{}),body:body?JSON.stringify(body):undefined})
    .then(function(r){ if(r.status===401){ lock('Wrong password.'); throw 'auth'; }
      return r.json().catch(function(){return {};}).then(function(j){ if(!r.ok) throw (j.error||'http_'+r.status); return j; }); });
}
function day(iso){ if(!iso) return ''; return new Date(String(iso).slice(0,10)+'T00:00:00Z').toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'}); }
function when(t){ return t?new Date(t).toLocaleString('en-GB',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}):''; }
function linkFor(token){ return location.origin+'/guest-details/?b='+token; }

/* ---- login ---- */
function lock(msg){ pw=''; sessionStorage.removeItem(KEY); $('[data-app]').hidden=true; $('[data-login]').hidden=false;
  var e=$('[data-login-err]'); e.hidden=!msg; e.textContent=msg||''; }
$('[data-login-form]').addEventListener('submit',function(e){ e.preventDefault(); pw=this.elements.pw.value; this.elements.pw.value=''; open(); });
$('[data-logout]').addEventListener('click',function(){ lock(); });
function open(){ api('GET','?action=list').then(function(j){ sessionStorage.setItem(KEY,pw); $('[data-login]').hidden=true; $('[data-app]').hidden=false; rows(j.invites); },
  function(e){ if(e==='admin_not_configured'||e==='not_configured') lock('The admin password or database is not set up on Vercel yet.'); else if(e!=='auth') lock('Could not connect. Try again.'); }); }

/* ---- tabs ---- */
$$('[data-tab]').forEach(function(b){ b.addEventListener('click',function(){
  $$('[data-tab]').forEach(function(x){x.setAttribute('aria-pressed',String(x===b));});
  $$('[data-view]').forEach(function(v){v.hidden=v.getAttribute('data-view')!==b.getAttribute('data-tab');});
  if(b.getAttribute('data-tab')==='list') refresh();
  if(b.getAttribute('data-tab')==='bookings') loadBookings(); }); });

/* ---- list ---- */
function refresh(){ return api('GET','?action=list').then(function(j){rows(j.invites);}); }
function rows(list){
  var tb=$('[data-rows]');
  if(!list.length){ tb.innerHTML='<tr><td colspan="6">No registrations yet. Use "New booking link" to send one.</td></tr>'; return; }
  tb.innerHTML=list.map(function(i){
    return '<tr data-id="'+i.id+'" tabindex="0"><td>TJ-'+i.id+'</td><td>'+esc(i.guest_name||i.guest_name_hint||'(not filled in)')+(i.long?'<br><span class="small">Long stay</span>':'')+'</td><td>'+esc(STAY[i.stay_option])+'</td>'+
      '<td class="hide-sm">'+day(i.check_in)+' to '+day(i.check_out)+'</td><td><span class="pill '+i.status+'">'+STATUS[i.status]+'</span></td>'+
      '<td class="hide-sm">'+(i.ids_deleted_at?'Deleted':i.files+' file'+(i.files===1?'':'s'))+'</td></tr>';
  }).join('');
}
$('[data-rows]').addEventListener('click',function(e){ var tr=e.target.closest('tr[data-id]'); if(tr) detail(+tr.getAttribute('data-id')); });
$('[data-rows]').addEventListener('keydown',function(e){ var tr=e.target.closest('tr[data-id]'); if(tr&&e.key==='Enter') detail(+tr.getAttribute('data-id')); });

/* ---- one registration ---- */
function detail(id){
  var box=$('[data-detail]'); box.innerHTML='<div class="card">Loading…</div>'; box.scrollIntoView({behavior:'smooth'});
  blobUrls.forEach(URL.revokeObjectURL); blobUrls=[];
  api('GET','?action=get&id='+id).then(function(j){
    var i=j.invite, d=i.details||{}, link=linkFor(i.token), pdf='/api/document/?b='+i.token;
    var kv=function(pairs){ return '<dl class="kv">'+pairs.filter(function(p){return p[1]!==''&&p[1]!=null&&p[1]!==false;}).map(function(p){return '<dt>'+esc(p[0])+'</dt><dd>'+esc(p[1])+'</dd>';}).join('')+'</dl>'; };
    var h='<h2>TJ-'+i.id+': '+esc(d.name||i.guest_name_hint||'Guest')+' <span class="pill '+i.status+'">'+STATUS[i.status]+'</span></h2>';
    h+='<div class="card">'+kv([['Stay',STAY[i.stay_option]],['Dates',day(i.check_in)+' to '+day(i.check_out)],['Booked via',i.channel+(i.agent_code?' ('+i.agent_code+')':'')],
      ['Total fee',i.fee_text],['Deposit',i.deposit_text],['Payment',i.payment_text],['Guest link',link]])+
      '<div class="acts"><button class="btn line" data-copy="'+esc(link)+'">Copy guest link</button>'+(i.guest_phone_hint&&i.status==='sent'?'<a class="btn line" target="_blank" rel="noopener" href="'+waGuest(i.guest_phone_hint,link,i)+'">Send link on WhatsApp</a>':'')+'</div></div>';
    if(i.status==='submitted'||i.status==='verified'){
      h+='<div class="card"><h3>Lead guest</h3>'+kv([['Full name',d.name],['Nigerian',d.ng==='yes'?'Yes':'No'],['Nationality',d.nationality],['Date of birth',day(d.dob)],['WhatsApp',d.phone],['Email',d.email],['Home address',d.address]])+
        '<h3>Who is staying</h3>'+kv([['Adults',d.adults],['Children',d.children],['Other guests',d.others],['Day visitors',d.visitors==='yes'?'Yes: '+d.visitorsWho:'No'],['Car',d.car]])+
        '<h3>Purpose</h3>'+kv([['Purpose',d.purpose==='Other'?'Other: '+d.purposeOther:d.purpose],['Company',d.company],['Visited Nigeria before',d.ng==='no'?(d.been==='yes'?'Yes':'No'):''],['Paying',d.payer],['Payer name',d.payerName],['Job',d.job],['Proof of employment',d.proof?'Can provide':'']])+
        '<h3>Emergency contact</h3>'+kv([['Name',d.ecName],['Phone',d.ecPhone]])+
        '<h3>Signed</h3>'+kv([['Guest signed',i.signed_name+', '+when(i.signed_at)],['Device address',i.signed_ip],['Owner countersigned',i.owner_signed_name?i.owner_signed_name+', '+when(i.owner_signed_at):'Not yet'],['ID on WhatsApp instead',d.idOnWhatsApp?'Yes, check the chat':'']])+'</div>';
    }
    h+='<div class="card"><h3>ID documents</h3>'+(i.ids_deleted_at?'<p class="small">Deleted '+when(i.ids_deleted_at)+'.</p>':j.files.length?'<div class="thumbs" data-thumbs>'+j.files.map(function(fl){
      return '<figure data-file="'+fl.id+'" data-mime="'+esc(fl.mime)+'"><div class="small">Loading…</div><figcaption>'+esc(LABEL[fl.kind]||fl.kind)+' · '+Math.round(fl.size/1024)+' KB</figcaption></figure>'; }).join('')+'</div>':'<p class="small">None uploaded.</p>')+'</div>';
    h+='<div class="acts">';
    if(i.status==='submitted'||i.status==='verified') h+='<a class="btn" href="'+pdf+'" target="_blank" rel="noopener">Signed PDF</a>';
    if(i.status==='submitted') h+='<button class="btn" data-act="countersign">Countersign as '+OWNER+'</button>';
    if(!i.ids_deleted_at&&j.files.length) h+='<button class="btn line" data-act="delete_ids">Delete ID copies</button>';
    if(i.status!=='cancelled'&&i.status!=='verified') h+='<button class="btn line" data-act="cancel">Cancel this link</button>';
    h+='</div><p class="err" data-act-err hidden></p>';
    box.innerHTML=h; box.setAttribute('data-current',id);
    $$('[data-file]',box).forEach(loadThumb);
  },function(e){ if(e!=='auth') box.innerHTML='<div class="card err">Could not load this registration.</div>'; });
}
function loadThumb(fig){
  var id=fig.getAttribute('data-file'), pdf=fig.getAttribute('data-mime')==='application/pdf';
  fetch('/api/admin/?action=file&id='+id,{headers:{'x-admin-key':pw}}).then(function(r){ if(!r.ok) throw 0; return r.blob(); }).then(function(b){
    var u=URL.createObjectURL(b); blobUrls.push(u);
    fig.firstChild.outerHTML=pdf?'<a class="pdf" href="'+u+'" target="_blank" rel="noopener">Open PDF</a>':'<a href="'+u+'" target="_blank" rel="noopener"><img src="'+u+'" alt="Uploaded document"></a>';
  },function(){ fig.firstChild.textContent='Could not load.'; });
}
function waGuest(phone,link,i){
  var n=String(phone).replace(/\D/g,''), first=(i.guest_name_hint||'').split(' ')[0];
  var t='Hello'+(first?' '+first:'')+', thank you for booking Tojayd Stays ('+STAY[i.stay_option]+', '+day(i.check_in)+' to '+day(i.check_out)+').\n\n'+
    'Before check-in, please fill in your guest details, upload your ID and sign here. It takes about 5 minutes:\n'+link+'\n\n'+
    'We send the address and door code the day before you arrive, once this is done. Any questions, just reply here.';
  return 'https://wa.me/'+n+'?text='+encodeURIComponent(t);
}

$('[data-detail]').addEventListener('click',function(e){
  var c=e.target.closest('[data-copy]');
  if(c){ var t=c.getAttribute('data-copy'); (navigator.clipboard?navigator.clipboard.writeText(t):Promise.reject()).then(function(){c.textContent='Copied';},function(){window.prompt('Copy the link:',t);}); return; }
  var b=e.target.closest('[data-act]'); if(!b) return;
  var act=b.getAttribute('data-act'), id=+$('[data-detail]').getAttribute('data-current');
  var Q={countersign:'Countersign this agreement as '+OWNER+'? This marks the guest as checked.',delete_ids:'Delete the ID copies for this guest now? This cannot be undone.',cancel:'Cancel this link? The guest will no longer be able to use it, and any uploads are deleted.'};
  if(!confirm(Q[act])) return;
  b.disabled=true;
  api('POST','',{action:act,id:id,name:OWNER}).then(function(){ refresh(); detail(id); },function(err){ b.disabled=false; var e2=$('[data-act-err]'); e2.hidden=false; e2.textContent='That did not work ('+err+').'; });
});

/* ---- new link ---- */
$('[data-new]').addEventListener('submit',function(e){
  e.preventDefault(); var fm=this, out=$('[data-new-out]'), err=$('[data-new-err]'); err.hidden=true;
  var body={action:'create'}; ['stay','channel','agent','checkIn','checkOut','guestName','guestPhone','fee','deposit','payment'].forEach(function(k){body[k]=fm.elements[k].value.trim();});
  if(body.checkOut<=body.checkIn){ err.hidden=false; err.textContent='Departure must be after arrival.'; return; }
  api('POST','',body).then(function(j){
    var link=linkFor(j.token), i={guest_name_hint:body.guestName,stay_option:body.stay,check_in:body.checkIn,check_out:body.checkOut};
    out.innerHTML='<div class="card"><h3>Link for TJ-'+j.id+'</h3><p class="link">'+esc(link)+'</p><div class="acts"><button class="btn line" data-copy2="'+esc(link)+'">Copy link</button>'+
      (body.guestPhone?'<a class="btn" target="_blank" rel="noopener" href="'+waGuest(body.guestPhone,link,i)+'">Send on WhatsApp</a>':'')+'</div>'+
      '<p class="small">WhatsApp opens with the message written; nothing is sent until you press send.</p></div>';
    fm.reset();
  },function(e2){ if(e2!=='auth'){ err.hidden=false; err.textContent='Could not create the link ('+e2+').'; } });
});
$('[data-new-out]').addEventListener('click',function(e){ var c=e.target.closest('[data-copy2]'); if(!c) return; var t=c.getAttribute('data-copy2');
  (navigator.clipboard?navigator.clipboard.writeText(t):Promise.reject()).then(function(){c.textContent='Copied';},function(){window.prompt('Copy the link:',t);}); });

var BSTATUS={pending_payment:'Waiting for payment',paid:'Paid',id_submitted:'ID submitted',verified:'Verified',cancelled:'Cancelled',registered:'Registered',confirmed:'Confirmed'};
function loadBookings(){
  return api('GET','?action=bookings').then(function(j){
    var tb=$('[data-brows]');
    if(!j.bookings.length){ tb.innerHTML='<tr><td colspan="6">No bookings yet.</td></tr>'; return; }
    tb.innerHTML=j.bookings.map(function(b){
      return '<tr data-bid="'+b.id+'" tabindex="0"><td>'+esc(b.reference||('#'+b.id))+'</td><td>'+esc(b.guest_name||'(no name)')+'</td><td>'+esc(STAY[b.stay_option]||b.stay_option)+'</td>'+
        '<td class="hide-sm">'+day(b.check_in)+' to '+day(b.check_out)+'</td><td><span class="pill '+esc(b.status)+'">'+esc(BSTATUS[b.status]||b.status)+'</span></td>'+
        '<td class="hide-sm">'+(b.amount_ngn?'₦'+Number(b.amount_ngn).toLocaleString('en-GB'):'')+'</td></tr>';
    }).join('');
  });
}
$('[data-brows]').addEventListener('click',function(e){ var tr=e.target.closest('tr[data-bid]'); if(tr) booking(+tr.getAttribute('data-bid')); });
$('[data-brows]').addEventListener('keydown',function(e){ var tr=e.target.closest('tr[data-bid]'); if(tr&&e.key==='Enter') booking(+tr.getAttribute('data-bid')); });
function booking(id){
  var box=$('[data-bdetail]'); box.innerHTML='<div class="card">Loading…</div>';
  api('GET','?action=booking&id='+id).then(function(j){
    var b=j.booking;
    var h='<h2>'+esc(b.reference)+' <span class="pill '+esc(b.status)+'">'+esc(BSTATUS[b.status]||b.status)+'</span></h2><div class="card"><dl class="kv">'+
      [['Guest',b.guest_name],['Email',b.guest_email],['Phone',b.guest_phone],['Stay',STAY[b.stay_option]],['Dates',day(b.check_in)+' to '+day(b.check_out)],['Guests',b.guests],['To pay',b.amount_ngn?'₦'+Number(b.amount_ngn).toLocaleString('en-GB'):''],['Code used',b.promo_code]].filter(function(p){return p[1];}).map(function(p){return '<dt>'+esc(p[0])+'</dt><dd>'+esc(p[1])+'</dd>';}).join('')+'</dl>';
    h+='<h3>ID files</h3>'+(j.files.length?'<ul class="files">'+j.files.map(function(f){return '<li><button type="button" class="btn line" data-open-file="'+f.id+'">'+esc(LABEL[f.kind]||f.kind)+'</button></li>';}).join('')+'</ul>':'<p class="small">None uploaded.</p>');
    if(b.status==='id_submitted') h+='<div class="acts"><button class="btn" data-verify="'+b.id+'">Mark verified</button></div><p class="small">Marking verified does not show or send a door code. You send that yourself.</p>';
    h+='<p class="err" data-berr hidden></p></div>';
    box.innerHTML=h;
  });
}
$('[data-bdetail]').addEventListener('click',function(e){
  var f=e.target.closest('[data-open-file]');
  if(f){ api('GET','?action=filelink&id='+f.getAttribute('data-open-file')).then(function(j){ window.open(j.url,'_blank','noopener'); }); return; }
  var v=e.target.closest('[data-verify]'); if(!v) return;
  if(!confirm('Mark this booking verified? You still send the door code yourself.')) return;
  v.disabled=true;
  api('POST','',{action:'verify_booking',id:+v.getAttribute('data-verify'),name:OWNER}).then(function(){ loadBookings(); booking(+v.getAttribute('data-verify')); },function(err){ v.disabled=false; var e2=$('[data-berr]'); e2.hidden=false; e2.textContent='That did not work ('+err+').'; });
});

if(pw) open();
})();
