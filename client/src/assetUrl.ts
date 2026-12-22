/** The version of each folder of sprites, which the build computes from their content. */
declare const __ASSET_VERSIONS__: Record<string, string>;

/**
 * The address of a sprite under `assets/`, such as `office/desk.png`, with the version of its folder. The address changes when a sprite does, so the server lets a browser keep the file without asking again.
 */
export function assetUrl(path: string): string {
  const version = __ASSET_VERSIONS__[path.slice(0, path.indexOf('/'))];
  const query = version ? `?v=${version}` : '';
  return `/assets/${path}${query}`;
}
