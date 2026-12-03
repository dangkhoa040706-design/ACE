(function () {
  'use strict';
  if (!location.pathname.startsWith('/staff/')) return;
  var holds=[], offset=0;
  var select=document.getElementById('walkInRoomSelect');
  var checkout=select && select.form.querySelector('[name="checkOutDate"]');
  var warning=document.createElement('div');
  warning.className='ace-hold-notice'; warning.hidden=true; warning.setAttribute('role','status');
  if(select) select.parentNode.appendChild(warning);
  function nowDate() {
    return new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Ho_Chi_Minh',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  }
  function seconds(h) { return Math.max(0,Math.ceil((h.expiresAt-Date.now()-offset)/1000)); }
  function clock(h) { var n=seconds(h);return String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0'); }
  function render() {
    document.querySelectorAll('.room-keycard[data-room-id]').forEach(function(card) {
      var badge=card.querySelector('.ace-staff-hold');
      if(!badge) { badge=document.createElement('div');badge.className='ace-staff-hold';card.appendChild(badge); }
      badge.replaceChildren();
      holds.filter(function(h){return String(h.roomId)===card.dataset.roomId && seconds(h)>0;}).forEach(function(h) {
        var row=document.createElement('div');
        row.textContent='Giữ online · '+clock(h)+' · '+h.checkIn+' → '+h.checkOut;
        badge.appendChild(row);
      });
      badge.hidden=!badge.childElementCount;
    });
    if(select) {
      var today=nowDate();
      var blocked=holds.filter(function(h) {return String(h.roomId)===select.value && seconds(h)>0 && h.checkIn<checkout.value && h.checkOut>today;});
      warning.hidden=!blocked.length;
      warning.textContent=blocked.length ? 'Phòng đang được khách online giữ · Còn '+clock(blocked[0])+'. Vui lòng chọn phòng khác hoặc đổi ngày trả.' : '';
      var submit=document.getElementById('walkInSubmitBtn');
      if(window.validateWalkInCapacity) window.validateWalkInCapacity();
      if(submit && blocked.length) submit.disabled=true;
      Array.from(select.options).forEach(function(opt) {
        if(!opt.value)return;
        if(!opt.dataset.originalLabel)opt.dataset.originalLabel=opt.textContent;
        var held=holds.some(function(h){return String(h.roomId)===opt.value && seconds(h)>0 && h.checkIn<checkout.value && h.checkOut>today;});
        var label=opt.dataset.originalLabel+(held?' · ĐANG GIỮ ONLINE':'');
        if(opt.textContent!==label) {
          opt.textContent=label;
          if(window.AceSelect)window.AceSelect.sync(select);
        }
      });
    }
  }
  async function refresh() {
    try {
      var response=await fetch('/staff/room-holds',{cache:'no-store'});
      if(!response.ok || response.redirected)return;
      var data=await response.json();holds=data.holds;offset=data.serverNow-Date.now();render();
    }catch(e) { /* Backend still validates inventory if connectivity is interrupted. */ }
  }
  if(select) { select.addEventListener('change',render);checkout.addEventListener('change',render); }
  refresh();setInterval(refresh,3000);setInterval(render,1000);
})();
