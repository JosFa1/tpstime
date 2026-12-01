import { lazy, Suspense, useMemo, useSyncExternalStore } from 'react';
import { useAuth } from '../../contexts/AuthContext';
import { localPreview } from '../../localPreview';
import { websiteSession } from '../../utils/websiteSession';
import { schoolGame } from './api';
import { Game } from './Game';

const Demo = process.env.NODE_ENV === 'development' ? lazy(() => import('./demo')) : null;

function subscribe(listener: () => void) {
  const update = (event: StorageEvent) => {
    if (!event.key || ['userEmail', 'accessToken'].includes(event.key)) listener();
  };
  window.addEventListener('storage', update);
  return () => window.removeEventListener('storage', update);
}
const account = () => {
  const { access, email } = websiteSession();
  return access ? email : null;
};

export default function Unwrap() {
  // Also rerender on same-tab sign-in or sign-out through the existing provider.
  useAuth();
  const email = useSyncExternalStore(subscribe, account);
  const request = useMemo(() => schoolGame(email), [email]);
  if (process.env.NODE_ENV === 'development' && localPreview && Demo) {
    return <Suspense fallback={<p role="status">Loading Unwrap…</p>}><Demo /></Suspense>;
  }
  return <Game key={email ?? ''} request={request} />;
}
