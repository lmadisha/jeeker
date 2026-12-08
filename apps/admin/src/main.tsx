import { createRoot } from 'react-dom/client';
import { en } from '@jeeker/i18n';

const root = document.getElementById('root');
if (!root) {
  throw new Error('Missing root element');
}

document.title = en.appName;
createRoot(root).render(<h1>{en.appName}</h1>);
