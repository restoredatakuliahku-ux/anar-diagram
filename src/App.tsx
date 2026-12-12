import React from 'react';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { EditorShell } from '@/components/EditorShell';

export const App: React.FC = () => {
  return (
    <ErrorBoundary>
      <EditorShell />
    </ErrorBoundary>
  );
};

export default App;
