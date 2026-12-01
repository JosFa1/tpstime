import React, { useEffect, useRef, useState } from 'react';
import './WhatsNew.css';

const STORAGE_KEY = 'tpstime-christmas-update-2026';

export default function WhatsNew() {
  const dialog = useRef<HTMLDialogElement>(null);
  const [visible, setVisible] = useState(() => {
    try { return localStorage.getItem(STORAGE_KEY) !== 'seen'; } catch { return true; }
  });

  useEffect(() => {
    if (!visible || !dialog.current) return;
    if (!dialog.current.open) dialog.current.showModal();
    try { localStorage.setItem(STORAGE_KEY, 'seen'); } catch { /* The prompt can appear again if storage is unavailable. */ }
  }, [visible]);

  function dismiss() {
    setVisible(false);
  }

  if (!visible) return null;
  return <dialog ref={dialog} className="whats-new" aria-labelledby="whats-new-title" aria-describedby="whats-new-description" onClose={dismiss}>
    <h1 id="whats-new-title">Happy holidays from TPSTime!</h1>
    <p id="whats-new-description">Christmas mode brings gentle snowfall. Switch themes anytime in <strong>Settings → Theme</strong>, or turn off snowfall under <strong>Display</strong>.</p>
    <div className="whats-new__footer"><button type="button" autoFocus onClick={dismiss}>Got it</button></div>
  </dialog>;
}
