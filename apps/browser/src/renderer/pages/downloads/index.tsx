import { render } from 'solid-js/web';
import '../../styles/tokens.css';
import '../../styles/global.css';
import '../internal.css';
import { DownloadsApp } from './DownloadsApp';

render(() => <DownloadsApp />, document.getElementById('root')!);
