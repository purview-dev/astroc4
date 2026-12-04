import { describe, expect, it } from 'vitest';

import { chromeText, cssLength, diagramMode, flag, instanceStyle, resolveChrome, unknownOptions } from '../chrome.ts';

describe('diagramMode', () => {
	it('defaults to card', () => {
		expect(diagramMode(undefined)).toBe('card');
		expect(diagramMode('')).toBe('card');
	});

	it.each(['card', 'bare', 'button', 'banner'])('accepts %s', (mode) => {
		expect(diagramMode(mode)).toBe(mode);
	});

	it('names the modes it accepts when given another', () => {
		expect(() => diagramMode('modal')).toThrow('mode="modal" is not one of card, bare, button, banner.');
	});
});

describe('cssLength', () => {
	it('reads numbers and numeric strings as pixels', () => {
		expect(cssLength(480, 'height')).toBe('480px');
		expect(cssLength('360', 'height')).toBe('360px');
		expect(cssLength('12.5', 'height')).toBe('12.5px');
	});

	it.each(['60vh', '32rem', '100%', 'min(90vw, 64rem)', 'calc(100dvh - 4rem)', 'var(--my-height)'])(
		'passes %s through',
		(value) => {
			expect(cssLength(value, 'height')).toBe(value);
		},
	);

	it('leaves an unset length unset', () => {
		expect(cssLength(undefined, 'height')).toBeUndefined();
		expect(cssLength('', 'height')).toBeUndefined();
	});

	it.each(['10px; color: red', 'a: b', '"x"', '{}', '<x>'])('refuses %s, which could escape the style attribute', (value) => {
		expect(() => cssLength(value, 'width')).toThrow(/is not a CSS length/);
	});

	it('refuses a negative or non-finite number', () => {
		expect(() => cssLength(-1, 'height')).toThrow();
		expect(() => cssLength(Number.NaN, 'height')).toThrow();
	});
});

describe('flag and chromeText', () => {
	it('reads booleans and their MDX string forms', () => {
		expect(flag(undefined, true)).toBe(true);
		expect(flag(false, true)).toBe(false);
		expect(flag('false', true)).toBe(false);
		expect(flag('true', false)).toBe(true);
	});

	it('hides chrome given false, and keeps the default when unset or empty', () => {
		expect(chromeText(false, 'Default')).toBeUndefined();
		expect(chromeText('false', 'Default')).toBeUndefined();
		expect(chromeText(undefined, 'Default')).toBe('Default');
		expect(chromeText('', 'Default')).toBe('Default');
		expect(chromeText('Mine', 'Default')).toBe('Mine');
	});
});

describe('instanceStyle', () => {
	it('sets private properties only, so a site-wide --likec4-height stays a default', () => {
		expect(instanceStyle({ width: '40rem', height: '300px', defaultHeight: '420px' })).toBe(
			'--_likec4-width: 40rem; --_likec4-height: 300px; --_likec4-default-height: 420px;',
		);
	});

	it("appends the author's style", () => {
		expect(instanceStyle({}, 'margin: 0;')).toBe('margin: 0;');
		expect(instanceStyle({})).toBeUndefined();
	});
});

describe('resolveChrome', () => {
	const defaults = { title: 'Diagram', hint: 'Click a node.', height: '420px' };

	it('fills in the defaults', () => {
		expect(resolveChrome({}, defaults)).toEqual({
			mode: 'card',
			title: 'Diagram',
			description: undefined,
			hint: 'Click a node.',
			badge: undefined,
			label: undefined,
			collapsible: true,
			defaultOpen: true,
			size: { width: undefined, height: undefined, defaultHeight: '420px' },
			class: undefined,
			style: undefined,
		});
	});

	it('takes the string forms fence meta and MDX attributes carry', () => {
		expect(
			resolveChrome(
				{ mode: 'banner', title: 'false', height: '360', width: '50%', collapsible: 'false', defaultOpen: 'false' },
				defaults,
			),
		).toMatchObject({
			mode: 'banner',
			title: undefined,
			collapsible: false,
			defaultOpen: false,
			size: { height: '360px', width: '50%' },
		});
	});

	it('keeps only the title, as an accessible name, in bare mode', () => {
		expect(
			resolveChrome({ mode: 'bare', description: 'D', badge: 'B' }, { ...defaults, badge: 'Default badge' }),
		).toMatchObject({ title: 'Diagram', description: undefined, hint: undefined, badge: undefined });
	});
});

describe('unknownOptions', () => {
	const known = ['view', 'mode', 'title', 'height', 'defaultOpen', 'collapsible'];

	it('says nothing about known keys', () => {
		expect(unknownOptions(['view', 'height'], known)).toEqual([]);
	});

	it.each([
		['heigth', 'height'],
		['veiw', 'view'],
		['defaultopen', 'defaultOpen'],
		['colapsible', 'collapsible'],
		['mod', 'mode'],
	])('suggests the option meant for %s', (key, meant) => {
		expect(unknownOptions([key], known)).toEqual([`unknown option "${key}" (did you mean "${meant}"?)`]);
	});

	it('suggests nothing for a key that is not close to any option', () => {
		expect(unknownOptions(['colour', 'size', 'x'], known)).toEqual([
			'unknown option "colour"',
			'unknown option "size"',
			'unknown option "x"',
		]);
	});
});
