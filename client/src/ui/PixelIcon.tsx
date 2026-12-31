/** An icon drawn on a grid of pixels, in the colour of the text around it. `scale` is how many CSS pixels each of its pixels takes. */
export function PixelIcon({ icon, scale }: Readonly<{ icon: { width: number; height: number; path: string }; scale: number }>) {
  const { width, height, path } = icon;
  return (
    <svg aria-hidden="true" viewBox={`0 0 ${width} ${height}`} width={width * scale} height={height * scale} shapeRendering="crispEdges" fill="currentColor">
      <path d={path} />
    </svg>
  );
}
