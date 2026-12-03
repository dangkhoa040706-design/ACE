/* ACE Hotel: 24-hour picker. The original time input remains the form value. */
(function () {
  'use strict';
  var activeClose;
  var pad = function (n) { return String(n).padStart(2, '0'); };

  document.querySelectorAll('input[type="time"][data-ace-time]').forEach(function (input) {
    var wrapper = document.createElement('div');
    wrapper.className = 'ace-time-field';
    input.parentNode.insertBefore(wrapper, input);
    wrapper.appendChild(input);
    input.hidden = true;
    input.style.display = 'none';
    var trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.className = 'ace-time-trigger';
    trigger.setAttribute('aria-haspopup', 'dialog');
    trigger.setAttribute('aria-expanded', 'false');
    var label = document.querySelector('label[for="' + input.id + '"]');
    trigger.id = input.id + '-trigger';
    if (label) label.htmlFor = trigger.id;
    wrapper.appendChild(trigger);
    var panel = document.createElement('div');
    panel.className = 'ace-time-panel';
    panel.id = input.id + '-picker';
    panel.hidden = true;
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', label ? label.textContent : 'Chọn giờ');
    trigger.setAttribute('aria-controls', panel.id);
    document.body.appendChild(panel);
    var draft;
    function sync() {
      trigger.textContent = (input.value || '--:--') + '  ◷';
      trigger.setAttribute('aria-label', (label ? label.textContent + ': ' : '') + (input.value || 'Chọn giờ') + ', định dạng 24 giờ');
      trigger.disabled = input.disabled;
    }
    function close(restoreFocus) {
      panel.hidden = true;
      trigger.setAttribute('aria-expanded', 'false');
      if (activeClose === close) activeClose = null;
      if (restoreFocus) trigger.focus();
    }
    function button(text, className, action) {
      var el = document.createElement('button');
      el.type = 'button';
      el.className = className;
      el.textContent = text;
      el.addEventListener('click', action);
      return el;
    }
    var header = document.createElement('div');
    header.className = 'ace-time-header';
    var heading = document.createElement('span');
    heading.textContent = 'CHỌN GIỜ · 24 GIỜ';
    var preview = document.createElement('strong');
    header.append(heading, preview);
    panel.appendChild(header);
    var columns = document.createElement('div');
    columns.className = 'ace-time-columns';
    var lists = [];
    ['Giờ', 'Phút'].forEach(function (title, part) {
      var column = document.createElement('div');
      var caption = document.createElement('div');
      caption.className = 'ace-time-caption';
      caption.textContent = title;
      var list = document.createElement('div');
      list.className = 'ace-time-list';
      list.setAttribute('role', 'group');
      list.setAttribute('aria-label', title);
      lists.push(list);
      for (var n = 0; n < (part === 0 ? 24 : 60); n++) {
        (function (value) {
          var option = button(pad(value), 'ace-time-option', function () {
            draft[part] = pad(value);
            render();
          });
          option.setAttribute('aria-label', pad(value) + ' ' + title.toLowerCase());
          list.appendChild(option);
        })(n);
      }
      list.addEventListener('keydown', function (e) {
        var index = Array.prototype.indexOf.call(list.children, document.activeElement);
        if (index < 0) return;
        var next = e.key === 'ArrowDown' ? index + 1 : e.key === 'ArrowUp' ? index - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? list.children.length - 1 : null;
        if (next !== null) {
          e.preventDefault();
          list.children[Math.max(0, Math.min(list.children.length - 1, next))].focus();
        }
      });
      column.append(caption, list);
      columns.appendChild(column);
    });
    panel.appendChild(columns);
    var presets = document.createElement('div');
    presets.className = 'ace-time-presets';
    var standard = input.defaultValue || '14:00';
    presets.appendChild(button('Giờ chuẩn ' + standard, 'ace-time-standard', function () {
      draft = standard.split(':').slice(0, 2);
      render();
      scrollSelected();
    }));
    panel.appendChild(presets);
    var footer = document.createElement('div');
    footer.className = 'ace-time-footer';
    footer.appendChild(button('Hủy', 'ace-time-cancel', function () { close(true); }));
    footer.appendChild(button('Áp dụng', 'ace-time-apply', function () {
      input.value = draft.join(':');
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
      sync();
      close(true);
    }));
    panel.appendChild(footer);
    function render() {
      preview.textContent = draft.join(':');
      lists.forEach(function (list, part) {
        Array.from(list.children).forEach(function (option) {
          var selected = option.textContent === draft[part];
          option.setAttribute('aria-pressed', String(selected));
          option.tabIndex = selected ? 0 : -1;
        });
      });
    }
    function scrollSelected() {
      lists.forEach(function (list) {
        var selected = list.querySelector('[aria-pressed="true"]');
        list.scrollTop = selected.offsetTop - list.offsetTop - list.clientHeight / 2 + selected.clientHeight / 2;
      });
    }
    trigger.addEventListener('click', function () {
      if (!panel.hidden) { close(true); return; }
      if (activeClose) activeClose(false);
      activeClose = close;
      draft = (input.value || standard).split(':').slice(0, 2);
      render();
      panel.hidden = false;
      trigger.setAttribute('aria-expanded', 'true');
      var rect = trigger.getBoundingClientRect();
      var width = Math.min(280, window.innerWidth - 24);
      panel.style.width = width + 'px';
      panel.style.left = Math.max(12, Math.min(rect.right - width, window.innerWidth - width - 12)) + 'px';
      panel.style.top = Math.max(12, Math.min(rect.bottom + 8, window.innerHeight - panel.offsetHeight - 12)) + 'px';
      scrollSelected();
      lists[0].querySelector('[aria-pressed="true"]').focus({ preventScroll: true });
    });
    document.addEventListener('pointerdown', function (e) {
      if (!panel.hidden && !panel.contains(e.target) && !wrapper.contains(e.target)) close(false);
    });
    document.addEventListener('keydown', function (e) {
      if (!panel.hidden && e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(true); }
    }, true);
    document.addEventListener('focusin', function (e) {
      if (!panel.hidden && !panel.contains(e.target) && e.target !== trigger) close(false);
    });
    window.addEventListener('resize', function () { close(false); });
    document.addEventListener('scroll', function (e) {
      if (!panel.hidden && !panel.contains(e.target)) close(false);
    }, true);
    input.addEventListener('change', sync);
    if (input.form) input.form.addEventListener('reset', function () { setTimeout(sync, 0); close(false); });
    sync();
  });
})();
