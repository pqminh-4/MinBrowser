import { render } from 'solid-js/web';
import '../styles/tokens.css';
import '../styles/global.css';
import './overlay.css';
import { OverlayRoot } from './OverlayRoot';

render(() => <OverlayRoot />, document.getElementById('root')!);
