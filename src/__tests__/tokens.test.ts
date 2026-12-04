import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

const COMPONENTS = join(import.meta.dirname, '..', 'components');

describe('the --likec4-* token contract', async () => {
	const files = (await readdir(COMPONENTS)).filter((file) => /\.(astro|tsx|css)$/.test(file));

	it.each(files)('%s reads the public tokens but never declares them', async (file) => {
		const source = await readFile(join(COMPONENTS, file), 'utf8');
		const declared = [...source.matchAll(/(--likec4-[a-z-]+)\s*:/g)].map((match) => match[1]!);

		// A declaration on the component's own element would shadow a site's
		// override from an ancestor, and its scoped selector would out-rank one
		// on the same element.
		expect(declared).toEqual([]);
	});

	it('ends every chain in a value, since an undefined var() with no fallback is invalid', async () => {
		const css = await readFile(join(COMPONENTS, 'likec4.css'), 'utf8');
		const bare = [...css.matchAll(/var\((--likec4-[a-z-]+)\)/g)].map((match) => match[1]);

		expect(bare).toEqual([]);
	});

	it("keeps every rule in likec4.css at zero specificity, so a site's selector always wins", async () => {
		const css = (await readFile(join(COMPONENTS, 'likec4.css'), 'utf8')).replace(/\/\*[\s\S]*?\*\//g, '');
		// The text between the previous brace and each `{` is a selector or an at-rule prelude.
		const selectors = [...css.matchAll(/(?<=^|[{}])([^{}]+)\{/g)]
			.map((match) => match[1]!.trim())
			.filter((selector) => !selector.startsWith('@') && !/^(from|to|\d+%)/.test(selector));

		expect(selectors.length).toBeGreaterThan(10);
		// LikeC4's own stylesheet sizes `.likec4-view`, so that rule has to out-rank it.
		const outranksLikeC4 = '.likec4-frame .likec4-view,\n.likec4-frame [data-likec4-view]';

		expect(selectors.filter((selector) => !selector.startsWith(':where(') && selector !== outranksLikeC4)).toEqual([]);
	});
});
