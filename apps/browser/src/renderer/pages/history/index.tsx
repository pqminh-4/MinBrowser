import { render } from 'solid-js/web';
import '../../styles/tokens.css';
import '../../styles/global.css';
import '../internal.css';
import { HistoryApp } from './HistoryApp';

render(() => <HistoryApp />, document.getElementById('root')!);
