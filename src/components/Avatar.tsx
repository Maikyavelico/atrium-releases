// Avatar reutilizável — prioriza a foto (img cover/circular); só cai pra
// inicial do nome quando não há foto. Centraliza essa regra num único lugar
// (Sidebar, Chat, listas de paciente, Monitoria) em vez de duplicá-la.
export function Avatar({ src, name, size = 36 }: { src?: string | null; name?: string; size?: number }) {
  const initial = (name || '?').trim().charAt(0).toUpperCase();
  const style: React.CSSProperties = {
    width: size, height: size, borderRadius: '50%', flexShrink: 0,
    display: 'flex', alignItems: 'center', justifyContent: 'center',
  };
  if (src) {
    return <img src={src} alt={name || 'Avatar'} style={{ ...style, objectFit: 'cover' }} />;
  }
  return (
    <div style={{ ...style, background: '#64748B', color: '#FFF', fontWeight: 700, fontSize: size * 0.42 }}>
      {initial}
    </div>
  );
}

export default Avatar;
