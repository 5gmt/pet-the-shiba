/**
 * Coat definitions & anatomical parameters for all 7 Shiba Inu coats.
 * All coats share pixel-aligned overhead geometry generated from the same master pose.
 */

export const SHIBA_COATS = [
  {
    id: "aka",
    name: "赤柴",
    subtitle: "王道のきつね色・もちもち裏白",
    image: "./assets/processed/shiba_aka.webp",
    swatch: "./assets/swatches/aka.webp",
    furSheen: 0.16,
    shadowStrength: 0.34,
    softness: 1.0,
  },
  {
    id: "kuro",
    name: "黒柴",
    subtitle: "ツヤ黒コートに麻呂眉と裏白",
    image: "./assets/processed/shiba_kuro.webp",
    swatch: "./assets/swatches/kuro.webp",
    furSheen: 0.24,
    shadowStrength: 0.36,
    softness: 0.96,
  },
  {
    id: "shiro",
    name: "白柴",
    subtitle: "ふわ雪クリーム・きつね色のお耳",
    image: "./assets/processed/shiba_shiro.webp",
    swatch: "./assets/swatches/shiro.webp",
    furSheen: 0.12,
    shadowStrength: 0.30,
    softness: 1.08,
  },
  {
    id: "goma",
    name: "胡麻柴",
    subtitle: "赤毛と黒差し毛の豊かな風合い",
    image: "./assets/processed/shiba_goma.webp",
    swatch: "./assets/swatches/goma.webp",
    furSheen: 0.17,
    shadowStrength: 0.34,
    softness: 1.0,
  },
  {
    id: "kurogoma",
    name: "黒胡麻柴",
    subtitle: "深みのある炭黒と銀茶の霜降り",
    image: "./assets/processed/shiba_kurogoma.webp",
    swatch: "./assets/swatches/kurogoma.webp",
    furSheen: 0.21,
    shadowStrength: 0.36,
    softness: 0.98,
  },
  {
    id: "cream",
    name: "淡赤柴",
    subtitle: "やさしいミルクティー色の柔毛",
    image: "./assets/processed/shiba_cream.webp",
    swatch: "./assets/swatches/cream.webp",
    furSheen: 0.14,
    shadowStrength: 0.31,
    softness: 1.05,
  },
  {
    id: "mofu",
    name: "長毛柴",
    subtitle: "もふもふ飾り毛のウーリー柴",
    image: "./assets/processed/shiba_mofu.webp",
    swatch: "./assets/swatches/mofu.webp",
    furSheen: 0.18,
    shadowStrength: 0.35,
    softness: 1.24,
  },
];

export const STAGE_ASSETS = {
  cushion: "./assets/processed/cushion_bg.webp",
  hand: "./assets/processed/hand.webp?v=2",
};

/**
 * Anatomical landmarks in normalized Shiba texture UV coordinates (0..1 on 1280x714).
 * Ear hinges & tips measured directly from the master overhead Shiba photograph.
 */
export const SHIBA_ANATOMY = {
  // Visual center of the Shiba's resting torso in UV space
  centerU: 0.515,
  centerV: 0.505,
  // Head & ears (facing left)
  noseU: 0.15,
  headU: 0.258,
  headV: 0.485,
  earTop: {
    baseU: 0.259,
    baseV: 0.384,
    centerU: 0.255,
    centerV: 0.336,
    tipU: 0.246,
    tipV: 0.291,
    side: -1,
  },
  earBottom: {
    baseU: 0.259,
    baseV: 0.577,
    centerU: 0.255,
    centerV: 0.624,
    tipU: 0.247,
    tipV: 0.667,
    side: 1,
  },
  cheekTop: { u: 0.215, v: 0.385 },
  cheekBottom: { u: 0.215, v: 0.605 },
  // Ribcage breathing center
  chestU: 0.50,
  chestV: 0.505,
  // Curled donut tail (maki-o) pivot and active zone
  tailPivotU: 0.772,
  tailPivotV: 0.478,
  tailStartU: 0.745,
};
