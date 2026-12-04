// Server-side: resolving here makes a bad `project` fail the build rather than
// render an error box. `md-fences.tsx` resolves in the browser instead.

import { likec4IdFor, projectNames } from 'virtual:astroc4/projects';

import type { IslandLabels } from './labels.ts';
import { resolveProjectId } from './utils.ts';

/** LikeC4's id for a page's `project`; throws the reason it has none. */
export function serverProjectId(project: string | undefined, labels: IslandLabels): string | undefined {
	// The site took discovery over, so only the island knows the projects.
	if (projectNames.length === 0) return project;

	const resolution = resolveProjectId(project, projectNames, labels);

	if (resolution.error) throw new Error(resolution.error);

	return likec4IdFor[resolution.resolvedProjectId!];
}
