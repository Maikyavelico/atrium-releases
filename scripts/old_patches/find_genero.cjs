const fs = require('fs');
const lines = fs.readFileSync('src/RecursosHumanos.tsx', 'utf8').split('\n');
const start = lines.findIndex(l => l.toLowerCase().includes('genero') && l.includes('<select'));
if(start !== -1) {
    console.log(lines.slice(start - 2, start + 10).join('\n'));
} else {
    console.log('Not found select genero');
}
