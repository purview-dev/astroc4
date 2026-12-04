// Checks in a browser what the static build can't prove.
//
//   bun run dev                                  # or: bun run build && bun run preview
//   bun scripts/smoke.ts http://localhost:4321

import { existsSync, readFileSync } from 'node:fs';
import { readdir } from 'node:fs/promises';

import { chromium } from 'playwright';

import { IGNORED_CONSOLE, NODE } from './hydration.ts';

const baseUrl = process.argv[2] ?? 'http://localhost:4321';
const failures = [];


const browser = await chromium.launch();
const page = await browser.newPage();

page.on('pageerror', (error) => failures.push(`pageerror: ${error.message}`));
page.on('console', (message) => {
	if (message.type() !== 'error') return;

	const text = message.text();
	if (IGNORED_CONSOLE.some((pattern) => pattern.test(text))) return;

	failures.push(`console.error: ${text}`);
});

let packIconCount = 0;
const imageIconSrcs = new Set<string>();

/**
 * Collapsed diagrams never mount, so every `<details>` is opened first, and a
 * diagram in a dialog is opened the way a reader opens it: by its trigger.
 */
async function checkDiagrams(pathname: string, { expected }: { expected: number }): Promise<void> {
	await page.goto(`${baseUrl}${pathname}`, { waitUntil: 'networkidle' });

	const frames = page.locator('.likec4-frame');
	const frameCount = await frames.count();

	if (frameCount !== expected) {
		failures.push(`${pathname}: ${frameCount} diagrams, expected ${expected}`);
	}

	for (let i = 0; i < frameCount; i++) {
		const frame = frames.nth(i);
		const details = frame.locator('xpath=ancestor::details[1]');

		if (
			(await details.count()) > 0 &&
			!(await details.first().evaluate((el) => (el as HTMLDetailsElement).open))
		) {
			await details.first().evaluate((el) => el.setAttribute('open', ''));
		}

		const label = await frame.evaluate((el) => {
			const shell = el.closest('.likec4-shell');
			const title = shell?.querySelector('.likec4-shell__title')?.textContent ?? shell?.getAttribute('aria-label');

			return title?.trim() || 'unnamed';
		});

		const dialog = frame.locator('xpath=ancestor::dialog[1]');
		const inDialog = (await dialog.count()) > 0;

		if (inDialog) {
			await frame.locator('xpath=ancestor::section[1]').locator('[data-likec4-open]').click();

			if (!(await dialog.evaluate((el) => (el as HTMLDialogElement).open && el.matches(':modal')))) {
				failures.push(`${pathname} — "${label}": its trigger did not open a modal dialog`);
				continue;
			}
		}

		try {
			await frame.locator(NODE).first().waitFor({ state: 'visible', timeout: 15_000 });
			console.log(`✓ ${pathname} — "${label}" rendered ${await frame.locator(NODE).count()} nodes${inDialog ? ' in its dialog' : ''}`);
		} catch {
			failures.push(`${pathname} — "${label}" rendered no nodes${inDialog ? ' in its dialog' : ''}`);
			continue;
		}

		if (inDialog) {
			await page.keyboard.press('Escape');

			if (await dialog.evaluate((el) => (el as HTMLDialogElement).open)) {
				failures.push(`${pathname} — "${label}": Escape did not close its dialog`);
			}
		}

		// LikeC4 sizes its own view; a frame rule that loses to it leaves the view at its content's height.
		const heights = await frame.evaluate((el) => {
			const view = el.querySelector<HTMLElement>('.likec4-view, [data-likec4-view]');

			return [Math.round(el.getBoundingClientRect().height), Math.round(view?.getBoundingClientRect().height ?? -1)];
		});

		if (heights[0] !== heights[1]) {
			failures.push(`${pathname} — "${label}": the view is ${heights[1]}px tall in a ${heights[0]}px frame`);
		}

		const placeholder = frame.locator('.likec4-loading');
		if ((await placeholder.count()) > 0 && (await placeholder.first().isVisible())) {
			failures.push(`${pathname} — "${label}" still shows the loading placeholder`);
			continue;
		}

		// LikeC4 renders into a shadow root; locators pierce it, querySelectorAll does not.
		packIconCount += await frame.locator('svg').count();

		const imgs = frame.locator('img');
		for (let j = 0; j < (await imgs.count()); j++) {
			const src = await imgs.nth(j).getAttribute('src');
			if (src) imageIconSrcs.add(src);
		}
	}
}

async function alertsOn(pathname: string): Promise<string[]> {
	await page.goto(`${baseUrl}${pathname}`, { waitUntil: 'networkidle' });
	const alerts = page.locator('.likec4-frame [role="alert"]');
	await alerts.first().waitFor({ state: 'attached', timeout: 15_000 });

	return alerts.allTextContents();
}

function expectText(where: string, actual: string[], expected: string): void {
	if (actual.some((text) => text.includes(expected))) {
		console.log(`✓ ${where}: "${expected}"`);
	} else {
		failures.push(`${where}: expected "${expected}", got ${JSON.stringify(actual)}`);
	}
}

// ── Diagrams ────────────────────────────────────────────────────────────────
await checkDiagrams('/', { expected: 5 });
await checkDiagrams('/named-projects/', { expected: 4 });
await checkDiagrams('/fences/', { expected: 3 });
// Plain .md: placeholders mounted by the injected page script, not islands.
await checkDiagrams('/markdown-fences/', { expected: 4 });
await checkDiagrams('/display-modes/', { expected: 7 });
// The valid purview:likec4 marker's placeholder; the undeclared-view one keeps its Mermaid fallback instead.
await checkDiagrams('/markers/', { expected: 1 });

const strayFences = await page.locator('[data-language="likec4"]').count();
if (strayFences > 0) {
	failures.push(`Fences: ${strayFences} \`\`\`likec4 block(s) rendered as code, not diagrams`);
} else {
	console.log('✓ No ```likec4 fence left as a code block');
}

// ── Markers ─────────────────────────────────────────────────────────────────
await page.goto(`${baseUrl}/markers/`, { waitUntil: 'networkidle' });

const validMarker = page.locator('[data-astroc4-fence][data-view-id="markerFlow"]');
if ((await validMarker.count()) !== 1) {
	failures.push(`/markers/: expected one data-astroc4-fence[data-view-id="markerFlow"], found ${await validMarker.count()}`);
} else {
	console.log('✓ /markers/: the valid marker became a placeholder for view "markerFlow"');
}

const undeclaredMermaid = page.locator('pre[data-language="mermaid"]');
if ((await undeclaredMermaid.count()) !== 1) {
	failures.push(`/markers/: expected the undeclared view's Mermaid fallback, found ${await undeclaredMermaid.count()} \`mermaid\` block(s)`);
} else {
	console.log('✓ /markers/: the undeclared-view marker kept its Mermaid fallback');
}

const fencedMarkerText = await page.locator('pre[data-language="markdown"]').innerText();
if (!fencedMarkerText.includes('purview:likec4') || !fencedMarkerText.includes('```mermaid')) {
	failures.push(`/markers/: the marker shown inside a \`\`\`markdown fence was not literal text (got ${JSON.stringify(fencedMarkerText.slice(0, 80))})`);
} else {
	console.log('✓ /markers/: marker text inside a fence stayed literal');
}

// ── Icons ───────────────────────────────────────────────────────────────────
if (packIconCount === 0) {
	failures.push('Icons: no bundled pack icons rendered');
} else {
	console.log(`✓ Bundled pack icons rendered (${packIconCount} inline svg)`);
}

const leaked = [...imageIconSrcs].filter((src) => src.startsWith('file://'));
if (leaked.length > 0) failures.push(`Icons: build-machine path reached an <img src> — ${leaked[0]}`);

/**
 * LikeC4 inlines some local SVGs as `data:` URIs, so either form counts. The
 * encoder collapses whitespace and swaps quotes, so compare with both stripped.
 */
function rendered(url: string, file: URL): boolean {
	const normalise = (svg: string) => svg.replace(/\s+|["']/g, '');
	const svg = normalise(readFileSync(file, 'utf8')).slice(0, 120);

	return [...imageIconSrcs].some(
		(src) => src === url || (src.startsWith('data:image/svg+xml') && normalise(decodeURIComponent(src)).includes(svg)),
	);
}

const seen = () => [...imageIconSrcs].map((src) => src.slice(0, 60)).join(', ') || 'none';

if (!rendered('/icons/demo.svg', new URL('../playground/public/icons/demo.svg', import.meta.url))) {
	failures.push(`Icons: self-hosted public/icons/demo.svg never rendered (saw ${seen()})`);
} else {
	console.log('✓ Self-hosted public/ icon rendered');
}

const ALIAS_ICON = '/_astroc4/external/brand/logo.svg';

if (!rendered(ALIAS_ICON, new URL('../playground-external/images/brand/logo.svg', import.meta.url))) {
	failures.push(`Icons: aliased @/brand/logo.svg never rendered (saw ${seen()})`);
} else {
	console.log('✓ Aliased @/brand/logo.svg rendered from a project outside the site');
}

const aliasResponse = await page.request.get(`${baseUrl}${ALIAS_ICON}`);

if (aliasResponse.status() !== 200 || !(aliasResponse.headers()['content-type'] ?? '').includes('image/svg+xml')) {
	failures.push(`Icons: ${ALIAS_ICON} answered ${aliasResponse.status()} ${aliasResponse.headers()['content-type']}`);
} else {
	console.log(`✓ Aliased icon served from ${ALIAS_ICON}`);
}

const dist = new URL('../playground/dist/', import.meta.url);

if (existsSync(dist)) {
	const leaks = (await readdir(dist, { recursive: true }))
		.filter((file) => /\.(html|js|mjs|json)$/.test(file))
		.filter((file) => readFileSync(new URL(file.replaceAll('\\', '/'), dist), 'utf8').includes('file://'));

	if (leaks.length > 0) failures.push(`Build output: file:// in ${leaks.slice(0, 3).join(', ')}`);
	else console.log('✓ No file:// in playground/dist');
}

// ── Shell styling ───────────────────────────────────────────────────────────
// Plain CSS over Starlight tokens: a misnamed variable computes to transparent.
await page.goto(`${baseUrl}/`, { waitUntil: 'networkidle' });
const styles = await page.locator('.likec4-frame').first().evaluate((frame) => {
	const shell = frame.closest('section');
	const summary = shell?.querySelector('summary');

	return {
		frameHeight: getComputedStyle(frame).minHeight,
		summaryBorder: summary ? getComputedStyle(summary).borderBottomColor : null,
		shellRadius: shell ? getComputedStyle(shell).borderTopLeftRadius : null,
	};
});

if (styles.frameHeight !== '560px') failures.push(`Styling: frame min-height ${styles.frameHeight}, expected 560px`);
if (!styles.summaryBorder || /transparent|rgba\(0, 0, 0, 0\)/.test(styles.summaryBorder)) {
	failures.push(`Styling: shell border did not resolve (${styles.summaryBorder})`);
}
if (styles.shellRadius !== '12px') failures.push(`Styling: shell radius ${styles.shellRadius}, expected 12px`);
if (!failures.some((f) => f.startsWith('Styling'))) {
	console.log(`✓ Shell styled (radius ${styles.shellRadius}, border ${styles.summaryBorder})`);
}

// ── Display modes ───────────────────────────────────────────────────────────
await page.goto(`${baseUrl}/display-modes/`, { waitUntil: 'networkidle' });
const viewport = page.viewportSize()!;

const modes = await page.evaluate(() => {
	const shells = [...document.querySelectorAll<HTMLElement>('.likec4-shell')];
	const titled = (text: string) => shells.find((shell) => shell.textContent?.includes(text));
	const sized = titled('Half a column');
	const brand = document.querySelector<HTMLElement>('.brand-diagram');
	const bare = document.querySelector<HTMLElement>('.likec4-shell--bare');
	const unchromed = shells.find(
		(shell) => shell.matches('.likec4-shell--card') && !shell.querySelector('.likec4-shell__header'),
	);

	return {
		modes: shells.map((shell) => shell.dataset.likec4Mode),
		sizedWidth: sized ? getComputedStyle(sized).width : null,
		sizedFrame: sized ? getComputedStyle(sized.querySelector('.likec4-frame')!).minHeight : null,
		unchromedBadge: unchromed ? unchromed.querySelector('.likec4-badge') !== null : null,
		bareHeader: bare ? bare.querySelector('.likec4-shell__header, .likec4-badge') !== null : null,
		bareLabel: bare?.getAttribute('aria-label') ?? null,
		brandRadius: brand ? getComputedStyle(brand).borderTopLeftRadius : null,
		brandBorder: brand ? getComputedStyle(brand).borderTopWidth : null,
		brandMargin: brand ? getComputedStyle(brand).marginTop : null,
		brandTitle: brand?.querySelector('.likec4-shell__title em')?.textContent ?? null,
		brandFooter: brand?.querySelector('.likec4-shell__footer a')?.getAttribute('href') ?? null,
		triggerText: document.querySelector('.likec4-trigger')?.textContent?.trim() ?? null,
	};
});

const expectMode = (what: string, actual: unknown, expected: unknown) => {
	if (actual === expected) console.log(`✓ Display modes: ${what} (${String(actual)})`);
	else failures.push(`Display modes: ${what} — got ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)}`);
};

expectMode('modes in page order', modes.modes.join(','), 'card,card,bare,button,banner,card,button');
expectMode('width="32rem" sizes the card', modes.sizedWidth, '512px');
expectMode('height="40vh" sizes the frame', modes.sizedFrame, `${viewport.height * 0.4}px`);
expectMode('badge={false} drops the badge', modes.unchromedBadge, false);
expectMode('bare mode has no chrome', modes.bareHeader, false);
expectMode('bare mode is labelled by its title', modes.bareLabel, 'Public containers');
expectMode("a plain class beats the package's radius token", modes.brandRadius, '0px');
expectMode("a plain class beats the package's border", modes.brandBorder, '3px');
expectMode('style= reaches the root', modes.brandMargin, '32px');
expectMode('the title slot renders', modes.brandTitle, 'from a slot');
expectMode('the footer slot renders', modes.brandFooter, '/fences/');
expectMode('label= names the button', modes.triggerText, 'Open the system context');

const banner = page.locator('.likec4-shell--banner');
await banner.locator('.likec4-banner').click();
const bannerDialog = await banner.locator('dialog').evaluate((dialog) => ({
	width: dialog.getBoundingClientRect().width,
	frame: Math.round(Number.parseFloat(getComputedStyle(dialog.querySelector('.likec4-frame')!).minHeight)),
	labelledBy: document.getElementById(dialog.getAttribute('aria-labelledby') ?? '')?.textContent?.trim(),
}));
expectMode('width= sizes the dialog', Math.round(bannerDialog.width), Math.round(Math.min(viewport.width * 0.96, 1440, viewport.width - 32)));
expectMode('height= sizes the frame in the dialog', bannerDialog.frame, Math.round(viewport.height * 0.7));
expectMode('the dialog is labelled by its title', bannerDialog.labelledBy, 'A page load');

// A click on the backdrop closes it, by `closedby="any"` or the fallback.
await page.mouse.click(4, 4);
expectMode('a backdrop click closes the dialog', await banner.locator('dialog').evaluate((d) => (d as HTMLDialogElement).open), false);

await page.goto(`${baseUrl}/markdown-fences/`, { waitUntil: 'networkidle' });
const mdBare = await page.locator('.md-bare').evaluate((shell) => ({
	mode: (shell as HTMLElement).dataset.likec4Mode,
	header: shell.querySelector('.likec4-shell__header') !== null,
	frame: getComputedStyle(shell.querySelector('.likec4-frame')!).minHeight,
}));
expectMode('.md class= and mode= reach the placeholder', `${mdBare.mode}/${mdBare.header}`, 'bare/false');
expectMode('.md fences are styled by likec4.css', mdBare.frame, '240px');

// An empty fence in .mdx names a project view, but is a fence all the same: no
// badge or view description, the fence's hint.
await page.goto(`${baseUrl}/fences/`, { waitUntil: 'networkidle' });
const emptyFence = await page
	.locator('.likec4-shell', { hasText: 'A page load' })
	.evaluate((shell) => ({
		badge: shell.querySelector('.likec4-badge') !== null,
		description: shell.querySelector('.likec4-shell__description') !== null,
		hint: shell.querySelector('.likec4-shell__hint')?.textContent?.trim(),
	}));
expectMode('an empty .mdx fence has the fence defaults', JSON.stringify(emptyFence), JSON.stringify({
	badge: false,
	description: false,
	hint: 'Click any node to open its details.',
}));

// ── Highlighting ────────────────────────────────────────────────────────────
// Unhighlighted code is one colour; the grammar should produce several.
await page.goto(`${baseUrl}/highlighting/`, { waitUntil: 'networkidle' });
const colours = await page.evaluate(() =>
	[...document.querySelectorAll('.expressive-code pre')].map(
		(pre) => new Set([...pre.querySelectorAll('span')].map((span) => getComputedStyle(span).color)).size,
	),
);

if (colours.length < 2 || colours.some((count) => count < 4)) {
	failures.push(`Highlighting: distinct colours per block ${JSON.stringify(colours)}, expected ≥ 4 each`);
} else {
	console.log(`✓ LikeC4 source highlighted (${colours.join(', ')} colours per block)`);
}

// ── i18n ────────────────────────────────────────────────────────────────────
// Error templates are interpolated in the browser, so they prove the
// translation made it through the island props, not just the Astro shell.
const enAlerts = await alertsOn('/errors/');
expectText('en island', enAlerts, 'A LikeC4 viewId is required');

const frAlerts = await alertsOn('/fr/errors/');
expectText('fr island', frAlerts, 'Un viewId LikeC4 est requis');

await page.goto(`${baseUrl}/fr/`, { waitUntil: 'networkidle' });
const frShell = await page.locator('.likec4-shell').first().allInnerTexts();
expectText('fr shell', frShell, 'Diagramme d’architecture');
expectText('fr shell', frShell, 'Cliquez sur un nœud pour ouvrir la fenêtre');

await browser.close();

if (failures.length > 0) {
	console.error(`\n✗ ${failures.length} failure(s):`);
	for (const failure of failures) console.error(`  - ${failure}`);
	process.exit(1);
}

console.log('\n✓ Playground smoke test passed.');
