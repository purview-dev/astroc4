# Display and Styling

Every diagram — `<LikeC4View>`, a ` ```likec4 ` fence in `.md` or `.mdx`, a
`purview:likec4` marker — takes the same display options. In a component they
are props; in a fence or marker they are meta keys with the same names.

```mdx
<LikeC4View viewId="index" mode="banner" title="System context" height="70vh" />
```

````markdown
```likec4 view="index" mode="button" label="Open the system context"
```
````

## Modes

| `mode` | What the page shows | Where the diagram is |
| --- | --- | --- |
| `card` (default) | A bordered shell: heading, description, hint, badge, then the diagram. `collapsible` makes it a `<details>`. | Inline |
| `bare` | The diagram alone: no border, heading or badge. `title` becomes the region's accessible name. | Inline |
| `button` | A button labelled `label` (else `title`, else "Open diagram"). | A modal dialog |
| `banner` | A full-width strip with the title, description and hint, and an "Open diagram" action (`label` changes it). | A modal dialog |

The dialog is a native `<dialog>` opened with `showModal()`. It has the
heading, the hint and badge, the diagram, and a close button. Escape, the close
button and a click on the backdrop all close it. The triggers use invoker
commands (`commandfor` / `command="show-modal"`) and `closedby="any"`, and a
small script covers browsers that lack them. LikeC4's own node-details overlay
is also a modal dialog, so it opens above yours.

`collapsible` and `defaultOpen` only apply to `card`.

A `button` is a block of its own, not part of a sentence: its root holds the
`<dialog>`, and the HTML parser closes an open `<p>` at either one.

## Size

| Option | Takes | Sizes |
| --- | --- | --- |
| `height` | pixels (`480`, `"480"`) or any CSS length (`"60vh"`, `"32rem"`, `"min(70dvh, 50rem)"`) | The diagram: inline in `card` / `bare`, in the dialog for `button` / `banner` |
| `width` | the same | The whole block in `card` / `bare`; the dialog in `button` / `banner` |

When unset, the diagram is `480px` tall for `<LikeC4View>` and `420px` for a
fence, and the dialog is `min(92vw, 80rem)` wide and `min(75dvh, 56rem)` tall.
A site can change those defaults for every diagram with tokens, without
touching any page:

```css
:root {
	--likec4-height: 520px;          /* inline diagrams */
	--likec4-width: 48rem;           /* card and bare blocks */
	--likec4-dialog-width: 70rem;
	--likec4-dialog-height: 80dvh;
}
```

A diagram's own `height` / `width` still wins over these. A value that is not a
length (`height="10px; color: red"`) fails the build, the same way an invalid
fence does (`relaxed` [validation](Fences.md#partial-and-invalid-examples) makes
it a warning).

## Chrome

| Option | Default | `false` |
| --- | --- | --- |
| `title` | translated `likec4.view.title` / `likec4.fence.title` | no heading |
| `description` | translated `likec4.view.description` for `<LikeC4View>`; none for fences | no sub-heading |
| `hint` | translated `likec4.view.hint` / `likec4.fence.hint` | no hint line |
| `badge` | translated `likec4.view.badge` for `<LikeC4View>`; none for fences | no badge |
| `label` | `title` for `button`, "Open diagram" for `banner` | — |

In a fence or marker, write `hint=false`. An empty value (`title=""`) keeps the
default. A `card` with every heading turned off has no header, so it cannot
collapse, and renders open.

### Slots

`<LikeC4View>` also takes named slots, for markup a string cannot carry:

| Slot | Replaces |
| --- | --- |
| `title` | The heading text |
| `description` | The sub-heading text |
| `footer` | — (new: a line under the diagram) |
| `trigger` | Everything inside the `button` / `banner` trigger |

```mdx
<LikeC4View viewId="production" mode="banner">
	<span slot="title">Production, <em>v2</em></span>
	<p slot="footer">Source: <a href="/adr/12/">ADR 12</a></p>
</LikeC4View>
```

In `banner` mode the trigger is a `<button>`, so the `title`, `description` and
`trigger` slots must hold phrasing content (`<span>`, `<em>`, `<code>`), not
`<p>` or `<div>`.

## Styling

Components use plain CSS: no utility classes, no Tailwind. A host's Tailwind
does not scan this package, so utility classes would silently be unstyled.

All of it is one stylesheet, `@purview-dev/astroc4/components/likec4.css`. The
integration adds it to every page, so `.md` placeholders, which are plain HTML,
are styled before their script loads. **Every rule is wrapped in `:where()`**, so
it has zero specificity. Any rule a site writes wins, whatever order the
stylesheets load in. A bare element selector wins too, so a plain-Astro site's
global `h3 { … }` or `button { … }` reaches the shell. Starlight's styles are in
cascade layers, so they do not.

There is one exception, `.likec4-frame .likec4-view`. LikeC4 creates that
element at runtime and sizes it in its own stylesheet, so the rule needs a
class pair to make the view fill the frame.

### Your own class and style

`class` and `style` go on the diagram's root element:

```mdx
<LikeC4View viewId="index" class="wide-diagram" style="margin-block: 3rem" />
```

````markdown
```likec4 view="index" class="wide-diagram"
```
````

```css
.wide-diagram {
	border-width: 2px;
	--likec4-radius: 0;
}
.wide-diagram .likec4-shell__title {
	font-size: 1.25rem;
}
```

### Tokens

Colours and the corner radius come from a small `--likec4-*` layer that defaults
to Starlight's design tokens, and to scheme-neutral fallbacks (translucent
greys, `inherit`) when those are absent, which is the plain Astro case:

| Token | When unset | Used for |
| --- | --- | --- |
| `--likec4-border` | `var(--sl-color-gray-5, rgba(128, 128, 128, 0.35))` | Shell, header, badge, trigger and dialog borders |
| `--likec4-surface` | `var(--sl-color-bg, transparent)` | Header, badge, trigger and placeholder background |
| `--likec4-surface-alt` | `var(--sl-color-bg-nav, rgba(128, 128, 128, 0.06))` | Shell, banner and dialog background |
| `--likec4-text` | `var(--sl-color-white, inherit)` | Titles |
| `--likec4-text-muted` | `var(--sl-color-gray-2, rgba(128, 128, 128, 0.95))` | Description, badge, loading label, footer |
| `--likec4-accent` | `var(--sl-color-text-accent, inherit)` | The hint, the banner's action, trigger icons, focus rings |
| `--likec4-skeleton` | `var(--sl-color-gray-6, rgba(128, 128, 128, 0.18))` | Loading lines |
| `--likec4-danger`, `--likec4-danger-soft`, `--likec4-danger-text` | Starlight's `--sl-color-red`, `-red-low`, `-red-high`, else a red palette | The error boundary |
| `--likec4-radius` | `0.75rem` | Shell, banner and dialog corners |
| `--likec4-backdrop` | `rgba(0, 0, 0, 0.55)` | The dialog's backdrop |
| `--likec4-height`, `--likec4-width`, `--likec4-dialog-height`, `--likec4-dialog-width` | see [Size](#size) | Default sizes |

Set any token on any ancestor: `:root`, a page wrapper, or the diagram's own
class. The stylesheet never declares these tokens. It reads them into private
`--_likec4-*` properties that add the fallbacks, so a site's value is inherited
rather than overridden.

### Classes

| Class | Element |
| --- | --- |
| `likec4-shell` | The root `<section>`, with `likec4-shell--card` / `--bare` / `--button` / `--banner` and `data-likec4-mode` |
| `likec4-md-fence` | Also on the root of a `.md` page's diagram |
| `likec4-shell__details` / `__content` | The `<details>` (collapsible card) or `<div>` that holds header and body |
| `likec4-shell__header` | The `<summary>`, or `<header>` when not collapsible and in the dialog |
| `likec4-shell__heading` / `__title` / `__description` / `__hint` | The heading block and its parts |
| `likec4-shell__body` / `__footer` | The content area, and the `footer` slot |
| `likec4-badge` | The "click a node" badge |
| `likec4-frame` | The sized container the island mounts in |
| `likec4-trigger` (`__icon`, `__label`) | The `button` mode trigger |
| `likec4-banner` (`__icon`, `__text`, `__action`) | The `banner` mode trigger |
| `likec4-dialog` (`__header`, `__close`) | The `<dialog>` and its close button |
| `likec4-loading` | The pre-hydration placeholder |
| `likec4-error` | The error boundary's output |

`class="not-content"` on the root is Starlight's opt-out from prose styles; on a
plain Astro site it does nothing.

Back to the [guide](README.md).
