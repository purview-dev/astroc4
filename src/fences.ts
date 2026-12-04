// Turns ```likec4 fences into diagrams: an empty fence with `view=` shows a
// project view, a fence with DSL (or `file=`) is compiled and laid out here, at
// build time, because layout needs LikeC4's WASM graph engine.
//
// A Sätteri mdast plugin, not a remark one: Astro 7's default processor is
// Sätteri, and `remarkPlugins` is silently ignored without
// @astrojs/markdown-remark.

import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { dirname, isAbsolute, relative, resolve } from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

import type { MdastPluginEntry, PluginFactoryContext } from 'satteri';

import {
	CHROME_OPTIONS,
	type ChromeDefaults,
	instanceStyle,
	isModal,
	type LooseChromeProps,
	nextDialogId,
	resolveChrome,
	unknownOptions,
} from './components/chrome.ts';
import { MARKER_CLOSE, MARKER_OPEN, parseMarkerOptions, resolveMarkerFile } from './markers.ts';
import { translations } from './translations.ts';
import { validationModeFor, type ValidationOptions } from './validation.ts';

const require = createRequire(import.meta.url);

// Not imported at module scope: `likec4` pulls in Langium, an LSP and the WASM
// layout engine, and loading that with astro.config made Astro restart on a
// cold start, which killed the content layer.
let likec4ApiPromise: Promise<LikeC4Api> | undefined;

type LikeC4Api = typeof import('likec4').LikeC4;

function loadLikeC4(): Promise<LikeC4Api> {
	// `require`, not `import()`: Vite's SSR module runner intercepts dynamic
	// imports from modules it loaded, and on Windows it can already be tearing
	// down when a page's fence gets here, which crashed `astro build`.
	likec4ApiPromise ??= Promise.resolve(require('likec4').LikeC4);

	return likec4ApiPromise;
}

/**
 * Finishes loading LikeC4 before the first page renders, so the load cannot race
 * the module runner's teardown. Called for builds only.
 */
export function preloadLikeC4(): Promise<LikeC4Api> {
	return loadLikeC4();
}

const FENCE_LANG = 'likec4';

// Every form of fence, so they all share one set of defaults.
const FENCE_COMPONENT = '__LikeC4Fence';

// A package specifier: the import is written into the site's page.
const FENCE_IMPORT = '@purview-dev/astroc4/components/LikeC4Fence.astro';

const FENCE_OPTIONS = ['view', 'project', 'file', ...CHROME_OPTIONS] as const;
const MARKER_OPTIONS = ['file', 'view', ...CHROME_OPTIONS] as const;

const STRINGS = translations.en;

/** Appended to every reason `relaxed` validation turns into a warning instead of an error. */
const RELAXED_NOTE = 'Left as a highlighted code block because this page is validated in `relaxed` mode.';

interface Layout {
	dump: any;
	viewIds: string[];
}

/** Keyed by source: a compile costs ~250ms and dev re-renders a page on every edit. */
const layoutCache = new Map<string, Layout>();

export interface FenceMeta {
	mode?: string;
	title?: string;
	description?: string;
	hint?: string;
	badge?: string;
	label?: string;
	height?: string;
	width?: string;
	collapsible?: string;
	defaultOpen?: string;
	class?: string;
	style?: string;
	view?: string;
	project?: string;
	file?: string;
	[key: string]: string | undefined;
}

/** Parse `key="value"` / `key='value'` / `key=value` pairs from the fence's meta string. */
export function parseFenceMeta(meta: string | null | undefined): FenceMeta {
	const options: FenceMeta = {};

	if (!meta) return options;

	const pattern = /(\w+)=(?:"([^"]*)"|'([^']*)'|(\S+))/g;
	let match;

	while ((match = pattern.exec(meta)) !== null) {
		const key = match[1];
		if (!key) continue;

		options[key] = match[2] ?? match[3] ?? match[4] ?? '';
	}

	return options;
}

/** Compile and lay out LikeC4 source; shared by fences and `<LikeC4View file>`. */
export async function layoutSource(source: string): Promise<Layout> {
	const key = createHash('sha256').update(source).digest('hex');
	const cached = layoutCache.get(key);

	if (cached) return cached;

	const LikeC4 = await loadLikeC4();
	const likec4 = await LikeC4.fromSource(source);

	if (likec4.hasErrors()) {
		// First line only: parser errors list every expected token.
		const detail = likec4
			.getErrors()
			.map((error) => String(error.message).split('\n')[0]?.trim() ?? '')
			.slice(0, 3)
			.join('; ');

		throw new Error(detail || 'the snippet could not be parsed');
	}

	const model = await likec4.layoutedModel();
	const dump = JSON.parse(JSON.stringify(model.$data));

	const result: Layout = { dump, viewIds: Object.keys(dump.views ?? {}) };
	layoutCache.set(key, result);

	return result;
}

interface JsxAttribute {
	type: 'mdxJsxAttribute';
	name: string;
	value: string;
}

/** `import <local> from '<source>';` as the MDX compiler expects it. */
function importNode(local: string, source: string) {
	return {
		type: 'mdxjsEsm',
		value: `import ${local} from ${JSON.stringify(source)};`,
		data: {
			estree: {
				type: 'Program',
				sourceType: 'module',
				body: [
					{
						type: 'ImportDeclaration',
						specifiers: [
							{ type: 'ImportDefaultSpecifier', local: { type: 'Identifier', name: local } },
						],
						source: { type: 'Literal', value: source, raw: JSON.stringify(source) },
						attributes: [],
					},
				],
			},
		},
	};
}

function attributes(pairs: Record<string, string | undefined>): JsxAttribute[] {
	return Object.entries(pairs)
		.filter(([, value]) => value !== undefined && value !== null && value !== '')
		.map(([name, value]) => ({ type: 'mdxJsxAttribute', name, value: String(value) }));
}

function describe(fileURL: URL | undefined): string {
	if (!fileURL) return 'a content file';

	try {
		return fileURLToPath(fileURL);
	} catch {
		return String(fileURL);
	}
}

/** The page's path from the site root, so validation can be scoped by page. */
function pagePath(fileURL: URL | undefined, root: string | undefined): string | undefined {
	if (!fileURL || !root) return undefined;

	try {
		return relative(resolve(root), fileURLToPath(fileURL));
	} catch {
		return undefined;
	}
}

/**
 * The content collection a page belongs to: its first folder under the content
 * directory, which is how Astro's `glob` loader maps a collection to a folder.
 */
function collectionOf(fileURL: URL | undefined, contentDir: string | undefined): string | undefined {
	const within = pagePath(fileURL, contentDir);

	if (!within || within.startsWith('..')) return undefined;

	const [first, ...rest] = within.split(/[\\/]/);

	return rest.length > 0 ? first : undefined;
}

export interface FenceReporter {
	warn: (message: string) => void;
}

export interface FenceOptions {
	/** @deprecated Unused since 1.0.0-prerelease.6. */
	reporter?: FenceReporter;
	/** @deprecated Unused since 1.0.0-prerelease.6. */
	mdx?: boolean;
	/** The site root. A fence's `file="…"` must stay inside it; without one, `file=` is refused. */
	root?: string;
	/**
	 * The project names a page may pass as `project`. When given, an empty fence's
	 * `project` is checked at build time; without it, only the browser can.
	 */
	projects?: string[];
	/**
	 * How a fence that cannot be turned into a diagram is treated. `strict` (the
	 * default) fails the build and `astro check`; `relaxed` logs a warning and
	 * leaves the fence as a highlighted code block. Relaxing can be scoped by
	 * page path glob or content collection. See `./validation.ts`.
	 */
	validation?: ValidationOptions;
	/** The site's content directory, so a page's collection can be resolved. */
	contentDir?: string;
	/** Called with the reason for each fence `relaxed` validation leaves as a code block. */
	onInvalid?: (message: string) => void;
	/**
	 * Turns `<!-- purview:likec4 … -->` … `<!-- /purview:likec4 -->` blocks in
	 * .md pages into diagrams. `root` is the repository root a marker's `file`
	 * must stay inside. Omitted or `false` leaves the comments alone; the
	 * integration defaults this to `true` (resolving `root` itself) before it
	 * reaches here.
	 */
	markers?: false | { root: string };
	/** Called for each marker that keeps its fallback content; markers never fail the build. */
	onMarkerFallback?: (message: string) => void;
	/**
	 * Called for each key a fence or marker has that no option uses, usually a
	 * typo. It is only reported: a stray key cannot make a diagram wrong, so it
	 * never fails the build.
	 */
	onUnknownOption?: (message: string) => void;
}

const MARKER_OPEN_TEXT = /<!--\s*purview:likec4\b/;

// region plugin
export function likec4Fences({
	root,
	projects,
	validation,
	contentDir,
	onInvalid,
	markers,
	onMarkerFallback,
	onUnknownOption,
}: FenceOptions = {}): MdastPluginEntry {
	// A factory runs once per document, so `used` is per page.
	return (factory: PluginFactoryContext) => {
		const hasMarkers = Boolean(markers) && MARKER_OPEN_TEXT.test(factory.source);

		if (!factory.source.includes('```' + FENCE_LANG) && !hasMarkers) return null;

		// A .md page cannot hold a component, so it gets a placeholder that the
		// injected page script mounts (src/components/md-fences.tsx).
		const markdown = factory.sourceFormat !== 'mdx';
		let used = false;
		const markerRoot = markers ? markers.root : undefined;
		// How many closing markers an opening marker has found and is handling, but
		// the walk has not visited directly yet (mutations are deferred, so it still
		// will). Document order visits an opening before the closing its forward scan
		// finds, so incrementing there and decrementing on the closing's own direct
		// visit pairs the two correctly — tracking by line or node identity does not:
		// a page's rendered line numbers can differ between the two (for example,
		// Starlight strips frontmatter before the pass that visits nodes directly),
		// and the processor hands the visitor a fresh node wrapper per call.
		let pendingConsumedClosings = 0;

		return {
			name: 'likec4-fences',

			// Positions cost parse time on every page, so only a page with markers asks for them.
			...(markdown && hasMarkers ? { options: { position: true } } : {}),

			// Mutations are queued and applied after the walk, so removing the
			// following siblings here is safe; the walk still visits them unchanged.
			async html(node, ctx) {
				if (!markdown || markerRoot === undefined) return;

				const line = node.position?.start.line;
				const where = `${describe(ctx.fileURL)}${line === undefined ? '' : `:${line}`}`;

				const opening = MARKER_OPEN.exec(node.value);

				if (!opening) {
					if (MARKER_CLOSE.test(node.value)) {
						if (pendingConsumedClosings > 0) pendingConsumedClosings--;
						else onMarkerFallback?.(`${where}: a closing purview:likec4 marker has no opening marker.`);
					}

					return;
				}

				const fallback = (reason: string): void => {
					onMarkerFallback?.(`${where}: purview:likec4 marker kept its fallback — ${reason}`);
				};

				const parent = ctx.parent(node);
				const index = ctx.indexOf(node);

				if (!parent || index === undefined) return;

				const siblings = parent.children;
				let closing: number | undefined;

				for (let at = index + 1; at < siblings.length; at++) {
					const sibling = siblings[at]!;

					if (sibling.type !== 'html') continue;
					if (MARKER_CLOSE.test(sibling.value)) {
						closing = at;
						break;
					}
					if (MARKER_OPEN.test(sibling.value)) break;
				}

				if (closing === undefined) {
					fallback('it has no closing <!-- /purview:likec4 --> before the next marker or the end of its block.');

					return;
				}

				pendingConsumedClosings++;

				let placeholder;

				try {
					placeholder = await markerPlaceholder(opening[1] ?? '', ctx.fileURL, markerRoot, (unknown) =>
						onUnknownOption?.(`${where}: purview:likec4 marker has an ${unknown}; it is ignored.`),
					);
				} catch (error) {
					ctx.removeNode(siblings[closing]!);
					ctx.removeNode(node);
					fallback(error instanceof Error ? error.message : String(error));

					return;
				}

				for (const sibling of siblings.slice(index + 1, closing + 1)) ctx.removeNode(sibling);

				ctx.replaceNode(node, { type: 'html', value: placeholder });
			},

			async code(node, ctx) {
				if (node.lang !== FENCE_LANG) return;

				const mode = validationModeFor(validation, pagePath(ctx.fileURL, root), collectionOf(ctx.fileURL, contentDir));
				const fail = (reason: string): void => {
					if (mode === 'strict') throw new Error(reason);

					onInvalid?.(`${reason} ${RELAXED_NOTE}`);
				};
				const where = `${describe(ctx.fileURL)}: \`\`\`${FENCE_LANG} fence`;
				const options = parseFenceMeta(node.meta);

				for (const unknown of unknownOptions(Object.keys(options), FENCE_OPTIONS)) {
					onUnknownOption?.(`${where}: ${unknown}; it is ignored.`);
				}
				let source;

				try {
					source = options.file
						? await readFenceFile(options.file, ctx.fileURL, root, where)
						: (node.value ?? '').trim();
				} catch (error) {
					fail(error instanceof Error ? error.message : String(error));

					return;
				}

				try {
					resolveChrome(options, MD_DEFAULTS);
				} catch (error) {
					fail(`${where}: ${error instanceof Error ? error.message : String(error)}`);

					return;
				}

				const common = chromeOptions(options);

				if (source.length === 0) {
					if (!options.view) {
						fail(`${where} is empty, so it needs \`view="<id>"\` to name a view in the project model.`);

						return;
					}

					const projectFailure = projectError(options.project, projects, where);

					if (projectFailure !== undefined) {
						fail(projectFailure);

						return;
					}

					if (markdown) {
						ctx.replaceNode(node, {
							raw: fencePlaceholder({ ...common, viewId: options.view, project: options.project }),
							mdxExpressions: false,
						});

						return;
					}

					used = true;

					ctx.replaceNode(node, {
						type: 'mdxJsxFlowElement',
						name: FENCE_COMPONENT,
						attributes: attributes({ ...common, viewId: options.view, project: options.project }),
						children: [],
					});

					return;
				}

				let layout;

				try {
					layout = await layoutSource(source);
				} catch (error) {
					fail(`${where} is not valid LikeC4 — ${error instanceof Error ? error.message : String(error)}`);

					return;
				}

				const viewId = options.view ?? defaultView(source, layout.viewIds);

				if (!viewId || !layout.viewIds.includes(viewId)) {
					fail(`${where} has no view "${viewId ?? '(none)'}". Declared: ${layout.viewIds.join(', ') || '(none)'}.`);

					return;
				}

				if (markdown) {
					ctx.replaceNode(node, {
						raw: fencePlaceholder({ ...common, viewId, model: layout.dump }),
						mdxExpressions: false,
					});

					return;
				}

				used = true;

				ctx.replaceNode(node, {
					type: 'mdxJsxFlowElement',
					name: FENCE_COMPONENT,
					attributes: attributes({ ...common, viewId, model: JSON.stringify(layout.dump) }),
					children: [],
				});
			},

			after(root, ctx) {
				if (!used) return;

				ctx.insertChildAt(
					root,
					0,
					[importNode(FENCE_COMPONENT, FENCE_IMPORT)],
				);
			},
		};
	};
}
// endregion

/** The same rule `<LikeC4View>` applies: required with several projects, and must exist. */
function projectError(project: string | undefined, projects: string[] | undefined, where: string): string | undefined {
	if (projects === undefined) return undefined;

	const requested = project?.trim();
	const available = projects.join(', ');

	if (!requested) {
		return projects.length > 1
			? `${where}: ${STRINGS['likec4.error.projectRequired'].replace('{available}', available)}`
			: undefined;
	}

	if (!projects.includes(requested)) {
		return `${where}: ${STRINGS['likec4.error.unknownProject']
			.replace('{projectId}', requested)
			.replace('{available}', available || '(none)')}`;
	}

	return undefined;
}

/**
 * The first `view <id>` the source declares. LikeC4 adds an automatic `index`
 * view and lists it first, so the first laid-out view would be that overview.
 */
function defaultView(source: string, viewIds: string[]): string | undefined {
	// Skips matches that are not laid-out views, such as "a view of …" in a title.
	for (const match of source.matchAll(/(?<![\w-])view\s+([\w-]+)/g)) {
		if (viewIds.includes(match[1]!)) return match[1];
	}

	return viewIds[0];
}

export type FencePlaceholder = LooseChromeProps & {
	viewId: string;
	/** The laid-out model of an inline or `file=` fence; absent for a project view. */
	model?: unknown;
	project?: string;
};

/** A .md page has no Starlight i18n, so its defaults are the English strings. */
const MD_DEFAULTS: ChromeDefaults = {
	title: STRINGS['likec4.fence.title'],
	hint: STRINGS['likec4.fence.hint'],
	height: '420px',
};

type ChromeOptions = Partial<Record<(typeof CHROME_OPTIONS)[number], string>>;

function chromeOptions(options: Record<string, string | undefined>): ChromeOptions {
	const picked: ChromeOptions = {};

	for (const key of CHROME_OPTIONS) {
		if (options[key] !== undefined) picked[key] = options[key];
	}

	return picked;
}

const ICON_PATHS =
	'<rect x="3" y="3" width="7" height="6" rx="1.5"/><rect x="14" y="3" width="7" height="6" rx="1.5"/><rect x="14" y="15" width="7" height="6" rx="1.5"/><path d="M10 6h4M17.5 9v6"/>';

function icon(className: string): string {
	return `<svg class="${className}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON_PATHS}</svg>`;
}

function attr(name: string, value: string | undefined): string {
	return value === undefined ? '' : ` ${name}="${escapeHtml(value)}"`;
}

/**
 * The HTML a .md fence becomes: the markup `DiagramShell.astro` renders, styled
 * by the same `likec4.css`, with the view and model on the `<section>` for
 * `md-fences.tsx` to mount into its frame. Everything is escaped — titles and
 * model labels are author text. Throws on a bad `mode`, `height` or `width`.
 */
export function fencePlaceholder({ viewId, model, project, ...props }: FencePlaceholder): string {
	const chrome = resolveChrome(props, MD_DEFAULTS);
	const { mode, title, description, hint, badge, label } = chrome;
	const modal = isModal(mode);
	const hasHeading = Boolean(title || description || hint);
	const collapses = mode === 'card' && chrome.collapsible && hasHeading;
	const dialogId = modal ? nextDialogId('likec4-md-dialog') : undefined;
	const titleId = dialogId && title ? `${dialogId}-title` : undefined;
	const openLabel = STRINGS['likec4.dialog.open'];

	const heading = (inline: boolean, level = 3): string => {
		const [wrap, titleTag, text] = inline ? ['span', 'span', 'span'] : ['div', `h${level}`, 'p'];
		const id = inline ? undefined : titleId;

		return [
			`<${wrap} class="likec4-shell__heading">`,
			title ? `<${titleTag} class="likec4-shell__title"${attr('id', id)}>${escapeHtml(title)}</${titleTag}>` : '',
			description ? `<${text} class="likec4-shell__description">${escapeHtml(description)}</${text}>` : '',
			hint ? `<${text} class="likec4-shell__hint">${escapeHtml(hint)}</${text}>` : '',
			`</${wrap}>`,
		].join('');
	};

	const opener = (className: string, content: string): string =>
		`<button type="button" class="${className}" commandfor="${dialogId}" command="show-modal" data-likec4-open aria-haspopup="dialog">${content}</button>`;

	let trigger = '';

	if (mode === 'button') {
		trigger = opener(
			'likec4-trigger',
			`${icon('likec4-trigger__icon')}<span class="likec4-trigger__label">${escapeHtml(label ?? title ?? openLabel)}</span>`,
		);
	} else if (mode === 'banner') {
		trigger = opener(
			'likec4-banner',
			`${icon('likec4-banner__icon')}<span class="likec4-banner__text">${heading(true)}</span><span class="likec4-banner__action">${escapeHtml(label ?? openLabel)}</span>`,
		);
	}

	const close = `<form method="dialog" class="likec4-dialog__close-form"><button class="likec4-dialog__close"${attr('aria-label', STRINGS['likec4.dialog.close'])}><span aria-hidden="true">✕</span></button></form>`;

	let header = '';

	if (collapses) {
		header = `<summary class="likec4-shell__header">${heading(false)}</summary>`;
	} else if (modal) {
		header = `<header class="likec4-shell__header likec4-dialog__header">${heading(false, 2)}${close}</header>`;
	} else if (mode !== 'bare' && hasHeading) {
		header = `<header class="likec4-shell__header">${heading(false)}</header>`;
	}

	const body = [
		`<div class="likec4-shell__body">`,
		badge ? `<div class="likec4-badge"><span aria-hidden="true">🖱️</span><span>${escapeHtml(badge)}</span></div>` : '',
		`<div class="likec4-frame">`,
		`<p class="likec4-loading" aria-live="polite">${escapeHtml(STRINGS['likec4.fence.loading'])}</p>`,
		`</div>`,
		`</div>`,
	].join('');

	let container;

	if (collapses) {
		container = `<details class="likec4-shell__details"${chrome.defaultOpen ? ' open' : ''}>${header}${body}</details>`;
	} else if (modal) {
		const labelling = titleId ? attr('aria-labelledby', titleId) : attr('aria-label', label ?? openLabel);

		container = `<dialog class="likec4-dialog" id="${dialogId}" closedby="any"${labelling}>${header}${body}</dialog>`;
	} else {
		container = `<div class="likec4-shell__content">${header}${body}</div>`;
	}

	const classes = ['not-content', 'likec4-shell', `likec4-shell--${mode}`, 'likec4-md-fence', chrome.class];

	return [
		`<section${attr('class', classes.filter(Boolean).join(' '))} data-likec4-mode="${mode}" data-astroc4-fence`,
		attr('data-view-id', viewId),
		attr('data-project', project || undefined),
		model === undefined ? '' : attr('data-model', JSON.stringify(model)),
		attr('style', instanceStyle(chrome.size, chrome.style)),
		mode === 'bare' ? attr('aria-label', title) : '',
		`>`,
		trigger,
		container,
		`</section>`,
	].join('');
}

function escapeHtml(value: string): string {
	return value
		.replaceAll('&', '&amp;')
		.replaceAll('"', '&quot;')
		.replaceAll("'", '&#39;')
		.replaceAll('<', '&lt;')
		.replaceAll('>', '&gt;');
}

/**
 * A fence's `file="…"`, relative to its page. Refused outside the site, so a page
 * cannot pull arbitrary files from the build machine.
 */
async function readFenceFile(
	file: string,
	pageURL: URL | undefined,
	root: string | undefined,
	where: string,
): Promise<string> {
	if (!pageURL || !root) {
		throw new Error(`${where} uses file="${file}", which needs the page's location and the site root.`);
	}

	const path = resolve(dirname(fileURLToPath(pageURL)), file);
	const fromRoot = relative(resolve(root), path);

	if (fromRoot.startsWith('..') || isAbsolute(fromRoot)) {
		throw new Error(`${where} uses file="${file}", which is outside the site (${path}).`);
	}

	try {
		return (await readFile(path, 'utf8')).trim();
	} catch {
		throw new Error(`${where} uses file="${file}", which does not exist (${path}).`);
	}
}

/** The placeholder a marker becomes; throws the reason it cannot become one. */
async function markerPlaceholder(
	attributes: string,
	pageURL: URL | undefined,
	root: string,
	onUnknown: (message: string) => void,
): Promise<string> {
	const options = parseMarkerOptions(attributes);

	for (const unknown of unknownOptions(Object.keys(options), MARKER_OPTIONS)) onUnknown(unknown);

	const file = options.file;

	if (!file) throw new Error('it has no file="…".');
	if (!pageURL) throw new Error(`file="${file}" needs the page's location.`);

	const path = resolveMarkerFile(file, pageURL, root);
	let source;

	try {
		source = (await readFile(path, 'utf8')).trim();
	} catch {
		throw new Error(`"${file}" does not exist (${path}).`);
	}

	let layout;

	try {
		layout = await layoutSource(source);
	} catch (error) {
		throw new Error(`"${file}" is not valid LikeC4 — ${error instanceof Error ? error.message : String(error)}`);
	}

	const viewId = options.view || defaultView(source, layout.viewIds);

	if (!viewId || !layout.viewIds.includes(viewId)) {
		throw new Error(
			`view "${viewId ?? '(none)'}" is not declared in "${file}". Declared: ${layout.viewIds.join(', ') || '(none)'}.`,
		);
	}

	return fencePlaceholder({ viewId, model: layout.dump, ...chromeOptions(options) });
}

export default likec4Fences;
