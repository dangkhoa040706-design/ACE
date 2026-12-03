/* One durable hold per account. Closing the modal never releases inventory. */
(function () {
  'use strict';
  var hold = null, offset = 0, busy = false, restoring = false, noticeError = false, timer;
  var card = document.getElementById('activeRoomHold');
  var form = document.getElementById('formOnlineBooking');
  var notice = document.getElementById('roomHoldNotice');
  var tokenInput = document.getElementById('inputHoldToken');
  var csrf = document.querySelector('meta[name="_csrf"]');
  var header = document.querySelector('meta[name="_csrf_header"]');
  function value(id) { var el = document.getElementById(id); return el ? el.value : ''; }
  function draft() {
    var result = {};
    if (form) new FormData(form).forEach(function (v, k) { if (k !== '_csrf' && k !== 'holdToken') result[k] = v; });
    return result;
  }
  async function request(path, body) {
    var options = { headers: { 'Accept': 'application/json' }, cache: 'no-store' };
    if (body) {
      options.method = 'POST';
      options.headers['Content-Type'] = 'application/json';
      options.headers[header.content] = csrf.content;
      options.body = JSON.stringify(body);
    }
    var response = await fetch('/customer/room-hold' + path, options);
    if (!response.ok || response.redirected) {
      var data = await response.json().catch(function () { return {}; });
      throw new Error(data.error || 'Không thể cập nhật giữ phòng. Vui lòng tải lại trang và kiểm tra đăng nhập.');
    }
    return response.json();
  }
  function adopt(data) {
    if (data.serverNow) offset = data.serverNow - Date.now();
    hold = data.hold && data.hold.token ? data.hold : null;
    if (tokenInput) tokenInput.value = hold ? hold.token : '';
    noticeError = false;
    render();
  }
  function remaining() { return hold ? Math.max(0, Math.ceil((hold.expiresAt - Date.now() - offset) / 1000)) : 0; }
  function clock(seconds) { return String(Math.floor(seconds / 60)).padStart(2,'0') + ':' + String(seconds % 60).padStart(2,'0'); }
  function message(text) {
    noticeError = true;
    if (notice) { notice.hidden = false; notice.textContent = text; }
    else {
      var previous=document.getElementById('aceHoldToast');
      if(previous) previous.remove();
      var toast=document.createElement('div');
      toast.id='aceHoldToast';toast.className='ace-hold-toast';toast.setAttribute('role','status');
      var content=document.createElement('span');content.textContent=text;
      var dismiss=document.createElement('button');dismiss.type='button';dismiss.textContent='×';dismiss.setAttribute('aria-label','Đóng thông báo');
      dismiss.onclick=function(){toast.remove();};
      toast.append(content,dismiss);document.body.appendChild(toast);
      setTimeout(function(){toast.remove();},7000);
    }
  }
  function confirmRelease(selectedHold) {
    return new Promise(function(resolve) {
      var origin=document.activeElement;
      var dialog=document.createElement('dialog');
      dialog.className='ace-hold-dialog';
      dialog.setAttribute('aria-labelledby','aceReleaseTitle');
      dialog.setAttribute('aria-describedby','aceReleaseDescription');
      dialog.innerHTML='<div class="ace-release-heading"><span class="ace-release-icon" aria-hidden="true"><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M16 3v4M8 3v4M3 11h18M9 15l6 4M15 15l-6 4"/></svg></span><button type="button" class="ace-release-close" aria-label="Đóng">×</button></div>'+
        '<div class="ace-release-eyebrow">ĐẶT PHÒNG · ACE HOTEL</div><h2 id="aceReleaseTitle">Hủy giữ phòng này?</h2>'+
        '<p id="aceReleaseDescription">Phòng sẽ được mở lại để khách khác lựa chọn. Bạn có thể tiếp tục giữ phòng với thời gian còn lại.</p>'+
        '<div class="ace-release-room"><div><strong></strong><span></span></div><span class="ace-release-tag">CHƯA ĐẶT CỌC</span></div>'+
        '<p class="ace-release-note">Nếu muốn đặt lại sau khi hủy, bạn cần kiểm tra tình trạng phòng một lần nữa.</p>'+
        '<div class="ace-release-actions"><button type="button" class="btn btn-secondary" data-keep autofocus>Tiếp tục giữ</button><button type="button" class="btn btn-primary" data-release>Hủy giữ phòng</button></div>';
      dialog.querySelector('.ace-release-room strong').textContent='P.'+selectedHold.roomNumber+' · '+selectedHold.roomTypeName;
      function displayDate(iso) { return iso.split('-').reverse().join('/'); }
      dialog.querySelector('.ace-release-room div span').textContent=displayDate(selectedHold.checkIn)+' → '+displayDate(selectedHold.checkOut);
      var previousOverflow=document.body.style.overflow;
      function finish(confirmed) {
        dialog.close();dialog.remove();document.body.style.overflow=previousOverflow;
        if(origin && origin.isConnected)origin.focus({preventScroll:true});
        resolve(confirmed);
      }
      dialog.querySelector('[data-keep]').onclick=function(){finish(false);};
      dialog.querySelector('.ace-release-close').onclick=function(){finish(false);};
      dialog.querySelector('[data-release]').onclick=function(){finish(true);};
      dialog.addEventListener('cancel',function(e){e.preventDefault();finish(false);});
      dialog.addEventListener('click',function(e){
        if(e.target!==dialog)return;
        var rect=dialog.getBoundingClientRect();
        if(e.clientX<rect.left || e.clientX>rect.right || e.clientY<rect.top || e.clientY>rect.bottom)finish(false);
      });
      document.body.appendChild(dialog);dialog.showModal();document.body.style.overflow='hidden';
    });
  }
  function matches() {
    return hold && value('inputRoomNumber') === hold.roomNumber && value('inputCheckInDate') === hold.checkIn
      && value('inputCheckOutDate') === hold.checkOut && value('modalRoomTypeId') === String(hold.roomTypeId);
  }
  function render() {
    var seconds = remaining();
    if (card && card.dataset.token === (hold ? hold.token : '')) {
      var countdown = card.querySelector('.ace-hold-detail');
      if (countdown && hold) countdown.textContent = hold.checkIn + ' → ' + hold.checkOut + ' · Còn ' + clock(seconds);
    } else if (card) {
      card.dataset.token = hold ? hold.token : '';
      card.hidden = !hold;
      card.replaceChildren();
      if (hold) {
        var info = document.createElement('div');
        var title = document.createElement('strong');
        title.textContent = 'Phòng đang giữ · P.' + hold.roomNumber + ' · ' + hold.roomTypeName;
        var detail = document.createElement('div');
        detail.className = 'ace-hold-detail';
        detail.textContent = hold.checkIn + ' → ' + hold.checkOut + ' · Còn ' + clock(seconds);
        info.append(title, detail);
        var actions = document.createElement('div');
        actions.className = 'ace-hold-actions';
        var resume = document.createElement('a');
        resume.className = 'btn btn-primary btn-sm';
        var saved = JSON.parse(hold.draft || '{}');
        resume.href = '/booking/search?checkIn=' + hold.checkIn + '&checkOut=' + hold.checkOut + '&guests=' + (Number(saved.guestCount) || 1) + '&resumeHold=1';
        resume.textContent = 'Tiếp tục đặt phòng';
        var cancel = document.createElement('button');
        cancel.type = 'button'; cancel.className = 'btn btn-secondary btn-sm'; cancel.textContent = 'Hủy giữ phòng';
        cancel.onclick = async function () {
          if (busy || !hold || document.querySelector('.ace-hold-dialog')) return;
          var selectedHold=hold;
          if (!await confirmRelease(selectedHold)) return;
          if (!hold || hold.token!==selectedHold.token || !remaining()) {
            message('Lượt giữ đã thay đổi hoặc hết hạn. Vui lòng kiểm tra lại phòng đang giữ.');
            return;
          }
          setBusy(true);
          try {
            await request('/release', { token: selectedHold.token });
            adopt({hold:null});
            message('Đã hủy giữ phòng. Chọn phòng ở bước 2 để bắt đầu lượt mới.');
          } catch (e) { message(e.message); }
          finally { setBusy(false); }
        };
        actions.append(resume, cancel);
        card.append(info, actions);
      }
    }
    if (hold && seconds === 0) {
      hold = null;
      if (tokenInput) tokenInput.value = '';
      if (card) card.hidden = true;
      message('Lượt giữ phòng đã hết 10 phút. Phòng đã được giải phóng. Quay lại bước 2 để kiểm tra và giữ phòng lại.');
    } else if (notice && hold && matches() && !busy && !noticeError) {
      notice.hidden = false;
      notice.textContent = 'Đang giữ P.' + hold.roomNumber + ' · Còn ' + clock(seconds) + ' · Đóng cửa sổ không hủy giữ phòng.';
    }
    var submit = document.getElementById('btnConfirmDeposit');
    if (submit) submit.disabled = busy || !hold || !remaining() || !matches();
  }
  function setBusy(state) {
    busy = state;
    ['modalRoomSelect','modalCheckInInput','modalCheckOutInput'].forEach(function(id) {
      var el=document.getElementById(id); if(el) el.disabled=state;
    });
    render();
  }
  async function refresh() {
    var data = await request('');
    var previous = hold && hold.token;
    var next = data.hold && data.hold.token;
    var changed = previous && previous !== next && form && document.getElementById('depositModal').classList.contains('active');
    adopt(data);
    if (changed) message(next ? 'Lượt giữ đã thay đổi ở tab hoặc thiết bị khác. Bấm Tiếp tục đặt phòng để tải đúng thông tin.' : 'Lượt giữ đã kết thúc hoặc được hủy ở nơi khác. Vui lòng kiểm tra lại phòng.');
  }
  var initialized = refresh().catch(function(e) { message(e.message); });
  setInterval(function () { if (!busy) render(); }, 1000);
  setInterval(function () { if (!busy && !document.hidden) refresh().catch(function() {}); }, 5000);
  document.addEventListener('visibilitychange', function () { if (!document.hidden && !busy) refresh().catch(function() {}); });
  if (!form) return;

  var showStep = window.goToStep;
  var openModal = window.openDepositModal;
  var roomChanged = window.onModalRoomChanged;

  async function acquire(step) {
    var select = document.getElementById('modalRoomSelect');
    var selected = select && select.selectedOptions[0];
    if (!selected || !selected.dataset.roomId) throw new Error('Không còn phòng trống. Vui lòng chọn phòng khác hoặc đổi ngày.');
    var data = await request('', {
      roomId: Number(selected.dataset.roomId), checkIn: value('inputCheckInDate'), checkOut: value('inputCheckOutDate'),
      guests: Number(form.elements.namedItem('guestCount').value), draft: draft(), step: step, token: hold ? hold.token : null
    });
    adopt(data);
  }
  async function save() {
    if (!hold || !matches() || !remaining() || restoring || busy) return;
    await request('/draft', { token: hold.token, draft: draft(), step: window.currentStep || 2 });
  }
  window.goToStep = async function (step) {
    if (restoring) { showStep(step); return; }
    if (busy) return;
    if (step === 1) { showStep(step); save().catch(function() {}); return; }
    if (step === 3 && (!hold || !remaining() || !matches())) {
      showStep(2);
      message('Vui lòng chọn bước 2 để kiểm tra và giữ phòng trước khi thanh toán.');
      return;
    }
    if (step === 3 && (!hold || !remaining() || !matches())) {
      showStep(2);
      message('Vui lòng chọn bước 2 để kiểm tra và giữ phòng trước khi thanh toán.');
      return;
    }
    if (!value('custFullName').trim() || !value('custPhone').trim()) {
      showStep(2); return; // Existing field validation and focus.
    }
    setBusy(true);
    try {
      await initialized;
      await acquire(step);
      showStep(step);
    } catch (e) { message(e.message); }
    finally { setBusy(false); }
  };
  window.onModalRoomChanged = function () {
    roomChanged();
    if (restoring || busy || window.currentStep < 2) return;
    setBusy(true);
    acquire(window.currentStep).catch(async function(e) {
      if (hold) {
        await restore(false);
      }
      message(e.message);
    }).finally(function() { setBusy(false); });
  };
  async function restore(open) {
    if (!hold) return;
    restoring = true;
    try {
      var saved = JSON.parse(hold.draft || '{}');
      form.elements.namedItem('guestCount').value = saved.guestCount || 1;
      document.getElementById('inputCheckInDate').value = hold.checkIn;
      document.getElementById('inputCheckOutDate').value = hold.checkOut;
      var button = document.querySelector('[data-rtid="' + hold.roomTypeId + '"]');
      if (!button) throw new Error('Vui lòng mở Tiếp tục đặt phòng để tải lại hạng phòng đang giữ.');
      if (open) await openModal(button);
      else {
        document.getElementById('modalRoomTypeId').value = hold.roomTypeId;
        await window.loadAvailableRoomsForModal(hold.roomTypeId,hold.checkIn,hold.checkOut,'P.'+hold.roomNumber);
      }
      Object.keys(saved).forEach(function(name) {
        var field=form.elements.namedItem(name);
        if(field && name !== '_csrf' && name !== 'holdToken' && field.type !== 'file') field.value=saved[name];
      });
      document.getElementById('inputRoomNumber').value = hold.roomNumber;
      document.getElementById('modalRoomSelect').value = hold.roomNumber;
      document.getElementById('modalCheckInInput').value=hold.checkIn;
      document.getElementById('modalCheckOutInput').value=hold.checkOut;
      ['modalCheckInInput','modalCheckOutInput'].forEach(function(id) {
        var el=document.getElementById(id); if(el._aceDatePicker) el._aceDatePicker.sync();
      });
      window.onModalTimeChanged();
      document.getElementById('summaryCheckInDate').textContent=hold.checkIn;
      document.getElementById('summaryCheckOutDate').textContent=hold.checkOut;
      var calc=window.calculateRoomChargeClient(hold.checkIn,hold.checkOut,window.currentPriceWeekday,window.currentPriceWeekend);
      var svc=Math.round(calc.roomCharge*.05), vat=Math.round((calc.roomCharge+svc)*.1);
      var grand=calc.roomCharge+svc+vat, deposit=Math.round(grand*.3);
      window.currentDepositVal=deposit;
      document.getElementById('modalNights').textContent=calc.nights;
      [['modalRoomCharge',calc.roomCharge],['modalSvc',svc],['modalVat',vat],['modalGrandTotal',grand],['modalDepositAmount',deposit],['modalRemaining',grand-deposit]].forEach(function(item) {
        document.getElementById(item[0]).textContent=window.formatMoney(item[1]);
      });
      ['modalCheckInTime','modalCheckOutTime'].forEach(function(id) { document.getElementById(id).dispatchEvent(new Event('change')); });
      document.getElementById('inputHoldToken').value=hold.token;
      roomChanged();
      showStep(hold.step || 2);
    } finally { restoring=false; render(); }
  }
  window.openDepositModal = async function(button) {
    if (busy) return;
    setBusy(true);
    try {
      await initialized;
      if (hold && String(hold.roomTypeId) === button.getAttribute('data-rtid') && hold.checkIn === value('inputCheckInDate') && hold.checkOut === value('inputCheckOutDate')) {
        await restore(true);
      } else {
        restoring=true;
        await openModal(button);
        restoring=false;
        if(notice) notice.hidden=true;
      }
    } catch(e) { message(e.message); }
    finally { restoring=false; setBusy(false); }
  };
  form.addEventListener('input', function () { clearTimeout(timer); timer=setTimeout(function() { save().catch(function() {}); },300); });
  form.addEventListener('change', function () { clearTimeout(timer); timer=setTimeout(function() { save().catch(function() {}); },300); });
  window.addEventListener('pagehide', function () {
    if (!hold || !matches() || busy || restoring) return;
    var headers={'Content-Type':'application/json'};headers[header.content]=csrf.content;
    fetch('/customer/room-hold/draft',{method:'POST',headers:headers,keepalive:true,
      body:JSON.stringify({token:hold.token,draft:draft(),step:window.currentStep||2})}).catch(function() {});
  });
  var closeModal=window.closeDepositModal;
  window.closeDepositModal=function() { save().catch(function() {}); closeModal(); };
  form.addEventListener('submit', function(e) {
    if (busy || !hold || !remaining() || !matches()) {
      e.preventDefault();
      message('Vui lòng kiểm tra và giữ phòng ở bước 2 trước khi xác nhận cọc.');
    }
  });
  initialized.then(async function () {
    if (hold && new URLSearchParams(location.search).get('resumeHold') === '1') {
      try { await restore(true); } catch(e) { message(e.message); }
    }
  });
})();
