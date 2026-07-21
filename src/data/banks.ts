// Lista de bancos FEBRABAN (Código COMPE + Nome). Usada no cadastro de colaboradores
// para popular `bank_code` corretamente — insumo da futura remessa CNAB 240/400.
// Subconjunto dos participantes mais usados; ampliável sem migração de schema.
export interface Bank { code: string; name: string; }

export const BANKS: Bank[] = [
  { code: '001', name: 'Banco do Brasil S.A.' },
  { code: '033', name: 'Banco Santander (Brasil) S.A.' },
  { code: '104', name: 'Caixa Econômica Federal' },
  { code: '237', name: 'Banco Bradesco S.A.' },
  { code: '341', name: 'Itaú Unibanco S.A.' },
  { code: '260', name: 'Nu Pagamentos S.A. (Nubank)' },
  { code: '077', name: 'Banco Inter S.A.' },
  { code: '212', name: 'Banco Original S.A.' },
  { code: '336', name: 'Banco C6 S.A.' },
  { code: '655', name: 'Banco Votorantim S.A. (Neon)' },
  { code: '290', name: 'PagSeguro Internet S.A. (PagBank)' },
  { code: '323', name: 'Mercado Pago' },
  { code: '380', name: 'PicPay Serviços S.A.' },
  { code: '208', name: 'Banco BTG Pactual S.A.' },
  { code: '422', name: 'Banco Safra S.A.' },
  { code: '070', name: 'BRB - Banco de Brasília S.A.' },
  { code: '085', name: 'Cooperativa Central de Crédito - Ailos' },
  { code: '748', name: 'Banco Cooperativo Sicredi S.A.' },
  { code: '756', name: 'Banco Cooperativo do Brasil S.A. (Sicoob)' },
  { code: '136', name: 'Unicred Cooperativa' },
  { code: '041', name: 'Banco do Estado do Rio Grande do Sul S.A. (Banrisul)' },
  { code: '004', name: 'Banco do Nordeste do Brasil S.A.' },
  { code: '021', name: 'Banco Banestes S.A.' },
  { code: '047', name: 'Banco do Estado de Sergipe S.A. (Banese)' },
  { code: '389', name: 'Banco Mercantil do Brasil S.A.' },
  { code: '399', name: 'Kirton Bank S.A. (HSBC)' },
  { code: '745', name: 'Banco Citibank S.A.' },
  { code: '318', name: 'Banco BMG S.A.' },
  { code: '626', name: 'Banco C6 Consignado S.A.' },
  { code: '121', name: 'Banco Agibank S.A.' },
  { code: '197', name: 'Stone Instituição de Pagamento S.A.' },
];

export const bankLabel = (code?: string | null): string => {
  if (!code) return '';
  const b = BANKS.find(x => x.code === code);
  return b ? `${b.code} - ${b.name}` : code;
};
