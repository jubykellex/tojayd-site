/* Guest review form: stars, notes, stay size, photo upload, consent. Talks to /api/reviews/. */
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

/* ---- URL prefill: ?name= and ?stay= ---- */
try{
  var params=new URLSearchParams(location.search);
  var pre=params.get('name')||'';
  pre=pre.replace(/[^\p{L}\p{M}' -]/gu,'').trim().split(/\s+/)[0]||'';
  if(pre) nameInput.value=pre.slice(0,40);

  var stayParam=params.get('stay')||'';
  if(stayParam){
    var stayMap={entire:'entire',three:'three','3':'three','3bed':'three','3bedroom':'three',
      two:'two','2':'two','2bed':'two','2bedroom':'two',master:'master'};
    var mapped=stayMap[stayParam.toLowerCase().replace(/\s|-/g,'')];
    if(mapped&&form.elements.stay_option){ form.elements.stay_option.value=mapped; }
  }
}catch(e){}

var month=form.elements.stay_month;
if(month && !month.value){
  var d=new Date();
  month.max=d.toISOString().slice(0,7);
}

function showError(msg){ err.hidden=!msg; err.textContent=msg||''; }

/* ---- Photo picker ---- */
var MAX_PHOTOS=3, MAX_BYTES=1572864; /* 1.5 MB decoded */
var photos=[]; /* [{dataUrl, mime, width, height, size}] */
var dropZone=$('[data-photo-drop]');
var photoInput=$('[data-photo-input]');
var thumbs=$('[data-photo-thumbs]');
var countEl=$('[data-photo-count]');
var photoErr=$('[data-photo-err]');

function photoError(msg){ if(photoErr){ photoErr.hidden=!msg; photoErr.textContent=msg||''; } }

function updateCount(){
  if(countEl) countEl.textContent=photos.length+' of '+MAX_PHOTOS+' photos';
  if(dropZone) dropZone.style.display=(photos.length>=MAX_PHOTOS?'none':'');
  if(photoInput) photoInput.disabled=(photos.length>=MAX_PHOTOS);
}

function resizeAndEncode(file, done){
  var reader=new FileReader();
  reader.onload=function(ev){
    var img=new Image();
    img.onload=function(){
      var MAX=1600;
      var w=img.width, h=img.height;
      if(w>MAX||h>MAX){
        var ratio=Math.min(MAX/w,MAX/h);
        w=Math.round(w*ratio); h=Math.round(h*ratio);
      }
      var canvas=document.createElement('canvas');
      canvas.width=w; canvas.height=h;
      var ctx=canvas.getContext('2d');
      ctx.drawImage(img,0,0,w,h);
      var mime='image/jpeg';
      var dataUrl=canvas.toDataURL(mime,0.82);
      var b64=dataUrl.split(',')[1]||'';
      var size=Math.round(b64.length*0.75);
      done(null,{dataUrl:dataUrl,mime:mime,width:w,height:h,size:size});
    };
    img.onerror=function(){ done('Could not read that image.'); };
    img.src=ev.target.result;
  };
  reader.onerror=function(){ done('Could not read that file.'); };
  reader.readAsDataURL(file);
}

function addThumb(ph, idx){
  var item=document.createElement('div');
  item.className='photo-thumb-item'; item.setAttribute('role','listitem');
  var img=document.createElement('img');
  img.src=ph.dataUrl; img.alt='Photo '+(idx+1);
  img.width=80; img.height=80;
  var rm=document.createElement('button');
  rm.type='button'; rm.className='photo-remove'; rm.setAttribute('aria-label','Remove photo '+(idx+1));
  rm.textContent='×';
  rm.addEventListener('click',function(){ photos.splice(idx,1); renderThumbs(); });
  item.appendChild(img); item.appendChild(rm);
  return item;
}

function renderThumbs(){
  if(!thumbs) return;
  thumbs.innerHTML='';
  photos.forEach(function(ph,i){ thumbs.appendChild(addThumb(ph,i)); });
  updateCount();
}

function processFiles(files){
  photoError('');
  var allowed=['image/jpeg','image/png','image/webp'];
  var pending=Array.prototype.filter.call(files,function(f){ return allowed.indexOf(f.type)!==-1; });
  var rejected=files.length-pending.length;
  if(rejected>0) photoError('Only JPEG, PNG or WebP photos are accepted.');
  var room=MAX_PHOTOS-photos.length;
  if(pending.length>room){ photoError('You can add up to '+MAX_PHOTOS+' photos.'); pending=pending.slice(0,room); }
  if(!pending.length) return;
  var done=0;
  pending.forEach(function(f){
    resizeAndEncode(f,function(e,ph){
      done++;
      if(e){ photoError(e); }
      else if(ph.size>MAX_BYTES){ photoError('Each photo must be under 1.5 MB after resizing.'); }
      else{ photos.push(ph); }
      if(done===pending.length) renderThumbs();
    });
  });
}

if(dropZone){
  dropZone.addEventListener('click',function(e){
    if(e.target!==photoInput) photoInput.click();
  });
  dropZone.addEventListener('keydown',function(e){
    if(e.key===' '||e.key==='Enter'){ e.preventDefault(); photoInput.click(); }
  });
  dropZone.addEventListener('dragover',function(e){ e.preventDefault(); dropZone.classList.add('drag-over'); });
  dropZone.addEventListener('dragleave',function(){ dropZone.classList.remove('drag-over'); });
  dropZone.addEventListener('drop',function(e){
    e.preventDefault(); dropZone.classList.remove('drag-over');
    if(e.dataTransfer&&e.dataTransfer.files) processFiles(e.dataTransfer.files);
  });
}
if(photoInput){
  photoInput.addEventListener('change',function(){
    if(photoInput.files&&photoInput.files.length) processFiles(photoInput.files);
    photoInput.value='';
  });
}
updateCount();

function showError(msg){ err.hidden=!msg; err.textContent=msg||''; }

/* ---- Thank-you screen ---- */
var reviewTextForCopy='';

function showThanks(kind, reviewText){
  form.hidden=true;
  $('[data-review-intro]').hidden=true;
  thanks.hidden=false;
  var isGoogle=kind==='google';
  google.hidden=!isGoogle;
  follow.hidden=isGoogle;
  if(isGoogle){
    $('[data-thanks-h]').textContent='Thank you';
    $('[data-thanks-p]').textContent='Your review is with us. If you would like to share it more widely, you can also post it on Google.';
    if(reviewText){
      reviewTextForCopy=reviewText;
      var previewEl=$('[data-thanks-preview]');
      var textEl=$('[data-thanks-text]');
      if(previewEl) previewEl.hidden=false;
      if(textEl) textEl.textContent=reviewText;
    }
  } else {
    $('[data-thanks-h]').textContent='Thank you';
    $('[data-thanks-p]').textContent='Thank you for telling us. Jubril will personally follow up.';
  }
  thanks.focus();
}

/* ---- Copy & share on Google ---- */
function copyAndShare(){
  var confirmEl=$('[data-copy-confirm]');
  function copied(){
    if(confirmEl){ confirmEl.hidden=false; setTimeout(function(){ confirmEl.hidden=true; },4000); }
  }
  if(navigator.clipboard&&navigator.clipboard.writeText){
    navigator.clipboard.writeText(reviewTextForCopy).then(copied,function(){ legacyCopy(); });
  } else { legacyCopy(); }
  window.open(GOOGLE,'_blank','noopener');
}

/* Confirmation shown after copying: "Review copied — paste it into Google Reviews" */
function legacyCopy(){
  try{
    var ta=document.createElement('textarea');
    ta.value=reviewTextForCopy; ta.style.position='fixed'; ta.style.opacity='0';
    document.body.appendChild(ta); ta.focus(); ta.select();
    document.execCommand('copy');
    document.body.removeChild(ta);
    var confirmEl=$('[data-copy-confirm]');
    if(confirmEl){ confirmEl.hidden=false; setTimeout(function(){ confirmEl.hidden=true; },4000); }
  }catch(x){}
}

function copyOnly(){
  if(navigator.clipboard&&navigator.clipboard.writeText){
    navigator.clipboard.writeText(reviewTextForCopy).catch(function(){ legacyCopy(); });
  } else { legacyCopy(); }
  var confirmEl=$('[data-copy-confirm]');
  if(confirmEl){ confirmEl.hidden=false; setTimeout(function(){ confirmEl.hidden=true; },4000); }
}

var copyShareBtn=$('[data-copy-share-btn]');
var copyOnlyBtn=$('[data-copy-only-btn]');
if(copyShareBtn) copyShareBtn.addEventListener('click',copyAndShare);
if(copyOnlyBtn) copyOnlyBtn.addEventListener('click',copyOnly);

/* ---- Form submit ---- */
form.addEventListener('submit',function(e){
  e.preventDefault();
  showError('');
  var rating=Number(ratingInput.value);
  var text=String(form.elements.text.value||'').trim();
  var name=String(nameInput.value||'').trim();
  var stay=String(form.elements.stay_month.value||'');
  var stayOption=form.elements.stay_option?String(form.elements.stay_option.value||''):'';
  if(!rating){ showError('Please choose a star rating.'); stars[0].focus(); return; }
  if(text.length<8){ showError('Please write a short note about what you loved.'); form.elements.text.focus(); return; }
  if(!name){ showError('Please add your first name.'); nameInput.focus(); return; }
  if(!stay){ showError('Please choose the month of your stay.'); form.elements.stay_month.focus(); return; }
  var btn=$('button[type=submit]',form); btn.disabled=true;
  var payload={
    name:name,
    rating:rating,
    text:text,
    improve:String(form.elements.improve.value||'').trim(),
    stay_month:stay,
    stay_option:stayOption||null,
    consent:!!form.elements.consent.checked,
    company_website:String(form.elements.company_website.value||'')
  };
  if(photos.length){
    payload.photos=photos.map(function(ph){
      return {data_b64:ph.dataUrl.split(',')[1]||'',mime:ph.mime,width:ph.width,height:ph.height,size:ph.size};
    });
  }
  fetch('/api/reviews/',{
    method:'POST',
    headers:{'Content-Type':'application/json'},
    body:JSON.stringify(payload)
  }).then(function(r){ return r.json().catch(function(){return {};}).then(function(j){ return {ok:r.ok,status:r.status,j:j}; }); })
    .then(function(x){
      btn.disabled=false;
      if(x.status===429){ showError('Please wait a little before sending another review.'); return; }
      if(!x.ok){ showError('Could not send your review just now. Please try again, or message us on WhatsApp.'); return; }
      var kind=x.j.thankYou || (rating>=4?'google':'followup');
      showThanks(kind, kind==='google'?text:'');
    },function(){ btn.disabled=false; showError('Could not connect. Please try again.'); });
});
})();
