import { render } from 'solid-js/web';
import '../../styles/tokens.css';
import '../../styles/global.css';
import '../internal.css';
import { BookmarksApp } from './BookmarksApp';

render(() => <BookmarksApp />, document.getElementById('root')!);
