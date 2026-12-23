// Generate fixtures from distances to line segments. No patient photos needed.
function scene(pills, width = 480, height = 380) {
  const data = new Uint8ClampedArray(width * height * 4)
  for(let i = 0; i < data.length; i+=4) data.set([235, 232, 226, 255],i)
  for(const [x, y, r, colour, second, angle=0] of pills) {
    const half = second ? 1.85*r : 0
    const c = Math.cos(angle), s = Math.sin(angle)
    for(let j = 0; j < height; j++) {
      for(let i = 0; i < width; i++) {
        const u = (i-x)*c + (j-y)*s
        const v = (j-y)*c - (i-x)*s
        if (Math.hypot(Math.max(0,Math.abs(u)-half),v) <= r) {
          data.set(second && u>0 ? second : colour,(j*width+i)*4)
        }
      }
    }
  }
  return {data,width,height}
}
module.exports = { scene }
