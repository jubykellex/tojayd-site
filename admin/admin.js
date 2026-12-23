/* Tojayd owner page: booking links, registrations, ID review, countersigning. Talks to /api/admin/ with the owner password. */
(function(){
'use strict';
var $=function(s,r){return (r||document).querySelector(s)}, $$=function(s,r){return Array.prototype.slice.call((r||document).querySelectorAll(s))};
var esc=function(t){return String(t==null?'':t).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');};
var KEY='tojayd_admin', EXP='tojayd_admin_exp', pw=sessionStorage.getItem(KEY)||'', blobUrls=[];
// An email sign-in session key (starts ms.) lasts 12 hours.
if(pw.indexOf('ms.')===0 && Number(sessionStorage.getItem(EXP)||0)<Date.now()){ sessionStorage.removeItem(KEY); sessionStorage.removeItem(EXP); pw=''; }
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
function lock(msg){ pw=''; sessionStorage.removeItem(KEY); sessionStorage.removeItem(EXP); $('[data-app]').hidden=true; $('[data-login]').hidden=false;
  var e=$('[data-login-err]'); e.hidden=!msg; e.textContent=msg||''; }
$('[data-login-form]').addEventListener('submit',function(e){ e.preventDefault(); pw=this.elements.pw.value; this.elements.pw.value=''; open(); });
$('[data-logout]').addEventListener('click',function(){ lock(); });
function open(){ api('GET','?action=list').then(function(j){ sessionStorage.setItem(KEY,pw); $('[data-login]').hidden=true; $('[data-app]').hidden=false; rows(j.invites); },
  function(e){ if(e==='admin_not_configured'||e==='not_configured') lock('The admin password or database is not set up on Vercel yet.'); else if(e!=='auth') lock('Could not connect. Try again.'); }); }

/* ---- tabs ---- */
$$('[data-tab]').forEach(function(b){ b.addEventListener('click',function(){
  $$('[data-tab]').forEach(function(x){x.setAttribute('aria-pressed',String(x===b));});
  $$('[data-view]').forEach(function(v){v.hidden=v.getAttribute('data-view')!==b.getAttribute('data-tab');});
  if(b.getAttribute('data-tab')==='list') refresh(); if(b.getAttribute('data-tab')==='web') web(); if(b.getAttribute('data-tab')==='turnover') turnover(); }); });

/* ---- website bookings ---- */
var WST={paid:'Paid',pending_payment:'Waiting to pay',payment_link:'Link sent',refund_due:'Refund due (not confirmed)'};
$('[data-testmail]').addEventListener('submit',function(e){ e.preventDefault(); var o=$('[data-testmail-out]'); o.hidden=false; o.textContent='Sending…';
  api('POST','',{action:'test_email',to:this.elements.to.value}).then(function(j){ o.textContent=j.ok?'Sent to '+j.to+' from '+j.from+'. Check the inbox (and spam).':'Not sent: '+j.error; },function(err){ if(err!=='auth') o.textContent='Not sent: '+err; }); });
$('[data-paylink]').addEventListener('submit',function(e){ e.preventDefault(); var f=this, o=$('[data-paylink-out]');
  var b={action:'paylink'}; ['stay','name','checkIn','checkOut','amountNgn','note'].forEach(function(k){b[k]=f.elements[k].value;});
  api('POST','',b).then(function(j){ o.hidden=false; o.innerHTML='<b>Payment link:</b> <span style="word-break:break-all">'+esc(j.url)+'</span><br><button class="btn line" type="button" data-cp>Copy link</button>';
    $('[data-cp]',o).onclick=function(){ navigator.clipboard&&navigator.clipboard.writeText(j.url); this.textContent='Copied'; }; web(); },
    function(err){ if(err!=='auth'){ o.hidden=false; o.textContent='Could not create the link ('+err+'). Check the dates and amount.'; } }); });
function web(){ api('GET','?action=bookings').then(function(j){
  $('[data-cal]').textContent=j.calendar;
  $('[data-copy-cal]').onclick=function(){ navigator.clipboard&&navigator.clipboard.writeText(j.calendar); this.textContent='Copied'; };
  var tb=$('[data-web]');
  if(!j.bookings.length){ tb.innerHTML='<tr><td colspan="6">No website bookings yet.</td></tr>'; return; }
  tb.innerHTML=j.bookings.map(function(b){ return '<tr><td>'+esc(b.pay_ref||'(link)')+(b.link_token&&b.status!=='paid'?'<br><span class="small" style="word-break:break-all">'+esc(location.origin+'/pay/?b='+b.link_token)+'</span>':'')+'</td><td>'+esc(b.guest_name)+'<br><span class="small">'+esc(b.email)+'<br>'+esc(b.phone)+'</span></td><td>'+esc(STAY[b.stay_option])+'</td>'+
    '<td class="hide-sm">'+day(b.check_in)+' to '+day(b.check_out)+'</td><td>'+esc(WST[b.status]||b.status)+(/TEST PRICE/.test(b.notes||'')?'<br><span class="small">TEST PRICE (preview)</span>':'')+(b.status==='refund_due'&&/CHECK:/.test(b.notes||'')?'<br><span class="small">Calendar feed down: check calendars, then confirm or refund</span>':'')+'</td>'+
    '<td class="hide-sm">₦'+Number(b.amount).toLocaleString('en-GB')+(b.paid_at?'<br><span class="small">'+when(b.paid_at)+'</span>':'')+'</td></tr>'; }).join('');
}); }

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
 var diff='';if(flagged){var bits=[];s.count_diffs.forEach(function(d){bits.push(esc(d.label)+': '+esc(d.before)+' → '+esc(d.after)+' ('+(d.diff>0?'+':'')+esc(d.diff)+')');});s.regressed_items.forEach(function(i){bits.push('Unchecked after check-out: '+esc(i.label));});[s.before,s.after].forEach(function(r){if(r&&r.notes)bits.push('Notes attached: '+esc(r.notes));if(r&&r.has_photo)bits.push('Damage photo attached');});diff='<div class="diff"><b>Deposit review</b><ul>'+bits.map(function(x){return'<li>'+x+'</li>';}).join('')+'</ul></div>';}
 return'<article class="card"><div class="top"><div><h3>'+esc(s.guest_name)+'</h3><p>'+esc(s.stay_dates)+' · '+esc(s.rooms_booked)+'</p></div><span class="turn-status">'+statusStay(s)+'</span></div>'+diff+'<div class="turn-grid">'+renderSide(s.before,'Before arrival')+renderSide(s.after,'After check-out')+'</div></article>'; }
function closeTurnModal(){var modal=$('[data-turn-modal]');if(!modal)return;modal.classList.remove('open');setTimeout(function(){if(modal.parentNode)modal.parentNode.removeChild(modal);if(turnoverBlob){URL.revokeObjectURL(turnoverBlob);turnoverBlob='';}},210);document.removeEventListener('keydown',turnEsc);}
function turnEsc(e){if(e.key==='Escape')closeTurnModal();}
function viewTurnPhoto(id){fetch('/api/admin/?action=turnover_photo&id='+encodeURIComponent(id),{headers:{'x-admin-key':pw}}).then(function(r){if(r.status===401){lock('Wrong password.');throw'auth';}if(!r.ok)throw 0;return r.blob();}).then(function(blob){turnoverBlob=URL.createObjectURL(blob);var modal=document.createElement('div');modal.className='turn-modal';modal.setAttribute('data-turn-modal','');modal.innerHTML='<div class="turn-dialog" role="dialog" aria-modal="true" aria-label="Turnover damage photo"><button type="button" class="btn line turn-close">Close</button><img src="'+turnoverBlob+'" alt="Turnover damage or missing item"></div>';document.querySelector('.ad').appendChild(modal);requestAnimationFrame(function(){modal.classList.add('open');});modal.addEventListener('click',function(e){if(e.target===modal)closeTurnModal();});$('.turn-close',modal).addEventListener('click',closeTurnModal);document.addEventListener('keydown',turnEsc);},function(e){if(e!=='auth')alert('Could not load the turnover photo.');});}
$('[data-turnover]').addEventListener('click',function(e){var b=e.target.closest('[data-turn-photo]');if(b)viewTurnPhoto(Number(b.dataset.turnPhoto));});

/* ---- email sign-in link ---- */
function magicOut(msg,isErr){ var o=$('[data-magic-out]'); o.textContent=msg; o.classList.toggle('err',!!isErr); }
$('[data-magic-send]').addEventListener('click',function(){
  var b=this; b.disabled=true; magicOut('Sending the sign-in link…');
  fetch('/api/portal-login/',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'})
    .then(function(r){ return r.json().catch(function(){return {};}).then(function(j){ return {s:r.status,j:j}; }); })
    .then(function(x){
      if(x.s===200&&x.j.ok){ magicOut('Sent. Open the Tojayd inbox (tojaydlagos@gmail.com) and tap "Open the portal". The link works for 15 minutes.'); return; }
      b.disabled=false;
      if(x.s===429){ var m=Math.max(1,Math.ceil((x.j.retry_after||60)/60)); magicOut('A link was sent recently. Please wait about '+m+' minute'+(m>1?'s':'')+' and check the inbox, or sign in with the password.',true); return; }
      if(x.j.error==='email_not_configured'||x.j.error==='admin_not_configured'){ magicOut('Email sign-in is not set up yet. Please sign in with the password.',true); return; }
      if(x.j.error==='email_failed'){ magicOut('The email could not be sent just now. Try again, or sign in with the password.',true); return; }
      magicOut('Could not send the link. Try again, or sign in with the password.',true);
    },function(){ b.disabled=false; magicOut('Could not connect. Try again, or sign in with the password.',true); });
});
function linkFailed(msg){ magicOut(msg,true); try{ history.replaceState(null,'',location.pathname); }catch(e){} }
(function(){
  if(/[?&]ml_error=1/.test(location.search)){ linkFailed('That sign-in link has expired or is not valid. Send a new one below.'); return; }
  var m=/[?&]ml=([^&#]+)/.exec(location.search);
  if(m){
    var token=''; try{ token=decodeURIComponent(m[1]); }catch(e){}
    magicOut('Signing you in…');
    fetch('/api/portal-login/?action=verify&format=json&token='+encodeURIComponent(token))
      .then(function(r){ return r.json().catch(function(){return {};}).then(function(j){ if(!r.ok||!j.session) throw (j.error||'bad'); return j; }); })
      .then(function(j){ pw=j.session; sessionStorage.setItem(KEY,pw); sessionStorage.setItem(EXP,String(j.expires_at||0));
        try{ history.replaceState(null,'',location.pathname); }catch(e){} open(); },
        function(e){ linkFailed(e==='link_invalid_or_expired'?'That sign-in link has expired or is not valid. Send a new one below.':'Could not use that sign-in link. Send a new one below.'); });
    return;
  }
  if(pw) open();
})();
})();
