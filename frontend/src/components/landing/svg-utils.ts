/** Ticket outline with a torn, zig-zag bottom edge. */
export function ticketPath(width: number, height: number, tooth = 8) {
  let d = `M0 0 H${width} V${height - tooth}`;
  for (let x = width; x > 0; x -= tooth) {
    d += ` L${x - tooth / 2} ${height} L${x - tooth} ${height - tooth}`;
  }
  return `${d} Z`;
}
