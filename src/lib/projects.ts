// Software projects (a website, an app, a script folder) only work while their files stay together.
// We spot them by their tell-tale files and leave the whole project exactly where it is.

const MARKER_FILES = new Set([
  'package.json', 'requirements.txt', 'pyproject.toml', 'setup.py', 'pipfile', 'cargo.toml', 'go.mod',
  'pom.xml', 'build.gradle', 'build.gradle.kts', 'settings.gradle', 'gemfile', 'composer.json',
  'cmakelists.txt', 'pubspec.yaml', 'capacitor.config.ts', 'capacitor.config.json', 'angular.json',
  'tsconfig.json', 'deno.json', 'project.godot', 'mix.exs',
]);
const MARKER_EXTS = new Set(['sln', 'csproj', 'vbproj', 'fsproj', 'xcworkspace', 'uproject', 'unityproj']);

function isMarker(name: string): boolean {
  const lower = name.toLowerCase();
  if (MARKER_FILES.has(lower)) return true;
  const dot = lower.lastIndexOf('.');
  return dot > 0 && MARKER_EXTS.has(lower.slice(dot + 1));
}

/**
 * Folders (paths inside the picked folder) that hold a software project.
 * The picked folder itself never counts: if you pick a project, you meant to sort it.
 * A project inside another project belongs to the outer one.
 */
export function findProjectRoots(paths: string[]): string[] {
  const roots = new Set<string>();
  for (const p of paths) {
    const parts = p.split('/');
    // A folder ending in .xcodeproj means its parent is an Apple app project
    const xcode = parts.findIndex((seg) => /\.xcodeproj$/i.test(seg));
    if (xcode > 0) roots.add(parts.slice(0, xcode).join('/'));
    if (parts.length > 1 && isMarker(parts[parts.length - 1])) roots.add(parts.slice(0, -1).join('/'));
  }
  const sorted = [...roots].filter(Boolean).sort((a, b) => a.length - b.length);
  const outer: string[] = [];
  for (const r of sorted) if (!outer.some((o) => r.startsWith(o + '/'))) outer.push(r);
  return outer;
}

/** The project a file belongs to, if any. */
export function projectFor(path: string, roots: string[]): string | null {
  return roots.find((r) => path.startsWith(r + '/')) ?? null;
}

/** Where a project file would go if the user pulls it back in: Projects/<name>/<same inner folders> */
export function projectFolder(path: string, root: string): string {
  const name = root.split('/').pop() || root;
  const inner = path.slice(root.length + 1).split('/').slice(0, -1).join('/');
  return inner ? `Projects/${name}/${inner}` : `Projects/${name}`;
}
