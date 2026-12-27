import { render } from 'solid-js/web';
import '../../styles/tokens.css';
import '../../styles/global.css';
import './newtab.css';
import { NewTabApp } from './NewTabApp';

render(() => <NewTabApp />, document.getElementById('root')!);
