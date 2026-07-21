# Clínica Alpha — Sistema de Gestão Interna

Sistema desktop (Electron) para gestão de clínica psiquiátrica e reabilitação de dependentes químicos.

## Módulos

| Módulo | Descrição |
|--------|-----------|
| **Administrativo** | Cadastro de pacientes, internações, altas, ressocializações |
| **Médico** | Prontuário, prescrições, evoluções, CID-10/11, escalas |
| **Enfermagem** | Sinais vitais, Ronda Prancheta, administração de medicamentos |
| **Farmácia** | Controle de estoque, dispensações, solicitações |
| **Psicologia** | Notas narrativas, escalas Beck, avaliação de risco |
| **Serviço Social** | Contatos, ligações, documentos pendentes |
| **Nutrição** | Avaliação antropométrica, planos alimentares |
| **Monitoria** | Leitos, quartos, ocorrências disciplinares |
| **Matriciamento** | Reunião de equipe, decisões por paciente |
| **Recursos Humanos** | Colaboradores, controle de ponto, atestados, escalas |
| **Relatório de Plantão** | Registros de passagem de plantão |
| **Arquivo Morto** | Prontuários arquivados |

## Setup

```bash
# Instalar dependências
npm install

# Desenvolvimento
npm run dev

# Build para produção
npm run dist
```

## Login Padrão

Cadastre o primeiro colaborador pelo módulo de RH com acesso ao sistema. O login é criado na aba **Quadro de Acessos**.

## Estrutura de Dados

- **Banco local:** `%APPDATA%/ClinicaAlpha/ServidorClinica/clinica.db`
- **Fotos de pacientes:** `%APPDATA%/ClinicaAlpha/paciente/photos/`
- **Backup:** copie o arquivo `.db` para backup manual

## Requisitos

- Node.js 18+
- Windows (build atual via electron-builder)
- 4GB RAM mínimo

## Segurança

- Senhas são hashed com scrypt (não armazene senhas em texto plano)
- Sessões expiram após 8h
- Todos os acessos a prontuários são auditados
- PHI (dados de saúde) não deve ser commitado no repositório
