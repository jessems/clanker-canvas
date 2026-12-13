import React from 'react';
import ReactDOM from 'react-dom/client';
import { App } from './App.js';
import { enforceCanonicalHost } from './canonicalHost.js';
import './index.css';

if (!enforceCanonicalHost()) {
  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>
  );
}
