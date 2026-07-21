const fs = require('fs');
let code = fs.readFileSync('electron/main.cjs', 'utf8');

const loginHandler = `
ipcMain.handle('login-user', (event, { login, password }) => {
  return new Promise((resolve, reject) => {
    // Fallback de desenvolvedor
    if (login === 'admin' && password === 'admin') {
      return resolve({ id: 0, name: 'Administrador do Sistema', role: 'Diretor', department: 'Diretoria' });
    }
    
    db.all("SELECT * FROM collaborators", [], (err, rows) => {
      if (err) return reject(err);
      for (const row of rows) {
        if (row.form_data) {
          try {
            const data = JSON.parse(row.form_data);
            if (data.systemLogin === login && data.systemPassword === password) {
              return resolve({ id: row.id, name: row.name, role: row.role, department: row.department });
            }
          } catch(e) {}
        }
      }
      resolve(null); // Not found or wrong password
    });
  });
});

ipcMain.handle('get-all-patients', () => {`;

if (!code.includes('login-user')) {
  code = code.replace("ipcMain.handle('get-all-patients', () => {", loginHandler);
  fs.writeFileSync('electron/main.cjs', code);
  console.log('Added login-user handler');
} else {
  console.log('login-user already exists');
}
