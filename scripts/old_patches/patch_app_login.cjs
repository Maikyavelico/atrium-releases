const fs = require('fs');

let code = fs.readFileSync('src/App.tsx', 'utf8');

// 1. Replace Login Component
const oldLoginStart = "const Login = ({ onLogin }: { onLogin: (role: string) => void }) => {";
const oldLoginEnd = "const Sidebar = ({ onLogout, isOpen }:";

const newLogin = `const Login = ({ onLogin }: { onLogin: (user: any) => void }) => {
  const [login, setLogin] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!login || !password) {
      setError('Preencha login e senha.');
      return;
    }
    setLoading(true);
    try {
      const ipc = getIpc();
      if (ipc) {
        const user = await ipc.invoke('login-user', { login, password });
        if (user) {
          onLogin(user);
        } else {
          setError('Credenciais inválidas.');
        }
      } else {
        if (login === 'admin' && password === 'admin') {
          onLogin({ id: 0, name: 'Administrador Local', role: 'Diretor', department: 'Diretoria' });
        } else {
          setError('Erro de conexão IPC.');
        }
      }
    } catch (err) {
      setError('Ocorreu um erro no servidor.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '100vh', background: '#F8FAFC' }}>
      <div style={{ background: 'white', padding: '40px', borderRadius: '12px', boxShadow: '0 10px 25px rgba(0,0,0,0.1)', width: '400px' }}>
        <div style={{ display: 'flex', justifyContent: 'center', marginBottom: '20px' }}>
          <Shield size={48} color="#0D6EFD" />
        </div>
        <h2 style={{ textAlign: 'center', margin: '0 0 30px 0', color: '#1E293B' }}>Clínica Alpha</h2>
        {error && <div style={{ background: '#FEE2E2', color: '#EF4444', padding: '10px', borderRadius: '8px', marginBottom: '20px', textAlign: 'center', fontSize: '0.9rem' }}>{error}</div>}
        <form onSubmit={handleSubmit}>
          <div style={{ marginBottom: '15px' }}>
            <label style={{ display: 'block', marginBottom: '5px', fontWeight: 'bold', color: '#475569', fontSize: '0.9rem' }}>Login</label>
            <div style={{ position: 'relative' }}>
              <Users size={18} color="#94A3B8" style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)' }} />
              <input type="text" value={login} onChange={e => setLogin(e.target.value)} style={{ width: '100%', padding: '10px 10px 10px 40px', borderRadius: '8px', border: '1px solid #CBD5E1', boxSizing: 'border-box' }} placeholder="Seu usuário" />
            </div>
          </div>
          <div style={{ marginBottom: '25px' }}>
            <label style={{ display: 'block', marginBottom: '5px', fontWeight: 'bold', color: '#475569', fontSize: '0.9rem' }}>Senha</label>
            <div style={{ position: 'relative' }}>
              <Lock size={18} color="#94A3B8" style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)' }} />
              <input type="password" value={password} onChange={e => setPassword(e.target.value)} style={{ width: '100%', padding: '10px 10px 10px 40px', borderRadius: '8px', border: '1px solid #CBD5E1', boxSizing: 'border-box' }} placeholder="••••••••" />
            </div>
          </div>
          <button type="submit" disabled={loading} style={{ width: '100%', padding: '12px', background: '#0D6EFD', color: 'white', border: 'none', borderRadius: '8px', fontWeight: 'bold', fontSize: '1rem', cursor: loading ? 'not-allowed' : 'pointer' }}>
            {loading ? 'Entrando...' : 'Entrar no Sistema'}
          </button>
        </form>
      </div>
    </div>
  )
}

const Sidebar = ({ onLogout, isOpen }:`;

const loginStartIdx = code.indexOf(oldLoginStart);
const loginEndIdx = code.indexOf(oldLoginEnd, loginStartIdx);
if (loginStartIdx > -1 && loginEndIdx > -1) {
  code = code.substring(0, loginStartIdx) + newLogin + code.substring(loginEndIdx + oldLoginEnd.length);
}

// 2. Replace Dashboard signature
code = code.replace("const Dashboard = () => {", "const Dashboard = ({ user }: { user?: any }) => {");

// 3. Replace Dashboard Title
code = code.replace('<h2 className="page-title">Visão Geral da Clínica</h2>', 
  '<h2 className="page-title" style={{ color: \'#1E293B\', fontSize: \'1.8rem\', marginBottom: \'5px\' }}>{user ? `Bem-vindo(a), ${user.role === \'Médico\' ? \'Dr(a). \' : \'\'}${user.name.split(\' \')[0]}` : \'Visão Geral da Clínica\'}</h2>\n      <p style={{ color: \'#64748B\', marginBottom: \'20px\' }}>Aqui está o resumo das atividades de hoje.</p>');

// 4. Update AppRoutes Signature and usage
code = code.replace("const AppRoutes = ({ role, onLogout, onLogin }: { role: string | null, onLogout: () => void, onLogin: (r: string) => void }) => {", 
  "const AppRoutes = ({ user, onLogout, onLogin }: { user: any | null, onLogout: () => void, onLogin: (u: any) => void }) => {");
code = code.replace("if (!role) {", "if (!user) {");
code = code.replace('<Route path="/" element={<PageTransition><Dashboard /></PageTransition>} />', 
  '<Route path="/" element={<PageTransition><Dashboard user={user} /></PageTransition>} />');

// 5. Update App Component
const oldAppStart = "function App() {";
const oldAppEnd = "export default App";

const newApp = `function App() {
  const [user, setUser] = useState<any>(() => {
    const saved = localStorage.getItem('user')
    return saved ? JSON.parse(saved) : null
  })

  const handleLogin = (u: any) => {
    localStorage.setItem('user', JSON.stringify(u))
    setUser(u)
  }

  const handleLogout = () => {
    localStorage.removeItem('user')
    setUser(null)
  }

  return (
    <HashRouter>
      <AppRoutes user={user} onLogout={handleLogout} onLogin={handleLogin} />
    </HashRouter>
  )
}

export default App`;

const appStartIdx = code.indexOf(oldAppStart);
const appEndIdx = code.indexOf(oldAppEnd, appStartIdx);
if (appStartIdx > -1 && appEndIdx > -1) {
  code = code.substring(0, appStartIdx) + newApp + code.substring(appEndIdx + oldAppEnd.length);
}

fs.writeFileSync('src/App.tsx', code);
console.log('App patched successfully');
