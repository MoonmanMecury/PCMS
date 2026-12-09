'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { clsx } from 'clsx';
import { X, CheckCircle, AlertTriangle, Info, AlertCircle } from 'lucide-react';

export type ToastType = 'success' | 'error' | 'warning' | 'info';

export interface Toast {
  id: string;
  type: ToastType;
  title: string;
  message?: string;
  duration?: number;
  action?: {
    label: string;
    onClick: () => void;
  };
  dismissible?: boolean;
}

export interface ToastProps {
  toast: Toast;
  onClose: (id: string) => void;
}

const ToastItem: React.FC<ToastProps> = ({ toast, onClose }) => {
  const [isExiting, setIsExiting] = useState(false);

  const typeConfig = {
    success: { icon: CheckCircle, bg: 'bg-success-bg', border: 'border-success-border', iconColor: 'text-success', titleColor: 'text-success' },
    error: { icon: AlertCircle, bg: 'bg-error-bg', border: 'border-error-border', iconColor: 'text-error', titleColor: 'text-error' },
    warning: { icon: AlertTriangle, bg: 'bg-warning-bg', border: 'border-warning-border', iconColor: 'text-warning', titleColor: 'text-warning' },
    info: { icon: Info, bg: 'bg-info-bg', border: 'border-info-border', iconColor: 'text-info', titleColor: 'text-info' },
  };

  const config = typeConfig[toast.type];

  useEffect(() => {
    if (toast.duration !== 0) {
      const timer = setTimeout(() => {
        setIsExiting(true);
        setTimeout(() => onClose(toast.id), 200);
      }, toast.duration ?? 5000);
      return () => clearTimeout(timer);
    }
  }, [toast, onClose]);

  return (
    <div
      className={clsx(
        'fixed bottom-6 right-6 z-50 w-full max-w-sm',
        'animate-in slide-in-from-right-full duration-300 ease-out',
        isExiting && 'animate-out slide-out-to-right-full duration-200 ease-in'
      )}
    >
      <div
        className={clsx(
          'flex items-start gap-3 p-4 rounded-2xl shadow-2xl border',
          config.bg,
          config.border,
          'backdrop-blur-sm'
        )}
        role="alert"
        aria-live="polite"
      >
        <div className={clsx('p-2 rounded-xl flex-shrink-0', `${config.iconColor}/10`)} style={{ backgroundColor: `${config.iconColor}1A` }}>
          <config.icon className={clsx('w-5 h-5', config.iconColor)} aria-hidden="true" />
        </div>
        <div className="flex-1 min-w-0">
          <p className={clsx('font-semibold text-sm', config.titleColor)}>{toast.title}</p>
          {toast.message && (
            <p className="text-text-secondary text-[11px] mt-1">{toast.message}</p>
          )}
        </div>
        <div className="flex items-center gap-2 flex-shrink-0">
          {toast.action && (
            <button
              onClick={toast.action.onClick}
              className="text-xs font-semibold text-brand-primary hover:text-brand-primary-hover px-2 py-1 rounded-lg bg-bg-tertiary transition-colors"
            >
              {toast.action.label}
            </button>
          )}
          {toast.dismissible !== false && (
            <button
              onClick={() => {
                setIsExiting(true);
                setTimeout(() => onClose(toast.id), 200);
              }}
              className="p-1 text-text-muted hover:text-text-primary hover:bg-bg-tertiary rounded-lg transition-colors"
              aria-label="Dismiss"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

interface ToastContainerProps {
  toasts: Toast[];
  onClose: (id: string) => void;
}

export const ToastContainer: React.FC<ToastContainerProps> = ({ toasts, onClose }) => (
  <div className="pointer-events-none">
    {toasts.map((toast) => (
      <ToastItem key={toast.id} toast={toast} onClose={onClose} />
    ))}
  </div>
);

// Toast context and hook for global usage
import { createContext, useContext, ReactNode } from 'react';

interface ToastContextValue {
  toasts: Toast[];
  showToast: (toast: Omit<Toast, 'id'>) => string;
  hideToast: (id: string) => void;
  showSuccess: (title: string, message?: string, options?: Partial<Toast>) => string;
  showError: (title: string, message?: string, options?: Partial<Toast>) => string;
  showWarning: (title: string, message?: string, options?: Partial<Toast>) => string;
  showInfo: (title: string, message?: string, options?: Partial<Toast>) => string;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export const ToastProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [toasts, setToasts] = useState<Toast[]>([]);

  const generateId = () => `toast-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;

  const showToast = useCallback((toast: Omit<Toast, 'id'>) => {
    const id = generateId();
    const newToast: Toast = { ...toast, id };
    setToasts((prev) => [...prev, newToast]);
    return id;
  }, []);

  const hideToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const showSuccess = useCallback((title: string, message?: string, options?: Partial<Toast>) => {
    return showToast({ type: 'success', title, message, duration: 5000, ...options });
  }, [showToast]);

  const showError = useCallback((title: string, message?: string, options?: Partial<Toast>) => {
    return showToast({ type: 'error', title, message, duration: 8000, ...options });
  }, [showToast]);

  const showWarning = useCallback((title: string, message?: string, options?: Partial<Toast>) => {
    return showToast({ type: 'warning', title, message, duration: 6000, ...options });
  }, [showToast]);

  const showInfo = useCallback((title: string, message?: string, options?: Partial<Toast>) => {
    return showToast({ type: 'info', title, message, duration: 5000, ...options });
  }, [showToast]);

  return (
    <ToastContext.Provider value={{ toasts, showToast, hideToast, showSuccess, showError, showWarning, showInfo }}>
      {children}
      <ToastContainer toasts={toasts} onClose={hideToast} />
    </ToastContext.Provider>
  );
};

export const useToast = () => {
  const context = useContext(ToastContext);
  if (!context) {
    throw new Error('useToast must be used within a ToastProvider');
  }
  return context;
};