import { render } from 'solid-js/web';
import '../../styles/tokens.css';
import '../../styles/global.css';
import '../internal.css';
import { PasswordsApp } from './PasswordsApp';

render(() => <PasswordsApp />, document.getElementById('root')!);
