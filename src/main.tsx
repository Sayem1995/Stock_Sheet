import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { FirebaseErrorBoundary } from './components/FirebaseErrorBoundary.tsx';
import { FirebaseProvider } from './contexts/FirebaseContext.tsx';
import './index.css';

const FIRESTORE_RECOVERY_KEY = 'stocksheet_fs_recovery_ts';

function isFirestoreAssertionMessage(raw: unknown): boolean {
  const text =
    raw instanceof Error ? raw.message : typeof raw === 'string' ? raw : String(raw ?? '');
  return (
    text.includes('INTERNAL ASSERTION FAILED') ||
    text.includes('ID: ca9') ||
    text.includes('ID: b815')
  );
}

function recoverFromFirestoreAssertion() {
  try {
    const now = Date.now();
    const last = Number(window.sessionStorage.getItem(FIRESTORE_RECOVERY_KEY) || '0');
    if (now - last < 30_000) return;
    window.sessionStorage.setItem(FIRESTORE_RECOVERY_KEY, String(now));
    window.location.reload();
  } catch {
    // Ignore restricted storage environments
  }
}

window.addEventListener('error', (event) => {
  if (isFirestoreAssertionMessage(event.error ?? event.message)) {
    event.preventDefault();
    recoverFromFirestoreAssertion();
  }
});

window.addEventListener('unhandledrejection', (event) => {
  if (isFirestoreAssertionMessage(event.reason)) {
    event.preventDefault();
    recoverFromFirestoreAssertion();
  }
});

createRoot(document.getElementById('root')!).render(
  <FirebaseErrorBoundary>
    <FirebaseProvider>
      <App />
    </FirebaseProvider>
  </FirebaseErrorBoundary>
);
