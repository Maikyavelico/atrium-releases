const fs = require('fs');

let mainCode = fs.readFileSync('electron/main.cjs', 'utf8');

// Add table creation
const tableCode = `
  db.run(\`CREATE TABLE IF NOT EXISTS collaborators (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    role TEXT NOT NULL,
    department TEXT,
    status TEXT,
    phone TEXT,
    email TEXT,
    form_data TEXT
  )\`);
`;

if (!mainCode.includes('CREATE TABLE IF NOT EXISTS collaborators')) {
  mainCode = mainCode.replace('CREATE TABLE IF NOT EXISTS rooms', tableCode + '\n  db.run(`CREATE TABLE IF NOT EXISTS rooms');
}

// Add IPC handlers
const ipcCode = `
// IPC for HR Collaborators
ipcMain.handle('get-collaborators', () => {
  return new Promise((resolve, reject) => {
    db.all('SELECT * FROM collaborators', (err, rows) => {
      if (err) reject(err);
      else {
        resolve(rows.map(r => ({
          id: r.id,
          name: r.name,
          role: r.role,
          department: r.department,
          status: r.status,
          phone: r.phone,
          email: r.email,
          formData: JSON.parse(r.form_data || '{}')
        })));
      }
    });
  });
});

ipcMain.handle('create-collaborator', (event, data) => {
  return new Promise((resolve, reject) => {
    const stmt = db.prepare('INSERT INTO collaborators (name, role, department, status, phone, email, form_data) VALUES (?, ?, ?, ?, ?, ?, ?)');
    stmt.run([data.name, data.role, data.department, data.status, data.phone, data.email, JSON.stringify(data.formData || {})], function(err) {
      if (err) reject(err);
      else resolve({ id: this.lastID });
    });
    stmt.finalize();
  });
});

ipcMain.handle('update-collaborator', (event, data) => {
  return new Promise((resolve, reject) => {
    const stmt = db.prepare('UPDATE collaborators SET name=?, role=?, department=?, status=?, phone=?, email=?, form_data=? WHERE id=?');
    stmt.run([data.name, data.role, data.department, data.status, data.phone, data.email, JSON.stringify(data.formData || {}), data.id], function(err) {
      if (err) reject(err);
      else resolve({ success: true });
    });
    stmt.finalize();
  });
});
`;

if (!mainCode.includes('get-collaborators')) {
  mainCode = mainCode + '\n' + ipcCode;
  fs.writeFileSync('electron/main.cjs', mainCode);
}
