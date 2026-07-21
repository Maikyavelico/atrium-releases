export const formatCPF = (value: any) => {
  if (!value) return '';
  let str = String(value);
  let raw = str.replace(/\D/g, '').substring(0, 11);
  if (raw.length > 9) {
    return raw.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4');
  } else if (raw.length > 6) {
    return raw.replace(/(\d{3})(\d{3})(\d{1,3})/, '$1.$2.$3');
  } else if (raw.length > 3) {
    return raw.replace(/(\d{3})(\d{1,3})/, '$1.$2');
  }
  return raw;
};

export const formatPhone = (value: any) => {
  if (!value) return '';
  let str = String(value);
  let raw = str.replace(/\D/g, '').substring(0, 11);
  if (raw.length > 10) {
    return raw.replace(/(\d{2})(\d{1})(\d{4})(\d{4})/, '($1) $2 $3-$4');
  } else if (raw.length > 6) {
    return raw.replace(/(\d{2})(\d{4})(\d{0,4})/, '($1) $2-$3');
  } else if (raw.length > 2) {
    return raw.replace(/(\d{2})(\d{0,5})/, '($1) $2');
  }
  return raw;
};

export const formatCEP = (value: any) => {
  if (!value) return '';
  let str = String(value);
  let raw = str.replace(/\D/g, '').substring(0, 8);
  if (raw.length > 5) {
    return raw.replace(/^(\d{5})(\d{1,3})/, '$1-$2');
  }
  return raw;
};

export const formatDateStr = (value: any) => {
  if (!value) return '';
  let str = String(value);
  let val = str.replace(/\D/g, '').substring(0, 8);
  if (val.length > 4) val = val.substring(0, 2) + '/' + val.substring(2, 4) + '/' + val.substring(4, 8);
  else if (val.length > 2) val = val.substring(0, 2) + '/' + val.substring(2, 4);
  return val;
};

export const formatRG = (value: any) => {
  if (!value) return '';
  // RG (padrão SP): XX.XXX.XXX-X — o dígito verificador final pode ser X.
  // Máscara progressiva enquanto o usuário digita.
  let raw = String(value).toUpperCase().replace(/[^\dX]/g, '').substring(0, 9);
  // Só permite X na última posição
  raw = raw.replace(/X/g, (m, offset) => (offset === raw.length - 1 ? m : ''));
  if (raw.length > 8) return raw.replace(/^(\d{2})(\d{3})(\d{3})([\dX])/, '$1.$2.$3-$4');
  if (raw.length > 5) return raw.replace(/^(\d{2})(\d{3})(\d{1,3})/, '$1.$2.$3');
  if (raw.length > 2) return raw.replace(/^(\d{2})(\d{1,3})/, '$1.$2');
  return raw;
};

// Moeda em Real (R$ 0,00). Trata os dígitos digitados como centavos.
export const formatCurrency = (value: any) => {
  if (value === null || value === undefined) return '';
  let raw = String(value).replace(/\D/g, '');
  if (!raw) return '';
  const cents = raw.padStart(3, '0');
  let intPart = cents.slice(0, -2).replace(/^0+(?=\d)/, ''); // remove zeros à esquerda, mantém 1
  const decPart = cents.slice(-2);
  const intFormatted = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `R$ ${intFormatted},${decPart}`;
};

// Converte "R$ 1.234,56" (ou similar) para número 1234.56 — útil para cálculos/persistência numérica.
export const parseCurrency = (value: any): number => {
  if (value === null || value === undefined) return 0;
  const raw = String(value).replace(/\D/g, '');
  if (!raw) return 0;
  return parseInt(raw, 10) / 100;
};

export const formatCNPJ = (value: any) => {
  if (!value) return '';
  let str = String(value);
  let raw = str.replace(/\D/g, '').substring(0, 14);
  if (raw.length > 12) {
    return raw.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, '$1.$2.$3/$4-$5');
  } else if (raw.length > 8) {
    return raw.replace(/(\d{2})(\d{3})(\d{3})(\d{1,4})/, '$1.$2.$3/$4');
  } else if (raw.length > 5) {
    return raw.replace(/(\d{2})(\d{3})(\d{1,3})/, '$1.$2.$3');
  } else if (raw.length > 2) {
    return raw.replace(/(\d{2})(\d{1,3})/, '$1.$2');
  }
  return raw;
};
