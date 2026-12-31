/**
 * Whether a point at distance `r` from the planet's centre is hidden behind the planet for a camera at distance `d`,
 * when the two are `distance` apart. Each sees as far as its own horizon, so it depends on how high the point is:
 * those on mountains can be seen from much further away.
 */
export function beyondHorizon(radius: number, d: number, r: number, distance: number): boolean {
    // a little smaller than the planet, since bodies stick out above the point they stand on
    const solid = radius * 0.985;
    return distance > Math.sqrt(Math.max(0, d * d - solid * solid)) + Math.sqrt(Math.max(0, r * r - solid * solid));
}
