import { render } from 'solid-js/web';
import '../styles/tokens.css';
import '../styles/global.css';
import './chrome.css';
import { ChromeApp } from './ChromeApp';

render(() => <ChromeApp />, document.getElementById('root')!);
