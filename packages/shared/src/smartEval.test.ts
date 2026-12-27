import { describe, expect, it } from 'vitest';
import { generateQrCodeSvg } from './qrcode';
import { evaluateOmniboxSmartQuery } from './smartEval';
import { buildLinkToHighlightUrl, resolveOmniboxInput } from './url';

describe('evaluateOmniboxSmartQuery (Smart Calculator, Units & Color)', () => {
  it('evaluates arithmetic expressions, functions, and percentages safely', () => {
    expect(evaluateOmniboxSmartQuery('245 * 18')?.copyValue).toBe('4,410');
    expect(evaluateOmniboxSmartQuery('(10 + 5) * 2^3')?.copyValue).toBe('120');
    expect(evaluateOmniboxSmartQuery('sqrt(144) + 8')?.copyValue).toBe('20');
    expect(evaluateOmniboxSmartQuery('15% of 480')?.copyValue).toBe('72');
    // Plain numbers or URLs must NOT trigger calculator
    expect(evaluateOmniboxSmartQuery('2026')).toBeNull();
    expect(evaluateOmniboxSmartQuery('https://example.com/1+2')).toBeNull();
    expect(evaluateOmniboxSmartQuery('192.168.1.1')).toBeNull();
  });

  it('converts length, weight, data, and temperature units accurately', () => {
    expect(evaluateOmniboxSmartQuery('10 km to mi')?.title).toContain('6.213712 mi');
    expect(evaluateOmniboxSmartQuery('100 c to f')?.title).toBe('= 212 °F');
    expect(evaluateOmniboxSmartQuery('2048 mb to gb')?.title).toBe('= 2 GB');
    expect(evaluateOmniboxSmartQuery('1 kg to g')?.title).toBe('= 1,000 g');
  });

  it('parses HEX and RGB colors with swatch preview and HSL conversion', () => {
    const hexRes = evaluateOmniboxSmartQuery('#7da6b8');
    expect(hexRes?.kind).toBe('color');
    expect(hexRes?.swatchColor).toBe('#7DA6B8');
    expect(hexRes?.title).toContain('rgb(125, 166, 184)');

    const rgbRes = evaluateOmniboxSmartQuery('rgb(255, 0, 0)');
    expect(rgbRes?.copyValue).toBe('#FF0000');
    expect(rgbRes?.subtitle).toContain('hsl(0°, 100%, 50%)');
  });
});

describe('generateQrCodeSvg & buildLinkToHighlightUrl & Custom Site Search', () => {
  it('generates valid crisp SVG QR codes for short and long URLs', () => {
    const shortQr = generateQrCodeSvg('https://github.com');
    expect(shortQr.version).toBeGreaterThanOrEqual(1);
    expect(shortQr.svg).toContain('<svg');
    expect(shortQr.svg).toContain('<path d="');
    expect(shortQr.truncated).toBe(false);

    const longUrl = `https://example.com/path?q=${'a'.repeat(500)}`;
    const longQr = generateQrCodeSvg(longUrl);
    expect(longQr.truncated).toBe(true);
    expect(longQr.svg).toContain('</svg>');
  });

  it('builds Chromium text-fragment highlight URLs and resolves custom site search keywords', () => {
    expect(buildLinkToHighlightUrl('https://example.com/doc#old', 'hello world')).toBe(
      'https://example.com/doc#:~:text=hello%20world',
    );
    expect(buildLinkToHighlightUrl('min://settings', 'hello')).toBeNull();

    const custom = [{ id: '1', name: 'MDN', keyword: 'mdn', urlTemplate: 'https://mdn.io/{q}' }];
    expect(resolveOmniboxInput('mdn flex grid', 'google', custom)).toEqual({
      url: 'https://mdn.io/flex%20grid',
      kind: 'bang',
      bangName: 'MDN',
    });
  });
});
