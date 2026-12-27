import { render } from 'solid-js/web';
import '../../styles/tokens.css';
import '../../styles/global.css';
import '../internal.css';
import { NotesApp } from './NotesApp';

render(() => <NotesApp />, document.getElementById('root')!);
