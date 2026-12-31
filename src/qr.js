/**
 * Zero-dependency ISO/IEC 18004 QR Code generator (Byte mode, EC Level L, Versions 1–15).
 * Supports share URLs up to 520 UTF-8 bytes and outputs crisp SVG markup.
 */

// [version, ecPerBlock, g1Blocks, g1Data, g2Blocks, g2Data, alignCoords]
const VERSION_TABLE = [
  null,
  [1, 7, 1, 19, 0, 0, []],
  [2, 10, 1, 34, 0, 0, [6, 18]],
  [3, 15, 1, 55, 0, 0, [6, 22]],
  [4, 20, 1, 80, 0, 0, [6, 26]],
  [5, 26, 1, 108, 0, 0, [6, 30]],
  [6, 18, 2, 68, 0, 0, [6, 34]],
  [7, 20, 2, 78, 0, 0, [6, 22, 38]],
  [8, 24, 2, 97, 0, 0, [6, 24, 42]],
  [9, 30, 2, 116, 0, 0, [6, 26, 46]],
  [10, 18, 2, 68, 2, 69, [6, 28, 50]],
  [11, 20, 4, 81, 0, 0, [6, 30, 54]],
  [12, 24, 2, 92, 2, 93, [6, 32, 58]],
  [13, 26, 4, 107, 0, 0, [6, 34, 62]],
  [14, 30, 3, 115, 1, 116, [6, 26, 46, 66]],
  [15, 22, 5, 87, 1, 88, [6, 26, 48, 70]],
];

// GF(256) with primitive polynomial x^8 + x^4 + x^3 + x^2 + 1 (0x11D)
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) {
    GF_EXP[i] = GF_EXP[i - 255];
  }
})();

function gfMul(a, b) {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGeneratorPoly(degree) {
  let poly = [1];
  for (let i = 0; i < degree; i++) {
    const next = new Array(poly.length + 1).fill(0);
    const factor = GF_EXP[i];
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], factor);
    }
    poly = next;
  }
  return poly;
}

function rsEncode(data, ecCount) {
  const gen = rsGeneratorPoly(ecCount);
  const rem = new Uint8Array(ecCount);
  for (let i = 0; i < data.length; i++) {
    const factor = data[i] ^ rem[0];
    rem.copyWithin(0, 1);
    rem[ecCount - 1] = 0;
    if (factor !== 0) {
      for (let j = 0; j < ecCount; j++) {
        rem[j] ^= gfMul(gen[j + 1], factor);
      }
    }
  }
  return rem;
}

function toUtf8Bytes(text) {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(text);
  }
  const encoded = unescape(encodeURIComponent(text));
  const out = new Uint8Array(encoded.length);
  for (let i = 0; i < encoded.length; i++) out[i] = encoded.charCodeAt(i);
  return out;
}

function selectVersion(byteLen) {
  for (let v = 1; v < VERSION_TABLE.length; v++) {
    const [, , g1B, g1D, g2B, g2D] = VERSION_TABLE[v];
    const totalDataBytes = g1B * g1D + g2B * g2D;
    const countBits = v <= 9 ? 8 : 16;
    const maxBytes = Math.floor((totalDataBytes * 8 - 4 - countBits) / 8);
    if (byteLen <= maxBytes) return v;
  }
  throw new Error('Link is too long to fit inside a QR code.');
}

function buildCodewords(bytes, version) {
  const [, ecPerBlock, g1B, g1D, g2B, g2D] = VERSION_TABLE[version];
  const totalDataBytes = g1B * g1D + g2B * g2D;
  const countBits = version <= 9 ? 8 : 16;

  const bits = [];
  const pushBits = (val, len) => {
    for (let i = len - 1; i >= 0; i--) {
      bits.push((val >>> i) & 1);
    }
  };

  // Mode indicator: Byte mode = 0100
  pushBits(0b0100, 4);
  pushBits(bytes.length, countBits);
  for (const b of bytes) pushBits(b, 8);

  // Terminator (up to 4 zeros)
  const capBits = totalDataBytes * 8;
  const termLen = Math.min(4, capBits - bits.length);
  pushBits(0, termLen);

  // Pad to byte boundary
  while (bits.length % 8 !== 0) bits.push(0);

  // Convert to bytes and add pad bytes 0xEC, 0x11
  const data = new Uint8Array(totalDataBytes);
  let byteIdx = 0;
  for (let i = 0; i < bits.length; i += 8) {
    let val = 0;
    for (let b = 0; b < 8; b++) val = (val << 1) | bits[i + b];
    data[byteIdx++] = val;
  }
  const pads = [0xec, 0x11];
  let padIdx = 0;
  while (byteIdx < totalDataBytes) {
    data[byteIdx++] = pads[padIdx++ & 1];
  }

  // Split into blocks & compute RS EC bytes
  const dataBlocks = [];
  const ecBlocks = [];
  let offset = 0;
  for (let i = 0; i < g1B; i++) {
    const blk = data.slice(offset, offset + g1D);
    dataBlocks.push(blk);
    ecBlocks.push(rsEncode(blk, ecPerBlock));
    offset += g1D;
  }
  for (let i = 0; i < g2B; i++) {
    const blk = data.slice(offset, offset + g2D);
    dataBlocks.push(blk);
    ecBlocks.push(rsEncode(blk, ecPerBlock));
    offset += g2D;
  }

  // Interleave data codewords, then EC codewords
  const out = [];
  const maxDataLen = Math.max(g1D, g2D);
  for (let i = 0; i < maxDataLen; i++) {
    for (const blk of dataBlocks) {
      if (i < blk.length) out.push(blk[i]);
    }
  }
  for (let i = 0; i < ecPerBlock; i++) {
    for (const ec of ecBlocks) {
      out.push(ec[i]);
    }
  }
  return out;
}

function computeFormatBits(maskPattern) {
  // EC Level L = 01
  const data = (0b01 << 3) | maskPattern;
  let rem = data << 10;
  for (let i = 14; i >= 10; i--) {
    if ((rem >>> i) & 1) rem ^= 0x537 << (i - 10);
  }
  return ((data << 10) | rem) ^ 0x5412;
}

function computeVersionBits(version) {
  let rem = version << 12;
  for (let i = 17; i >= 12; i--) {
    if ((rem >>> i) & 1) rem ^= 0x1f25 << (i - 12);
  }
  return (version << 12) | rem;
}

function createBaseMatrix(version) {
  const size = version * 4 + 17;
  const modules = Array.from({ length: size }, () => new Uint8Array(size));
  const isFunction = Array.from({ length: size }, () => new Uint8Array(size));

  const setFunc = (r, c, val) => {
    if (r >= 0 && r < size && c >= 0 && c < size) {
      modules[r][c] = val ? 1 : 0;
      isFunction[r][c] = 1;
    }
  };

  // Finder patterns + 1-module white separator
  const drawFinder = (top, left) => {
    for (let dr = -1; dr <= 7; dr++) {
      for (let dc = -1; dc <= 7; dc++) {
        const inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
        const onBorder = dr === 0 || dr === 6 || dc === 0 || dc === 6;
        const inCenter = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
        setFunc(top + dr, left + dc, inOuter && (onBorder || inCenter));
      }
    }
  };
  drawFinder(0, 0);
  drawFinder(0, size - 7);
  drawFinder(size - 7, 0);

  // Timing patterns
  for (let i = 8; i < size - 8; i++) {
    setFunc(6, i, i % 2 === 0);
    setFunc(i, 6, i % 2 === 0);
  }

  // Alignment patterns
  const coords = VERSION_TABLE[version][6];
  for (const r of coords) {
    for (const c of coords) {
      // Skip if overlapping any of the three finder patterns
      if ((r <= 8 && c <= 8) || (r <= 8 && c >= size - 9) || (r >= size - 9 && c <= 8)) {
        continue;
      }
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          const dist = Math.max(Math.abs(dr), Math.abs(dc));
          setFunc(r + dr, c + dc, dist === 2 || dist === 0);
        }
      }
    }
  }

  // Reserve format info strips + dark module
  for (let i = 0; i <= 8; i++) {
    if (i !== 6) {
      setFunc(8, i, 0);
      setFunc(i, 8, 0);
    }
  }
  for (let i = size - 8; i < size; i++) {
    setFunc(8, i, 0);
    setFunc(i, 8, 0);
  }
  setFunc(size - 8, 8, 1); // Always-dark module

  // Version info blocks for version >= 7
  if (version >= 7) {
    const vBits = computeVersionBits(version);
    for (let i = 0; i < 18; i++) {
      const bit = (vBits >>> i) & 1;
      const a = Math.floor(i / 3);
      const b = size - 11 + (i % 3);
      setFunc(a, b, bit);
      setFunc(b, a, bit);
    }
  }

  return { size, modules, isFunction };
}

function placeDataBits(modules, isFunction, codewords) {
  const size = modules.length;
  let bitIndex = 0;
  const totalBits = codewords.length * 8;
  let upward = true;

  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5; // Skip vertical timing column
    for (let vert = 0; vert < size; vert++) {
      const r = upward ? size - 1 - vert : vert;
      for (let j = 0; j < 2; j++) {
        const c = right - j;
        if (!isFunction[r][c]) {
          let bit = 0;
          if (bitIndex < totalBits) {
            bit = (codewords[bitIndex >>> 3] >>> (7 - (bitIndex & 7))) & 1;
            bitIndex++;
          }
          modules[r][c] = bit;
        }
      }
    }
    upward = !upward;
  }
}

function applyMaskAndFormat(baseModules, isFunction, maskPattern) {
  const size = baseModules.length;
  const m = baseModules.map((row) => new Uint8Array(row));

  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (isFunction[r][c]) continue;
      let invert = false;
      switch (maskPattern) {
        case 0: invert = (r + c) % 2 === 0; break;
        case 1: invert = r % 2 === 0; break;
        case 2: invert = c % 3 === 0; break;
        case 3: invert = (r + c) % 3 === 0; break;
        case 4: invert = (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0; break;
        case 5: invert = ((r * c) % 2) + ((r * c) % 3) === 0; break;
        case 6: invert = (((r * c) % 2) + ((r * c) % 3)) % 2 === 0; break;
        case 7: invert = (((r + c) % 2) + ((r * c) % 3)) % 2 === 0; break;
      }
      if (invert) m[r][c] ^= 1;
    }
  }

  // Write 15-bit format info around finders
  const fmt = computeFormatBits(maskPattern);
  for (let i = 0; i <= 5; i++) m[8][i] = (fmt >>> (14 - i)) & 1;
  m[8][7] = (fmt >>> 8) & 1;
  m[8][8] = (fmt >>> 7) & 1;
  m[7][8] = (fmt >>> 6) & 1;
  for (let i = 9; i < 15; i++) m[14 - i][8] = (fmt >>> (14 - i)) & 1;

  for (let i = 0; i < 8; i++) m[8][size - 1 - i] = (fmt >>> i) & 1;
  for (let i = 8; i < 15; i++) m[size - 15 + i][8] = (fmt >>> i) & 1;

  return m;
}

function penaltyScore(m) {
  const size = m.length;
  let score = 0;

  // Rule 1: Adjacent runs of 5+ same color
  for (let r = 0; r < size; r++) {
    let runColor = m[r][0];
    let runLen = 1;
    for (let c = 1; c < size; c++) {
      if (m[r][c] === runColor) {
        runLen++;
      } else {
        if (runLen >= 5) score += 3 + (runLen - 5);
        runColor = m[r][c];
        runLen = 1;
      }
    }
    if (runLen >= 5) score += 3 + (runLen - 5);
  }
  for (let c = 0; c < size; c++) {
    let runColor = m[0][c];
    let runLen = 1;
    for (let r = 1; r < size; r++) {
      if (m[r][c] === runColor) {
        runLen++;
      } else {
        if (runLen >= 5) score += 3 + (runLen - 5);
        runColor = m[r][c];
        runLen = 1;
      }
    }
    if (runLen >= 5) score += 3 + (runLen - 5);
  }

  // Rule 2: 2x2 blocks of same color
  for (let r = 0; r < size - 1; r++) {
    for (let c = 0; c < size - 1; c++) {
      const v = m[r][c];
      if (v === m[r][c + 1] && v === m[r + 1][c] && v === m[r + 1][c + 1]) {
        score += 3;
      }
    }
  }

  // Rule 4: Dark/light balance
  let dark = 0;
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) dark += m[r][c];
  }
  const pct = (dark * 100) / (size * size);
  score += Math.floor(Math.abs(pct - 50) / 5) * 10;

  return score;
}

/**
 * Generate a QR matrix ({ version, size, modules }) for the given string.
 */
export function generateQRMatrix(text) {
  const bytes = toUtf8Bytes(String(text));
  const version = selectVersion(bytes.length);
  const codewords = buildCodewords(bytes, version);
  const { size, modules, isFunction } = createBaseMatrix(version);
  placeDataBits(modules, isFunction, codewords);

  let bestMatrix = null;
  let bestScore = Infinity;
  for (let mask = 0; mask < 8; mask++) {
    const candidate = applyMaskAndFormat(modules, isFunction, mask);
    const score = penaltyScore(candidate);
    if (score < bestScore) {
      bestScore = score;
      bestMatrix = candidate;
    }
  }

  return { version, size, modules: bestMatrix };
}

/**
 * Render a QR code as a crisp, self-contained SVG string with 4-module quiet zone.
 */
export function generateQRSvg(text, { darkColor = '#0F172A', lightColor = '#FFFFFF' } = {}) {
  const { size, modules } = generateQRMatrix(text);
  const quiet = 4;
  const full = size + quiet * 2;
  const paths = [];

  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (modules[r][c]) {
        paths.push(`M${c + quiet},${r + quiet}h1v1h-1z`);
      }
    }
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${full} ${full}" role="img" aria-label="QR code for sharing ringtone" shape-rendering="crispEdges"><rect width="${full}" height="${full}" fill="${lightColor}"/><path d="${paths.join('')}" fill="${darkColor}"/></svg>`;
}
