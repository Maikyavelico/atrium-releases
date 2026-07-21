const fs = require('fs');

let code = fs.readFileSync('src/RecursosHumanos.tsx', 'utf8');

// Add Lucide icons if missing (Lock, Shield)
if (!code.includes('Shield')) {
  code = code.replace(/import \{[^\}]*\} from 'lucide-react'/, match => match.replace('}', ', Shield, Lock }'));
}

// 1. Add fields to formData initial state
code = code.replace(/chavePix: '',\n      registroConselho: '', ufConselho: '', especialidade: ''/, 
  `chavePix: '',
      registroConselho: '', ufConselho: '', especialidade: '',
      hasSystemAccess: false, systemLogin: '', systemPassword: '', confirmPassword: ''`);

code = code.replace(/chavePix: '',\n    registroConselho: '', ufConselho: '', especialidade: ''\n  \}\);/g, 
  `chavePix: '',
    registroConselho: '', ufConselho: '', especialidade: '',
    hasSystemAccess: false, systemLogin: '', systemPassword: '', confirmPassword: ''
  });`);

// Handle checkboxes in handleChange
if (!code.includes('type === \'checkbox\'')) {
  code = code.replace(/const \{ name, value \} = e\.target;\n    setFormData\(prev => \(\{ \.\.\.prev, \[name\]: value \}\)\);/,
    `const { name, value, type, checked } = e.target as any;
    setFormData(prev => ({ ...prev, [name]: type === 'checkbox' ? checked : value }));`);
}

// 2. Add validation in handleSave
const validationCode = `
    if (formData.hasSystemAccess) {
      if (!formData.systemLogin || !formData.systemPassword) {
        addToast('Login e Senha são obrigatórios para liberar o acesso ao sistema.', 'error');
        return;
      }
      if (formData.systemPassword !== formData.confirmPassword) {
        addToast('As senhas não coincidem.', 'error');
        return;
      }
      const passRegex = /^(?=.*[A-Z])(?=.*\\d)(?=.*[^a-zA-Z\\d]).{8,}$/;
      if (!passRegex.test(formData.systemPassword)) {
        addToast('A senha deve ter no mínimo 8 caracteres, uma letra maiúscula, um número e um caractere especial.', 'error');
        return;
      }
    }
`;

code = code.replace(/if \(\!formData\.nome \|\| \!formData\.cargo\) \{/, 
  `${validationCode}
    if (!formData.nome || !formData.cargo) {`);

// 3. Add UI block
const uiBlock = `
                  {/* ACESSO AO SISTEMA */}
                  {['Monitor', 'coord da monitoria', 'Enfermeiro', 'Técnico de Enfermagem', 'Médico', 'Farmacêutico', 'Psicólogo', 'RH', 'Financeiro', 'Nutricionista', 'Assistente Social', 'Administrativo', 'Diretor'].includes(formData.cargo) && (
                    <>
                      <h4 style={{ display: 'flex', alignItems: 'center', gap: '8px', color: '#334155', borderBottom: '1px solid #F1F5F9', paddingBottom: '8px', marginTop: '30px' }}>
                        <Shield size={18} color="#0D6EFD" /> Acesso ao Sistema
                      </h4>
                      <div style={{ background: '#F8FAFC', padding: '20px', borderRadius: '8px', border: '1px solid #E2E8F0', marginBottom: '25px' }}>
                        
                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '15px' }}>
                          <input type="checkbox" id="hasSystemAccess" name="hasSystemAccess" checked={formData.hasSystemAccess} onChange={handleChange} style={{ width: '18px', height: '18px', cursor: 'pointer' }} />
                          <label htmlFor="hasSystemAccess" style={{ fontWeight: 'bold', color: '#1E293B', cursor: 'pointer' }}>Gerar credenciais de acesso ao sistema para este colaborador</label>
                        </div>

                        {formData.hasSystemAccess && (
                          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '15px', marginTop: '15px' }}>
                            <div>
                              <label style={{ display: 'block', marginBottom: '5px', fontWeight: 'bold', color: '#475569', fontSize: '0.9rem' }}>Login de Acesso *</label>
                              <div style={{ position: 'relative' }}>
                                <Users size={16} color="#94A3B8" style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)' }} />
                                <input type="text" className="form-input" name="systemLogin" value={formData.systemLogin} onChange={handleChange} placeholder="nome.sobrenome" style={{ paddingLeft: '35px' }} />
                              </div>
                            </div>
                            <div>
                              <label style={{ display: 'block', marginBottom: '5px', fontWeight: 'bold', color: '#475569', fontSize: '0.9rem' }}>Senha *</label>
                              <div style={{ position: 'relative' }}>
                                <Lock size={16} color="#94A3B8" style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)' }} />
                                <input type="password" className="form-input" name="systemPassword" value={formData.systemPassword} onChange={handleChange} placeholder="••••••••" style={{ paddingLeft: '35px' }} />
                              </div>
                              <small style={{ color: '#64748B', display: 'block', marginTop: '4px', fontSize: '0.75rem' }}>Mín. 8 dígitos, 1 maiúscula, 1 número e 1 caractere especial</small>
                            </div>
                            <div>
                              <label style={{ display: 'block', marginBottom: '5px', fontWeight: 'bold', color: '#475569', fontSize: '0.9rem' }}>Confirmar Senha *</label>
                              <div style={{ position: 'relative' }}>
                                <Lock size={16} color="#94A3B8" style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)' }} />
                                <input type="password" className="form-input" name="confirmPassword" value={formData.confirmPassword} onChange={handleChange} placeholder="••••••••" style={{ paddingLeft: '35px' }} />
                              </div>
                            </div>
                          </div>
                        )}
                      </div>
                    </>
                  )}
                  `;

const endFormMarker = `                </div>
              </div>
            )}
          </div>
        )}
        
        {activeTab === 'ponto'`;

code = code.replace(endFormMarker, uiBlock + '\n' + endFormMarker);

fs.writeFileSync('src/RecursosHumanos.tsx', code);
console.log('Done');
