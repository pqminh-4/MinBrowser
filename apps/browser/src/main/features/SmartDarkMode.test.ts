import { describe, expect, it } from 'vitest';
import { buildToggleSmartDarkScript, SMART_DARK_CSS, SMART_DARK_STYLE_ID } from './SmartDarkMode';

describe('SmartDarkMode', () => {
  it('generates enable and disable scripts referencing the dedicated style element', () => {
    const enableScript = buildToggleSmartDarkScript(true);
    expect(enableScript).toContain(SMART_DARK_STYLE_ID);
    expect(enableScript).toContain('data-min-smart-dark');
    expect(SMART_DARK_CSS).toContain('hue-rotate(180deg)');

    const disableScript = buildToggleSmartDarkScript(false);
    expect(disableScript).toContain('removeAttribute');
    expect(disableScript).toContain(SMART_DARK_STYLE_ID);
  });
});
