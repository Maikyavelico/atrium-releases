const fs = require('fs');

let code = fs.readFileSync('src/RecursosHumanos.tsx', 'utf8');

// Add getIpc
if (!code.includes('const getIpc')) {
  code = code.replace("export const RecursosHumanos = () => {", 
    "const getIpc = () => { return (window as any).require ? (window as any).require('electron').ipcRenderer : null; };\n\nexport const RecursosHumanos = () => {");
}

// Replace the mock state initialization and add useEffect
code = code.replace(/const \[collaborators, setCollaborators\] = useState<any\[\]>\(\[[\s\S]*?\]\);/, 
`const [collaborators, setCollaborators] = useState<any[]>([]);

  useEffect(() => {
    fetchCollaborators();
  }, []);

  const fetchCollaborators = async () => {
    const ipc = getIpc();
    if (ipc) {
      const data = await ipc.invoke('get-collaborators');
      setCollaborators(data || []);
    }
  };`);

// Update handleSave
code = code.replace(/const handleSave = \(\) => \{[\s\S]*?setEditingId\(null\);/m, 
`const handleSave = async () => {
    if (!formData.nome || !formData.cargo) {
      addToast('Nome e Cargo são obrigatórios.', 'error');
      return;
    }

    const payload = {
      name: formData.nome,
      role: formData.cargo,
      department: formData.departamento || 'Não Informado',
      status: 'Ativo',
      phone: formData.telefone,
      email: formData.emailCorp || formData.email,
      formData: formData
    };

    const ipc = getIpc();
    if (ipc) {
      if (editingId) {
        await ipc.invoke('update-collaborator', { ...payload, id: editingId });
      } else {
        await ipc.invoke('create-collaborator', payload);
      }
      fetchCollaborators();
    } else {
      // Fallback for browser only
      if (editingId) {
        setCollaborators(collaborators.map(c => c.id === editingId ? { ...c, ...payload, id: editingId } : c));
      } else {
        setCollaborators([...collaborators, { ...payload, id: Date.now() }]);
      }
    }
    
    setIsCreating(false);
    setEditingId(null);`);

// Update the Edit button to populate FULL form_data if available
code = code.replace(/setFormData\(\{...formData, nome: c\.name, cargo: c\.role, departamento: c\.department, telefone: c\.phone, email: c\.email \}\);/, 
  "setFormData(c.formData && c.formData.nome ? c.formData : {...formData, nome: c.name, cargo: c.role, departamento: c.department, telefone: c.phone, email: c.email });");

// Replace viewing profile to display more info from formData if available
const newViewProfile = `{viewingCollaborator ? (
              <div style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px', borderBottom: '1px solid #E2E8F0', paddingBottom: '15px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '15px' }}>
                    <button onClick={() => setViewingCollaborator(null)} style={{ background: 'transparent', border: '1px solid #CBD5E1', padding: '6px 12px', borderRadius: '6px', color: '#475569', cursor: 'pointer', display: 'flex', alignItems: 'center' }}>
                      <ChevronLeft size={18} /> Voltar
                    </button>
                    <h3 style={{ margin: 0, color: '#1E293B', fontSize: '1.3rem' }}>Perfil: {viewingCollaborator.name}</h3>
                  </div>
                  <button onClick={() => { setFormData(viewingCollaborator.formData && viewingCollaborator.formData.nome ? viewingCollaborator.formData : {...formData, nome: viewingCollaborator.name, cargo: viewingCollaborator.role, departamento: viewingCollaborator.department, telefone: viewingCollaborator.phone, email: viewingCollaborator.email }); setEditingId(viewingCollaborator.id); setIsCreating(true); setViewingCollaborator(null); }} style={{ background: '#10B981', color: 'white', border: 'none', padding: '10px 16px', borderRadius: '8px', display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', fontWeight: 'bold' }}>
                    <Edit2 size={18} /> Editar Cadastro
                  </button>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '20px' }}>
                  <div style={{ background: '#F8FAFC', padding: '20px', borderRadius: '8px', border: '1px solid #E2E8F0' }}>
                    <h4 style={{ color: '#0D6EFD', margin: '0 0 15px 0' }}>Dados Funcionais</h4>
                    <p><strong>Cargo:</strong> {viewingCollaborator.role}</p>
                    <p><strong>Departamento:</strong> {viewingCollaborator.department}</p>
                    <p><strong>Tipo de Contrato:</strong> {viewingCollaborator.formData?.tipoContrato || 'Não informado'}</p>
                    <p><strong>Status:</strong> {viewingCollaborator.status}</p>
                  </div>
                  <div style={{ background: '#F8FAFC', padding: '20px', borderRadius: '8px', border: '1px solid #E2E8F0' }}>
                    <h4 style={{ color: '#0D6EFD', margin: '0 0 15px 0' }}>Contato</h4>
                    <p><strong>Telefone:</strong> {viewingCollaborator.phone}</p>
                    <p><strong>E-mail:</strong> {viewingCollaborator.email}</p>
                  </div>
                </div>
              </div>
            )`;
code = code.replace(/\{viewingCollaborator \? \([\s\S]*?\) \: !isCreating \? \(/, newViewProfile + ' : !isCreating ? (');

fs.writeFileSync('src/RecursosHumanos.tsx', code);
