const colorSets = {
  Studio:      "ff715b cbd2d0 91b5ff a4cf9e e9bf79 b8a2d4 cf8796 78b9b3 f4e9da",
  Bauhaus:     "e14b40 f1c643 3178ae 242c33 f3eada d78c49 7c9993 a34455 8797ab",
  Coast:       "288b96 cbe2d9 5187ae e6c495 e99978 668e77 9398ad f2ddb7 426078",
  Orchard:     "c55d51 e7bb76 8baf64 577e68 d48b9c f0d3ac a37857 a29abd 6f9b9a",
  Alpine:      "51879a b1cdd5 698675 d1bc92 575e78 bc806c 9aa88c e1ddcd 957d94",
  Terracotta:  "cb7255 e8b489 a3574d 779184 c39868 e7ceae 956c76 8aa5a1 645e62",
  Fjord:       "568da8 8ab7be 475a6e a8ba9a d4c79f a0889f cd927f d9deda 6e8791",
  Citrus:      "e3873f f6cb50 91ad45 399585 eba078 d86657 d2d58a 6498a8 f2dfab",
  Wildflower:  "ab79b1 d5a1c6 7596c3 a5b97b e2ad70 ca8496 6b9f93 e8cfaa 8d83ad",
  Harbor:      "447697 ce8764 a2b8ae e1bd7d 61788a b46e6f d4d4bb 7b9e9c 8d8298",
  Nightfall:   "887db9 587ca5 b87799 d09a70 6da89e 939fc5 c2a3bb 627087 c9b990",
  Mesa:        "bf6650 d39962 e7c78e 739690 96965d a97380 caa19d 668098 8f6e5c",
  Mineral:     "759a9b b288aa 939ba7 c1a263 72917d a77068 d0beb0 6d7799 b7ad83",
  Lagoon:      "329c9c 69c1ab 568bc1 e5bd70 e29883 92ab71 937fa8 b2d4c9 477688",
  Harvest:     "bd793e cea643 92914f 9c6251 d5aa80 718e83 b48489 d8c99a 686b80",
  Glacier:     "73a1bf a8ccda 7ab4b0 b1b5cb d5bdaf 899eae bed2bc 998fa7 e0dbce",
  Market:      "ce585c eba956 669b95 758ac0 a1b769 c984ab e0bf94 9c7767 7898a8",
  Woodland:    "64865f 97a978 b49969 937463 c6ab90 7d9397 a38090 d2caa6 65766d",
  Arcade:      "df6f9f 68b5cd a293dc eab165 76c393 c881d0 ed947d 87a1dd c5cf78",
  Porcelain:   "577da8 92aec3 c3cddd c98580 d2b88d 859d86 a79ab6 e6dac8 70808d",
};

export const palettes = Object.entries(colorSets).map(([name, colors]) => ({
  id: name.toLowerCase(), name, colors: colors.split(" ").map(hex => "#" + hex),
}));

export const paletteFor = settings => palettes.find(p => p.id === settings?.palette) || palettes[0];
export const nodeStyles = [
  ["classic", "Classic card"], ["outline", "Outline"], ["rail", "Side stripe"], ["banner", "Color header"],
  ["paper", "Paper card"], ["note", "Sticky note"], ["index", "Ruled index card"], ["rounded", "Rounded panel"], ["frameless", "Frameless"],
];
const classicFrame = { id: "classic", label: "Classic", line: "dashed", width: 1, radius: 0, tint: 5 };
const nestedClassicFrame = { ...classicFrame, line: "dotted", tint: 8 };
const framePresets = [
  classicFrame,
  { id: "outline", label: "Solid outline", line: "solid", width: 2, radius: 0, tint: 0 },
  { id: "rounded", label: "Rounded panel", line: "solid", width: 2, radius: 16, tint: 10 },
  { id: "double", label: "Double border", line: "double", width: 4, radius: 0, tint: 0 },
  { id: "wash", label: "Color wash", line: "none", width: 0, radius: 0, tint: 18 },
  { id: "label", label: "Label only", line: "none", width: 0, radius: 0, tint: 0 },
];
export const frameStyles = framePresets.map(({ id, label }) => [id, label]);

export function frameAppearance(group) {
  const preset = framePresets.find(style => style.id === group.frameStyle) || classicFrame;
  return preset === classicFrame && group.parentId ? nestedClassicFrame : preset;
}

export const pathTypes = [["curved", "Curved"], ["orthogonal", "Right angle"], ["straight", "Straight"]];

export function effectiveNodeStyle(node, settings) {
  return nodeStyles.some(([id]) => id === node.nodeStyle) ? node.nodeStyle : settings?.nodeStyle || "classic";
}
export function effectivePathType(edge, settings) {
  return pathTypes.some(([id]) => id === edge.connectionType) ? edge.connectionType : settings?.connectionType || "curved";
}
