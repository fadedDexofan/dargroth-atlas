// These callbacks redraw the map and route. Profile tests use the actual
// planner, route data and storage, with no browser rendering context.
export function resize() {}
export function routeUI() {}
export function go() {
  throw Error('Unexpected route navigation');
}
export function jumpTo() {
  throw Error('Unexpected marker navigation');
}
