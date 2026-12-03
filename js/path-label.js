// Use the browser's arc-length measurements for curves and for routed paths with corners.
const guides = new WeakMap();
export function labelGuide(edge, geometry) {
  const cached = guides.get(edge);
  if (cached?.d === geometry.d) return cached;
  const path = document.createElementNS("http://www.w3.org/2000/svg","path");
  path.setAttribute("d",geometry.d);
  const length = path.getTotalLength();
  const mid = length / 2;
  const a = path.getPointAtLength(Math.max(0,mid-1)), b = path.getPointAtLength(Math.min(length,mid+1));
  if (b.x < a.x-.01 || Math.abs(b.x-a.x) <= .01 && b.y < a.y) path.setAttribute("d",geometry.reverseD);
  const guide = { d:geometry.d, path, length, labelD:path.getAttribute("d") };
  guides.set(edge,guide);
  return guide;
}

const font = '600 12px system-ui';
let measure;
export function pathLabel(edge, geometry) {
  if (typeof document === "undefined") return { guide:{ labelD: geometry.d }, value:String(edge.label) };
  const guide = labelGuide(edge,geometry);
  const ctx = measure ||= document.createElement("canvas").getContext("2d");
  ctx.font = font;
  const value = String(edge.label).replace(/\s+/gu," ").trim();
  const available = guide.length - 6;
  if (ctx.measureText(value).width <= available) return { guide,value };
  const chars = Array.from(value);
  let lower = 0, upper = chars.length;
  while (lower < upper) {
    const middle = Math.ceil((lower+upper)/2);
    if (ctx.measureText(chars.slice(0,middle).join("")+"…").width <= available) lower = middle;
    else upper = middle-1;
  }
  return { guide,value:available >= ctx.measureText("…").width ? chars.slice(0,lower).join("")+"…" : "" };
}

// Rasterize the same SVG textPath used on the board. This preserves kerning and complex scripts.
export async function drawPathLabel(ctx,edge,geometry) {
  const { guide,value } = pathLabel(edge,geometry);
  if (!value) return;
  const mid = guide.path.getPointAtLength(guide.length/2);
  const radius = Math.ceil(measure.measureText(value).width/2) + 22;
  const transform = ctx.getTransform(), scale = transform.a;
  const x = Math.max(mid.x-radius,-transform.e/scale), y = Math.max(mid.y-radius,-transform.f/scale);
  const w = Math.min(mid.x+radius,(ctx.canvas.width-transform.e)/scale)-x;
  const h = Math.min(mid.y+radius,(ctx.canvas.height-transform.f)/scale)-y;
  if (w <= 0 || h <= 0) return;
  const svg = document.createElementNS("http://www.w3.org/2000/svg","svg");
  svg.setAttribute("viewBox",`${x} ${y} ${w} ${h}`);
  svg.setAttribute("width",Math.max(1,Math.ceil(w*scale)));
  svg.setAttribute("height",Math.max(1,Math.ceil(h*scale)));
  svg.setAttribute("preserveAspectRatio","none");
  const path = guide.path.cloneNode(false);
  path.id = "route"; path.setAttribute("fill","none");
  const text = document.createElementNS(svg.namespaceURI,"text");
  text.style.font = font; text.setAttribute("dy","-4"); text.setAttribute("text-anchor","middle");
  text.setAttribute("fill",edge.color || "#cbd2d0"); text.setAttribute("stroke","#202623");
  text.setAttribute("paint-order","stroke"); text.setAttribute("stroke-width","3"); text.setAttribute("stroke-linejoin","round");
  const along = document.createElementNS(svg.namespaceURI,"textPath");
  along.setAttribute("href","#route"); along.setAttribute("startOffset","50%"); along.textContent = value;
  text.append(along); svg.append(path,text);
  const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(svg)],{type:"image/svg+xml"}));
  try {
    const image = new Image(); image.src = url; await image.decode();
    ctx.drawImage(image,x,y,w,h);
  } finally { URL.revokeObjectURL(url); }
}
