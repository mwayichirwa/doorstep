'use client';

import { useEffect } from 'react';

export default function PwaRegister() {
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    if (process.env.NODE_ENV === 'development') {
      navigator.serviceWorker.getRegistrations()
        .then((registrations) => Promise.all(registrations.map((registration) => registration.unregister())))
        .catch((error: unknown) => console.error('DOORSTEP development service workers could not be removed', error));
      return;
    }
    navigator.serviceWorker.register('/sw.js').catch((error: unknown) => {
      console.error('DOORSTEP offline support could not be registered', error);
    });
  }, []);

  return null;
}
