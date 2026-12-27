/* Guest review form: stars, short notes, consent. Talks to /api/reviews/. */
(function(){
'use strict';
var $=function(s,r){return (r||document).querySelector(s)};
var form=$('[data-review-form]'), thanks=$('[data-thanks]'), follow=$('[data-thanks-follow]'), google=$('[data-thanks-google]');
var err=$('[data-review-err]'), stars=Array.prototype.slice.call(document.querySelectorAll('[data-star]'));
var ratingInput=form.elements.rating, nameInput=form.elements.name;
var GOOGLE='https://search.google.com/local/writereview?placeid=ChIJCxTGGy_1OxARDAwgCqNXuPI';

function setRating(n){
  n=Number(n)||0;
  if(n<1){
    ratingInput.value='';
    stars.forEach(function(b,i){
      b.setAttribute('aria-checked','false');
      b.classList.remove('is-on');
      b.tabIndex=i===0?0:-1;
    });
    return;
  }
  n=Math.max(1,Math.min(5,n));
  ratingInput.value=String(n);
  stars.forEach(function(b){
    var v=Number(b.getAttribute('data-star'));
    b.setAttribute('aria-checked', v===n ? 'true' : 'false');
    b.classList.toggle('is-on', v<=n);
    b.tabIndex = v===n ? 0 : -1;
  });
}
stars.forEach(function(b){
  b.addEventListener('click',function(){ setRating(b.getAttribute('data-star')); });
  b.addEventListener('keydown',function(e){
    var cur=Number(ratingInput.value)||1;
    if(e.key==='ArrowRight'||e.key==='ArrowUp'){ e.preventDefault(); setRating(cur===5?5:cur+1); stars[Number(ratingInput.value)-1].focus(); }
    if(e.key==='ArrowLeft'||e.key==='ArrowDown'){ e.preventDefault(); setRating(cur<=1?1:cur-1); stars[Number(ratingInput.value)-1].focus(); }
    if(e.key==='Home'){ e.preventDefault(); setRating(1); stars[0].focus(); }
    if(e.key==='End'){ e.preventDefault(); setRating(5); stars[4].focus(); }
  });
});
setRating(0);

try{
  var pre=new URLSearchParams(location.search).get('name')||'';
  pre=pre.replace(/[^\p{L}\p{M}' -]/gu,'').trim().split(/\s+/)[0]||'';
  if(pre) nameInput.value=pre.slice(0,40);
}catch(e){}

var month=form.elements.stay_month;
if(month && !month.value){
  var d=new Date();
  month.max=d.toISOString().slice(0,7);
}

function showError(msg){ err.hidden=!msg; err.textContent=msg||''; }

function showThanks(kind){
  form.hidden=true;
  $('[data-review-intro]').hidden=true;
  thanks.hidden=false;
  var isGoogle=kind==='google';
  google.hidden=!isGoogle;
  follow.hidden=isGoogle;
  if(isGoogle){
    $('[data-google-btn]').href=GOOGLE;
    $('[data-thanks-h]').textContent='Thank you';
    $('[data-thanks-p]').textContent='Your review is with us. If you would like to share it more widely, you can also post it on Google.';
  } else {
    $('[data-thanks-h]').textContent='Thank you';
    $('[data-thanks-p]').textContent='Thank you for telling us. Jubril will personally follow up.';
  }
  thanks.focus();
}

form.addEventListener('submit',function(e){
  e.preventDefault();
  showError('');
  var rating=Number(ratingInput.value);
  var text=String(form.elements.text.value||'').trim();
  var name=String(nameInput.value||'').trim();
  var stay=String(form.elements.stay_month.value||'');
  if(!rating){ showError('Please choose a star rating.'); stars[0].focus(); return; }
  if(text.length<8){ showError('Please write a short note about what you loved.'); form.elements.text.focus(); return; }
  if(!name){ showError('Please add your first name.'); nameInput.focus(); return; }
  if(!stay){ showError('Please choose the month of your stay.'); form.elements.stay_month.focus(); return; }
  var btn=$('button[type=submit]',form); btn.disabled=true;
  fetch('/api/reviews/',{
    method:'POST',
    headers:{'Content-Type':'application/json'},
    body:JSON.stringify({
      name:name,
      rating:rating,
      text:text,
      improve:String(form.elements.improve.value||'').trim(),
      stay_month:stay,
      consent:!!form.elements.consent.checked,
      company_website:String(form.elements.company_website.value||'')
    })
  }).then(function(r){ return r.json().catch(function(){return {};}).then(function(j){ return {ok:r.ok,status:r.status,j:j}; }); })
    .then(function(x){
      btn.disabled=false;
      if(x.status===429){ showError('Please wait a little before sending another review.'); return; }
      if(!x.ok){ showError('Could not send your review just now. Please try again, or message us on WhatsApp.'); return; }
      showThanks(x.j.thankYou || (rating>=4?'google':'followup'));
    },function(){ btn.disabled=false; showError('Could not connect. Please try again.'); });
});
})();
