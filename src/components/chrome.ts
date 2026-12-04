// Shared by the Astro components and the `.md` placeholder in `src/fences.ts`,
// which is bundled for Node, so nothing here may touch the DOM.

export const DIAGRAM_MODES = ['card', 'bare', 'button', 'banner'] as const;

export type DiagramMode = (typeof DIAGRAM_MODES)[number];

/** A prop that reaches a component either typed (`.astro`, `.mdx`) or as a string (fence meta, MDX attributes). */
export type Loose<T> = T | string;

export function diagramMode(value: unknown): DiagramMode {
	if (value === undefined || value === null || value === '') return 'card';

	if (typeof value === 'string' && (DIAGRAM_MODES as readonly string[]).includes(value)) {
		return value as DiagramMode;
	}

	throw new Error(`mode="${String(value)}" is not one of ${DIAGRAM_MODES.join(', ')}.`);
}

export function isModal(mode: DiagramMode): boolean {
	return mode === 'button' || mode === 'banner';
}

// No `;`, `:`, braces or quotes: the value is written into a style attribute.
const CSS_LENGTH = /^[\w.%+\-*/(), ]+$/;

/** A number (or numeric string) is pixels; anything else must look like a CSS length. */
export function cssLength(value: unknown, name: string): string | undefined {
	if (value === undefined || value === null || value === '') return undefined;

	if (typeof value === 'number') {
		if (!Number.isFinite(value) || value < 0) throw new Error(`${name}=${value} is not a usable length.`);

		return `${value}px`;
	}

	const text = String(value).trim();

	if (/^\d+(\.\d+)?$/.test(text)) return `${text}px`;
	if (CSS_LENGTH.test(text)) return text;

	throw new Error(`${name}="${text}" is not a CSS length (e.g. 480, "60vh", "min(90vw, 64rem)").`);
}

export function flag(value: unknown, fallback: boolean): boolean {
	if (value === undefined || value === null || value === '') return fallback;
	if (typeof value === 'boolean') return value;

	return String(value) !== 'false';
}

/** `false` (or `"false"`) hides a piece of chrome; unset or empty keeps the default. */
export function chromeText(value: unknown, fallback?: string): string | undefined {
	if (value === false || value === 'false') return undefined;
	if (value === undefined || value === null || value === '' || value === true) return fallback;

	return String(value);
}

export interface InstanceSize {
	width?: string;
	height?: string;
	/** The height used when neither the instance nor the site sets one. */
	defaultHeight?: string;
}

/**
 * The per-instance custom properties. They are private (`--_likec4-*`), so a
 * site's `--likec4-height` / `--likec4-width` stay defaults for the instances
 * that do not set their own.
 */
export function instanceStyle({ width, height, defaultHeight }: InstanceSize, style?: string): string | undefined {
	const declarations = [
		width && `--_likec4-width: ${width}`,
		height && `--_likec4-height: ${height}`,
		defaultHeight && `--_likec4-default-height: ${defaultHeight}`,
		style?.trim().replace(/;$/, ''),
	].filter(Boolean);

	return declarations.length > 0 ? `${declarations.join('; ')};` : undefined;
}

let dialogs = 0;

export function nextDialogId(prefix = 'likec4-dialog'): string {
	return `${prefix}-${++dialogs}`;
}

/** The chrome props `<LikeC4View>`, `<LikeC4Fence>`, fences and markers share. */
export interface DiagramChromeProps {
	/** `card` (default), `bare`, or `button` / `banner`, which open the diagram in a dialog. */
	mode?: DiagramMode;
	/** `false` hides it. */
	title?: string | false;
	/** `false` hides it. */
	description?: string | false;
	/** `false` hides it. */
	hint?: string | false;
	/** `false` hides it. */
	badge?: string | false;
	/** The trigger's text in `button` and `banner` modes. */
	label?: string;
	/** Pixels, or any CSS length. In `button` / `banner` modes it sizes the diagram in the dialog. */
	height?: number | string;
	/** Pixels, or any CSS length. The whole block in `card` / `bare` modes; the dialog otherwise. */
	width?: number | string;
	/** `card` mode: render the shell as a `<details>`. */
	collapsible?: boolean;
	/** `card` mode: whether the `<details>` starts open. */
	defaultOpen?: boolean;
	class?: string;
	style?: string;
}

export type LooseChromeProps = { [Key in keyof DiagramChromeProps]?: Loose<NonNullable<DiagramChromeProps[Key]>> };

export interface ChromeDefaults {
	title?: string;
	description?: string;
	hint?: string;
	badge?: string;
	height: string;
}

export interface ResolvedChrome {
	mode: DiagramMode;
	title?: string;
	description?: string;
	hint?: string;
	badge?: string;
	label?: string;
	collapsible: boolean;
	defaultOpen: boolean;
	size: InstanceSize;
	class?: string;
	style?: string;
}

/** Throws on a bad `mode`, `height` or `width`; the caller says where. */
export function resolveChrome(props: LooseChromeProps, defaults: ChromeDefaults): ResolvedChrome {
	const mode = diagramMode(props.mode);
	// A bare diagram keeps its title only as the region's accessible name.
	const shown = mode !== 'bare';

	return {
		mode,
		title: chromeText(props.title, defaults.title),
		description: shown ? chromeText(props.description, defaults.description) : undefined,
		hint: shown ? chromeText(props.hint, defaults.hint) : undefined,
		badge: shown ? chromeText(props.badge, defaults.badge) : undefined,
		label: chromeText(props.label),
		collapsible: flag(props.collapsible, true),
		defaultOpen: flag(props.defaultOpen, true),
		size: {
			width: cssLength(props.width, 'width'),
			height: cssLength(props.height, 'height'),
			defaultHeight: defaults.height,
		},
		class: chromeText(props.class),
		style: chromeText(props.style),
	};
}

/** Every display option, by the name fences, markers and both components use. */
export const CHROME_OPTIONS = [
	'mode',
	'title',
	'description',
	'hint',
	'badge',
	'label',
	'height',
	'width',
	'collapsible',
	'defaultOpen',
	'class',
	'style',
] as const satisfies readonly (keyof DiagramChromeProps)[];

/** One description per key `known` lacks, naming the key meant when it is a near miss. */
export function unknownOptions(keys: Iterable<string>, known: readonly string[]): string[] {
	const messages: string[] = [];

	for (const key of keys) {
		if (known.includes(key)) continue;

		const lower = key.toLowerCase();
		let meant: string | undefined;
		let best = Number.POSITIVE_INFINITY;

		for (const candidate of known) {
			const edits = distance(candidate.toLowerCase(), lower);
			// Two edits turn most short names into one another, so they get one.
			const allowed = candidate.length > 5 ? 2 : 1;

			if (edits <= allowed && edits < best) {
				meant = candidate;
				best = edits;
			}
		}

		messages.push(`unknown option "${key}"${meant ? ` (did you mean "${meant}"?)` : ''}`);
	}

	return messages;
}

/** Edit distance counting a swap of neighbours as one edit, since that is the usual typo (`veiw`). */
function distance(a: string, b: string): number {
	const rows: number[][] = Array.from({ length: a.length + 1 }, (_, i) =>
		Array.from({ length: b.length + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)),
	);

	for (let i = 1; i <= a.length; i++) {
		for (let j = 1; j <= b.length; j++) {
			const row = rows[i]!;
			const above = rows[i - 1]!;

			row[j] = Math.min(above[j]! + 1, row[j - 1]! + 1, above[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));

			if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
				row[j] = Math.min(row[j]!, rows[i - 2]![j - 2]! + 1);
			}
		}
	}

	return rows[a.length]![b.length]!;
}
