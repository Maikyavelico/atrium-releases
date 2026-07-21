const fs = require('fs');
let code = fs.readFileSync('src/RecursosHumanos.tsx', 'utf8');

// 1. Add isEditingPassword state
if (!code.includes('const [isEditingPassword')) {
  code = code.replace(/const \[editingId, setEditingId\] = useState<number \| null>\(null\);/, 
    `const [editingId, setEditingId] = useState<number | null>(null);
  const [isEditingPassword, setIsEditingPassword] = useState(true);`);
}

// 2. Set isEditingPassword on Edit Profile
code = code.replace(/setEditingId\(c\.id\); setIsCreating\(true\);/g, 
  `setEditingId(c.id); setIsCreating(true); setIsEditingPassword(!(c.formData && c.formData.systemPassword));`);

// Also for Edit Profile inside Viewing Collaborator
code = code.replace(/setEditingId\(viewingCollaborator\.id\); setIsCreating\(true\);/g, 
  `setEditingId(viewingCollaborator.id); setIsCreating(true); setIsEditingPassword(!(viewingCollaborator.formData && viewingCollaborator.formData.systemPassword));`);

// Also when clicking "Novo Colaborador"
code = code.replace(/onClick=\{\(\) => setIsCreating\(true\)\}/g, 
  `onClick={() => { setIsCreating(true); setIsEditingPassword(true); }}`);

// 3. Add getPasswordColor helpers right before the form UI
const colorHelpers = `
  const getPasswordColor = () => {
    if (!formData.systemPassword) return 'rgba(13, 110, 253, 0.3)';
    const passRegex = /^(?=.*[A-Z])(?=.*\\d)(?=.*[^a-zA-Z\\d]).{8,}$/;
    return passRegex.test(formData.systemPassword) ? '#10B981' : '#EF4444';
  };

  const getConfirmPasswordColor = () => {
    if (!formData.confirmPassword) return 'rgba(13, 110, 253, 0.3)';
    return formData.confirmPassword === formData.systemPassword ? '#10B981' : '#EF4444';
  };
`;

if (!code.includes('getPasswordColor')) {
  code = code.replace(/const filteredCollaborators = collaborators\.filter/, 
    colorHelpers + '\n  const filteredCollaborators = collaborators.filter');
}

// 4. Replace the existing System Access grid with the new UI logic
const newGrid = `
                        {formData.hasSystemAccess && (
                          <div style={{ marginTop: '15px' }}>
                            {isEditingPassword ? (
                              <>
                                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '15px', marginBottom: '15px' }}>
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
                                      <input type="password" className="form-input" name="systemPassword" value={formData.systemPassword} onChange={handleChange} placeholder="••••••••" style={{ paddingLeft: '35px', borderColor: getPasswordColor(), borderWidth: formData.systemPassword ? '2px' : '1px' }} />
                                    </div>
                                    <small style={{ color: '#64748B', display: 'block', marginTop: '4px', fontSize: '0.75rem' }}>Mín. 8 dígitos, 1 maiúscula, 1 número e 1 caractere especial</small>
                                  </div>
                                  <div>
                                    <label style={{ display: 'block', marginBottom: '5px', fontWeight: 'bold', color: '#475569', fontSize: '0.9rem' }}>Confirmar Senha *</label>
                                    <div style={{ position: 'relative' }}>
                                      <Lock size={16} color="#94A3B8" style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)' }} />
                                      <input type="password" className="form-input" name="confirmPassword" value={formData.confirmPassword} onChange={handleChange} placeholder="••••••••" style={{ paddingLeft: '35px', borderColor: getConfirmPasswordColor(), borderWidth: formData.confirmPassword ? '2px' : '1px' }} />
                                    </div>
                                  </div>
                                </div>
                                <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                                  <button type="button" onClick={() => {
                                    const passRegex = /^(?=.*[A-Z])(?=.*\\d)(?=.*[^a-zA-Z\\d]).{8,}$/;
                                    if (!formData.systemLogin || !formData.systemPassword) {
                                      addToast('Preencha o login e a senha.', 'error');
                                      return;
                                    }
                                    if (!passRegex.test(formData.systemPassword)) {
                                      addToast('A senha não atende aos requisitos mínimos.', 'error');
                                      return;
                                    }
                                    if (formData.systemPassword !== formData.confirmPassword) {
                                      addToast('As senhas não coincidem.', 'error');
                                      return;
                                    }
                                    setIsEditingPassword(false);
                                    addToast('Credenciais locais válidas. Lembre-se de Salvar o Cadastro!', 'success');
                                  }} style={{ background: '#0D6EFD', color: 'white', border: 'none', padding: '8px 16px', borderRadius: '6px', fontWeight: 'bold', cursor: 'pointer' }}>Salvar Credenciais</button>
                                </div>
                              </>
                            ) : (
                              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', background: 'white', padding: '15px', borderRadius: '8px', border: '1px solid #E2E8F0' }}>
                                <div>
                                  <p style={{ margin: '0 0 5px 0', fontWeight: 'bold', color: '#1E293B' }}>Credenciais de Acesso Prontas</p>
                                  <p style={{ margin: 0, color: '#64748B', fontSize: '0.9rem' }}>Login configurado: <strong>{formData.systemLogin}</strong></p>
                                </div>
                                <button type="button" onClick={() => setIsEditingPassword(true)} style={{ background: 'transparent', border: '1px solid #CBD5E1', color: '#475569', padding: '6px 12px', borderRadius: '6px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 'bold' }}>
                                  <Edit2 size={16} /> Editar Senha
                                </button>
                              </div>
                            )}
                          </div>
                        )}
`;

const oldGridStart = `{formData.hasSystemAccess && (
                          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '15px', marginTop: '15px' }}>`;
const oldGridEnd = `</div>
                          </div>
                        )}`;

const startIndex = code.indexOf(oldGridStart);
const endIndex = code.indexOf(oldGridEnd, startIndex) + oldGridEnd.length;

if (startIndex > -1 && endIndex > -1) {
  code = code.substring(0, startIndex) + newGrid + code.substring(endIndex);
  fs.writeFileSync('src/RecursosHumanos.tsx', code);
  console.log('Success replacing grid');
} else {
  console.log('Failed to find grid');
}
