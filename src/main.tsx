import { render } from 'preact';
import './fonts.css';
import { registerServiceWorker } from './pwa/register';
import './style.css';
import { App } from './ui/App';

registerServiceWorker();

const root = document.getElementById('app');
if (root) {
  render(<App />, root);
}
