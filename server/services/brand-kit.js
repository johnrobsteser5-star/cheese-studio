const BRAND_KITS = [
  {
    id: 'neon-dark',
    label: 'Neon Dark',
    bgColor: '0x050505',
    subtitlePrimaryColor: '&H00FFFF',
    subtitleOutlineColor: '&H00000000',
    subtitleFontSize: 34,
    subtitleBold: true,
    subtitleAlignment: 2,
    subtitleMarginV: 140,
    subtitleOutline: 3,
    audioBed: 'epic',
    audioBedLevel: 0.14
  },
  {
    id: 'cinema-gold',
    label: 'Cinema Gold',
    bgColor: '0x1a0d00',
    subtitlePrimaryColor: '&H0037D4FF',
    subtitleOutlineColor: '&H00000000',
    subtitleFontSize: 32,
    subtitleBold: true,
    subtitleAlignment: 2,
    subtitleMarginV: 130,
    subtitleOutline: 2,
    audioBed: 'epic',
    audioBedLevel: 0.12
  },
  {
    id: 'hype-red',
    label: 'Hype Red',
    bgColor: '0x1a0000',
    subtitlePrimaryColor: '&H000000FF',
    subtitleOutlineColor: '&H00000000',
    subtitleFontSize: 36,
    subtitleBold: true,
    subtitleAlignment: 2,
    subtitleMarginV: 130,
    subtitleOutline: 3,
    audioBed: 'upbeat',
    audioBedLevel: 0.18
  },
  {
    id: 'lofi-green',
    label: 'Lofi Green',
    bgColor: '0x071207',
    subtitlePrimaryColor: '&H0055FF55',
    subtitleOutlineColor: '&H00000000',
    subtitleFontSize: 30,
    subtitleBold: false,
    subtitleAlignment: 2,
    subtitleMarginV: 140,
    subtitleOutline: 2,
    audioBed: 'lofi',
    audioBedLevel: 0.11
  },
  {
    id: 'midnight-blue',
    label: 'Midnight Blue',
    bgColor: '0x020814',
    subtitlePrimaryColor: '&H00FFAA55',
    subtitleOutlineColor: '&H00000000',
    subtitleFontSize: 32,
    subtitleBold: true,
    subtitleAlignment: 2,
    subtitleMarginV: 140,
    subtitleOutline: 3,
    audioBed: 'chill',
    audioBedLevel: 0.10
  },
  {
    id: 'futuristic-gold',
    label: 'Futuristic Gold',
    bgColor: '0x050810',
    subtitlePrimaryColor: '&H0037D4FF',
    subtitleOutlineColor: '&H00000000',
    subtitleFontSize: 36,
    subtitleBold: true,
    subtitleAlignment: 2,
    subtitleMarginV: 150,
    subtitleOutline: 2,
    audioBed: 'futuristic',
    audioBedLevel: 0.06
  },
  {
    id: 'clean-white',
    label: 'Clean White',
    bgColor: '0xf0f0f0',
    subtitlePrimaryColor: '&H00000000',
    subtitleOutlineColor: '&H00FFFFFF',
    subtitleFontSize: 32,
    subtitleBold: false,
    subtitleAlignment: 2,
    subtitleMarginV: 120,
    subtitleOutline: 2,
    audioBed: 'lofi',
    audioBedLevel: 0.08
  }
];

function getBrandKit(id) {
  return BRAND_KITS.find((k) => k.id === id) || BRAND_KITS[0];
}

function toSubtitleStyle(kit) {
  return {
    primaryColor: kit.subtitlePrimaryColor,
    outlineColor: kit.subtitleOutlineColor || '&H00000000',
    fontSize: kit.subtitleFontSize,
    bold: kit.subtitleBold,
    alignment: kit.subtitleAlignment,
    marginV: kit.subtitleMarginV,
    outline: kit.subtitleOutline
  };
}

module.exports = { BRAND_KITS, getBrandKit, toSubtitleStyle };
