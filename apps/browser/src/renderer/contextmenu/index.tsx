import { render } from 'solid-js/web';
import '../styles/tokens.css';
import '../styles/global.css';
import './contextmenu.css';
import { ContextMenuApp } from './ContextMenuApp';

render(() => <ContextMenuApp />, document.getElementById('root')!);
