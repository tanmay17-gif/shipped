import React from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource/big-shoulders-display/latin-700';
import '@fontsource/big-shoulders-display/latin-900';
import '@fontsource/ibm-plex-mono/latin-400';
import '@fontsource/ibm-plex-mono/latin-600';
import App from './App.jsx';
import './tokens.css';
import './shared.css';
import './styles.css';

createRoot(document.getElementById('root')).render(<App />);
