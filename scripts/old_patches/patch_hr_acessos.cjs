const fs = require('fs');
let code = fs.readFileSync('src/RecursosHumanos.tsx', 'utf8');

// Add Lock icon to imports
if (!code.includes('Lock,')) {
  code = code.replace(/import { (.*?) } from 'lucide-react'/, "import { $1, Lock, Shield } from 'lucide-react'");
}

// Add the 'acessos' tab button right after the 'documentos' tab button
const docsTabRegex = /<button onClick=\{\(\) => setActiveTab\('documentos'\)\}.*?>[\s\S]*?<\/button>/;
const match = code.match(docsTabRegex);
if (match) {
  const acessosTab = `
          <button onClick={() => setActiveTab('acessos')} style={{ padding: '8px 16px', borderRadius: '6px', border: 'none', background: activeTab === 'acessos' ? '#0D6EFD' : 'transparent', color: activeTab === 'acessos' ? 'white' : '#64748B', cursor: 'pointer', fontWeight: activeTab === 'acessos' ? 'bold' : 'normal', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Shield size={18} /> Quadro de Acessos
          </button>`;
  code = code.replace(match[0], match[0] + acessosTab);
}

// Add the 'acessos' tab content at the end of the tabs
const acessosContent = `
        {/* TAB: QUADRO DE ACESSOS */}
        {activeTab === 'acessos' && (
          <div style={{ background: 'white', padding: '30px', borderRadius: '12px', boxShadow: '0 4px 6px rgba(0,0,0,0.05)', minHeight: '100%' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '30px' }}>
              <div>
                <h2 style={{ margin: 0, color: '#1E293B', display: 'flex', alignItems: 'center', gap: '10px' }}><Shield size={24} color="#10B981" /> Quadro de Acessos Ativos</h2>
                <p style={{ color: '#64748B', margin: '5px 0 0 0' }}>Gerencie as credenciais e acessos permitidos ao sistema.</p>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))', gap: '20px' }}>
              {collaborators.filter(c => c.formData?.hasSystemAccess).map(c => (
                <div key={c.id} style={{ border: '1px solid #E2E8F0', borderRadius: '8px', padding: '20px', background: '#F8FAFC' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '15px' }}>
                    <div>
                      <h4 style={{ margin: 0, color: '#1E293B', fontSize: '1.1rem' }}>{c.name}</h4>
                      <span style={{ display: 'inline-block', background: '#DBEAFE', color: '#1D4ED8', padding: '4px 8px', borderRadius: '4px', fontSize: '0.75rem', fontWeight: 'bold', marginTop: '5px' }}>{c.role}</span>
                    </div>
                    <div style={{ background: '#D1FAE5', color: '#065F46', padding: '4px 8px', borderRadius: '4px', fontSize: '0.75rem', fontWeight: 'bold', display: 'flex', alignItems: 'center', gap: '4px' }}>
                      <CheckCircle size={12} /> Acesso Liberado
                    </div>
                  </div>
                  <div style={{ background: 'white', padding: '15px', borderRadius: '6px', border: '1px solid #E2E8F0' }}>
                    <p style={{ margin: '0 0 10px 0', fontSize: '0.9rem', color: '#475569', display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <Users size={16} color="#94A3B8" /> <strong>Login:</strong> {c.formData?.systemLogin}
                    </p>
                    <p style={{ margin: 0, fontSize: '0.9rem', color: '#475569', display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <Lock size={16} color="#94A3B8" /> <strong>Senha:</strong> <span style={{ letterSpacing: '2px' }}>••••••••</span>
                    </p>
                  </div>
                  <div style={{ marginTop: '15px', display: 'flex', justifyContent: 'flex-end' }}>
                     <button onClick={() => {
                        setActiveTab('funcionarios');
                        setViewingCollaborator(c);
                     }} style={{ background: 'transparent', border: '1px solid #CBD5E1', padding: '6px 12px', borderRadius: '6px', color: '#475569', cursor: 'pointer', fontSize: '0.85rem', fontWeight: 'bold' }}>
                       Ver / Editar Perfil
                     </button>
                  </div>
                </div>
              ))}
              {collaborators.filter(c => c.formData?.hasSystemAccess).length === 0 && (
                <div style={{ gridColumn: '1 / -1', textAlign: 'center', padding: '40px', color: '#94A3B8' }}>
                  <Shield size={48} style={{ opacity: 0.5, marginBottom: '10px' }} />
                  <p>Nenhuma credencial de sistema ativa no momento.</p>
                </div>
              )}
            </div>
          </div>
        )}
`;

const lastDivRegex = /<\/div>\s*<\/div>\s*$/;
code = code.replace(lastDivRegex, acessosContent + '\n      </div>\n    </div>');

fs.writeFileSync('src/RecursosHumanos.tsx', code);
console.log('Quadro de Acessos tab added successfully');
