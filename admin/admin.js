/* Tojayd owner page: booking links, registrations, ID review, countersigning. Talks to /api/admin/ with the owner password. */
(function(){
'use strict';
var $=function(s,r){return (r||document).querySelector(s)}, $$=function(s,r){return Array.prototype.slice.call((r||document).querySelectorAll(s))};
var esc=function(t){return String(t==null?'':t).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');};
var KEY='tojayd_admin', EXP='tojayd_admin_exp', pw=sessionStorage.getItem(KEY)||'', blobUrls=[];
// A signed-in session key (ps. account session, or older ms. link session) expires after 12 hours.
if((pw.indexOf('ps.')===0||pw.indexOf('ms.')===0) && Number(sessionStorage.getItem(EXP)||0)<Date.now()){ sessionStorage.removeItem(KEY); sessionStorage.removeItem(EXP); pw=''; }
var STAY={entire:'Entire home',three:'3 bedrooms',two:'2 bedrooms',master:'Master suite'};
var LABEL={photo_id:'Photo ID',passport:'Passport photo page',visa:'Visa or permit',selfie:'Selfie',employment:'Company letter',other:'Other'};
var STATUS={sent:'Waiting for guest',submitted:'Signed by guest',verified:'Countersigned',cancelled:'Cancelled'};
var OWNER='Oluwafunke Aderinde';

function api(method,query,body){
  return fetch('/api/admin/'+(query||''),{method:method,headers:Object.assign({'x-admin-key':pw},body?{'Content-Type':'application/json'}:{}),body:body?JSON.stringify(body):undefined})
    .then(function(r){ if(r.status===401){ lock('Your session has ended. Please sign in again.'); throw 'auth'; }
      return r.json().catch(function(){return {};}).then(function(j){ if(!r.ok) throw (j.error||'http_'+r.status); return j; }); });
}
function day(iso){ if(!iso) return ''; return new Date(String(iso).slice(0,10)+'T00:00:00Z').toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'}); }
function when(t){ return t?new Date(t).toLocaleString('en-GB',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}):''; }
function linkFor(token){ return location.origin+'/guest-details/?b='+token; }

/* ---- login ---- */
var me=null;
function portal(body,auth){ return fetch('/api/portal-login/',{method:'POST',headers:Object.assign({'Content-Type':'application/json'},auth?{'x-admin-key':pw}:{}),body:JSON.stringify(body)})
  .then(function(r){ return r.json().catch(function(){return {};}).then(function(j){ return {s:r.status,j:j}; }); }); }
function show(sel){ ['[data-login]','[data-setup]','[data-app]'].forEach(function(x){ $(x).hidden = x!==sel; }); }
function lock(msg){ pw=''; me=null; sessionStorage.removeItem(KEY); sessionStorage.removeItem(EXP); show('[data-login]'); $('[data-who]').textContent='';
  var e=$('[data-login-err]'); e.hidden=!msg; e.textContent=msg||''; }
function saveSession(j){ pw=j.session; sessionStorage.setItem(KEY,pw); sessionStorage.setItem(EXP,String(j.expires_at||0)); }
$('[data-login-form]').addEventListener('submit',function(e){ e.preventDefault(); var f=this, btn=$('button[type=submit]',f); btn.disabled=true;
  var err=$('[data-login-err]'); err.hidden=true;
  portal({action:'login',email:f.elements.email.value,password:f.elements.password.value}).then(function(x){ btn.disabled=false;
    if(x.s===200&&x.j.session){ f.elements.password.value=''; saveSession(x.j); open(); return; }
    if(x.s===429){ lock('Too many attempts. Please wait a few minutes and try again.'); return; }
    if(x.j.error==='password_not_set'){ lock('No password has been set for this account yet. Use the setup link you were sent, or ask Jubril for one.'); return; }
    if(x.s===401){ lock('Wrong email or password.'); return; }
    lock('Could not sign in just now. Try again.'); },function(){ btn.disabled=false; lock('Could not connect. Try again.'); }); });
$('[data-emergency-form]').addEventListener('submit',function(e){ e.preventDefault(); pw=this.elements.pw.value; this.elements.pw.value=''; open(); });
$$('[data-logout]').forEach(function(b){ b.addEventListener('click',function(){ lock(); }); });
function loadMe(){ return portal({action:'me'},true).then(function(x){ me=(x.s===200&&x.j.user)||null;
  $('[data-who]').textContent = me ? 'Signed in as '+me.name : '';
  $$('[data-owner-only]').forEach(function(el){ el.hidden = !(me && me.role==='owner'); }); }); }
function toast(msg){ if(window.TojaydToast) window.TojaydToast(msg); }
function naira(n){ return '₦'+Math.round(Number(n)||0).toLocaleString('en-GB'); }
function open(){ api('GET','?action=list').then(function(j){ sessionStorage.setItem(KEY,pw); show('[data-app]'); var sb=document.querySelector('[data-open-palette]'); if(sb) sb.hidden=false; rows(j.invites); loadMe(); },
  function(e){ if(e==='admin_not_configured'||e==='not_configured') lock('The portal is not set up on Vercel yet.'); else if(e==='auth') lock('Your session has ended. Please sign in again.'); else lock('Could not connect. Try again.'); }); }

/* ---- owner setup link by email ---- */
$('[data-owner-setup]').addEventListener('click',function(){ var btn=this, o=$('[data-owner-setup-out]'); btn.disabled=true; o.classList.remove('err'); o.textContent='Sending the setup link…';
  portal({action:'request_owner_setup'}).then(function(x){
    if(x.s===200&&x.j.ok){ o.textContent='Sent. The 30-minute setup link is in '+(x.j.sent_to||'the owner inbox')+'. Open it to choose your password.'; return; }
    btn.disabled=false; o.classList.add('err');
    if(x.s===429){ var m=Math.max(1,Math.ceil((x.j.retry_after||60)/60)); o.textContent='A setup link was sent recently. Check the inbox, or wait about '+m+' minute'+(m>1?'s':'')+' and try again.'; return; }
    o.textContent='The setup email could not be sent just now. Try again later, or use the owner emergency password.';
  },function(){ btn.disabled=false; o.classList.add('err'); o.textContent='Could not connect. Try again.'; }); });

/* ---- set password from a setup link ---- */
var setupToken='';
function setupError(msg){ var e=$('[data-setup-err]'); e.hidden=!msg; e.textContent=msg||''; }
function startSetup(token){ setupToken=token; show('[data-setup]');
  portal({action:'setup_info',token:token}).then(function(x){
    if(x.s===200&&x.j.ok){ $('[data-setup-who]').textContent='For '+x.j.name+' ('+x.j.email+'). Choose a password of at least 8 characters.'; $('[data-setup-email]').value=x.j.email; return; }
    $('[data-setup-form]').hidden=true; $('[data-setup-back]').hidden=false; $('[data-setup-who]').textContent='This setup link has expired or has already been used. Ask for a new one.';
  },function(){ setupError('Could not connect. Try again.'); }); }
$('[data-setup-form]').addEventListener('submit',function(e){ e.preventDefault(); var f=this, p1=f.elements.password.value, p2=f.elements.confirm.value;
  if(p1.length<8){ setupError('Use at least 8 characters.'); return; }
  if(p1!==p2){ setupError('The two passwords do not match.'); return; }
  setupError(''); var btn=$('button[type=submit]',f); btn.disabled=true;
  portal({action:'complete_setup',token:setupToken,password:p1}).then(function(x){ btn.disabled=false;
    if(x.s===200&&x.j.session){ f.reset(); setupToken=''; try{ history.replaceState(null,'',location.pathname); }catch(e){} saveSession(x.j); open(); return; }
    if(x.j.error==='password_too_short'){ setupError('Use at least 8 characters.'); return; }
    if(x.s===401){ f.hidden=true; $('[data-setup-back]').hidden=false; setupError('This setup link has expired or has already been used. Ask for a new one.'); return; }
    setupError('Could not save the password. Try again.'); },function(){ btn.disabled=false; setupError('Could not connect. Try again.'); }); });

/* ---- tabs ---- */
$$('[data-tab]').forEach(function(b){ b.addEventListener('click',function(){
  $$('[data-tab]').forEach(function(x){x.setAttribute('aria-pressed',String(x===b));});
  $$('[data-view]').forEach(function(v){v.hidden=v.getAttribute('data-view')!==b.getAttribute('data-tab');});
  if(b.getAttribute('data-tab')==='list') refresh(); if(b.getAttribute('data-tab')==='web') web(); if(b.getAttribute('data-tab')==='turnover') turnover(); if(b.getAttribute('data-tab')==='team') team(); if(b.getAttribute('data-tab')==='reviews') reviews();
  var more=$('.work > .tabs'); if(more) more.classList.remove('open');
  var moreBtn=$('[data-more-tabs]'); if(moreBtn) moreBtn.setAttribute('aria-pressed','false'); }); });

/* ---- website bookings ---- */
var WST={paid:'Paid',pending_payment:'Waiting to pay',payment_link:'Link sent',refund_due:'Refund due (not confirmed)'};
$('[data-testmail]').addEventListener('submit',function(e){ e.preventDefault(); var o=$('[data-testmail-out]'); o.hidden=false; o.textContent='Sending…';
  api('POST','',{action:'test_email',to:this.elements.to.value}).then(function(j){ o.textContent=j.ok?'Sent to '+j.to+' from '+j.from+'. Check the inbox (and spam).':'Not sent: '+j.error; },function(err){ if(err!=='auth') o.textContent='Not sent: '+err; }); });
$('[data-paylink]').addEventListener('submit',function(e){ e.preventDefault(); var f=this, o=$('[data-paylink-out]');
  var b={action:'paylink'}; ['stay','name','checkIn','checkOut','amountNgn','note'].forEach(function(k){b[k]=f.elements[k].value;});
  if(window.TojaydDates){ b.checkIn=TojaydDates.ukToIso(b.checkIn)||b.checkIn; b.checkOut=TojaydDates.ukToIso(b.checkOut)||b.checkOut; }
  api('POST','',b).then(function(j){ o.hidden=false; var draft=j.whatsappDraft||'';
    o.innerHTML='<p><b>Payment link:</b> <span style="word-break:break-all">'+esc(j.url)+'</span></p><p class="small">WhatsApp quote, ready to copy. Nothing is sent from this page.</p><pre class="quote-box">'+esc(draft)+'</pre><div class="acts"><button class="btn line" type="button" data-cp>Copy link</button><button class="btn" type="button" data-cq>Copy WhatsApp quote</button></div>';
    $('[data-cp]',o).onclick=function(){ navigator.clipboard&&navigator.clipboard.writeText(j.url); this.textContent='Copied'; toast('Copied'); };
    $('[data-cq]',o).onclick=function(){ navigator.clipboard&&navigator.clipboard.writeText(draft); this.textContent='Copied'; toast('Copied'); }; web(); },
    function(err){ if(err!=='auth'){ o.hidden=false; o.textContent='Could not create the link ('+err+'). Check the dates and amount.'; } }); });
function web(){ api('GET','?action=bookings').then(function(j){
  $('[data-cal]').textContent=j.calendar;
  $('[data-copy-cal]').onclick=function(){ navigator.clipboard&&navigator.clipboard.writeText(j.calendar); this.textContent='Copied'; toast('Copied'); };
  var tb=$('[data-web]');
  if(window.TojaydOps&&window.TojaydOps.cache) window.TojaydOps.cache.bookings=j.bookings||[];
  if(!j.bookings.length){ tb.innerHTML='<tr><td colspan="6">No website bookings yet.</td></tr>'; return; }
  tb.innerHTML=j.bookings.map(function(b){ return '<tr data-web-id="'+b.id+'" tabindex="0"><td>'+esc(b.pay_ref||'(link)')+(b.link_token&&b.status!=='paid'?'<br><span class="small" style="word-break:break-all">'+esc(location.origin+'/pay/?b='+b.link_token)+'</span>':'')+'</td><td>'+esc(b.guest_name)+'<br><span class="small">'+esc(b.email)+'<br>'+esc(b.phone)+'</span></td><td>'+esc(STAY[b.stay_option])+'</td>'+
    '<td class="hide-sm">'+day(b.check_in)+' to '+day(b.check_out)+'</td><td>'+esc(WST[b.status]||b.status)+(/TEST PRICE/.test(b.notes||'')?'<br><span class="small">TEST PRICE (preview)</span>':'')+(b.status==='refund_due'&&/CHECK:/.test(b.notes||'')?'<br><span class="small">Calendar feed down: check calendars, then confirm or refund</span>':'')+'</td>'+
    '<td class="hide-sm">'+naira(b.amount)+(b.paid_at?'<br><span class="small">'+when(b.paid_at)+'</span>':'')+'</td></tr>'; }).join('');
}); }
$('[data-web]')&&$('[data-web]').addEventListener('click',function(e){ var tr=e.target.closest('tr[data-web-id]'); if(tr&&window.TojaydOpenBooking) window.TojaydOpenBooking(+tr.getAttribute('data-web-id')); });
$('[data-web]')&&$('[data-web]').addEventListener('keydown',function(e){ var tr=e.target.closest('tr[data-web-id]'); if(tr&&e.key==='Enter'&&window.TojaydOpenBooking) window.TojaydOpenBooking(+tr.getAttribute('data-web-id')); });

/* ---- list ---- */
function refresh(){ return api('GET','?action=list').then(function(j){rows(j.invites);}); }
function rows(list){
  var tb=$('[data-rows]');
  if(!list.length){ tb.innerHTML='<tr><td colspan="6">No registrations yet. Use "New booking link" to send one.</td></tr>'; return; }
  tb.innerHTML=list.map(function(i){
    return '<tr data-id="'+i.id+'" tabindex="0"><td>TJ-'+i.id+'</td><td>'+esc(i.guest_name||i.guest_name_hint||'(not filled in)')+(i.long?'<br><span class="small">Long stay</span>':'')+(i.overlap_flag?'<br><span class="flag">Overlap: check</span>':'')+'</td><td>'+esc(STAY[i.stay_option])+'</td>'+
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
    if(d.overlap_flag) h+='<div class="card flag-card" role="status"><h3>Check for a double booking</h3><p>'+esc(d.overlap_note||'These dates overlap a booking that is already paid or confirmed.')+'</p>'+
      '<p class="small">Compare the dates with the website bookings tab and the platform calendars, then decide which stay stands.</p></div>';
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
    if(window.TojaydOpenDrawer) window.TojaydOpenDrawer('TJ-'+i.id, h);
    var drawer=document.querySelector('[data-drawer-body]');
    if(drawer) $$('[data-file]',drawer).forEach(loadThumb);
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

function onDetailClick(e){
  var c=e.target.closest('[data-copy]');
  if(c){ var t=c.getAttribute('data-copy'); (navigator.clipboard?navigator.clipboard.writeText(t):Promise.reject()).then(function(){c.textContent='Copied'; toast('Copied');},function(){window.prompt('Copy the link:',t);}); return; }
  var b=e.target.closest('[data-act]'); if(!b) return;
  var act=b.getAttribute('data-act'), id=+$('[data-detail]').getAttribute('data-current');
  var Q={countersign:'Countersign this agreement as '+OWNER+'? This marks the guest as checked.',delete_ids:'Delete the ID copies for this guest now? This cannot be undone.',cancel:'Cancel this link? The guest will no longer be able to use it, and any uploads are deleted.'};
  if(!confirm(Q[act])) return;
  b.disabled=true;
  api('POST','',{action:act,id:id,name:OWNER}).then(function(){ refresh(); detail(id); toast('Saved'); },function(err){ b.disabled=false; var e2=$('[data-act-err]')||document.querySelector('[data-drawer-body] [data-act-err]'); if(e2){ e2.hidden=false; e2.textContent='That did not work ('+err+').'; } toast('That did not work'); });
}
$('[data-detail]').addEventListener('click',onDetailClick);
document.querySelector('[data-drawer-body]')&&document.querySelector('[data-drawer-body]').addEventListener('click',onDetailClick);

/* ---- new link ---- */
$('[data-new]').addEventListener('submit',function(e){
  e.preventDefault(); var fm=this, out=$('[data-new-out]'), err=$('[data-new-err]'); err.hidden=true;
  var body={action:'create'}; ['stay','channel','agent','checkIn','checkOut','guestName','guestPhone','fee','deposit','payment'].forEach(function(k){body[k]=fm.elements[k].value.trim();});
  if(window.TojaydDates){ body.checkIn=TojaydDates.ukToIso(body.checkIn)||body.checkIn; body.checkOut=TojaydDates.ukToIso(body.checkOut)||body.checkOut; }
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
  (navigator.clipboard?navigator.clipboard.writeText(t):Promise.reject()).then(function(){c.textContent='Copied'; toast('Copied');},function(){window.prompt('Copy the link:',t);}); });

/* ---- guest reviews ---- */
var STAY_LABELS={entire:'Entire home',three:'3-Bedroom',two:'2-Bedroom',master:'Master suite'};
function photoStatusBadge(s){ var cls=s==='approved'?'rev-badge-approved':s==='rejected'?'rev-badge-rejected':'rev-badge-pending'; return '<span class="rev-badge '+cls+'">'+esc(s.charAt(0).toUpperCase()+s.slice(1))+'</span>'; }
function photoThumbHtml(p){
  var src='/api/admin/?action=review_photo&id='+Number(p.id);
  return '<span class="admin-photo-wrap">'+
    '<img src="'+src+'" alt="Guest photo" width="64" height="64" class="admin-photo-thumb" data-photo-enlarge="'+Number(p.id)+'" loading="lazy">'+
    photoStatusBadge(p.status)+
    (p.status!=='approved'?'<button class="btn" type="button" data-photo-approve="'+Number(p.id)+'">Approve</button>':'')+
    (p.status!=='rejected'?'<button class="btn line" type="button" data-photo-reject="'+Number(p.id)+'">Reject</button>':'')+
    '</span>';
}
function reviewStayControls(r){
  var verified=r.verified_stay===true||r.verified_stay==='t'||r.verified_stay==='true';
  var stayOpt=r.stay_option||'';
  return '<div class="admin-stay-controls">'+
    '<select class="admin-stay-sel" data-rev-stay-opt="'+Number(r.id)+'">'+
      '<option value=""'+(stayOpt===''?' selected':'')+'>—</option>'+
      Object.keys(STAY_LABELS).map(function(k){ return '<option value="'+k+'"'+(stayOpt===k?' selected':'')+'>'+STAY_LABELS[k]+'</option>'; }).join('')+
    '</select>'+
    '<label class="chk-line" style="margin-left:4px;white-space:nowrap"><input type="checkbox" data-rev-verified="'+Number(r.id)+'"'+(verified?' checked':'')+' style="margin-right:4px"> Verified stay</label>'+
    '</div>';
}
function reviews(){ var host=$('[data-reviews-admin]'); if(!host) return; host.innerHTML='<tr><td colspan="8">Loading…</td></tr>';
  api('GET','?action=reviews').then(function(j){
    var rows=j.reviews||[];
    if(!rows.length){ host.innerHTML='<tr><td colspan="8">No reviews yet.</td></tr>'; return; }
    host.innerHTML=rows.map(function(r){
      var consent=r.consent===true||r.consent==='t'||r.consent==='true';
      var approved=r.approved===true||r.approved==='t'||r.approved==='true';
      var approve=approved?'':('<button class="btn" type="button" data-review-approve="'+Number(r.id)+'"'+(consent?'':' disabled title="Guest must consent first"')+'>Approve</button>');
      var hide=approved?('<button class="btn line" type="button" data-review-hide="'+Number(r.id)+'">Hide</button>'):'';
      var photos=(r.photos||[]);
      var photoHtml=photos.length?('<div class="admin-photos">'+photos.map(photoThumbHtml).join('')+'</div>'):'';
      return '<tr><td>'+esc(r.name)+'<div class="small">'+esc(r.stay||'')+(r.stay_month?' · '+esc(r.stay_month):'')+'<br>'+esc(r.source||'')+'</div>'+reviewStayControls(r)+'</td><td>'+esc(r.rating)+(r.score_label?' · '+esc(r.score_label):'')+'</td><td>'+esc(r.text)+'</td><td class="hide-sm">'+esc(r.improve||'—')+'</td><td>'+(consent?'Yes':'No')+'</td><td>'+(approved?'On the website':'Waiting')+'</td><td>'+photoHtml+'</td><td class="acts">'+approve+hide+'</td></tr>';
    }).join('');
  },function(e){ if(e!=='auth') host.innerHTML='<tr><td colspan="8">Could not load reviews.</td></tr>'; });
}

/* ---- photo lightbox ---- */
var photoLBBlob='';
function closePhotoLB(){ var m=$('[data-photo-lb]'); if(!m) return; m.classList.remove('open'); setTimeout(function(){ if(m.parentNode) m.parentNode.removeChild(m); if(photoLBBlob){URL.revokeObjectURL(photoLBBlob);photoLBBlob='';} },210); document.removeEventListener('keydown',lbEsc); }
function lbEsc(e){ if(e.key==='Escape') closePhotoLB(); }
function openPhotoLB(id){ fetch('/api/admin/?action=review_photo&id='+encodeURIComponent(id),{headers:{'x-admin-key':pw}}).then(function(r){ if(r.status===401){lock('Your session has ended.');throw'auth';} if(!r.ok) throw 0; return r.blob(); }).then(function(blob){ photoLBBlob=URL.createObjectURL(blob); var m=document.createElement('div'); m.className='turn-modal'; m.setAttribute('data-photo-lb',''); m.innerHTML='<div class="turn-dialog" role="dialog" aria-modal="true" aria-label="Guest review photo"><button type="button" class="btn line turn-close">Close</button><img src="'+photoLBBlob+'" alt="Guest review photo" style="max-width:100%;max-height:70vh;display:block;margin:12px auto 0;border-radius:4px"></div>'; document.querySelector('.ad').appendChild(m); requestAnimationFrame(function(){ m.classList.add('open'); }); m.addEventListener('click',function(e){ if(e.target===m) closePhotoLB(); }); $('.turn-close',m).addEventListener('click',closePhotoLB); document.addEventListener('keydown',lbEsc); },function(e){ if(e!=='auth') alert('Could not load the photo.'); }); }

document.addEventListener('click',function(e){
  var a=e.target.closest('[data-review-approve]'), h=e.target.closest('[data-review-hide]');
  if(a||h){
    var id=Number((a||h).getAttribute(a?'data-review-approve':'data-review-hide'));
    api('POST','',{action:a?'review_approve':'review_hide',id:id}).then(function(){ reviews(); toast(a?'Review approved':'Review hidden'); },function(err){ if(err!=='auth') alert(err==='consent_required'?'This guest did not give permission to publish.':'Could not update the review.'); });
    return;
  }
  var pa=e.target.closest('[data-photo-approve]'), pr=e.target.closest('[data-photo-reject]');
  if(pa||pr){
    var pid=Number((pa||pr).getAttribute(pa?'data-photo-approve':'data-photo-reject'));
    api('POST','',{action:pa?'photo_approve':'photo_reject',id:pid}).then(function(){ reviews(); toast(pa?'Photo approved':'Photo rejected'); },function(err){ if(err!=='auth') alert('Could not update the photo.'); });
    return;
  }
  var el=e.target.closest('[data-photo-enlarge]');
  if(el){ openPhotoLB(Number(el.getAttribute('data-photo-enlarge'))); return; }
});

document.addEventListener('change',function(e){
  var sel=e.target.closest('[data-rev-stay-opt]');
  if(sel){
    var rid=Number(sel.getAttribute('data-rev-stay-opt'));
    var chk=document.querySelector('[data-rev-verified="'+rid+'"]');
    var verified=chk?chk.checked:undefined;
    api('POST','',{action:'review_set_verified',id:rid,stay_option:sel.value||null,verified:verified}).then(function(){ toast('Stay updated'); },function(err){ if(err!=='auth') alert('Could not update stay option.'); });
    return;
  }
  var vchk=e.target.closest('[data-rev-verified]');
  if(vchk){
    var rid2=Number(vchk.getAttribute('data-rev-verified'));
    var staySelEl=document.querySelector('[data-rev-stay-opt="'+rid2+'"]');
    var stayOpt=staySelEl?staySelEl.value||null:undefined;
    api('POST','',{action:'review_set_verified',id:rid2,verified:vchk.checked,stay_option:stayOpt}).then(function(){ toast('Stay updated'); },function(err){ if(err!=='auth') alert('Could not update verified stay.'); });
    return;
  }
});

/* ---- turnover comparison ---- */
var turnoverBlob='';
var TURN_COUNTS=[['keys_remotes','Keys & remotes'],['plates_glasses','Plates, bowls, mugs & glasses'],['cutlery','Cutlery'],['bath_towels','Bath towels'],['hand_towels','Hand towels']];
function turnover(){ var host=$('[data-turnover]'); host.innerHTML='<div class="card">Loading turnover checks…</div>';
  api('GET','?action=turnover').then(function(j){ if(!j.stays.length){host.innerHTML='<div class="card">No turnover checks yet.</div>';return;} host.innerHTML=j.stays.map(renderStay).join(''); },function(e){ if(e!=='auth') host.innerHTML='<div class="card err">Could not load turnover checks.</div>'; }); }
function nTick(c){ return Object.keys(c||{}).filter(function(k){return c[k]===true;}).length; }
function statusStay(s){ if(s.before&&s.after&&(s.count_diffs.length||s.regressed_items.length||s.before.notes||s.after.notes||s.before.has_photo||s.after.has_photo))return'Flagged differences';if(s.before&&s.after)return'Ready to review';if(s.before)return'Awaiting after check-out';return'Awaiting before arrival'; }
function renderSide(r,title){ if(!r)return'<section class="turn-side"><h4>'+title+'</h4><p class="small">No check submitted yet.</p></section>';
 var counts='<div class="turn-counts">'+TURN_COUNTS.map(function(c){return'<span>'+esc(c[1])+': <b>'+esc(r.counts&&r.counts[c[0]]!=null?r.counts[c[0]]:0)+'</b></span>';}).join('')+'</div>';
 return'<section class="turn-side"><h4>'+title+'</h4><p><b>Checked by:</b> '+esc(r.checked_by)+'</p><p><b>Checked:</b> '+esc(when(r.created_at))+'</p><p><b>Checklist:</b> '+nTick(r.checklist)+'/31</p>'+counts+'<p><b>60-second video:</b> '+(r.video_sent?'Sent':'Not sent')+'</p><p><b>Notes:</b> '+esc(r.notes||'None')+'</p>'+(r.has_photo?'<button type="button" class="btn line" data-turn-photo="'+Number(r.id)+'">View damage photo</button>':'')+'</section>'; }
function renderStay(s){ var flagged=!!(s.count_diffs.length||s.regressed_items.length||(s.before&&s.before.notes)||(s.after&&s.after.notes)||(s.before&&s.before.has_photo)||(s.after&&s.after.has_photo));
 var diff='';if(flagged){var bits=[];s.count_diffs.forEach(function(d){bits.push(esc(d.label)+': '+esc(d.before)+' to '+esc(d.after)+' ('+(d.diff>0?'+':'')+esc(d.diff)+')');});s.regressed_items.forEach(function(i){bits.push('Unchecked after check-out: '+esc(i.label));});[s.before,s.after].forEach(function(r){if(r&&r.notes)bits.push('Notes attached: '+esc(r.notes));if(r&&r.has_photo)bits.push('Damage photo attached');});diff='<div class="diff"><b>Deposit review</b><ul>'+bits.map(function(x){return'<li>'+x+'</li>';}).join('')+'</ul></div>';}
 return'<article class="card"><div class="top"><div><h3>'+esc(s.guest_name)+'</h3><p>'+esc(s.stay_dates)+' · '+esc(s.rooms_booked)+'</p></div><span class="turn-status">'+statusStay(s)+'</span></div>'+diff+'<div class="turn-grid">'+renderSide(s.before,'Before arrival')+renderSide(s.after,'After check-out')+'</div></article>'; }
function closeTurnModal(){var modal=$('[data-turn-modal]');if(!modal)return;modal.classList.remove('open');setTimeout(function(){if(modal.parentNode)modal.parentNode.removeChild(modal);if(turnoverBlob){URL.revokeObjectURL(turnoverBlob);turnoverBlob='';}},210);document.removeEventListener('keydown',turnEsc);}
function turnEsc(e){if(e.key==='Escape')closeTurnModal();}
function viewTurnPhoto(id){fetch('/api/admin/?action=turnover_photo&id='+encodeURIComponent(id),{headers:{'x-admin-key':pw}}).then(function(r){if(r.status===401){lock('Your session has ended. Please sign in again.');throw'auth';}if(!r.ok)throw 0;return r.blob();}).then(function(blob){turnoverBlob=URL.createObjectURL(blob);var modal=document.createElement('div');modal.className='turn-modal';modal.setAttribute('data-turn-modal','');modal.innerHTML='<div class="turn-dialog" role="dialog" aria-modal="true" aria-label="Turnover damage photo"><button type="button" class="btn line turn-close">Close</button><img src="'+turnoverBlob+'" alt="Turnover damage or missing item"></div>';document.querySelector('.ad').appendChild(modal);requestAnimationFrame(function(){modal.classList.add('open');});modal.addEventListener('click',function(e){if(e.target===modal)closeTurnModal();});$('.turn-close',modal).addEventListener('click',closeTurnModal);document.addEventListener('keydown',turnEsc);},function(e){if(e!=='auth')alert('Could not load the turnover photo.');});}
$('[data-turnover]').addEventListener('click',function(e){var b=e.target.closest('[data-turn-photo]');if(b)viewTurnPhoto(Number(b.dataset.turnPhoto));});

/* ---- team (owner only) ---- */
var ROLE={owner:'Owner',ops:'Operations',staff:'Staff'};
function team(){ return portal({action:'team_list'},true).then(function(x){ var tb=$('[data-team]');
  if(x.s!==200){ tb.innerHTML='<tr><td colspan="6">Could not load the team.</td></tr>'; return; }
  tb.innerHTML=x.j.users.map(function(u){ var owner=u.role==='owner';
    return '<tr data-uid="'+u.id+'"><td>'+esc(u.name)+'</td><td>'+esc(u.email)+'</td><td>'+esc(ROLE[u.role]||u.role)+'</td><td>'+(u.active?(u.has_password?'Active':'Password not set yet'):'Switched off')+'</td><td class="hide-sm">'+esc(u.last_login_at?when(u.last_login_at):'Never')+'</td><td><div class="team-acts">'+
      (u.active?'<button type="button" class="btn line" data-team-link="'+u.id+'" data-name="'+esc(u.name)+'">'+(u.has_password?'Copy reset link':'Copy setup link')+'</button>':'')+
      (owner?'':'<button type="button" class="btn line" data-team-active="'+u.id+'" data-to="'+(u.active?'0':'1')+'">'+(u.active?'Switch off':'Switch on')+'</button>')+'</div></td></tr>'; }).join('');
}); }
function showSetupLink(name,url){ var box=$('[data-setup-link]'); box.hidden=false; $('[data-setup-link-who]').textContent='One-time setup link for '+name+'. It works for 7 days. Send it on WhatsApp; do not share it anywhere else.';
  $('[data-setup-link-url]').textContent=url; var c=$('[data-copy-setup]'); c.textContent='Copy setup link';
  c.onclick=function(){ if(navigator.clipboard) navigator.clipboard.writeText(url).then(function(){ c.textContent='Copied'; },function(){ c.textContent='Press and hold the link to copy'; }); };
  if(navigator.clipboard) navigator.clipboard.writeText(url).then(function(){ c.textContent='Copied'; },function(){});
  box.scrollIntoView({behavior:'smooth',block:'nearest'}); }
$('[data-team]').addEventListener('click',function(e){ var b=e.target.closest('button'); if(!b) return;
  if(b.dataset.teamLink){ b.disabled=true; portal({action:'team_setup_link',id:Number(b.dataset.teamLink)},true).then(function(x){ b.disabled=false; if(x.s===200) showSetupLink(b.dataset.name,x.j.setup_url); else alert('Could not create the setup link.'); }); }
  if(b.dataset.teamActive){ var to=b.dataset.to==='1'; if(!to && !confirm('Switch off this account? They will not be able to sign in.')) return;
    portal({action:'team_set_active',id:Number(b.dataset.teamActive),active:to},true).then(function(){ team(); }); } });
$('[data-team-add]').addEventListener('submit',function(e){ e.preventDefault(); var f=this, err=$('[data-team-err]'); err.hidden=true;
  portal({action:'team_add',name:f.elements.name.value,email:f.elements.email.value,role:f.elements.role.value},true).then(function(x){
    if(x.s===200){ showSetupLink(x.j.user.name,x.j.setup_url); f.reset(); team(); return; }
    err.hidden=false; err.textContent = x.j.error==='email_exists' ? 'That email already has an account.' : x.j.error==='bad_email' ? 'Enter a valid email address.' : 'Could not add this person.'; }); });

/* ---- start ---- */
(function(){
  var m=/[?&]setup=([^&#]+)/.exec(location.search);
  if(m){ var t=''; try{ t=decodeURIComponent(m[1]); }catch(e){} startSetup(t); return; }
  if(/[?&]ml=/.test(location.search)){
    var mm=/[?&]ml=([^&#]+)/.exec(location.search), token=''; try{ token=decodeURIComponent(mm[1]); }catch(e){}
    fetch('/api/portal-login/?action=verify&format=json&token='+encodeURIComponent(token))
      .then(function(r){ return r.json().catch(function(){return {};}).then(function(j){ if(!r.ok||!j.session) throw 0; return j; }); })
      .then(function(j){ saveSession(j); try{ history.replaceState(null,'',location.pathname); }catch(e){} open(); },
        function(){ lock('That sign-in link has expired. Please sign in with your email and password.'); try{ history.replaceState(null,'',location.pathname); }catch(e){} });
    return;
  }
  if(pw) open();
})();
})();
