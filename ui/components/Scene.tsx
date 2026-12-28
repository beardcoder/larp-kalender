/**
 * The pictures of the app: flat landscapes in the manner of Nordic travel posters. No event comes with a photo, so
 * every one gets a scene drawn from its data: the genre picks the motif (castle, rooftops, stave church …), genre and
 * season pick the colours (.world-* in ui/styles/scenes.css), the id picks ridges, sun and variant.
 *
 * Motifs are symbols in one sprite (SceneSprite, rendered once by the shell), so a list row costs a few nodes. They
 * are drawn on a 400×240 grid around x = 200, the ground at y = 204; a list stamp only shows the middle.
 */

import type { LarpEvent } from "../../lib/shared/types.ts";

/* ---------- drawing helpers ---------- */

const R = (x: number, y: number, w: number, h: number) => `M${x} ${y}h${w}v${h}h${-w}z`;
const P = (...n: number[]) => `M${n.join(" ")}z`;
const C = (x: number, y: number, r: number) => `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0z`;
/** A window with a round top. */
const W = (x: number, y: number, w: number, h: number) => `M${x} ${y + h}v${w / 2 - h}a${w / 2} ${w / 2} 0 0 1 ${w} 0v${h - w / 2}z`;
/** Battlements: n teeth along the top of a wall. */
const battlement = (x: number, y: number, w: number, n: number, h = 5) => {
  const t = w / (2 * n - 1);
  return Array.from({ length: n }, (_, i) => R(+(x + 2 * i * t).toFixed(1), y - h, +t.toFixed(1), h + 0.5)).join("");
};
const r1 = (n: number) => +n.toFixed(1);
/** A spruce in three tiers standing on y. */
const spruce = (x: number, y: number, h: number) => {
  const w = h * 0.24;
  const side = [0.3, 0.64, 0.14, 0.64, 0.66, 0.36, 0.34, 0.36, 1, 0.08, 0.12, 0.08, 0.12, 0];
  const pts: number[] = [x, r1(y - h)];
  for (let i = 0; i < side.length; i += 2) pts.push(r1(x + w * side[i]!), r1(y - h * side[i + 1]!));
  for (let i = side.length - 2; i >= 0; i -= 2) pts.push(r1(x - w * side[i]!), r1(y - h * side[i + 1]!));
  return P(...pts);
};
const woods = (...t: [number, number, number][]) => t.map((s) => spruce(...s)).join("");

/* ---------- motifs ---------- */

/** Colour role, path, and a stroke width for line work. */
type Shape = [role: "obj" | "obj2" | "lit" | "near" | "mid" | "orb", d: string, stroke?: number];

const MOTIFS = {
  castle: [
    ["obj2", R(150, 158, 104, 44) + battlement(150, 158, 104, 9)],
    ["obj", R(181, 132, 38, 70) + R(177, 126, 46, 8) + battlement(177, 126, 46, 5, 6) + R(143, 146, 22, 56) + P(139, 147, 154, 118, 169, 147) + R(237, 152, 20, 50) + P(233, 153, 247, 128, 261, 153)],
    ["lit", W(196, 142, 8, 13) + W(151, 154, 6, 10) + W(244, 160, 6, 10) + P(155, 106, 171, 110, 155, 114) + P(248, 117, 262, 120.5, 248, 124)],
    ["obj", R(153.2, 105, 1.8, 16) + R(246.2, 116, 1.8, 14)],
    ["near", W(192, 178, 16, 24)],
  ],
  keep: [
    ["mid", "M112 204C140 168 160 160 182 158h40c24 4 46 20 66 46z"],
    ["obj", P(184, 166, 188, 130, 216, 130, 220, 166) + R(182, 122, 40, 10) + P(178, 123, 202, 104, 226, 123) + R(222, 146, 26, 20) + P(219, 147, 235, 134, 251, 147)],
    ["lit", W(198, 138, 8, 13) + W(231, 150, 7, 10) + R(187, 125.5, 4, 4) + R(200, 125.5, 4, 4) + R(213, 125.5, 4, 4)],
    ["obj2", woods([140, 202, 40], [156, 204, 52], [262, 204, 46], [280, 206, 34])],
  ],
  forest: [
    ["obj2", woods([118, 200, 52], [150, 200, 66], [184, 198, 58], [222, 200, 70], [254, 200, 56], [288, 200, 62])],
    ["obj", woods([134, 206, 62], [168, 206, 78], [204, 206, 90], [240, 206, 72], [270, 206, 60])],
  ],
  tents: [
    ["obj2", P(136, 200, 142, 168, 178, 168, 184, 200) + P(136, 170, 160, 146, 184, 170) + P(218, 200, 224, 170, 256, 170, 262, 200) + P(218, 172, 240, 150, 262, 172)],
    ["obj", P(168, 202, 174, 158, 226, 158, 232, 202) + P(162, 160, 200, 122, 238, 160)],
    ["lit", P(200, 122, 213, 160, 187, 160) + P(186, 160, 194, 160, 191, 202, 181, 202) + P(206, 160, 214, 160, 219, 202, 209, 202) + P(201, 110, 217, 114, 201, 118) + P(161, 137, 173, 140, 161, 143)],
    ["obj", R(199.2, 109, 1.8, 15) + R(159.2, 136, 1.8, 12) + P(200, 168, 207, 202, 193, 202)],
  ],
  stones: [
    ["obj2", "M132 202l3-30q6-6 13-1l3 31z M252 202l2-34q7-5 13 0l4 34z M178 202l1-26q5-4 11-1l2 27z"],
    ["obj", "M152 204l4-56q8-5 16 0l5 56z M196 204l3-55q9-4 17 1l4 54z M228 204l3-40q7-6 14 0l4 40z M148 150l2-13q38-9 74 1l1 13q-38 5-77-1z"],
    ["lit", "M164 172a5 5 0 1 1 5 5M207 176a5 5 0 1 0-5-5M207 188v-6", 1.8],
  ],
  tavern: [
    ["obj2", R(224, 118, 11, 22) + P(140, 160, 164, 126, 236, 126, 260, 160)],
    ["obj", R(152, 158, 96, 46) + P(182, 160, 200, 134, 218, 160)],
    ["lit", R(162, 168, 15, 14) + R(223, 168, 15, 14) + W(195, 146, 10, 11) + C(266, 178, 0.1)],
    ["obj", R(168.6, 168, 1.8, 14) + R(229.6, 168, 1.8, 14)],
    ["near", W(190, 176, 20, 28)],
    ["orb", W(193, 180, 14, 24)],
    ["obj", "M248 164h16M260 164v5", 2],
    ["lit", C(260, 175, 6)],
  ],
  city: [
    ["obj2", R(120, 150, 26, 54) + P(118, 151, 133, 134, 148, 151) + R(172, 144, 28, 60) + R(250, 146, 30, 58) + P(247, 147, 265, 130, 283, 147)],
    ["obj", R(142, 166, 32, 40) + P(140, 167, 158, 144, 176, 167) + R(222, 146, 20, 60) + P(219, 147, 232, 108, 245, 147) + R(192, 160, 34, 46) + P(192, 161, 198, 161, 198, 154, 204, 154, 204, 147, 214, 147, 214, 154, 220, 154, 220, 161) + R(262, 170, 34, 36) + P(259, 171, 279, 154, 299, 171) + R(108, 172, 30, 34) + P(105, 173, 123, 156, 141, 173)],
    ["lit", R(150, 172, 5, 7) + R(161, 172, 5, 7) + R(161, 185, 5, 7) + W(228.5, 156, 7, 12) + R(199, 168, 5, 7) + R(213, 168, 5, 7) + R(206, 180, 5, 7) + R(271, 177, 5, 7) + R(282, 177, 5, 7) + R(120, 179, 5, 7) + R(180, 152, 4, 6) + R(188, 164, 3, 6)],
  ],
  manor: [
    ["obj2", R(160, 158, 86, 46) + P(152, 160, 164, 138, 240, 138, 252, 160)],
    ["obj", R(188, 142, 30, 62) + P(183, 144, 203, 112, 223, 144) + R(170, 128, 7, 14) + R(231, 128, 7, 14)],
    ["lit", W(198, 150, 10, 14) + R(168, 168, 8, 12) + R(230, 168, 8, 12)],
    ["obj", R(202, 150, 1.6, 14) + R(171.2, 168, 1.6, 12) + R(233.2, 168, 1.6, 12)],
    ["near", W(196, 182, 14, 22)],
    ["obj", "M138 204c2-16-1-28-7-42M136 180c-8-5-12-10-14-19M136 174c5-6 8-10 9-18M133 168c-4-4-5-8-4-14M270 204c-1-14 2-26 9-40M272 186c7-4 11-9 13-16M273 180c-6-5-8-10-9-17", 2.6],
  ],
  bare: [
    ["obj2", "M150 204c3-20 0-34-8-52M147 176c-9-6-14-12-16-22M148 170c6-6 9-12 9-20M256 204c-2-18 2-30 10-46M258 182c8-4 13-9 15-18M258 176c-6-5-9-10-10-18", 3.2],
    ["obj", "M200 206c5-26 3-44-2-62M201 176c-12-6-20-14-25-28M203 168c10-6 17-14 20-28M199 154c-7-7-10-13-11-24M200 150c5-6 7-12 8-20M184 164c-7 0-12-2-18-7M216 158c6 0 11-2 16-6", 4.4],
    ["obj", "M228 150q4-6 10-4l4 2-4 2q-2 5-8 5l-7 4z"],
  ],
  stave: [
    ["obj", R(172, 180, 56, 24) + R(181, 158, 38, 12) + R(191, 134, 18, 12) + R(150, 188, 22, 16) + R(228, 188, 22, 16)],
    ["obj2", P(162, 184, 200, 146, 238, 184, 232, 184, 200, 160, 168, 184) + P(164, 184, 186, 164, 214, 164, 236, 184) + P(174, 162, 200, 130, 226, 162) + P(186, 138, 200, 104, 214, 138) + P(143, 190, 161, 170, 176, 190) + P(224, 190, 239, 170, 257, 190)],
    ["obj2", "M174 162l-6-7M226 162l6-7M162 184l-6-7M238 184l6-7M200 106v-9M197 100h6", 2.4],
    ["obj", P(188, 184, 200, 168, 212, 184)],
    ["lit", W(195, 184, 10, 20) + W(197.5, 142, 5, 8) + R(178, 190, 5, 6) + R(217, 190, 5, 6) + R(157, 193, 5, 5) + R(238, 193, 5, 5)],
  ],
  longship: [
    ["obj2", R(198.6, 114, 3, 66)],
    ["lit", "M160 122q40 8 80 0q4 20-2 40q-38 9-76 0q-6-20-2-40z"],
    ["obj", "M171 123.8q8 1.2 13 1.7q-3 19 0 40q-7-.6-13-1.8q-4-20 0-39.9z M196 126h10q2 20 0 40.2h-10q-2-20 0-40.2z M218 125.3q7-.6 12-1.6q4 20-1 39.9q-6 1.300-12 1.9q3-20 1-40.2z"],
    ["obj2", "M134 160q-4-8 3-12q1 4 6 5q-2 18 14 22h86q16-4 14-22q5-1 6-5q7 4 3 12q-4 36-30 38h-72q-26-2-30-38z"],
    ["orb", C(172, 178, 5) + C(190, 179, 5) + C(210, 179, 5) + C(228, 178, 5)],
  ],
  farm: [
    ["obj", R(150, 164, 54, 40) + P(150, 165, 177, 143, 204, 165) + R(218, 172, 46, 32)],
    ["obj2", P(144, 167, 177, 138, 210, 167, 206, 171, 177, 146, 148, 171) + P(210, 175, 220, 154, 262, 154, 272, 175) + R(186, 138, 7, 14)],
    ["lit", R(159, 174, 11, 12) + R(184, 174, 11, 12) + R(172, 153, 10, 9) + R(228, 182, 10, 10) + R(246, 182, 10, 10) + R(150, 165, 3, 39) + R(201, 165, 3, 39) + R(218, 175, 2.5, 29) + R(261.5, 175, 2.5, 29)],
    ["obj2", R(163.7, 174, 1.6, 12) + R(188.7, 174, 1.6, 12) + R(173, 190, 9, 14)],
  ],
  station: [
    ["obj", "M150 204v-8a34 34 0 0 1 68 0v8z M224 204v-6a20 20 0 0 1 40 0v6z" + R(134, 178, 8, 26) + P(130, 179, 138, 160, 146, 179)],
    ["obj2", "M184 162v42M150 190h68M244 178v26", 2],
    ["lit", C(172, 180, 4) + C(196, 180, 4) + C(236, 194, 3) + C(252, 194, 3) + C(138, 156, 2.5)],
    ["obj", "M266 176l14-14M280 162l6 2M280 162l-2-6", 2],
  ],
  mesa: [
    ["obj2", "M108 204l8-42h10l3-8h44l3 8h8l10 42z"],
    ["obj", "M188 204l8-52h8l3-12h40l4 12h9l11 52z"],
    ["near", "M158 204v-34a5 5 0 0 1 10 0v34z M158 192h-6a7 7 0 0 1-7-7v-7a3 3 0 0 1 6 0v6q0 2 2 2h5z M168 186h6q2 0 2-2v-8a3 3 0 0 1 6 0v9a7 7 0 0 1-7 7h-7z"],
  ],
  ruins: [
    ["obj2", P(118, 204, 118, 154, 126, 150, 132, 158, 140, 148, 146, 152, 146, 204) + P(248, 204, 248, 142, 256, 148, 262, 136, 270, 144, 278, 140, 278, 204)],
    ["obj", P(158, 204, 158, 140, 164, 134, 170, 142, 176, 128, 184, 136, 190, 132, 190, 204)],
    ["lit", R(164, 150, 5, 6) + R(176, 150, 5, 6) + R(176, 166, 5, 6) + R(255, 158, 4, 6) + R(267, 172, 4, 6)],
    ["obj", "M206 206l17-86M236 206l-9-86M209 190l25-1M213 170l20 0M216 154l15-1M209 190l24-20M213 170l18-17M234 189l-21-19M233 170l-17-16M208 132l36-3M223 120l-12 12M227 120l14 9", 2.200],
  ],
  airship: [
    ["obj2", R(140, 176, 16, 28) + R(144, 160, 7, 18) + R(160, 184, 30, 20) + R(236, 172, 14, 32) + R(240, 154, 6, 20) + R(254, 182, 28, 22)],
    ["obj", "M148 134c0-14 28-21 58-21s44 9 52 21c-8 12-22 21-52 21s-58-7-58-21z M150 134l-14-13v26z"],
    ["lit", "M160 124q44-8 90 1M160 144q44 8 90-1", 2],
    ["obj", "M186 154l4 8h28l4-8z" + R(190, 160, 28, 8)],
    ["lit", R(195, 162.5, 4, 3.5) + R(202, 162.5, 4, 3.5) + R(209, 162.5, 4, 3.5) + R(166, 190, 5, 5) + R(178, 190, 5, 5) + R(262, 188, 5, 5)],
  ],
  brig: [
    ["obj", R(172, 116, 2.6, 64) + R(206, 110, 2.8, 70) + R(238, 122, 2.4, 56) + "M260 174l20-12"],
    ["obj2", "M156 124h34q3 14 0 27h-34q4-13 0-27z M190 118h36q3 12 0 23h-36q4-11 0-23z M188 145h40q3 11 0 22h-40q4-11 0-22z M226 130h28q3 11 0 22h-28q3-11 0-22z"],
    ["obj", "M136 172q8 3 20 3h88q12 0 20-6q0 30-20 36h-84q-20-4-24-33z"],
    ["lit", R(162, 183, 5, 5) + R(178, 183, 5, 5) + R(194, 183, 5, 5) + R(210, 183, 5, 5) + R(226, 183, 5, 5) + P(209, 104, 224, 108, 209, 112)],
  ],
} satisfies Record<string, Shape[]>;

export type Motif = keyof typeof MOTIFS;

/** Ridges and sun behind the motif of a stamp (large pictures draw their own). */
const LANDS: [sun: [number, number, number], far: string, mid: string][] = [
  [[254, 146, 24], "M0 160C70 136 130 154 180 146C240 136 300 158 400 140V240H0z", "M0 184C90 164 150 182 220 172C290 162 340 176 400 166V240H0z"],
  [[148, 148, 26], "M0 146C60 158 120 142 190 148C250 154 310 134 400 152V240H0z", "M0 176C80 186 140 166 210 174C280 184 330 164 400 178V240H0z"],
  [[256, 140, 20], "M0 152C90 166 140 146 200 152C262 160 330 132 400 142V240H0z", "M0 188C70 170 160 186 230 170C300 156 350 180 400 172V240H0z"],
];
/** Ground in front of the motif; the longship sails on water. */
const groundFill = (m: Motif) => (m === "longship" ? "var(--water, var(--near))" : "var(--near)");
const GROUND = "M0 200C70 190 130 192 200 195S330 200 400 190V240H0z";

const shapes = (list: Shape[]) =>
  list.map(([role, d, stroke], i) =>
    stroke ? (
      <path key={i} d={d} fill="none" stroke={`var(--${role})`} strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round" />
    ) : (
      <path key={i} d={d} fill={`var(--${role})`} />
    ),
  );

/** All motifs and stamp backgrounds as symbols; once per document. */
export function SceneSprite() {
  return (
    <svg className="scene-sprite" width="0" height="0" aria-hidden="true">
      {LANDS.map(([sun, far, mid], i) => (
        <symbol id={`land-${i}`} viewBox="0 0 400 240" key={i}>
          <path d={C(...sun)} fill="var(--orb)" />
          <path d={far} fill="var(--far)" />
          <path d={mid} fill="var(--mid)" />
        </symbol>
      ))}
      {(Object.keys(MOTIFS) as Motif[]).map((m) => (
        <symbol id={`motif-${m}`} viewBox="0 0 400 240" key={m}>
          {shapes(MOTIFS[m] as Shape[])}
        </symbol>
      ))}
    </svg>
  );
}

/* ---------- which picture an event gets ---------- */

export interface World {
  /** Colour world: a season (by day or "-dusk"), or that of a genre. */
  world: string;
  motif: Motif;
  seed: number;
}

const SEASONS = ["winter", "winter", "spring", "spring", "spring", "summer", "summer", "summer", "autumn", "autumn", "autumn", "winter"];
/** Season of a month (0–11), which is also the name of its colour world. */
export const seasonOf = (month: number) => SEASONS[month]!;

const GENRE_WORLDS: Partial<Record<string, [world: string, motifs: Motif[]]>> = {
  urban: ["night", ["city", "manor"]],
  horror: ["mist", ["bare", "manor"]],
  historical: ["falun", ["stave", "longship", "farm"]],
  scifi: ["space", ["station"]],
  endzeit: ["rust", ["ruins"]],
  western: ["mesa", ["mesa"]],
  steampunk: ["brass", ["airship"]],
  pirates: ["sea", ["brig"]],
};
const FANTASY: Motif[] = ["castle", "forest", "tents", "keep", "stones"];
const COUNTRYSIDE: Motif[] = ["farm", "forest"];

export function worldOf(e: Pick<LarpEvent, "id" | "genres" | "eventType" | "startDate">): World {
  const [genre] = e.genres;
  const season = seasonOf(Number(e.startDate.slice(5, 7)) - 1);
  const [world, motifs] = GENRE_WORLDS[genre ?? ""] ?? [e.id % 2 ? `${season}-dusk` : season, genre === "fantasy" ? FANTASY : COUNTRYSIDE];
  const motif = e.eventType === "tavern" ? "tavern" : e.eventType === "market" || e.eventType === "battle" ? "tents" : motifs[e.id % motifs.length]!;
  return { world, motif, seed: e.id };
}

/** The picture of a month, for the calendar and quiet corners of the app. */
const MONTHS: Motif[] = ["stones", "forest", "farm", "keep", "tents", "castle", "farm", "tents", "keep", "forest", "bare", "tavern"];
export const monthWorld = (month: number, seed = month + 1): World => ({ world: seasonOf(month), motif: MONTHS[month]!, seed });

/* ---------- pictures ---------- */

/** Motifs whose tip would reach the date on a low card. */
const TALL = new Set<Motif>(["stave"]);

/** The narrow picture on a list card; the date is set over its sky, so the motif is drawn a little smaller. */
export function StampArt({ world, motif, seed }: World) {
  return (
    <svg className={`stamp-art world-${world}`} viewBox="0 0 400 240" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
      <use href={`#land-${seed % LANDS.length}`} />
      <use href={`#motif-${motif}`} transform={TALL.has(motif) ? "matrix(.62 0 0 .62 76 78)" : "matrix(.8 0 0 .8 40 41)"} />
      <path d={GROUND} fill={groundFill(motif)} />
    </svg>
  );
}

function rng(seed: number): () => number {
  let a = seed >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Smooth ridge through points (Catmull-Rom to Bézier). */
function ridge(points: [number, number][]): string {
  let d = `M0 240L${points[0]![0]} ${r1(points[0]![1])}`;
  for (let i = 0; i < points.length - 1; i++) {
    const [p0, p1, p2, p3] = [points[i - 1] ?? points[i]!, points[i]!, points[i + 1]!, points[i + 2] ?? points[i + 1]!];
    d += `C${r1(p1[0] + (p2[0] - p0[0]) / 6)} ${r1(p1[1] + (p2[1] - p0[1]) / 6)} ${r1(p2[0] - (p3[0] - p1[0]) / 6)} ${r1(p2[1] - (p3[1] - p1[1]) / 6)} ${p2[0]} ${r1(p2[1])}`;
  }
  return `${d}L400 240z`;
}

const STARRY = new Set(["night", "space", "mist"]);

/**
 * The large picture: own ridges and sun for every seed, trees at the edges, and stars, snow or birds in the sky.
 * With a place given for the sun the sky is meant for a headline and stays free of birds.
 */
export function Scene({ world, motif, seed, sun: place, className = "" }: World & { sun?: [number, number, number]; className?: string }) {
  const r = rng(seed * 9301 + 49297);
  const line = (n: number, base: number, amp: number) =>
    ridge(Array.from({ length: n + 1 }, (_, k): [number, number] => [Math.round((400 / n) * k), base - amp * r()]));
  const far = line(5, 158, 44);
  const mid = line(6, 184, 26);
  // Low, so it stays clear of the text in the upper corners.
  const sun: [number, number, number] = place ?? [Math.round(r() < 0.5 ? 128 + r() * 34 : 244 + r() * 60), Math.round(104 + r() * 14), Math.round(24 + r() * 7)];
  const sky = STARRY.has(world) ? "stars" : world.startsWith("winter") ? "snow" : "birds";
  const dots = Array.from({ length: sky === "birds" ? 0 : 30 }, () => C(Math.round(r() * 400), Math.round(r() * (sky === "snow" ? 190 : 120)), r1(0.7 + r() * (sky === "snow" ? 1.5 : 0.8)))).join("");
  const flock = [0, 1, 2].map((i) => `M${r1(280 - sun[0] * 0.5 + i * 15)} ${r1(52 + (i % 2) * 9)}q4-5 7 0q3-5 7 0`).join("");
  const wooded = !["space", "mesa", "rust", "sea"].includes(world) && motif !== "forest" && motif !== "longship";
  const edge = (from: number) => woods(...Array.from({ length: 3 }, (_, i): [number, number, number] => [Math.round(from + i * 24 + r() * 8), 212, Math.round(34 + r() * 34)]));

  return (
    <svg className={`scene world-${world} ${className}`} viewBox="0 0 400 240" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
      <path d={C(...sun)} fill="var(--orb)" />
      {sky === "stars" ? <path d={dots} fill="#fff" opacity=".7" /> : null}
      {sky === "birds" && !place ? <path d={flock} fill="none" stroke="var(--obj)" strokeWidth="1.6" strokeLinecap="round" opacity=".7" /> : null}
      <path d={far} fill="var(--far)" />
      <path d={mid} fill="var(--mid)" />
      <use href={`#motif-${motif}`} />
      {wooded ? <path d={edge(8) + edge(326)} fill="var(--obj2)" /> : null}
      <path d={GROUND} fill={groundFill(motif)} />
      {sky === "snow" ? <path d={dots} fill="#fff" opacity=".9" /> : null}
    </svg>
  );
}
