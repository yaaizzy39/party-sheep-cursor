// The sheep's colours. The first one is the default.
const COMMON = {
  line: "#151216",
  eye: "#F6ECEF",
  pupil: "#0D0B0E",
  lid: "#E8DADF",
  inner: "#CC747B",
  smile: "#6A626B",
  mouth: "#A32A38",
};
const BLACK = { skin: "#17151A", edge: "#4C474F" };

const LIST = {
  classic: { label: "白と黒", fur: "#F3E8EC", curl: "#B9A6AE", ...BLACK },
  pink: { label: "ピンク", fur: "#F6B9C8", curl: "#CF8599", ...BLACK, inner: "#E88C98" },
  cream: {
    label: "クリーム",
    fur: "#FBF3E2",
    curl: "#CDBB9C",
    line: "#4A3626",
    skin: "#E9C7A2",
    edge: "#B98F66",
    lid: "#4A2F1C",
    smile: "#8F6641",
    inner: "#F0A39B",
    eye: "#FFFDF8",
  },
  brown: { label: "ブラウン", fur: "#A9764F", curl: "#7E5232", line: "#2E1B0F", skin: "#46301F", edge: "#7A5A42", smile: "#94735A" },
  night: {
    label: "ナイト",
    fur: "#4C5370",
    curl: "#777FA3",
    line: "#14172A",
    skin: "#DCD8E4",
    edge: "#9A95AE",
    lid: "#2A2D45",
    smile: "#77718E",
    inner: "#E3A0AE",
    eye: "#FFFFFF",
  },
};
export const COATS = Object.fromEntries(Object.entries(LIST).map(([id, coat]) => [id, { ...COMMON, ...coat }]));

// ---- Colours of the user's own ----

const parts = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)),
  blend = (a, b, share) => {
    const to = parts(b);
    return "#" + parts(a).map((v, i) => Math.round(v + (to[i] - v) * share).toString(16).padStart(2, "0")).join("");
  },
  // How bright a colour looks, 0 to 1.
  light = (hex) => parts(hex).reduce((sum, v, i) => sum + (v / 255) * [0.299, 0.587, 0.114][i], 0),
  // Lines on a colour are darker than it, or paler where it is dark itself.
  onto = (hex, share) => blend(hex, light(hex) < 0.4 ? "#FFFFFF" : "#1E1218", share);

// `fur` and `skin` are "#rrggbb" and replace the coat's own; empty ones leave it as it is.
// The lines and lids that lie on them are chosen to stay visible.
export function coatOf(id, { fur, skin } = {}) {
  const coat = { ...(COATS[id] || COATS.classic) };
  if (fur) Object.assign(coat, { fur, curl: onto(fur, 0.28) });
  if (skin) Object.assign(coat, { skin, edge: onto(skin, 0.26), smile: onto(skin, 0.45), lid: onto(skin, 0.8) });
  // White eyes would get lost on a pale face.
  if (skin && light(skin) > 0.8) coat.rim = coat.edge;
  return coat;
}
