import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

import { describe, expect, it, vi } from 'vitest';

import { fencePlaceholder, likec4Fences, parseFenceMeta } from '../fences.ts';

/** Undo the HTML attribute escaping a browser would undo when reading `dataset`. */
const decodeAttribute = (value: string) =>
	value.replaceAll('&quot;', '"').replaceAll('&#39;', "'").replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&amp;', '&');

describe('parseFenceMeta', () => {
	it('returns nothing for an absent or empty meta string', () => {
		expect(parseFenceMeta(undefined)).toEqual({});
		expect(parseFenceMeta('')).toEqual({});
	});

	it('parses double-quoted, single-quoted and bare values', () => {
		expect(parseFenceMeta('view="requestPath" title=\'Request path\' height=380')).toEqual({
			view: 'requestPath',
			title: 'Request path',
			height: '380',
		});
	});

	it('keeps spaces inside quoted values', () => {
		expect(parseFenceMeta('title="Build and release"')).toEqual({
			title: 'Build and release',
		});
	});

	it('allows an empty quoted value', () => {
		expect(parseFenceMeta('description=""')).toEqual({ description: '' });
	});

	it('ignores tokens that are not key=value', () => {
		expect(parseFenceMeta('someFlag view="index"')).toEqual({ view: 'index' });
	});
});

/** A page and the mdast context the plugin sees. */
function page(source: string, sourceFormat: 'mdx' | 'md' = 'mdx') {
	const replaced: { node: unknown; next: unknown }[] = [];
	const inserted: { nodes: unknown[] }[] = [];

	const ctx = {
		fileURL: new URL('file:///site/src/content/docs/page.mdx'),
		replaceNode(node: unknown, next: unknown) {
			replaced.push({ node, next });
		},
		insertChildAt(_root: unknown, _index: number, nodes: unknown[]) {
			inserted.push({ nodes });
		},
	};

	return { ctx, inserted, replaced, factory: { source, sourceFormat } };
}

/** The mdast plugin the fence transform returns, narrowed for the tests. */
type FencePlugin = {
	name?: string;
	code?: (node: { lang?: string; meta?: string; value?: string }, ctx: unknown) => Promise<void> | void;
	after?: (root: unknown, ctx: unknown) => void;
};

/** `likec4Fences()` is typed by Sätteri as a union; the tests only need a call. */
const fencePlugin = likec4Fences() as unknown as (factory: {
	source: string;
	sourceFormat: string;
}) => FencePlugin;

const pluginFor = (
	source: string,
	sourceFormat: 'mdx' | 'md' = 'mdx',
	build: (factory: { source: string; sourceFormat: string }) => FencePlugin = fencePlugin,
) => {
	const page_ = page(source, sourceFormat);

	return { ...page_, plugin: build(page_.factory) };
};

const fence = (meta: string, value = '') => ({ type: 'code', lang: 'likec4', meta, value });

describe('the ```likec4 fence transform', () => {
	it('stays out of the way when the page has no fence', () => {
		expect(fencePlugin(page('just prose').factory)).toBeNull();
		expect(fencePlugin(page('```ts\nconst a = 1\n```').factory)).toBeNull();
	});

	it('renders a .md fence as a placeholder the page script mounts, with its laid-out model', async () => {
		const snippet = "specification { element box }\nmodel { a = box 'A' }\nviews { view flow { include * } }";
		const { ctx, plugin, replaced } = pluginFor('```likec4 view="flow" height=360\n' + snippet + '\n```', 'md');

		await plugin.code?.(fence('view="flow" height=360', snippet), ctx);

		const html = (replaced[0]?.next as { raw: string; mdxExpressions: boolean }).raw;
		expect((replaced[0]?.next as { mdxExpressions: boolean }).mdxExpressions).toBe(false);
		expect(html).toContain('data-astroc4-fence');
		expect(html).toContain('data-view-id="flow"');
		expect(html).toContain('class="likec4-frame"');
		expect(html).toContain('--_likec4-height: 360px');
		const model = JSON.parse(decodeAttribute(/data-model="([^"]*)"/.exec(html)![1]!));
		expect(Object.keys(model.views)).toContain('flow');
	});

	it('without view=, renders the first view the snippet declares, not LikeC4\'s automatic index', async () => {
		const snippet = [
			"specification { element system\n element container }",
			"model { s = system 'S' { c = container 'C' } }",
			'views { view inside of s { include * } }',
		].join('\n');
		const { ctx, plugin, replaced } = pluginFor('```likec4\n' + snippet + '\n```', 'md');

		await plugin.code?.(fence('', snippet), ctx);

		expect((replaced[0]?.next as { raw: string }).raw).toContain('data-view-id="inside"');
	});

	it('renders an empty .md fence as a project-view placeholder', async () => {
		const { ctx, plugin, replaced } = pluginFor('```likec4 view="index" project="architecture"\n```', 'md');

		await plugin.code?.(fence('view="index" project="architecture"'), ctx);

		const html = (replaced[0]?.next as { raw: string }).raw;
		expect(html).toContain('data-view-id="index"');
		expect(html).toContain('data-project="architecture"');
		expect(html).not.toContain('data-model');
	});

	it('fails an invalid .md fence the same way as an .mdx one', async () => {
		const { ctx, plugin } = pluginFor('```likec4\nmodel { a = }\n```', 'md');

		await expect(Promise.resolve(plugin.code?.(fence('', 'model { a = }'), ctx))).rejects.toThrow(/not valid LikeC4/);
	});

	it('leaves an invalid fence as a code block in relaxed mode, and reports the reason', async () => {
		const onInvalid = vi.fn();
		const build = likec4Fences({ validation: 'relaxed', onInvalid }) as unknown as typeof fencePlugin;
		const { ctx, plugin, replaced } = pluginFor('```likec4\nmodel { a = }\n```', 'mdx', build);

		await plugin.code?.(fence('', 'model { a = }'), ctx);

		expect(replaced).toHaveLength(0);
		expect(onInvalid).toHaveBeenCalledWith(expect.stringContaining('not valid LikeC4'));
		expect(onInvalid).toHaveBeenCalledWith(expect.stringContaining('relaxed'));
	});

	it('still turns a valid fence into a diagram in relaxed mode', async () => {
		const onInvalid = vi.fn();
		const build = likec4Fences({ validation: 'relaxed', onInvalid }) as unknown as typeof fencePlugin;
		const snippet = "specification { element box }\nmodel { a = box 'A' }\nviews { view flow { include * } }";
		const { ctx, plugin, replaced } = pluginFor('```likec4 view="flow"\n' + snippet + '\n```', 'md', build);

		await plugin.code?.(fence('view="flow"', snippet), ctx);

		expect(replaced).toHaveLength(1);
		expect(onInvalid).not.toHaveBeenCalled();
	});

	it('leaves a fence naming a view its own DSL does not declare as a code block in relaxed mode', async () => {
		const onInvalid = vi.fn();
		const build = likec4Fences({ validation: 'relaxed', onInvalid }) as unknown as typeof fencePlugin;
		const snippet = "specification { element box }\nmodel { a = box 'A' }\nviews { view flow { include * } }";
		const { ctx, plugin, replaced } = pluginFor('```likec4 view="missing"\n' + snippet + '\n```', 'mdx', build);

		await plugin.code?.(fence('view="missing"', snippet), ctx);

		expect(replaced).toHaveLength(0);
		expect(onInvalid).toHaveBeenCalledWith(expect.stringContaining('has no view "missing"'));
	});

	it('relaxes only the pages a validation glob matches', async () => {
		const root = resolve('/site');
		const onInvalid = vi.fn();
		const build = likec4Fences({
			root,
			validation: { default: 'strict', relaxed: ['tutorials/**'] },
			onInvalid,
		}) as unknown as typeof fencePlugin;
		const invalid = '```likec4\nmodel { a = }\n```';

		const tutorial = build({ source: invalid, sourceFormat: 'mdx' });
		const replaced: unknown[] = [];

		await tutorial.code?.(fence('', 'model { a = }'), {
			fileURL: pathToFileURL(resolve(root, 'src/content/docs/tutorials/wip.mdx')),
			replaceNode: (_node: unknown, next: unknown) => replaced.push(next),
		});

		expect(replaced).toHaveLength(0);
		expect(onInvalid).toHaveBeenCalledTimes(1);

		const reference = build({ source: invalid, sourceFormat: 'mdx' });

		await expect(
			Promise.resolve(
				reference.code?.(fence('', 'model { a = }'), {
					fileURL: pathToFileURL(resolve(root, 'src/content/docs/reference/api.mdx')),
					replaceNode: () => {},
				}),
			),
		).rejects.toThrow(/not valid LikeC4/);
	});

	it('relaxes every page of a listed content collection', async () => {
		const root = resolve('/site');
		const onInvalid = vi.fn();
		const build = likec4Fences({
			root,
			contentDir: resolve(root, 'src/content'),
			validation: { collections: ['tutorials'] },
			onInvalid,
		}) as unknown as typeof fencePlugin;
		const invalid = '```likec4\nmodel { a = }\n```';

		const tutorial = build({ source: invalid, sourceFormat: 'mdx' });

		await tutorial.code?.(fence('', 'model { a = }'), {
			fileURL: pathToFileURL(resolve(root, 'src/content/tutorials/wip.mdx')),
			replaceNode: () => {},
		});

		expect(onInvalid).toHaveBeenCalledTimes(1);

		const docs = build({ source: invalid, sourceFormat: 'mdx' });

		await expect(
			Promise.resolve(
				docs.code?.(fence('', 'model { a = }'), {
					fileURL: pathToFileURL(resolve(root, 'src/content/docs/api.mdx')),
					replaceNode: () => {},
				}),
			),
		).rejects.toThrow(/not valid LikeC4/);
	});

	it('swallows an empty fence a project check would reject, in relaxed mode', async () => {
		const onInvalid = vi.fn();
		const build = likec4Fences({ projects: ['docs', 'architecture'], validation: 'relaxed', onInvalid }) as unknown as typeof fencePlugin;
		const { ctx, plugin, replaced } = pluginFor('```likec4 view="index"\n```', 'md', build);

		await plugin.code?.(fence('view="index"'), ctx);

		expect(replaced).toHaveLength(0);
		expect(onInvalid).toHaveBeenCalledWith(expect.stringContaining('Several LikeC4 projects exist'));
	});

	it('swallows a file= that does not exist, in relaxed mode', async () => {
		const site = await mkdtemp(join(tmpdir(), 'astroc4-fence-'));
		const pageFile = join(site, 'src', 'content', 'docs', 'page.mdx');
		const onInvalid = vi.fn();
		const plugin = (likec4Fences({ root: site, validation: 'relaxed', onInvalid }) as any)({
			source: '```likec4 file="./missing.c4"\n```',
			sourceFormat: 'mdx',
		});
		const replaced: unknown[] = [];

		await plugin.code(fence('file="./missing.c4"'), {
			fileURL: pathToFileURL(pageFile),
			replaceNode: (_node: unknown, next: unknown) => replaced.push(next),
		});

		expect(replaced).toHaveLength(0);
		expect(onInvalid).toHaveBeenCalledWith(expect.stringContaining('does not exist'));
	});

	it('escapes everything it writes into the placeholder', () => {
		const html = fencePlaceholder({
			viewId: 'v"1',
			title: '<script>alert(1)</script>',
			model: { label: `it's "quoted" & <tagged>` },
			height: 420,
		});

		expect(html).not.toContain('<script>');
		expect(html).toContain('data-view-id="v&quot;1"');
		expect(JSON.parse(decodeAttribute(/data-model="([^"]*)"/.exec(html)![1]!))).toEqual({
			label: `it's "quoted" & <tagged>`,
		});
	});

	it('ignores fences in other languages', async () => {
		const { ctx, plugin, replaced } = pluginFor('```likec4\nmodel { }\n```');

		await plugin.code?.({ lang: 'ts', meta: '', value: 'const a = 1' }, ctx);

		expect(replaced).toHaveLength(0);
	});

	it('asks for a view when the fence is empty', async () => {
		const { ctx, plugin } = pluginFor('```likec4\n```');

		await expect(Promise.resolve(plugin.code?.(fence(''), ctx))).rejects.toThrow(/needs `view="<id>"`/);
	});

	it('rewrites an empty fence into the fence component, like every other fence, for the same defaults', async () => {
		const { ctx, plugin, inserted, replaced } = pluginFor('```likec4 view="pageLoad" height=360\n```');

		await plugin.code?.(fence('view="pageLoad" height=360'), ctx);

		expect(replaced).toHaveLength(1);
		expect(replaced[0]?.next).toMatchObject({
			type: 'mdxJsxFlowElement',
			name: '__LikeC4Fence',
			attributes: [
				{ name: 'height', value: '360' },
				{ name: 'viewId', value: 'pageLoad' },
			],
		});

		plugin.after?.({ type: 'root', children: [] }, ctx);

		expect(inserted).toHaveLength(1);
		expect(inserted[0]?.nodes).toHaveLength(1);
		expect(JSON.stringify(inserted[0]?.nodes)).toContain('@purview-dev/astroc4/components/LikeC4Fence.astro');
	});

	it('passes project= through to the fence component', async () => {
		const { ctx, plugin, replaced } = pluginFor('```likec4 view="index" project="architecture"\n```');

		await plugin.code?.(fence('view="index" project="architecture"'), ctx);

		expect(replaced[0]?.next).toMatchObject({
			name: '__LikeC4Fence',
			attributes: expect.arrayContaining([{ type: 'mdxJsxAttribute', name: 'project', value: 'architecture' }]),
		});
	});

	it('renders a file= fence from the file relative to the page', async () => {
		const site = await mkdtemp(join(tmpdir(), 'astroc4-fence-'));
		const pageFile = join(site, 'src', 'content', 'docs', 'page.mdx');
		await mkdir(join(dirname(pageFile), 'flows'), { recursive: true });
		await writeFile(
			join(dirname(pageFile), 'flows', 'request.c4'),
			"specification { element box }\nmodel { a = box 'A' }\nviews { view requestPath { include * } }\n",
		);
		const replaced: { next: any }[] = [];
		const plugin = (likec4Fences({ root: site }) as any)({
			source: '```likec4 file="./flows/request.c4" view="requestPath"\n```',
			sourceFormat: 'mdx',
		});

		await plugin.code(fence('file="./flows/request.c4" view="requestPath"'), {
			fileURL: pathToFileURL(pageFile),
			replaceNode: (_: unknown, next: any) => replaced.push({ next }),
		});

		expect(replaced[0]?.next.name).toBe('__LikeC4Fence');
		expect(replaced[0]?.next.attributes).toEqual(
			expect.arrayContaining([{ type: 'mdxJsxAttribute', name: 'viewId', value: 'requestPath' }]),
		);
	});

	it('fails a file= fence that escapes the site root', async () => {
		const site = await mkdtemp(join(tmpdir(), 'astroc4-fence-'));
		const pageFile = join(site, 'src', 'content', 'docs', 'page.mdx');
		const plugin = (likec4Fences({ root: site }) as any)({ source: '```likec4 file="../../../../x.c4"\n```', sourceFormat: 'mdx' });

		await expect(
			plugin.code(fence('file="../../../../x.c4"'), { fileURL: pathToFileURL(pageFile), replaceNode: () => {} }),
		).rejects.toThrow(/outside the site/);
	});

	it.each(['md', 'mdx'] as const)('fails an empty .%s fence that names an unknown project', async (format) => {
		const build = likec4Fences({ projects: ['docs', 'architecture'] }) as unknown as typeof fencePlugin;
		const { ctx, plugin } = pluginFor('```likec4 view="index" project="nope"\n```', format, build);

		await expect(Promise.resolve(plugin.code?.(fence('view="index" project="nope"'), ctx))).rejects.toThrow(
			/Unknown LikeC4 projectId "nope"\. Available projects: docs, architecture\./,
		);
	});

	it('fails an empty fence without project= when there are several projects', async () => {
		const build = likec4Fences({ projects: ['docs', 'architecture'] }) as unknown as typeof fencePlugin;
		const { ctx, plugin } = pluginFor('```likec4 view="index"\n```', 'md', build);

		await expect(Promise.resolve(plugin.code?.(fence('view="index"'), ctx))).rejects.toThrow(
			/Several LikeC4 projects exist \(docs, architecture\); pass project="…"/,
		);
	});

	it('lets an empty fence leave project= out when there is one project', async () => {
		const build = likec4Fences({ projects: ['docs'] }) as unknown as typeof fencePlugin;
		const { ctx, plugin, replaced } = pluginFor('```likec4 view="index"\n```', 'md', build);

		await plugin.code?.(fence('view="index"'), ctx);

		expect(replaced).toHaveLength(1);
	});

	it('gives a .md fence the same shell options as an .mdx one', () => {
		const open = fencePlaceholder({ viewId: 'v' });
		const closed = fencePlaceholder({ viewId: 'v', title: 'Flow', defaultOpen: false });
		const flat = fencePlaceholder({ viewId: 'v', collapsible: false });

		expect(open).toContain('<details class="likec4-shell__details" open>');
		expect(open).toMatch(/<h3[^>]*>Diagram<\/h3>/);
		expect(open).toContain('class="likec4-shell__hint"');
		expect(closed).toMatch(/<details class="likec4-shell__details">/);
		expect(closed).toContain('>Flow<');
		expect(flat).not.toContain('<details');
		expect(flat).toContain('<header class="likec4-shell__header">');
	});

	it('leaves .md fence styling to likec4.css: classes, no inline rules, no public tokens declared', () => {
		const html = fencePlaceholder({ viewId: 'v', height: 360, width: '40rem' });

		expect(html).toContain('likec4-shell likec4-shell--card');
		expect(html).toContain('style="--_likec4-width: 40rem; --_likec4-height: 360px; --_likec4-default-height: 420px;"');
		expect(html.match(/style="/g)).toHaveLength(1);
		expect(html).not.toMatch(/--likec4-[a-z-]+\s*:/);
	});

	it('hides any piece of chrome given false', () => {
		const html = fencePlaceholder({ viewId: 'v', title: 'false', hint: 'false', description: 'Kept' });

		expect(html).not.toContain('likec4-shell__title');
		expect(html).not.toContain('likec4-shell__hint');
		expect(html).toContain('>Kept<');
	});

	it('renders no header at all when every heading is hidden, and cannot collapse', () => {
		const html = fencePlaceholder({ viewId: 'v', title: false, hint: false });

		expect(html).not.toContain('<details');
		expect(html).not.toContain('likec4-shell__header');
		expect(html).toContain('class="likec4-frame"');
	});

	it('renders bare mode as the frame alone, labelled by its title', () => {
		const html = fencePlaceholder({ viewId: 'v', mode: 'bare', title: 'Flow', description: 'ignored' });

		expect(html).toContain('likec4-shell--bare');
		expect(html).toContain('aria-label="Flow"');
		expect(html).not.toContain('likec4-shell__header');
		expect(html).not.toContain('ignored');
	});

	it.each(['button', 'banner'] as const)('renders %s mode as a trigger for a modal dialog holding the frame', (mode) => {
		const html = fencePlaceholder({ viewId: 'v', mode, title: 'Flow', description: 'How it flows', label: 'Show me' });
		const dialogId = /<dialog class="likec4-dialog" id="([^"]+)"/.exec(html)?.[1];

		expect(dialogId).toBeDefined();
		expect(html).toContain(`commandfor="${dialogId}" command="show-modal" data-likec4-open`);
		expect(html).toContain('closedby="any"');
		expect(html).toContain(`aria-labelledby="${dialogId}-title"`);
		expect(html).toMatch(new RegExp(`<h2 class="likec4-shell__title" id="${dialogId}-title">Flow</h2>`));
		expect(html).toContain('<form method="dialog" class="likec4-dialog__close-form">');
		expect(html).toContain('>Show me<');
		expect(html.indexOf('<dialog')).toBeLessThan(html.indexOf('class="likec4-frame"'));
		expect(html).not.toContain('<details');
	});

	it('gives each dialog its own id', () => {
		const first = / id="([^"]+)"/.exec(fencePlaceholder({ viewId: 'v', mode: 'button' }))?.[1];
		const second = / id="([^"]+)"/.exec(fencePlaceholder({ viewId: 'v', mode: 'button' }))?.[1];

		expect(first).not.toBe(second);
	});

	it('puts a banner\'s heading in phrasing content, since it sits inside a <button>', () => {
		const html = fencePlaceholder({ viewId: 'v', mode: 'banner', title: 'Flow', description: 'Desc' });
		const banner = /<button type="button" class="likec4-banner"[^>]*>(.*?)<\/button>/.exec(html)?.[1] ?? '';

		expect(banner).toContain('<span class="likec4-shell__title">Flow</span>');
		expect(banner).not.toMatch(/<(h\d|p|div)\b/);
		expect(banner).toContain('>Open diagram<');
	});

	it('appends the author\'s class and style to the root', () => {
		const html = fencePlaceholder({ viewId: 'v', class: 'wide "x"', style: 'margin: 0;' });

		expect(html).toContain('class="not-content likec4-shell likec4-shell--card likec4-md-fence wide &quot;x&quot;"');
		expect(html).toContain('--_likec4-default-height: 420px; margin: 0;"');
	});

	it.each([
		[{ mode: 'popup' }, /mode="popup" is not one of card, bare, button, banner/],
		[{ height: '10px; color: red' }, /height="10px; color: red" is not a CSS length/],
		[{ width: 'url(x)"' }, /width="url\(x\)"" is not a CSS length/],
	])('refuses %o', (options, message) => {
		expect(() => fencePlaceholder({ viewId: 'v', ...options })).toThrow(message);
	});

	it.each(['md', 'mdx'] as const)('fails a .%s fence with an unknown mode', async (format) => {
		const { ctx, plugin } = pluginFor('```likec4 view="index" mode="popup"\n```', format);

		await expect(Promise.resolve(plugin.code?.(fence('view="index" mode="popup"'), ctx))).rejects.toThrow(
			/fence: mode="popup" is not one of/,
		);
	});

	it('passes the chrome options through to the .mdx components', async () => {
		const meta = 'view="index" mode="banner" width="40rem" hint=false label="Open" class="mine" style="margin: 0"';
		const { ctx, plugin, replaced } = pluginFor('```likec4 ' + meta + '\n```');

		await plugin.code?.(fence(meta), ctx);

		expect(replaced[0]?.next).toMatchObject({
			name: '__LikeC4Fence',
			attributes: expect.arrayContaining(
				[
					['mode', 'banner'],
					['width', '40rem'],
					['hint', 'false'],
					['label', 'Open'],
					['class', 'mine'],
					['style', 'margin: 0'],
				].map(([name, value]) => ({ type: 'mdxJsxAttribute', name, value })),
			),
		});
	});

	it.each(['md', 'mdx'] as const)('warns about a .%s fence key no option uses, suggesting the one meant', async (format) => {
		const onUnknownOption = vi.fn();
		const build = likec4Fences({ onUnknownOption }) as unknown as typeof fencePlugin;
		const meta = 'view="index" heigth=300 Title="T" veiw="x" colour=red';
		const { ctx, plugin, replaced } = pluginFor('```likec4 ' + meta + '\n```', format, build);

		await plugin.code?.(fence(meta), ctx);

		expect(replaced).toHaveLength(1);
		expect(onUnknownOption.mock.calls.map(([message]) => message.replace(/^.*fence: /, ''))).toEqual([
			'unknown option "heigth" (did you mean "height"?); it is ignored.',
			'unknown option "Title" (did you mean "title"?); it is ignored.',
			'unknown option "veiw" (did you mean "view"?); it is ignored.',
			'unknown option "colour"; it is ignored.',
		]);
	});

	it('does not warn about the options it knows', async () => {
		const onUnknownOption = vi.fn();
		const build = likec4Fences({ onUnknownOption }) as unknown as typeof fencePlugin;
		const meta =
			'view="index" project="p" mode=card title=T description=D hint=false badge=B label=L height=1 width=1 collapsible=true defaultOpen=true class=c style="margin: 0"';
		const { ctx, plugin } = pluginFor('```likec4 ' + meta + '\n```', 'md', build);

		await plugin.code?.(fence(meta), ctx);

		expect(onUnknownOption).not.toHaveBeenCalled();
	});

	it('inserts nothing when no fence was rewritten', async () => {
		const { ctx, plugin, inserted } = pluginFor('```likec4\n```');

		plugin.after?.({ type: 'root', children: [] }, ctx);

		expect(inserted).toHaveLength(0);
	});
});
