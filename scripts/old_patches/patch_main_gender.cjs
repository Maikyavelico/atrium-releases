const fs = require('fs');
let code = fs.readFileSync('electron/main.cjs', 'utf8');

const loginHandlerStart = "ipcMain.handle('login-user', (event, { login, password }) => {";
const loginHandlerEnd = "resolve(null); // Not found or wrong password";

const newLoginHandler = `ipcMain.handle('login-user', (event, { login, password }) => {
  return new Promise((resolve, reject) => {
    // Fallback de desenvolvedor
    if (login === 'admin' && password === 'admin') {
      return resolve({ id: 0, name: 'Administrador do Sistema', role: 'Diretor', department: 'Diretoria', gender: 'Masculino' });
    }
    
    db.all("SELECT * FROM collaborators", [], (err, rows) => {
      if (err) return reject(err);
      for (const row of rows) {
        if (row.form_data) {
          try {
            const data = JSON.parse(row.form_data);
            if (data.systemLogin === login && data.systemPassword === password) {
              return resolve({ id: row.id, name: row.name, role: row.role, department: row.department, gender: data.genero || 'Não Informado' });
            }
          } catch(e) {}
        }
      }
      resolve(null); // Not found or wrong password`;

code = code.replace(
  code.substring(code.indexOf(loginHandlerStart), code.indexOf(loginHandlerEnd) + loginHandlerEnd.length),
  newLoginHandler
);

fs.writeFileSync('electron/main.cjs', code);
console.log('Main.cjs login updated with gender');
