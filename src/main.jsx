import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import './styles.css';
import './pages/catalog.css';
import './responsive.css';
import { CategoriesProvider } from './categories.jsx';
import { ContentProvider } from './content.jsx';
import './pages/content.css';

createRoot(document.getElementById('root')).render(<React.StrictMode><CategoriesProvider><ContentProvider><App /></ContentProvider></CategoriesProvider></React.StrictMode>);
