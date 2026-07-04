const { app, BrowserWindow, ipcMain, Tray, Menu, nativeImage, screen } = require('electron');
const path = require('path');
const fs = require('fs');
const schedule = require('node-schedule');

const DATA_DIR = path.join(app.getPath('userData'), 'data');
const DATA_FILE = path.join(DATA_DIR, 'reminders.json');
const HISTORY_FILE = path.join(DATA_DIR, 'history.json');

if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

// 首次运行时，将内置数据复制到用户数据目录
if (!fs.existsSync(DATA_FILE)) {
  const bundledFile = path.join(__dirname, 'data', 'reminders.json');
  if (fs.existsSync(bundledFile)) {
    fs.copyFileSync(bundledFile, DATA_FILE);
  }
}

let mainWindow = null;
let tray = null;
let scheduledJobs = {};
let notificationWindows = [];
let notificationQueue = [];
let showingNotification = false;

function loadReminders() {
  try {
    if (fs.existsSync(DATA_FILE)) {
      return JSON.parse(fs.readFileSync(DATA_FILE, 'utf-8'));
    }
  } catch (e) {
    console.error('加载数据失败:', e);
  }
  return [];
}

function saveReminders(reminders) {
  fs.writeFileSync(DATA_FILE, JSON.stringify(reminders, null, 2), 'utf-8');
}

function loadHistory() {
  try {
    if (fs.existsSync(HISTORY_FILE)) {
      return JSON.parse(fs.readFileSync(HISTORY_FILE, 'utf-8'));
    }
  } catch (e) {
    console.error('加载历史失败:', e);
  }
  return [];
}

function saveHistory(history) {
  fs.writeFileSync(HISTORY_FILE, JSON.stringify(history, null, 2), 'utf-8');
}

function addHistory(reminder) {
  const history = loadHistory();
  history.unshift({
    id: generateId(),
    content: reminder.content,
    type: reminder.type,
    time: reminder.time,
    date: reminder.date,
    daysOfWeek: reminder.daysOfWeek,
    completedAt: new Date().toISOString(),
  });
  saveHistory(history);
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('history-updated', history);
  }
}

function generateId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

function parseCron(item) {
  const { type, time, daysOfWeek, date } = item;
  const [hour, minute] = time.split(':').map(Number);

  switch (type) {
    case 'once': {
      const d = new Date(date);
      d.setHours(hour, minute, 0, 0);
      if (d <= new Date()) return null;
      return d;
    }
    case 'daily':
      return `${minute} ${hour} * * *`;
    case 'weekly': {
      const days = (daysOfWeek || [])
        .map(d => {
          const map = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 };
          return map[d];
        })
        .filter(d => d !== undefined)
        .join(',');
      if (!days) return null;
      return `${minute} ${hour} * * ${days}`;
    }
    case 'monthly': {
      const day = date ? new Date(date).getDate() : 1;
      return `${minute} ${hour} ${day} * *`;
    }
    default:
      return null;
  }
}

function scheduleReminder(item) {
  if (scheduledJobs[item.id]) {
    scheduledJobs[item.id].cancel();
    delete scheduledJobs[item.id];
  }

  const cron = parseCron(item);
  if (!cron) return;

  const job = schedule.scheduleJob(cron, () => {
    showNotificationPopup(item);

    if (item.type === 'once') {
      const reminders = loadReminders();
      const idx = reminders.findIndex(r => r.id === item.id);
      if (idx !== -1) {
        reminders.splice(idx, 1);
        saveReminders(reminders);
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('reminders-updated', reminders);
        }
      }
      delete scheduledJobs[item.id];
    }
  });

  scheduledJobs[item.id] = job;
}

function rescheduleAll() {
  Object.values(scheduledJobs).forEach(j => j.cancel());
  scheduledJobs = {};

  const reminders = loadReminders();
  reminders.forEach(r => {
    if (r.enabled !== false) {
      scheduleReminder(r);
    }
  });
}

function showNotificationPopup(reminder) {
  notificationQueue.push(reminder);
  processNotificationQueue();
}

function processNotificationQueue() {
  if (showingNotification || notificationQueue.length === 0) return;
  showingNotification = true;

  const item = notificationQueue.shift();
  const display = screen.getPrimaryDisplay();
  const notifWidth = 320;
  const notifHeight = 200;

  const notifWin = new BrowserWindow({
    width: notifWidth,
    height: notifHeight,
    x: display.workArea.x + display.workArea.width - notifWidth - 20,
    y: display.workArea.y + display.workArea.height - notifHeight - 20 - notificationWindows.length * (notifHeight + 10),
    show: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    frame: false,
    resizable: false,
    focusable: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  notifWin.loadFile(path.join(__dirname, 'renderer', 'notification.html'), {
    query: { content: item.content },
  });

  notifWin.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  notifWin.setAlwaysOnTop(true, 'screen-saver');

  notifWin.once('ready-to-show', () => {
    notifWin.showInactive();
    notifWin.moveTop();
  });

  notifWin._reminderItem = item;

  notifWin.on('closed', () => {
    notificationWindows = notificationWindows.filter(w => w !== notifWin);
    showingNotification = false;
    processNotificationQueue();
  });

  notificationWindows.push(notifWin);
}

ipcMain.on('dismiss-notification', (event) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  const item = win && win._reminderItem;
  if (win) {
    win.close();
  }
  if (item) {
    addHistory(item);
  }
});

ipcMain.on('snooze-notification', (event) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  const item = win && win._reminderItem;
  if (win) {
    win.close();
  }
  if (item) {
    setTimeout(() => showNotificationPopup(item), 5 * 60 * 1000);
  }
});

function createTray() {
  const iconPath = path.join(__dirname, 'assets', 'icon.png');
  const image = nativeImage.createFromPath(iconPath).resize({ width: 16, height: 16 });
  tray = new Tray(image);
  tray.setToolTip('提醒事项');

  const contextMenu = Menu.buildFromTemplate([
    {
      label: '打开提醒事项',
      click: () => {
        if (mainWindow) {
          mainWindow.show();
          mainWindow.focus();
        }
      },
    },
    { type: 'separator' },
    {
      label: '退出',
      click: () => {
        app.isQuitting = true;
        app.quit();
      },
    },
  ]);
  tray.setContextMenu(contextMenu);
  tray.on('double-click', () => {
    if (mainWindow) {
      mainWindow.show();
      mainWindow.focus();
    }
  });
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 800,
    height: 600,
    minWidth: 600,
    minHeight: 400,
    resizable: true,
    title: '提醒事项',
    icon: path.join(__dirname, 'assets', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));

  const appMenu = Menu.buildFromTemplate([
    {
      label: '应用',
      submenu: [
        { label: '关于提醒事项', role: 'about' },
        { type: 'separator' },
        { label: '隐藏窗口', click: () => mainWindow.hide() },
        { type: 'separator' },
        { label: '退出', click: () => { app.isQuitting = true; app.quit(); } },
      ],
    },
    {
      label: '编辑',
      submenu: [
        { label: '撤销', role: 'undo' },
        { label: '重做', role: 'redo' },
        { type: 'separator' },
        { label: '剪切', role: 'cut' },
        { label: '复制', role: 'copy' },
        { label: '粘贴', role: 'paste' },
        { label: '全选', role: 'selectAll' },
      ],
    },
    {
      label: '视图',
      submenu: [
        { label: '重新加载', role: 'reload' },
        { label: '强制重新加载', role: 'forceReload' },
        { label: '开发者工具', role: 'toggleDevTools' },
        { type: 'separator' },
        { label: '实际大小', role: 'resetZoom' },
        { label: '放大', role: 'zoomIn' },
        { label: '缩小', role: 'zoomOut' },
      ],
    },
    {
      label: '设置',
      submenu: [
        { label: '开机自动启动', type: 'checkbox', checked: app.getLoginItemSettings().openAtLogin, click: (menuItem) => {
          app.setLoginItemSettings({ openAtLogin: menuItem.checked });
        }},
      ],
    },
  ]);
  Menu.setApplicationMenu(appMenu);

  mainWindow.on('close', (event) => {
    if (!app.isQuitting) {
      event.preventDefault();
      mainWindow.hide();
    }
  });
}

app.on('ready', () => {
  createTray();
  createWindow();
  rescheduleAll();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('before-quit', () => {
  app.isQuitting = true;
  Object.values(scheduledJobs).forEach(j => j.cancel());
});

ipcMain.handle('get-reminders', () => {
  return loadReminders();
});

ipcMain.handle('add-reminder', (event, reminder) => {
  const reminders = loadReminders();
  const newItem = { ...reminder, id: generateId(), enabled: true };
  reminders.push(newItem);
  saveReminders(reminders);
  scheduleReminder(newItem);
  return reminders;
});

ipcMain.handle('update-reminder', (event, reminder) => {
  const reminders = loadReminders();
  const idx = reminders.findIndex(r => r.id === reminder.id);
  if (idx !== -1) {
    reminders[idx] = reminder;
    saveReminders(reminders);
    if (reminder.enabled) {
      scheduleReminder(reminder);
    } else if (scheduledJobs[reminder.id]) {
      scheduledJobs[reminder.id].cancel();
      delete scheduledJobs[reminder.id];
    }
  }
  return reminders;
});

ipcMain.handle('delete-reminder', (event, id) => {
  const reminders = loadReminders();
  const idx = reminders.findIndex(r => r.id === id);
  if (idx !== -1) {
    reminders.splice(idx, 1);
    saveReminders(reminders);
    if (scheduledJobs[id]) {
      scheduledJobs[id].cancel();
      delete scheduledJobs[id];
    }
  }
  return reminders;
});

ipcMain.handle('toggle-reminder', (event, id) => {
  const reminders = loadReminders();
  const item = reminders.find(r => r.id === id);
  if (item) {
    item.enabled = !item.enabled;
    saveReminders(reminders);
    if (item.enabled) {
      scheduleReminder(item);
    } else if (scheduledJobs[id]) {
      scheduledJobs[id].cancel();
      delete scheduledJobs[id];
    }
  }
  return reminders;
});

ipcMain.handle('get-auto-launch', () => {
  const settings = app.getLoginItemSettings();
  return settings.openAtLogin;
});

ipcMain.handle('set-auto-launch', (event, enabled) => {
  app.setLoginItemSettings({ openAtLogin: enabled });
});

ipcMain.handle('get-history', () => {
  return loadHistory();
});

ipcMain.handle('clear-history', () => {
  saveHistory([]);
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('history-updated', []);
  }
  return [];
});
