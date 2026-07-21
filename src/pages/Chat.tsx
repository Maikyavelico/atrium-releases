// Módulo Chat — comunicação interna entre colaboradores.
// REGRA DE COMPLIANCE: Edição e exclusão de mensagens desabilitadas por exigência jurídica e prontuário inviolável.
import { useState, useEffect, useRef } from 'react';
import { Search, Paperclip, Send, Lock, MessageSquare } from 'lucide-react';
import { getIpc } from '../utils/ipc';
import { useToast } from '../components/ToastContext';
import { Avatar } from '../components/Avatar';

type Contact = {
  id: number;
  name: string;
  role?: string;
  department?: string;
  photo_base64?: string | null;
};

type Message = {
  id: number;
  sender_id: number;
  receiver_id: number;
  content: string;
  timestamp: string;
};

type GroupMessage = {
  id: number;
  room_key: string;
  sender_id: number;
  sender_name: string;
  content: string;
  timestamp: string;
};

type Room = { key: string; name: string; roles: string[] };

// Salas de Diálogo em Grupo — automáticas, populadas por cargo (role) do
// colaborador logado. Sem cadastro manual de membros: quem tem o cargo, tem acesso.
const GROUP_ROOMS: Room[] = [
  {
    key: 'enfermaria',
    name: 'Sala da Enfermaria',
    roles: ['Médico', 'Enfermeiro', 'Técnico de Enfermagem', 'Farmacêutico', 'Nutricionista', 'Diretor'],
  },
  {
    key: 'multiprofissional',
    name: 'Sala Multiprofissional',
    roles: ['Diretor', 'Administrativo', 'Psicólogo', 'Farmacêutico', 'Nutricionista', 'Monitor', 'Assistente Social', 'Enfermeiro', 'Técnico de Enfermagem', 'Médico'],
  },
];

export default function Chat() {
  const { addToast } = useToast();
  const [currentUser, setCurrentUser] = useState<any>(null);
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [search, setSearch] = useState('');
  const [activeContact, setActiveContact] = useState<Contact | null>(null);
  const [activeRoom, setActiveRoom] = useState<Room | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [groupMessages, setGroupMessages] = useState<GroupMessage[]>([]);
  const [newMessage, setNewMessage] = useState('');
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const visibleRooms = GROUP_ROOMS.filter(r => currentUser?.role && r.roles.includes(currentUser.role));

  useEffect(() => {
    const ipc = getIpc();
    if (!ipc) return;
    ipc.getSession().then((s: any) => setCurrentUser(s)).catch(() => {});
  }, []);

  useEffect(() => {
    if (!currentUser) return;
    const ipc = getIpc();
    if (!ipc) return;
    ipc.invoke('get-chat-contacts', { current_user_id: currentUser.id }).then(setContacts).catch(() => {});
  }, [currentUser]);

  useEffect(() => {
    if (!activeContact || !currentUser) return;
    const ipc = getIpc();
    if (!ipc) return;
    const fetchMessages = async () => {
      const msgs = await ipc.invoke('get-chat-messages', { user1_id: currentUser.id, user2_id: activeContact.id });
      setMessages(msgs || []);
      await ipc.invoke('mark-chat-messages-read', { sender_id: activeContact.id, receiver_id: currentUser.id });
    };
    fetchMessages();
    const interval = setInterval(fetchMessages, 3000);
    return () => clearInterval(interval);
  }, [activeContact, currentUser]);

  useEffect(() => {
    if (!activeRoom) return;
    const ipc = getIpc();
    if (!ipc) return;
    const fetchGroupMessages = async () => {
      const msgs = await ipc.invoke('get-chat-group-messages', { room_key: activeRoom.key });
      setGroupMessages(msgs || []);
    };
    fetchGroupMessages();
    const interval = setInterval(fetchGroupMessages, 3000);
    return () => clearInterval(interval);
  }, [activeRoom]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, groupMessages]);

  const openContact = (c: Contact) => {
    setActiveRoom(null);
    setActiveContact(c);
  };

  const openRoom = (r: Room) => {
    setActiveContact(null);
    setActiveRoom(r);
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newMessage.trim() || !currentUser) return;
    const ipc = getIpc();
    if (!ipc) return;
    if (activeRoom) {
      await ipc.invoke('send-chat-group-message', {
        room_key: activeRoom.key,
        sender_id: currentUser.id,
        sender_name: currentUser.name,
        content: newMessage.trim(),
      });
      setNewMessage('');
      const msgs = await ipc.invoke('get-chat-group-messages', { room_key: activeRoom.key });
      setGroupMessages(msgs || []);
      return;
    }
    if (!activeContact) return;
    await ipc.invoke('send-chat-message', {
      sender_id: currentUser.id,
      sender_name: currentUser.name,
      receiver_id: activeContact.id,
      content: newMessage.trim(),
    });
    setNewMessage('');
    const msgs = await ipc.invoke('get-chat-messages', { user1_id: currentUser.id, user2_id: activeContact.id });
    setMessages(msgs || []);
  };

  const handleAttach = () => {
    addToast('O envio de anexos estará disponível em breve.', 'info');
  };

  const filteredContacts = contacts.filter(c => c.name.toLowerCase().includes(search.toLowerCase()));
  const onlineContacts = contacts.slice(0, 8);

  const formatTime = (timestamp: string) => {
    const d = new Date(timestamp);
    d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  };

  return (
    <div className="chat-module">
      {/* Painel Esquerdo — Lista (30%) */}
      <div className="chat-module__list">
        <div className="chat-module__search">
          <Search size={16} />
          <input type="text" placeholder="Buscar conversa..." value={search} onChange={e => setSearch(e.target.value)} />
        </div>

        <div className="chat-module__section-title">Online</div>
        <div className="chat-module__online">
          {onlineContacts.length === 0 ? (
            <span style={{ fontSize: '0.78rem', color: '#94A3B8', padding: '0 4px' }}>Nenhum colaborador disponível.</span>
          ) : (
            onlineContacts.map(c => (
              <div key={c.id} className="chat-module__online-item" onClick={() => openContact(c)}>
                <div className="chat-module__online-avatar">
                  <Avatar src={c.photo_base64} name={c.name} size={44} />
                  <span className="chat-module__online-dot" />
                </div>
                <span>{c.name.split(' ')[0]}</span>
              </div>
            ))
          )}
        </div>

        <div className="chat-module__section-title">Conversas</div>
        <div className="chat-module__contacts">
          {filteredContacts.map(c => (
            <div
              key={c.id}
              className={`chat-module__contact ${!activeRoom && activeContact?.id === c.id ? 'active' : ''}`}
              onClick={() => openContact(c)}
            >
              <Avatar src={c.photo_base64} name={c.name} size={40} />
              <div>
                <div className="chat-module__contact-name">{c.name}</div>
                <div className="chat-module__contact-sub">{c.role}{c.department ? ` · ${c.department}` : ''}</div>
              </div>
            </div>
          ))}

          <div className="chat-module__section-title">Salas de Diálogo em grupo</div>
          {visibleRooms.map(room => (
            <div
              key={room.key}
              className={`chat-module__room ${activeRoom?.key === room.key ? 'active' : ''}`}
              onClick={() => openRoom(room)}
            >
              <MessageSquare size={16} />
              {room.name}
            </div>
          ))}
        </div>
      </div>

      {/* Painel Direito — Conversa Ativa (70%) */}
      <div className="chat-module__conversation">
        {!activeContact && !activeRoom ? (
          <div className="chat-module__empty chat-module__empty--main">
            <MessageSquare size={56} strokeWidth={1.25} />
            <p>Selecione uma conversa para começar.</p>
          </div>
        ) : activeRoom ? (
          <>
            <div className="chat-module__conv-header">
              <div className="chat-module__room-icon">
                <MessageSquare size={20} />
              </div>
              <div className="chat-module__conv-header-info">
                <h3>{activeRoom.name}</h3>
                <div className="chat-module__conv-header-status">Sala de Diálogo em grupo</div>
              </div>
              <div className="chat-module__seal">
                <Lock size={12} />
                Histórico Clínico Inviolável
              </div>
            </div>

            <div className="chat-module__messages">
              {groupMessages.length === 0 ? (
                <div className="chat-module__empty">Nenhuma mensagem ainda. Mande um "Oi!"</div>
              ) : (
                groupMessages.map(msg => {
                  const isMe = msg.sender_id === currentUser?.id;
                  return (
                    <div key={msg.id} className={`chat-module__bubble-row ${isMe ? 'sent' : 'received'}`}>
                      <div className={`chat-module__bubble ${isMe ? 'sent' : 'received'}`}>
                        {!isMe && <div className="chat-module__bubble-sender">{msg.sender_name}</div>}
                        {msg.content}
                        <span className="chat-module__bubble-time">{formatTime(msg.timestamp)}</span>
                      </div>
                    </div>
                  );
                })
              )}
              <div ref={messagesEndRef} />
            </div>

            <form className="chat-module__input-area" onSubmit={handleSend}>
              <div className="chat-module__input-wrap">
                <button type="button" className="chat-module__attach-btn" onClick={handleAttach} title="Anexar arquivo">
                  <Paperclip size={18} />
                </button>
                <input
                  type="text"
                  placeholder="Mensagem..."
                  value={newMessage}
                  onChange={e => setNewMessage(e.target.value)}
                />
              </div>
              <button type="submit" className="chat-module__send-btn" disabled={!newMessage.trim()}>
                <Send size={16} />
              </button>
            </form>
          </>
        ) : activeContact ? (
          <>
            <div className="chat-module__conv-header">
              <Avatar src={activeContact.photo_base64} name={activeContact.name} size={42} />
              <div className="chat-module__conv-header-info">
                <h3>{activeContact.name}</h3>
                <div className="chat-module__conv-header-status">{activeContact.role || 'Online'}</div>
              </div>
              <div className="chat-module__seal">
                <Lock size={12} />
                Histórico Clínico Inviolável
              </div>
            </div>

            <div className="chat-module__messages">
              {messages.length === 0 ? (
                <div className="chat-module__empty">Nenhuma mensagem ainda. Mande um "Oi!"</div>
              ) : (
                messages.map(msg => {
                  const isMe = msg.sender_id === currentUser?.id;
                  return (
                    <div key={msg.id} className={`chat-module__bubble-row ${isMe ? 'sent' : 'received'}`}>
                      <div className={`chat-module__bubble ${isMe ? 'sent' : 'received'}`}>
                        {msg.content}
                        <span className="chat-module__bubble-time">{formatTime(msg.timestamp)}</span>
                      </div>
                    </div>
                  );
                })
              )}
              <div ref={messagesEndRef} />
            </div>

            <form className="chat-module__input-area" onSubmit={handleSend}>
              <div className="chat-module__input-wrap">
                <button type="button" className="chat-module__attach-btn" onClick={handleAttach} title="Anexar arquivo">
                  <Paperclip size={18} />
                </button>
                <input
                  type="text"
                  placeholder="Mensagem..."
                  value={newMessage}
                  onChange={e => setNewMessage(e.target.value)}
                />
              </div>
              <button type="submit" className="chat-module__send-btn" disabled={!newMessage.trim()}>
                <Send size={16} />
              </button>
            </form>
          </>
        ) : null}
      </div>
    </div>
  );
}
