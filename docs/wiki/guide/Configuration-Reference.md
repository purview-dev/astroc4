# Configuration Reference

Everything is configured through one call, and that call is one of two:

```ts
// Starlight: the plugin entry point
starlight({
	plugins: [
		astroc4({
			fences: true,
			projects: { architecture: '../../docs/architecture/likec4' },
			highlighting: { ref: 'v1.60.0' },
		}),
	],
});
```

```ts
// Plain Astro: the integration entry point
integrations: [expressiveCode({ shiki: { langs: [likec4Language] } }), astroc4(), mdx()];
```

`highlighting` exists only on the Starlight plugin, because it is an injection
into Starlight's `expressiveCode` option; a plain Astro site configures
Expressive Code itself ([Plain Astro](Plain-Astro.md#highlighting)). Everything
else is shared, because both entry points call the same integration.

## Top-level options

| Option | Type | Default | Meaning |
| --- | --- | --- | --- |
| `fences` | `boolean` | `true` | Turn ` ```likec4 ` fences into diagrams, in `.md` and `.mdx`. `false` leaves them as code blocks and injects no page script; it also turns `markers` off. |
| `projects` | `Record<string, string>` | `{}` | Named LikeC4 projects: name → folder holding a LikeC4 config file (any name LikeC4 reads, JSON or JS/TS), relative to the site root or absolute. Compiled alongside the projects discovered under the site root; their `imageAliases` and relative icons work unchanged. See [Projects](Projects.md). |
| `vitePlugin` | `object` | `{}` | Passed straight to LikeC4's `LikeC4VitePlugin`. Setting `workspace` or `languageServices` takes discovery over, and `projects` is then ignored with a warning. |
| `validation` | `ValidationOptions` | `'strict'` | Whether a fence that cannot be drawn (bad DSL, missing view, bad `project`, unresolved `file=`) fails the build or only warns. `'relaxed'` warns and leaves it as a highlighted code block; `{ default, collections, relaxed: [globs] }` scopes it by collection or path. See [Fences](Fences.md#partial-and-invalid-examples). |
| `markers` | `boolean` \| `{ root?: string }` | `true` | Turn `<!-- purview:likec4 … --> … <!-- /purview:likec4 -->` HTML-comment markers in `.md` pages into diagrams. `root` defaults to the nearest ancestor of the site root holding `.git`; a marker's `file=` must stay inside it. `false` turns markers off; `.mdx` pages never have them. Needs `fences`. See [Fences](Fences.md#markers). |
| `highlighting` | `true` \| `false` \| `HighlightingOptions` | `true` | **Starlight only.** Highlight LikeC4 source. `false` leaves Expressive Code entirely to the site. |

## Highlighting options

| Option | Type | Default | Meaning |
| --- | --- | --- | --- |
| `ref` | `string` | `'main'` | Branch, tag or commit SHA of `likec4/likec4` to read `like-c4.langium` from. Pin a tag or SHA in CI. |
| `repo` | `string` | `'likec4/likec4'` | Repository to read from — a fork or an internal mirror. |
| `offline` | `boolean` | `false` | Use the grammar snapshot bundled with the package; never touch the network. |
| `onError` | `'fail'` \| `'warn'` \| `'silent'` | `'fail'` | What to do when the grammar cannot be **fetched**. A ref that does not exist always fails, and so does a file that is no longer a LikeC4 grammar. |
| `cacheTtl` | `number` | `3600` | Seconds a cached fetch stays fresh. |
| `refresh` | `boolean` | `false` | Ignore the cache and refetch. |
| `cacheDir` | `string` | `node_modules/.cache/astroc4` under the site root | Where to cache. |
| `baseUrl` | `string` | `https://raw.githubusercontent.com` | Raw host to read from, for proxies and mirrors. |
| `timeout` | `number` | `15000` | Request timeout in milliseconds. |

## Environment variables

| Variable | Overrides | Use |
| --- | --- | --- |
| `ASTROC4_REF` | `highlighting.ref` | Pin the grammar ref from CI without editing the config file. Wins over the option. |
| `ASTROC4_OFFLINE` | `highlighting.offline` | `1`, `true`, `yes` or `on` to use the bundled snapshot. Only read when the config does not set `offline`. |

Both are read with `process.env`, so they apply to `astro dev`, `astro build`,
`astro check` and `astro sync` alike.

## Fence meta options

| Key | Default | Meaning |
| --- | --- | --- |
| `view` | the first view the source declares; required for an empty fence | Which view to render. |
| `project` | the only project; required when there are several | For an empty fence: which project the view is in. |
| `file` | — | A `.c4` file relative to the page, inside the site, rendered instead of the fence body. |
| `mode` | `card` | `card`, `bare`, `button` or `banner`. |
| `title` | `Diagram` (translated in `.mdx`) | Heading; `false` hides it. |
| `description` | — | Sub-heading; `false` hides it. |
| `hint` | translated `likec4.fence.hint` | Hint line; `false` hides it. |
| `badge` | — | The "click a node" badge. |
| `label` | the title, or "Open diagram" | The trigger's text in `button` / `banner` mode. |
| `height` | `420` | Diagram height: pixels, or any CSS length. |
| `width` | — | Block width, or the dialog's in `button` / `banner` mode. |
| `collapsible` | `true` | `card`: render the shell as a `<details>`. |
| `defaultOpen` | `true` | `card`: whether that `<details>` starts open. |
| `class` / `style` | — | Added to the root element. |

Markers take the same keys. See [Display and Styling](Display-and-Styling.md).
A key not listed here is ignored with a warning that suggests the key meant.

## `<LikeC4View>` props

| Prop | Type | Default |
| --- | --- | --- |
| `viewId` | `string` | required |
| `project` | `string` | the only project; required when there are several |
| `file` | `string` | — (a `.c4` file relative to `src/`) |
| `projectId` | `string` | deprecated alias of `project` |
| `mode` | `'card' \| 'bare' \| 'button' \| 'banner'` | `'card'` |
| `title` / `description` / `hint` / `badge` | `string \| false` | translated defaults; `false` hides |
| `label` | `string` | `title`, or "Open diagram" |
| `height` | `number \| string` | `480` |
| `width` | `number \| string` | — |
| `collapsible` / `defaultOpen` | `boolean` | `true` |
| `class` / `style` | `string` | — |

Slots: `title`, `description`, `footer`, `trigger`.

## Style tokens

`--likec4-border`, `-surface`, `-surface-alt`, `-text`, `-text-muted`,
`-accent`, `-skeleton`, `-danger`, `-danger-soft`, `-danger-text`, `-radius`,
`-backdrop`, and the default sizes `--likec4-height`, `-width`,
`-dialog-height`, `-dialog-width`. Defaults and uses are in
[Display and Styling](Display-and-Styling.md#tokens).

## What is *not* configurable, on purpose

- **The grammar source.** It is always the Langium grammar; the TextMate grammar
  upstream maintains by hand drifts, and the derivation is what the tests pin.
- **Where fences render.** Everywhere: `.mdx` pages get the components, `.md`
  pages get a placeholder the injected page script mounts.
- **Layout timing.** Diagrams are laid out during the build, never in the
  browser, so an invalid model cannot reach production.
