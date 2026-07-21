const fs = require('fs');

let code = fs.readFileSync('src/RecursosHumanos.tsx', 'utf8');

const replacement = `<div style={{ display: 'flex', flexDirection: 'column', gap: '20px', overflowY: 'auto', paddingRight: '10px' }}>
                  
                  {/* Pessoais e Contato */}
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '20px' }}>
                    <div style={{ background: '#F8FAFC', padding: '20px', borderRadius: '8px', border: '1px solid #E2E8F0' }}>
                      <h4 style={{ color: '#0D6EFD', margin: '0 0 15px 0', display: 'flex', alignItems: 'center', gap: '8px' }}><Users size={18}/> Dados Pessoais</h4>
                      <p><strong>Nome Completo:</strong> {viewingCollaborator.name}</p>
                      <p><strong>CPF:</strong> {viewingCollaborator.formData?.cpf || 'Não informado'}</p>
                      <p><strong>RG:</strong> {viewingCollaborator.formData?.rg || 'Não informado'}</p>
                      <p><strong>Data de Nascimento:</strong> {viewingCollaborator.formData?.dataNascimento || 'Não informado'}</p>
                      <p><strong>Gênero:</strong> {viewingCollaborator.formData?.genero || 'Não informado'}</p>
                      <p><strong>Estado Civil:</strong> {viewingCollaborator.formData?.estadoCivil || 'Não informado'}</p>
                      <p><strong>Nome da Mãe:</strong> {viewingCollaborator.formData?.nomeMae || 'Não informado'}</p>
                    </div>

                    <div style={{ background: '#F8FAFC', padding: '20px', borderRadius: '8px', border: '1px solid #E2E8F0' }}>
                      <h4 style={{ color: '#0D6EFD', margin: '0 0 15px 0', display: 'flex', alignItems: 'center', gap: '8px' }}><MapPin size={18}/> Contato e Endereço</h4>
                      <p><strong>Telefone:</strong> {viewingCollaborator.phone}</p>
                      <p><strong>E-mail Pessoal:</strong> {viewingCollaborator.formData?.email || viewingCollaborator.email}</p>
                      <p><strong>E-mail Corporativo:</strong> {viewingCollaborator.formData?.emailCorp || 'Não informado'}</p>
                      <hr style={{ border: 'none', borderTop: '1px solid #E2E8F0', margin: '15px 0' }} />
                      <p><strong>CEP:</strong> {viewingCollaborator.formData?.cep || 'Não informado'}</p>
                      <p><strong>Endereço:</strong> {viewingCollaborator.formData?.logradouro ? \`\${viewingCollaborator.formData.logradouro}, \${viewingCollaborator.formData.numero} \${viewingCollaborator.formData.complemento ? ' - ' + viewingCollaborator.formData.complemento : ''}\` : 'Não informado'}</p>
                      <p><strong>Bairro:</strong> {viewingCollaborator.formData?.bairro || 'Não informado'}</p>
                      <p><strong>Cidade/UF:</strong> {viewingCollaborator.formData?.cidade ? \`\${viewingCollaborator.formData.cidade} - \${viewingCollaborator.formData.uf}\` : 'Não informado'}</p>
                    </div>
                  </div>

                  {/* Funcionais e Bancários */}
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '20px' }}>
                    <div style={{ background: '#F8FAFC', padding: '20px', borderRadius: '8px', border: '1px solid #E2E8F0' }}>
                      <h4 style={{ color: '#0D6EFD', margin: '0 0 15px 0', display: 'flex', alignItems: 'center', gap: '8px' }}><Briefcase size={18}/> Dados Funcionais</h4>
                      <p><strong>Cargo:</strong> {viewingCollaborator.role}</p>
                      <p><strong>Departamento:</strong> {viewingCollaborator.department}</p>
                      <p><strong>Tipo de Contrato:</strong> {viewingCollaborator.formData?.tipoContrato || 'Não informado'}</p>
                      <p><strong>Carga Horária:</strong> {viewingCollaborator.formData?.cargaHoraria ? \`\${viewingCollaborator.formData.cargaHoraria}h\` : 'Não informado'}</p>
                      <p><strong>Salário Base:</strong> {viewingCollaborator.formData?.salario ? \`R$ \${viewingCollaborator.formData.salario}\` : 'Não informado'}</p>
                      <p><strong>Data de Admissão:</strong> {viewingCollaborator.formData?.dataAdmissao || 'Não informado'}</p>
                      <p><strong>Status:</strong> {viewingCollaborator.status}</p>
                      
                      {(viewingCollaborator.formData?.registroConselho || viewingCollaborator.formData?.especialidade) && (
                        <>
                          <hr style={{ border: 'none', borderTop: '1px solid #E2E8F0', margin: '15px 0' }} />
                          <h5 style={{ color: '#64748B', margin: '0 0 10px 0' }}>Credenciais Profissionais</h5>
                          <p><strong>Conselho/Registro:</strong> {viewingCollaborator.formData?.registroConselho} {viewingCollaborator.formData?.ufConselho ? \`(\${viewingCollaborator.formData.ufConselho})\` : ''}</p>
                          <p><strong>Especialidade:</strong> {viewingCollaborator.formData?.especialidade}</p>
                        </>
                      )}
                    </div>

                    <div style={{ background: '#F8FAFC', padding: '20px', borderRadius: '8px', border: '1px solid #E2E8F0' }}>
                      <h4 style={{ color: '#0D6EFD', margin: '0 0 15px 0', display: 'flex', alignItems: 'center', gap: '8px' }}><CreditCard size={18}/> Dados Bancários</h4>
                      <p><strong>Banco:</strong> {viewingCollaborator.formData?.banco || 'Não informado'}</p>
                      <p><strong>Agência:</strong> {viewingCollaborator.formData?.agencia || 'Não informado'}</p>
                      <p><strong>Conta:</strong> {viewingCollaborator.formData?.conta || 'Não informado'}</p>
                      <p><strong>Tipo de Conta:</strong> {viewingCollaborator.formData?.tipoConta || 'Não informado'}</p>
                      <p><strong>Chave PIX:</strong> {viewingCollaborator.formData?.chavePix || 'Não informado'}</p>
                    </div>
                  </div>

                </div>`;

// We find the grid layout and replace it entirely until the end of the view profile block
const startMatch = `<div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '20px' }}>`;
const endMatch = `</div>
              </div>
            ) : !isCreating ? (`;

const blockStartIndex = code.indexOf(startMatch);
const blockEndIndex = code.indexOf(endMatch, blockStartIndex);

if (blockStartIndex > -1 && blockEndIndex > -1) {
  const before = code.substring(0, blockStartIndex);
  const after = code.substring(blockEndIndex);
  const newCode = before + replacement + '\n              ' + after;
  fs.writeFileSync('src/RecursosHumanos.tsx', newCode);
  console.log('Success');
} else {
  console.log('Could not find block to replace');
}
