let reminders = [];
let history = [];
let editingId = null;

const api = window.electronAPI;
const typeLabels = { once: '一次性', daily: '每天', weekly: '每周', monthly: '每月' };
const dayLabels = { mon: '周一', tue: '周二', wed: '周三', thu: '周四', fri: '周五', sat: '周六', sun: '周日' };

const $ = id => document.getElementById(id);

function formatTime(dateStr, timeStr, type, daysOfWeek) {
  if (type === 'daily') return `每天 ${timeStr}`;
  if (type === 'weekly') {
    const days = (daysOfWeek || []).map(d => dayLabels[d] || d).join('、');
    return `每周 ${days} ${timeStr}`;
  }
  if (type === 'monthly') {
    const day = dateStr ? new Date(dateStr).getDate() : 1;
    return `每月 ${day} 日 ${timeStr}`;
  }
  return `${dateStr} ${timeStr}`;
}

function render() {
  const list = $('reminderList');
  if (reminders.length === 0) {
    list.innerHTML = '<div class="empty-state">暂无提醒事项，点击上方按钮创建</div>';
    return;
  }

  list.innerHTML = reminders.map(r => `
    <div class="reminder-card ${r.enabled === false ? 'disabled' : ''}">
      <input type="checkbox" class="reminder-toggle" ${r.enabled !== false ? 'checked' : ''} data-id="${r.id}">
      <div class="reminder-content">
        <div class="reminder-text">${escapeHtml(r.content)}</div>
        <div class="reminder-meta">
          <span class="tag">${typeLabels[r.type] || r.type}</span>
          ${formatTime(r.date, r.time, r.type, r.daysOfWeek)}
        </div>
      </div>
      <div class="reminder-actions">
        <button class="btn-edit" data-id="${r.id}">编辑</button>
        <button class="btn-delete" data-id="${r.id}">删除</button>
      </div>
    </div>
  `).join('');

  list.querySelectorAll('.reminder-toggle').forEach(cb => {
    cb.addEventListener('change', async (e) => {
      const id = e.target.dataset.id;
      reminders = await api.toggleReminder(id);
      render();
    });
  });

  list.querySelectorAll('.btn-edit').forEach(btn => {
    btn.addEventListener('click', () => openEdit(btn.dataset.id));
  });

  list.querySelectorAll('.btn-delete').forEach(btn => {
    btn.addEventListener('click', async () => {
      reminders = await api.deleteReminder(btn.dataset.id);
      render();
    });
  });
}

function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

function showError(msg) {
  const el = $('formError');
  el.textContent = msg;
  el.classList.add('show');
  setTimeout(() => el.classList.remove('show'), 3000);
}

function openModal(title, data) {
  $('modalTitle').textContent = title;
  $('modalOverlay').classList.add('show');
  $('formError').classList.remove('show');

  if (data) {
    $('inputContent').value = data.content || '';
    $('inputType').value = data.type || 'once';
    $('inputTime').value = data.time || '09:00';
    $('inputDate').value = data.date || '';
    document.querySelectorAll('.days-checkboxes input').forEach(cb => {
      cb.checked = (data.daysOfWeek || []).includes(cb.value);
    });
    editingId = data.id;
  } else {
    $('inputContent').value = '';
    $('inputType').value = 'once';
    $('inputTime').value = '09:00';
    $('inputDate').value = new Date().toISOString().split('T')[0];
    document.querySelectorAll('.days-checkboxes input').forEach(cb => cb.checked = false);
    editingId = null;
  }

  toggleTypeFields($('inputType').value);
  setTimeout(() => $('inputContent').focus(), 100);
}

function closeModal() {
  $('modalOverlay').classList.remove('show');
  editingId = null;
}

function toggleTypeFields(type) {
  $('dateGroup').style.display = type === 'once' || type === 'monthly' ? 'block' : 'none';
  $('daysGroup').style.display = type === 'weekly' ? 'block' : 'none';
}

$('addBtn').addEventListener('click', () => openModal('新建提醒', null));
$('closeBtn').addEventListener('click', closeModal);
$('cancelBtn').addEventListener('click', closeModal);
$('modalOverlay').addEventListener('click', (e) => {
  if (e.target === $('modalOverlay')) closeModal();
});

$('inputType').addEventListener('change', (e) => toggleTypeFields(e.target.value));

$('saveBtn').addEventListener('click', async () => {
  const content = $('inputContent').value.trim();
  if (!content) {
    showError('请输入提醒内容');
    $('inputContent').focus();
    return;
  }

  const type = $('inputType').value;
  const time = $('inputTime').value;
  const date = $('inputDate').value;

  if (type === 'once' && !date) {
    showError('请选择提醒日期');
    return;
  }

  const daysOfWeek = type === 'weekly'
    ? Array.from(document.querySelectorAll('.days-checkboxes input:checked')).map(cb => cb.value)
    : [];

  if (type === 'weekly' && daysOfWeek.length === 0) {
    showError('请至少选择一天');
    return;
  }

  const data = { content, type, time, date, daysOfWeek };

  if (editingId) {
    data.id = editingId;
    data.enabled = true;
    reminders = await api.updateReminder(data);
  } else {
    reminders = await api.addReminder(data);
  }

  closeModal();
  render();
});

function openEdit(id) {
  const item = reminders.find(r => r.id === id);
  if (item) openModal('编辑提醒', item);
}

function renderHistory() {
  const list = $('historyList');
  if (history.length === 0) {
    list.innerHTML = '<div class="empty-state">暂无历史记录</div>';
    return;
  }

  list.innerHTML = `
    <div class="history-header">
      <span style="font-size:13px;color:#999">共 ${history.length} 条记录</span>
      <button class="btn-clear-history" id="clearHistoryBtn">清空历史</button>
    </div>
    ${history.map(h => {
      const completedAt = new Date(h.completedAt);
      const dateStr = `${completedAt.getFullYear()}-${String(completedAt.getMonth()+1).padStart(2,'0')}-${String(completedAt.getDate()).padStart(2,'0')}`;
      const timeStr = `${String(completedAt.getHours()).padStart(2,'0')}:${String(completedAt.getMinutes()).padStart(2,'0')}`;
      return `
        <div class="history-card">
          <div class="history-text">${escapeHtml(h.content)}</div>
          <div class="history-meta">
            <span><span class="tag">${typeLabels[h.type] || h.type}</span>${formatTime(h.date, h.time, h.type, h.daysOfWeek)}</span>
            <span>完成于 ${dateStr} ${timeStr}</span>
          </div>
        </div>
      `;
    }).join('')}
  `;

  const clearBtn = document.getElementById('clearHistoryBtn');
  if (clearBtn) {
    clearBtn.addEventListener('click', async () => {
      history = await api.clearHistory();
      renderHistory();
    });
  }
}

async function init() {
  reminders = await api.getReminders();
  history = await api.getHistory();
  render();

  // Tab switching
  document.querySelectorAll('.tab').forEach(tab => {
    tab.addEventListener('click', () => {
      document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
      tab.classList.add('active');
      const target = tab.dataset.tab;
      $('reminderList').style.display = target === 'reminders' ? '' : 'none';
      $('historyList').style.display = target === 'history' ? '' : 'none';
      $('addBtn').style.display = target === 'reminders' ? '' : 'none';
      if (target === 'history') renderHistory();
    });
  });

  api.onReminderTriggered((reminder) => {
    const audio = new Audio();
  });

  api.onRemindersUpdated((updated) => {
    reminders = updated;
    render();
  });

  api.onHistoryUpdated((updated) => {
    history = updated;
    const historyTab = document.querySelector('.tab[data-tab="history"]');
    if (historyTab && historyTab.classList.contains('active')) {
      renderHistory();
    }
  });
}

init();
