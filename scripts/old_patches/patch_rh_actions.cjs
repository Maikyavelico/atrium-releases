const fs = require('fs');
let code = fs.readFileSync('src/RecursosHumanos.tsx', 'utf8');

code = code.replace(/import \{ Users, FileText, Briefcase, Calendar, Clock, Plus, Search, MapPin, Building, CreditCard, ChevronLeft, Save \} from 'lucide-react';/, 
  "import { Users, FileText, Briefcase, Calendar, Clock, Plus, Search, MapPin, Building, CreditCard, ChevronLeft, Save, Eye, Edit2 } from 'lucide-react';");

code = code.replace(/const \[isCreating, setIsCreating\] = useState\(false\);/, 
  "const [isCreating, setIsCreating] = useState(false);\n  const [viewingCollaborator, setViewingCollaborator] = useState<any>(null);\n  const [editingId, setEditingId] = useState<number | null>(null);");

code = code.replace(/setActiveTab\('funcionarios'\); setIsCreating\(false\);/g, 
  "setActiveTab('funcionarios'); setIsCreating(false); setViewingCollaborator(null); setEditingId(null);");

code = code.replace(/const newCollaborator = \{/g, 
  "const newCollaborator = {\n      ...formData,");

code = code.replace(/setCollaborators\(\[\.\.\.collaborators, newCollaborator\]\);\n    setIsCreating\(false\);/g, 
  "if (editingId) {\n      setCollaborators(collaborators.map(c => c.id === editingId ? { ...c, ...newCollaborator, id: editingId } : c));\n    } else {\n      setCollaborators([...collaborators, newCollaborator]);\n    }\n    setIsCreating(false);\n    setEditingId(null);");

code = code.replace(/<th style=\{\{ padding: '12px' \}\}>Status<\/th>/, 
  "<th style={{ padding: '12px' }}>Status</th>\n                        <th style={{ padding: '12px', textAlign: 'right' }}>Ações</th>");

code = code.replace(/<\/span>\n                          <\/td>\n                        <\/tr>/g, 
  "</span>\n                          </td>\n                          <td style={{ padding: '12px', textAlign: 'right' }}>\n                            <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end' }}>\n                              <button onClick={() => setViewingCollaborator(c)} style={{ background: '#F1F5F9', border: 'none', padding: '6px', borderRadius: '6px', color: '#0D6EFD', cursor: 'pointer' }} title=\"Visualizar\"><Eye size={16} /></button>\n                              <button onClick={() => { setFormData({...formData, nome: c.name, cargo: c.role, departamento: c.department, telefone: c.phone, email: c.email }); setEditingId(c.id); setIsCreating(true); }} style={{ background: '#F1F5F9', border: 'none', padding: '6px', borderRadius: '6px', color: '#10B981', cursor: 'pointer' }} title=\"Editar\"><Edit2 size={16} /></button>\n                            </div>\n                          </td>\n                        </tr>");

code = code.replace(/\{\!isCreating \? \(/, 
  "{viewingCollaborator ? (\n              <div style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>\n                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px', borderBottom: '1px solid #E2E8F0', paddingBottom: '15px' }}>\n                  <div style={{ display: 'flex', alignItems: 'center', gap: '15px' }}>\n                    <button onClick={() => setViewingCollaborator(null)} style={{ background: 'transparent', border: '1px solid #CBD5E1', padding: '6px 12px', borderRadius: '6px', color: '#475569', cursor: 'pointer', display: 'flex', alignItems: 'center' }}>\n                      <ChevronLeft size={18} /> Voltar\n                    </button>\n                    <h3 style={{ margin: 0, color: '#1E293B', fontSize: '1.3rem' }}>Perfil: {viewingCollaborator.name}</h3>\n                  </div>\n                  <button onClick={() => { setFormData({...formData, nome: viewingCollaborator.name, cargo: viewingCollaborator.role, departamento: viewingCollaborator.department, telefone: viewingCollaborator.phone, email: viewingCollaborator.email }); setEditingId(viewingCollaborator.id); setIsCreating(true); setViewingCollaborator(null); }} style={{ background: '#10B981', color: 'white', border: 'none', padding: '10px 16px', borderRadius: '8px', display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', fontWeight: 'bold' }}>\n                    <Edit2 size={18} /> Editar Cadastro\n                  </button>\n                </div>\n\n                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '20px' }}>\n                  <div style={{ background: '#F8FAFC', padding: '20px', borderRadius: '8px', border: '1px solid #E2E8F0' }}>\n                    <h4 style={{ color: '#0D6EFD', margin: '0 0 15px 0' }}>Dados Funcionais</h4>\n                    <p><strong>Cargo:</strong> {viewingCollaborator.role}</p>\n                    <p><strong>Departamento:</strong> {viewingCollaborator.department}</p>\n                    <p><strong>Status:</strong> {viewingCollaborator.status}</p>\n                  </div>\n                  <div style={{ background: '#F8FAFC', padding: '20px', borderRadius: '8px', border: '1px solid #E2E8F0' }}>\n                    <h4 style={{ color: '#0D6EFD', margin: '0 0 15px 0' }}>Contato</h4>\n                    <p><strong>Telefone:</strong> {viewingCollaborator.phone}</p>\n                    <p><strong>E-mail:</strong> {viewingCollaborator.email}</p>\n                  </div>\n                </div>\n              </div>\n            ) : !isCreating ? (");

fs.writeFileSync('src/RecursosHumanos.tsx', code);
