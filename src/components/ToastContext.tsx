import { createContext, useContext, useState, useCallback } from 'react';
import type { ReactNode } from 'react';
import { CheckCircle, XCircle, Info, AlertTriangle } from 'lucide-react';

type ToastType = 'success' | 'error' | 'info' | 'warning';

interface Toast {
  id: string;
  message: string;
  type: ToastType;
}

interface ToastContextData {
  addToast: (message: string, type: ToastType) => void;
}

const ToastContext = createContext<ToastContextData>({} as ToastContextData);

export const ToastProvider = ({ children }: { children: ReactNode }) => {
  const [toasts, setToasts] = useState<Toast[]>([]);

  const addToast = useCallback((message: string, type: ToastType) => {
    const id = Math.random().toString(36).substr(2, 9);
    setToasts((state) => [...state, { id, message, type }]);

    setTimeout(() => {
      setToasts((state) => state.filter((toast) => toast.id !== id));
    }, 3000);
  }, []);

  return (
    <ToastContext.Provider value={{ addToast }}>
      {children}
      <div style={{
        position: 'fixed',
        bottom: '20px',
        right: '20px',
        display: 'flex',
        flexDirection: 'column',
        gap: '10px',
        zIndex: 9999
      }}>
        {toasts.map((toast) => (
          <div key={toast.id} style={{
            display: 'flex',
            alignItems: 'center',
            gap: '12px',
            background: 'white',
            color: '#374151',
            padding: '16px 20px',
            borderRadius: '8px',
            boxShadow: '0 4px 12px rgba(0,0,0,0.15)',
            borderLeft: `4px solid ${
              toast.type === 'success' ? '#10B981' : 
              toast.type === 'error' ? '#EF4444' : 
              toast.type === 'warning' ? '#F59E0B' : '#3B82F6'
            }`,
            animation: 'slideIn 0.3s ease-out forwards',
            minWidth: '300px'
          }}>
            {toast.type === 'success' && <CheckCircle size={24} color="#10B981" />}
            {toast.type === 'error' && <XCircle size={24} color="#EF4444" />}
            {toast.type === 'info' && <Info size={24} color="#3B82F6" />}
            {toast.type === 'warning' && <AlertTriangle size={24} color="#F59E0B" />}
            <span style={{ fontWeight: 500, fontSize: '0.95rem' }}>{toast.message}</span>
          </div>
        ))}
      </div>
      <style>
        {`
          @keyframes slideIn {
            from { transform: translateX(100%); opacity: 0; }
            to { transform: translateX(0); opacity: 1; }
          }
        `}
      </style>
    </ToastContext.Provider>
  );
};

export const useToast = () => useContext(ToastContext);
