# Components

Two Astro components are exported. One is for authors; the other exists for the
fence transform. A third export, `@purview-dev/astroc4/components/md-fences`, is
the browser module that mounts fences in `.md` pages; nothing imports it by hand.

## `<LikeC4View>`

```mdx
import LikeC4View from '@purview-dev/astroc4/components/LikeC4View.astro';

<LikeC4View viewId="index" height={560} />
<LikeC4View viewId="edge" project="architecture" title="Edge cases" collapsible={false} />
<LikeC4View viewId="flow" file="diagrams/flow.c4" mode="banner" height="70vh" />
```

| Prop | Type | Default | Meaning |
| --- | --- | --- | --- |
| `viewId` | `string` | required | Which view to render. |
| `project` | `string` | the only project; required when there are several | A [named or discovered project](Projects.md). An unknown name fails the build. |
| `file` | `string` | — | A single `.c4` file relative to `src/` (and under it), compiled at build time, instead of a project. |
| `projectId` | `string` | — | Deprecated alias of `project`. |
| `mode` | `'card' \| 'bare' \| 'button' \| 'banner'` | `'card'` | How the diagram sits on the page; `button` and `banner` open it in a dialog. |
| `title` | `string \| false` | translated `likec4.view.title` | Heading; `false` hides it. |
| `description` | `string \| false` | translated `likec4.view.description` | Sub-heading; `false` hides it. |
| `hint` | `string \| false` | translated `likec4.view.hint` | Hint line; `false` hides it. |
| `badge` | `string \| false` | translated `likec4.view.badge` | The "click a node" badge; `false` hides it. |
| `label` | `string` | `title`, or "Open diagram" | The trigger's text in `button` / `banner` mode. |
| `height` | `number \| string` | `480` | Diagram height: pixels, or any CSS length. |
| `width` | `number \| string` | — | Block width (`card` / `bare`) or dialog width (`button` / `banner`). |
| `collapsible` | `boolean` | `true` | `card`: render the shell as a `<details>`. |
| `defaultOpen` | `boolean` | `true` | `card`: whether it starts open. |
| `class` / `style` | `string` | — | Added to the root element. |

Named slots `title`, `description`, `footer` and `trigger` take markup. Modes,
sizes, slots, tokens and classes are all in
[Display and Styling](Display-and-Styling.md).

It renders a shell (`<section class="not-content likec4-shell">`) around a sized
frame, and puts the LikeC4 React island inside as `client:only="react"`. The
diagram has no useful server-rendered form, and the loading placeholder carries
the frame's height so the page does not jump when it hydrates. In `button` and
`banner` modes the frame is inside a `<dialog>`. The island still hydrates with
the page, so the diagram is already drawn when the dialog opens.

## `<LikeC4Fence>`

The target of the fence transform, for every form of fence, so they all share
the fence defaults. Authors do not import it; `src/fences.ts` rewrites a
` ```likec4 ` fence into it. For inline DSL or `file=` it passes the model it
compiled at build time, as a JSON string. For an empty fence it passes the view
and `project`, and the component resolves the project on the server, the way
`<LikeC4View>` does, so a bad one fails the build.

| Prop | Type | Meaning |
| --- | --- | --- |
| `model` | `string` | The layouted model, JSON-encoded by the fence plugin; absent for an empty fence. |
| `project` | `string` | For an empty fence: the project its view is in. |
| `viewId` | `string` | Which view of that model to draw. |
| `mode`, `title`, `description`, `hint`, `badge`, `label`, `height`, `width`, `collapsible`, `defaultOpen`, `class`, `style` | `string` | The [display options](Display-and-Styling.md), as strings through the MDX attributes; `"false"` hides a piece of chrome or turns a behaviour off. |

It throws if `model` is not valid JSON — a fence cannot produce anything else, so
that is always a plugin bug and should be loud.

## Styling

See [Display and Styling](Display-and-Styling.md): one zero-specificity
stylesheet, the `--likec4-*` tokens, and the class names.

## Client islands

The islands are `@likec4/core` plus `likec4/react`, wrapped in an error boundary
that renders translated text and a retry button. Two details matter if you change
them:

- client code imports `@likec4/core/model`, never `likec4/model` — the latter is
  the Node entry point and drags `createRequire` into the browser bundle, which
  fails at hydration;
- `client:only` fallbacks need `slot="fallback"`, or Astro parks them in an
  inert `<template>` and never paints them.
