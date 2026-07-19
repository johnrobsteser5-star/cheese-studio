/** Map UI resolution + aspect ratio to real render dimensions. */

const HEIGHTS = { '720p': 720, '1080p': 1080, '4k': 2160 };
const RATIOS = {
  '9:16': { w: 9, h: 16 },
  '16:9': { w: 16, h: 9 },
  '1:1': { w: 1, h: 1 }
};

function even(n) {
  const v = Math.max(2, Math.round(n));
  return v % 2 === 0 ? v : v - 1;
}

function resolveDimensions({ resolution = '1080p', aspectRatio = '9:16' } = {}) {
  const ratio = RATIOS[aspectRatio] || RATIOS['9:16'];
  const height = HEIGHTS[resolution] || 1080;
  const width = even(height * ratio.w / ratio.h);

  const ltxMax = 768;
  let ltxW, ltxH;
  if (ratio.h >= ratio.w) {
    ltxH = Math.min(ltxMax, even(height > ltxMax ? ltxMax : height));
    ltxW = even(ltxH * ratio.w / ratio.h);
  } else {
    ltxW = Math.min(ltxMax, even(width > ltxMax ? ltxMax : width));
    ltxH = even(ltxW * ratio.h / ratio.w);
  }

  const zoomW = even(width * 1.5);
  const zoomH = even(height * 1.5);

  const padColor = '0x050810';
  return {
    width,
    height,
    aspectRatio,
    resolution,
    ltxWidth: ltxW,
    ltxHeight: ltxH,
    sizeLabel: `${width}x${height}`,
    /** Crop to fill frame — may cut off edges */
    scaleCropVF: `scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height},setsar=1`,
    /** Show entire image with letterbox/pillarbox bars */
    fitPadVF: `scale=${width}:${height}:force_original_aspect_ratio=decrease,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:color=${padColor},setsar=1`,
    imageVF: (fit = 'fit') => (fit === 'fill' ? `scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height},setsar=1` : `scale=${width}:${height}:force_original_aspect_ratio=decrease,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:color=${padColor},setsar=1`),
    kenBurnsVF: (frames) =>
      `scale=${zoomW}:${zoomH}:force_original_aspect_ratio=increase,crop=${zoomW}:${zoomH},zoompan=z='min(zoom+0.0009,1.3)':x=iw/2-(iw/zoom/2):y=ih/2-(ih/zoom/2):d=${frames}:s=${width}x${height}:fps=30,setsar=1`,
    colorSource: (dur) => `color=c=%COLOR%:s=${width}x${height}:d=${dur}:r=30`
  };
}

function buildCameraMoveVF(move, dims) {
  const { width, height } = dims;
  const zw = even(width * 1.2);
  const zh = even(height * 1.2);
  const zw2 = even(width * 1.5);
  const zh2 = even(height * 1.5);
  const map = {
    static: `scale=${width}:${height}`,
    'zoom-in': `scale=${zw}:${zh},zoompan=z='min(zoom+0.0010,1.3)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=1:s=${width}x${height}:fps=30`,
    'zoom-out': `scale=${zw}:${zh},zoompan=z='if(lte(zoom,1.0),1.3,max(1.0,zoom-0.0010))':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=1:s=${width}x${height}:fps=30`,
    'pan-left': `scale=${zw2}:${zh2},zoompan=z='1.2':x='min(iw-iw/zoom,iw/2-(iw/zoom/2)+t*25)':y='ih/2-(ih/zoom/2)':d=1:s=${width}x${height}:fps=30`,
    'pan-right': `scale=${zw2}:${zh2},zoompan=z='1.2':x='max(0,iw/2-(iw/zoom/2)-t*25)':y='ih/2-(ih/zoom/2)':d=1:s=${width}x${height}:fps=30`
  };
  return map[move] || map.static;
}

module.exports = { resolveDimensions, buildCameraMoveVF };
