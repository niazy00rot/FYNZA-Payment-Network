import { useEffect } from 'react';
import { Toast, useToasts } from './ui';

/* One host for every transient message, mounted once by the app shell. */
export default function Toaster() {
  const { items, push, dismiss } = useToasts();
  useEffect(() => {
    const onToast = (event) => {
      const detail = event.detail || {};
      push(detail.tone || 'success', detail.title || '', detail.text || '', detail.retry);
    };
    window.addEventListener('fynza:toast', onToast);
    return () => window.removeEventListener('fynza:toast', onToast);
  }, [push]);
  return <Toast items={items} onDismiss={dismiss} />;
}
