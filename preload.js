const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  getReminders: () => ipcRenderer.invoke('get-reminders'),
  addReminder: (reminder) => ipcRenderer.invoke('add-reminder', reminder),
  updateReminder: (reminder) => ipcRenderer.invoke('update-reminder', reminder),
  deleteReminder: (id) => ipcRenderer.invoke('delete-reminder', id),
  toggleReminder: (id) => ipcRenderer.invoke('toggle-reminder', id),
  getAutoLaunch: () => ipcRenderer.invoke('get-auto-launch'),
  setAutoLaunch: (enabled) => ipcRenderer.invoke('set-auto-launch', enabled),
  dismissNotification: () => ipcRenderer.send('dismiss-notification'),
  snoozeNotification: () => ipcRenderer.send('snooze-notification'),
  getHistory: () => ipcRenderer.invoke('get-history'),
  clearHistory: () => ipcRenderer.invoke('clear-history'),
  onReminderTriggered: (callback) => {
    ipcRenderer.on('reminder-triggered', (event, reminder) => callback(reminder));
  },
  onRemindersUpdated: (callback) => {
    ipcRenderer.on('reminders-updated', (event, reminders) => callback(reminders));
  },
  onHistoryUpdated: (callback) => {
    ipcRenderer.on('history-updated', (event, history) => callback(history));
  },
});
