import { render } from 'solid-js/web';
import '../../styles/tokens.css';
import '../../styles/global.css';
import '../internal.css';
import { ExtensionsApp } from './ExtensionsApp';

render(() => <ExtensionsApp />, document.getElementById('root')!);
