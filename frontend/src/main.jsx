import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import './index.css';
import { env } from './config/env';
import ConfigError from './components/ui/ConfigError';
import { ToastProvider } from './context/ToastContext';
import App from './App';

const root = ReactDOM.createRoot(document.getElementById('root'));

if (env.CONFIG_ERRORS.length > 0) {
  root.render(<ConfigError errors={env.CONFIG_ERRORS} />);
} else {
  root.render(
    <React.StrictMode>
      <BrowserRouter>
        <ToastProvider>
          <App />
        </ToastProvider>
      </BrowserRouter>
    </React.StrictMode>
  );
}
