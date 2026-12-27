import { render } from 'solid-js/web';
import '../../styles/tokens.css';
import '../../styles/global.css';
import './screenshot.css';
import { ScreenshotApp } from './ScreenshotApp';

render(() => <ScreenshotApp />, document.getElementById('root')!);
