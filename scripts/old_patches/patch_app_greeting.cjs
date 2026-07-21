const fs = require('fs');
let code = fs.readFileSync('src/App.tsx', 'utf8');

const getGreetingFunc = `
  const getGreeting = (user: any) => {
    if (!user) return 'Visão Geral da Clínica';
    const isFemale = user.gender === 'Feminino';
    const welcome = isFemale ? 'Bem-vinda' : 'Bem-vindo';
    
    let title = '';
    if (user.role && user.role.toLowerCase().includes('médic')) {
      title = isFemale ? 'Dra. ' : 'Dr. ';
    }
    
    const firstName = user.name ? user.name.split(' ')[0] : '';
    return \`\${welcome}, \${title}\${firstName}\`;
  };
`;

const dashboardStart = "const Dashboard = ({ user }: { user?: any }) => {";
code = code.replace(dashboardStart, dashboardStart + getGreetingFunc);

const oldTitle = '<h2 className="page-title" style={{ color: \'#1E293B\', fontSize: \'1.8rem\', marginBottom: \'5px\' }}>{user ? `Bem-vindo(a), ${user.role === \'Médico\' ? \'Dr(a). \' : \'\'}${user.name.split(\' \')[0]}` : \'Visão Geral da Clínica\'}</h2>';
const newTitle = '<h2 className="page-title" style={{ color: \'#1E293B\', fontSize: \'1.8rem\', marginBottom: \'5px\' }}>{getGreeting(user)}</h2>';

code = code.replace(oldTitle, newTitle);

fs.writeFileSync('src/App.tsx', code);
console.log('App patched with dynamic greeting');
