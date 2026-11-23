import { useEffect } from 'react';
import { useToast } from '../context/ToastContext.jsx';
import { setApiErrorNotifier } from '../api/client.js';

/** Connects the axios interceptor (outside React) to the toast system. Renders nothing. */
export default function ApiErrorBridge() {
  const { push } = useToast();
  useEffect(() => {
    setApiErrorNotifier((message) => push(message, 'danger', 5000));
    return () => setApiErrorNotifier(null);
  }, [push]);
  return null;
}
