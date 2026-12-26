import { useEffect } from 'react';
import { AppShell } from '../components/layout/AppShell';
import { useHotkeys } from '../hooks/useHotkeys';
import { bootstrapApp } from './bootstrap';

export function App() {
  useHotkeys();
  useEffect(() => bootstrapApp(), []); // returns its own cleanup (strict mode mounts twice)
  return <AppShell />;
}
