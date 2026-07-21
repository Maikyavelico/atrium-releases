const fs = require('fs');
let code = fs.readFileSync('electron/main.cjs', 'utf8');

const messageTable = `
  db.run(\`CREATE TABLE IF NOT EXISTS messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    sender_id INTEGER NOT NULL,
    sender_name TEXT NOT NULL,
    receiver_id INTEGER NOT NULL,
    content TEXT NOT NULL,
    timestamp TEXT DEFAULT CURRENT_TIMESTAMP,
    is_read INTEGER DEFAULT 0
  )\`);
});

// IPC Handlers para o React se comunicar com o banco de dados`;

code = code.replace("});\n\n// IPC Handlers para o React se comunicar com o banco de dados", messageTable);

const messageHandlers = `
ipcMain.handle('send-chat-message', (event, { sender_id, sender_name, receiver_id, content }) => {
  return new Promise((resolve, reject) => {
    db.run("INSERT INTO messages (sender_id, sender_name, receiver_id, content) VALUES (?, ?, ?, ?)", [sender_id, sender_name, receiver_id, content], function(err) {
      if (err) reject(err);
      else resolve({ success: true, id: this.lastID });
    });
  });
});

ipcMain.handle('get-chat-messages', (event, { user1_id, user2_id }) => {
  return new Promise((resolve, reject) => {
    db.all("SELECT * FROM messages WHERE (sender_id = ? AND receiver_id = ?) OR (sender_id = ? AND receiver_id = ?) ORDER BY timestamp ASC", [user1_id, user2_id, user2_id, user1_id], (err, rows) => {
      if (err) reject(err);
      else resolve(rows || []);
    });
  });
});

ipcMain.handle('mark-chat-messages-read', (event, { sender_id, receiver_id }) => {
  return new Promise((resolve, reject) => {
    db.run("UPDATE messages SET is_read = 1 WHERE sender_id = ? AND receiver_id = ?", [sender_id, receiver_id], function(err) {
      if (err) reject(err);
      else resolve(true);
    });
  });
});

ipcMain.handle('get-unread-messages-count', (event, { receiver_id }) => {
  return new Promise((resolve, reject) => {
    db.get("SELECT COUNT(*) as count FROM messages WHERE receiver_id = ? AND is_read = 0", [receiver_id], (err, row) => {
      if (err) reject(err);
      else resolve(row ? row.count : 0);
    });
  });
});

ipcMain.handle('get-chat-contacts', (event, { current_user_id }) => {
  return new Promise((resolve, reject) => {
    db.all("SELECT id, name, role, department, form_data FROM collaborators WHERE status = 'Ativo' AND id != ?", [current_user_id], (err, rows) => {
      if (err) return reject(err);
      const contacts = [];
      for (const row of rows) {
        if (row.form_data) {
          try {
            const fd = JSON.parse(row.form_data);
            if (fd.hasSystemAccess) {
              contacts.push({ id: row.id, name: row.name, role: row.role, department: row.department });
            }
          } catch(e) {}
        }
      }
      resolve(contacts);
    });
  });
});
`;

const loginHandlerMatch = "ipcMain.handle('login-user', (event, { login, password }) => {";
if (code.includes(loginHandlerMatch) && !code.includes('send-chat-message')) {
  code = code.replace(loginHandlerMatch, messageHandlers + '\n\n' + loginHandlerMatch);
}

fs.writeFileSync('electron/main.cjs', code);
console.log('Main patched with messages backend');
