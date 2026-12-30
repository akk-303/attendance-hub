/**
 * QR Code Helper & Camera Scanner
 * ISO/IEC 18004 compliant QR Code generator (Versions 1-10, ECC Levels L/M/Q/H,
 * Reed-Solomon error correction, block interleaving, and optimal mask selection)
 * with native BarcodeDetector + jsQR fallback camera scanning.
 */

const QRCodeGenerator = (function () {
  // Galois Field GF(256) with primitive polynomial 0x11D
  const EXP_TABLE = new Uint8Array(256);
  const LOG_TABLE = new Uint8Array(256);
  for (let i = 0, x = 1; i < 256; i++) {
    EXP_TABLE[i] = x;
    LOG_TABLE[x] = i;
    x = (x << 1) ^ (x >= 128 ? 0x11d : 0);
  }

  function gfMul(x, y) {
    if (x === 0 || y === 0) return 0;
    return EXP_TABLE[(LOG_TABLE[x] + LOG_TABLE[y]) % 255];
  }

  function reedSolomonComputeDivisor(degree) {
    const result = new Uint8Array(degree);
    result[degree - 1] = 1;
    let root = 1;
    for (let i = 0; i < degree; i++) {
      for (let j = 0; j < result.length; j++) {
        result[j] = gfMul(result[j], root);
        if (j + 1 < result.length) {
          result[j] ^= result[j + 1];
        }
      }
      root = gfMul(root, 0x02);
    }
    return result;
  }

  function reedSolomonComputeRemainder(data, divisor) {
    const result = new Uint8Array(divisor.length);
    for (let k = 0; k < data.length; k++) {
      const factor = data[k] ^ result[0];
      result.copyWithin(0, 1);
      result[result.length - 1] = 0;
      for (let i = 0; i < divisor.length; i++) {
        result[i] ^= gfMul(divisor[i], factor);
      }
    }
    return result;
  }

  // ECC level metadata: index 0=L, 1=M, 2=Q, 3=H
  const ECC_LEVELS = [
    { name: 'L', formatBits: 1, tableIndex: 0 },
    { name: 'M', formatBits: 0, tableIndex: 1 },
    { name: 'Q', formatBits: 3, tableIndex: 2 },
    { name: 'H', formatBits: 2, tableIndex: 3 }
  ];

  function getEccIndex(eccName) {
    const upper = (eccName || 'M').toUpperCase();
    const idx = ECC_LEVELS.findIndex(e => e.name === upper);
    return idx >= 0 ? idx : 1; // Default M
  }

  // ISO/IEC 18004 Table 9: Error correction codewords per block (Versions 1-10)
  // Rows: L, M, Q, H
  const ECC_CODEWORDS_PER_BLOCK = [
    [7, 10, 15, 20, 26, 18, 20, 24, 30, 18],  // L
    [10, 16, 26, 18, 24, 16, 18, 22, 22, 26], // M
    [13, 22, 18, 26, 18, 24, 18, 22, 20, 24], // Q
    [17, 28, 22, 16, 22, 28, 26, 26, 24, 28]  // H
  ];

  // ISO/IEC 18004 Table 9: Number of error correction blocks (Versions 1-10)
  // Rows: L, M, Q, H
  const NUM_ERROR_CORRECTION_BLOCKS = [
    [1, 1, 1, 1, 1, 2, 2, 2, 2, 2], // L
    [1, 1, 1, 2, 2, 4, 4, 4, 4, 5], // M
    [1, 1, 2, 2, 4, 4, 6, 6, 8, 8], // Q
    [1, 1, 2, 4, 4, 4, 5, 6, 8, 8]  // H
  ];

  const MAX_VERSION = 10;

  function getNumRawDataModules(ver) {
    let result = (16 * ver + 128) * ver + 64;
    if (ver >= 2) {
      const numAlign = Math.floor(ver / 7) + 2;
      result -= (25 * numAlign - 10) * numAlign - 55;
      if (ver >= 7) {
        result -= 36;
      }
    }
    return result;
  }

  function getNumDataCodewords(ver, eccIdx) {
    return Math.floor(getNumRawDataModules(ver) / 8)
      - ECC_CODEWORDS_PER_BLOCK[eccIdx][ver - 1] * NUM_ERROR_CORRECTION_BLOCKS[eccIdx][ver - 1];
  }

  function getAlignmentPatternPositions(ver) {
    if (ver === 1) return [];
    const numAlign = Math.floor(ver / 7) + 2;
    const step = (ver === 32) ? 26 : Math.ceil((ver * 4 + 4) / (numAlign * 2 - 2)) * 2;
    const result = [6];
    for (let pos = ver * 4 + 10; result.length < numAlign; pos -= step) {
      result.splice(1, 0, pos);
    }
    return result;
  }

  function getBit(x, i) {
    return ((x >>> i) & 1) !== 0;
  }

  function utf8ToBytes(text) {
    if (typeof TextEncoder !== 'undefined') {
      return Array.from(new TextEncoder().encode(text));
    }
    const bytes = [];
    for (let i = 0; i < text.length; i++) {
      const code = text.charCodeAt(i);
      if (code < 0x80) {
        bytes.push(code);
      } else if (code < 0x800) {
        bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
      } else {
        bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
      }
    }
    return bytes;
  }

  // Build data codewords for Byte mode (0100) for a given version and ECC level
  function buildDataCodewords(bytes, ver, eccIdx) {
    const countBits = ver <= 9 ? 8 : 16;
    const dataCodewords = getNumDataCodewords(ver, eccIdx);
    const capacityBits = dataCodewords * 8;
    const requiredBits = 4 + countBits + bytes.length * 8;
    if (requiredBits > capacityBits) return null;

    const bits = [];
    function appendBits(val, len) {
      for (let i = len - 1; i >= 0; i--) {
        bits.push((val >>> i) & 1);
      }
    }

    // Mode: Byte (0100)
    appendBits(0b0100, 4);
    // Character count indicator
    appendBits(bytes.length, countBits);
    // Data bytes
    for (let i = 0; i < bytes.length; i++) {
      appendBits(bytes[i], 8);
    }
    // Terminator (up to 4 zero bits)
    const termLen = Math.min(4, capacityBits - bits.length);
    for (let i = 0; i < termLen; i++) bits.push(0);
    // Pad to byte boundary
    while (bits.length % 8 !== 0) bits.push(0);

    // Pack into bytes
    const result = [];
    for (let i = 0; i < bits.length; i += 8) {
      let b = 0;
      for (let j = 0; j < 8; j++) {
        b = (b << 1) | bits[i + j];
      }
      result.push(b);
    }

    // Pad with alternating 0xEC, 0x11 to fill dataCodewords
    const padBytes = [0xec, 0x11];
    let padIdx = 0;
    while (result.length < dataCodewords) {
      result.push(padBytes[padIdx % 2]);
      padIdx++;
    }

    return new Uint8Array(result);
  }

  // Matrix builder
  function createQrMatrix(ver, eccIdx) {
    const size = ver * 4 + 17;
    const modules = Array.from({ length: size }, () => new Uint8Array(size));
    const isFunction = Array.from({ length: size }, () => new Uint8Array(size));

    function setFunctionModule(x, y, isDark) {
      modules[y][x] = isDark ? 1 : 0;
      isFunction[y][x] = 1;
    }

    function drawFinderPattern(x, y) {
      for (let dy = -4; dy <= 4; dy++) {
        for (let dx = -4; dx <= 4; dx++) {
          const dist = Math.max(Math.abs(dx), Math.abs(dy));
          const xx = x + dx;
          const yy = y + dy;
          if (xx >= 0 && xx < size && yy >= 0 && yy < size) {
            setFunctionModule(xx, yy, dist !== 2 && dist !== 4);
          }
        }
      }
    }

    function drawAlignmentPattern(x, y) {
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          setFunctionModule(x + dx, y + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
        }
      }
    }

    function drawFormatBits(mask) {
      const data = (ECC_LEVELS[eccIdx].formatBits << 3) | mask;
      let rem = data;
      for (let i = 0; i < 10; i++) {
        rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
      }
      const bits = ((data << 10) | rem) ^ 0x5412;

      // First copy: around top-left finder
      for (let i = 0; i <= 5; i++) {
        setFunctionModule(8, i, getBit(bits, i));
      }
      setFunctionModule(8, 7, getBit(bits, 6));
      setFunctionModule(8, 8, getBit(bits, 7));
      setFunctionModule(7, 8, getBit(bits, 8));
      for (let i = 9; i < 15; i++) {
        setFunctionModule(14 - i, 8, getBit(bits, i));
      }

      // Second copy: bottom-left and top-right
      for (let i = 0; i < 8; i++) {
        setFunctionModule(size - 1 - i, 8, getBit(bits, i));
      }
      for (let i = 8; i < 15; i++) {
        setFunctionModule(8, size - 15 + i, getBit(bits, i));
      }
      // Dark module
      setFunctionModule(8, size - 8, true);
    }

    function drawVersion() {
      if (ver < 7) return;
      let rem = ver;
      for (let i = 0; i < 12; i++) {
        rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
      }
      const bits = (ver << 12) | rem;
      for (let i = 0; i < 18; i++) {
        const color = getBit(bits, i);
        const a = size - 11 + (i % 3);
        const b = Math.floor(i / 3);
        setFunctionModule(a, b, color);
        setFunctionModule(b, a, color);
      }
    }

    function drawFunctionPatterns() {
      // Timing patterns
      for (let i = 0; i < size; i++) {
        setFunctionModule(6, i, i % 2 === 0);
        setFunctionModule(i, 6, i % 2 === 0);
      }

      // Finder patterns (overwrite timing pattern corners)
      drawFinderPattern(3, 3);
      drawFinderPattern(size - 4, 3);
      drawFinderPattern(3, size - 4);

      // Alignment patterns
      const alignPos = getAlignmentPatternPositions(ver);
      const numAlign = alignPos.length;
      for (let i = 0; i < numAlign; i++) {
        for (let j = 0; j < numAlign; j++) {
          if (!((i === 0 && j === 0) ||
                (i === 0 && j === numAlign - 1) ||
                (i === numAlign - 1 && j === 0))) {
            drawAlignmentPattern(alignPos[i], alignPos[j]);
          }
        }
      }

      // Reserve format info cells (dummy mask 0; overwritten after mask selection)
      drawFormatBits(0);
      drawVersion();
    }

    function addEccAndInterleave(dataCodewords) {
      const numBlocks = NUM_ERROR_CORRECTION_BLOCKS[eccIdx][ver - 1];
      const blockEccLen = ECC_CODEWORDS_PER_BLOCK[eccIdx][ver - 1];
      const rawCodewords = Math.floor(getNumRawDataModules(ver) / 8);
      const numShortBlocks = numBlocks - (rawCodewords % numBlocks);
      const shortBlockLen = Math.floor(rawCodewords / numBlocks);

      const blocks = [];
      const divisor = reedSolomonComputeDivisor(blockEccLen);
      for (let i = 0, k = 0; i < numBlocks; i++) {
        const datLen = shortBlockLen - blockEccLen + (i < numShortBlocks ? 0 : 1);
        const dat = dataCodewords.slice(k, k + datLen);
        k += datLen;
        const ecc = reedSolomonComputeRemainder(dat, divisor);
        blocks.push({ dat, ecc });
      }

      // Interleave data codewords, then ECC codewords
      const resultBits = [];
      function appendByte(byte) {
        for (let i = 7; i >= 0; i--) {
          resultBits.push((byte >>> i) & 1);
        }
      }

      const maxDatLen = Math.max(...blocks.map(b => b.dat.length));
      for (let i = 0; i < maxDatLen; i++) {
        for (let b = 0; b < numBlocks; b++) {
          if (i < blocks[b].dat.length) {
            appendByte(blocks[b].dat[i]);
          }
        }
      }
      for (let i = 0; i < blockEccLen; i++) {
        for (let b = 0; b < numBlocks; b++) {
          appendByte(blocks[b].ecc[i]);
        }
      }
      return resultBits;
    }

    function drawCodewords(dataBits) {
      let i = 0;
      for (let right = size - 1; right >= 1; right -= 2) {
        if (right === 6) right = 5;
        for (let vert = 0; vert < size; vert++) {
          for (let j = 0; j < 2; j++) {
            const x = right - j;
            const upward = ((right + 1) & 2) === 0;
            const y = upward ? size - 1 - vert : vert;
            if (!isFunction[y][x] && i < dataBits.length) {
              modules[y][x] = dataBits[i];
              i++;
            }
          }
        }
      }
    }

    function applyMask(mask) {
      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
          if (isFunction[y][x]) continue;
          let invert = false;
          switch (mask) {
            case 0: invert = (x + y) % 2 === 0; break;
            case 1: invert = y % 2 === 0; break;
            case 2: invert = x % 3 === 0; break;
            case 3: invert = (x + y) % 3 === 0; break;
            case 4: invert = (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0; break;
            case 5: invert = ((x * y) % 2) + ((x * y) % 3) === 0; break;
            case 6: invert = (((x * y) % 2) + ((x * y) % 3)) % 2 === 0; break;
            case 7: invert = (((x + y) % 2) + ((x * y) % 3)) % 2 === 0; break;
          }
          if (invert) {
            modules[y][x] ^= 1;
          }
        }
      }
    }

    const PENALTY_N1 = 3;
    const PENALTY_N2 = 3;
    const PENALTY_N3 = 40;
    const PENALTY_N4 = 10;

    function finderPenaltyCountPatterns(runHistory) {
      const n = runHistory[1];
      const core = n > 0 && runHistory[2] === n && runHistory[3] === n * 3 &&
                   runHistory[4] === n && runHistory[5] === n;
      return (core && runHistory[0] >= n * 4 && runHistory[6] >= n ? 1 : 0)
           + (core && runHistory[6] >= n * 4 && runHistory[0] >= n ? 1 : 0);
    }

    function finderPenaltyAddHistory(currentRunLength, runHistory) {
      if (runHistory[0] === 0) currentRunLength += size;
      runHistory.pop();
      runHistory.unshift(currentRunLength);
    }

    function finderPenaltyTerminateAndCount(currentRunColor, currentRunLength, runHistory) {
      if (currentRunColor) {
        finderPenaltyAddHistory(currentRunLength, runHistory);
        currentRunLength = 0;
      }
      currentRunLength += size;
      finderPenaltyAddHistory(currentRunLength, runHistory);
      return finderPenaltyCountPatterns(runHistory);
    }

    function getPenaltyScore() {
      let result = 0;

      // Rule 1 & 3: rows
      for (let y = 0; y < size; y++) {
        let runColor = false;
        let runX = 0;
        const runHistory = [0, 0, 0, 0, 0, 0, 0];
        for (let x = 0; x < size; x++) {
          if ((modules[y][x] === 1) === runColor) {
            runX++;
            if (runX === 5) result += PENALTY_N1;
            else if (runX > 5) result++;
          } else {
            finderPenaltyAddHistory(runX, runHistory);
            if (!runColor) {
              result += finderPenaltyCountPatterns(runHistory) * PENALTY_N3;
            }
            runColor = modules[y][x] === 1;
            runX = 1;
          }
        }
        result += finderPenaltyTerminateAndCount(runColor, runX, runHistory) * PENALTY_N3;
      }

      // Rule 1 & 3: columns
      for (let x = 0; x < size; x++) {
        let runColor = false;
        let runY = 0;
        const runHistory = [0, 0, 0, 0, 0, 0, 0];
        for (let y = 0; y < size; y++) {
          if ((modules[y][x] === 1) === runColor) {
            runY++;
            if (runY === 5) result += PENALTY_N1;
            else if (runY > 5) result++;
          } else {
            finderPenaltyAddHistory(runY, runHistory);
            if (!runColor) {
              result += finderPenaltyCountPatterns(runHistory) * PENALTY_N3;
            }
            runColor = modules[y][x] === 1;
            runY = 1;
          }
        }
        result += finderPenaltyTerminateAndCount(runColor, runY, runHistory) * PENALTY_N3;
      }

      // Rule 2: 2x2 same color blocks
      for (let y = 0; y < size - 1; y++) {
        for (let x = 0; x < size - 1; x++) {
          const c = modules[y][x];
          if (c === modules[y][x + 1] && c === modules[y + 1][x] && c === modules[y + 1][x + 1]) {
            result += PENALTY_N2;
          }
        }
      }

      // Rule 4: balance of dark and light modules
      let dark = 0;
      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
          if (modules[y][x] === 1) dark++;
        }
      }
      const total = size * size;
      const k = Math.ceil(Math.abs(dark * 20 - total * 10) / total) - 1;
      result += k * PENALTY_N4;

      return result;
    }

    return {
      size,
      modules,
      isFunction,
      drawFunctionPatterns,
      addEccAndInterleave,
      drawCodewords,
      applyMask,
      drawFormatBits,
      getPenaltyScore
    };
  }

  function generateDetailed(text, options = {}) {
    const input = String(text);
    const bytes = utf8ToBytes(input);
    let eccIdx = getEccIndex(options.ecc || 'M');
    const eccOrder = [eccIdx];
    if (eccIdx !== 0) eccOrder.push(0); // Fallback to L if payload exceeds V10 capacity

    for (const candidateEcc of eccOrder) {
      for (let ver = 1; ver <= MAX_VERSION; ver++) {
        const dataCodewords = buildDataCodewords(bytes, ver, candidateEcc);
        if (!dataCodewords) continue;

        const qr = createQrMatrix(ver, candidateEcc);
        qr.drawFunctionPatterns();
        const dataBits = qr.addEccAndInterleave(dataCodewords);
        qr.drawCodewords(dataBits);

        // Evaluate all 8 masks and pick the lowest penalty
        let bestMask = 0;
        let minPenalty = Infinity;
        for (let mask = 0; mask < 8; mask++) {
          qr.applyMask(mask);
          qr.drawFormatBits(mask);
          const penalty = qr.getPenaltyScore();
          if (penalty < minPenalty) {
            minPenalty = penalty;
            bestMask = mask;
          }
          qr.applyMask(mask); // Undo mask (XOR is self-inverse)
        }

        qr.applyMask(bestMask);
        qr.drawFormatBits(bestMask);

        return {
          version: ver,
          ecc: ECC_LEVELS[candidateEcc].name,
          mask: bestMask,
          size: qr.size,
          modules: qr.modules
        };
      }
    }

    throw new Error('Data too long to encode in QR Code (max supported: Version 10)');
  }

  function generateMatrix(text, options = {}) {
    const detail = generateDetailed(text, options);
    return Array.from({ length: detail.size }, (_, r) =>
      Array.from({ length: detail.size }, (_, c) => detail.modules[r][c])
    );
  }

  function renderToCanvas(canvas, text, options = {}) {
    if (!canvas) return null;
    const detail = generateDetailed(text, options);
    const size = detail.size;
    const quietZone = options.quietZone !== undefined ? options.quietZone : 4;
    const totalModules = size + quietZone * 2;
    const pixelSize = options.pixelSize
      ? Math.max(1, Math.floor(options.pixelSize))
      : Math.max(4, Math.floor((options.width || 280) / totalModules));
    const canvasSize = totalModules * pixelSize;

    canvas.width = canvasSize;
    canvas.height = canvasSize;
    const ctx = canvas.getContext('2d');

    // Background
    ctx.fillStyle = options.bgColor || '#ffffff';
    ctx.fillRect(0, 0, canvasSize, canvasSize);

    // Draw modules (full contiguous blocks for crisp scanning)
    ctx.fillStyle = options.fgColor || '#0f172a';
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        if (detail.modules[r][c] === 1) {
          const x = (c + quietZone) * pixelSize;
          const y = (r + quietZone) * pixelSize;
          ctx.fillRect(x, y, pixelSize, pixelSize);
        }
      }
    }

    return {
      version: detail.version,
      ecc: detail.ecc,
      mask: detail.mask,
      size: size,
      quietZone: quietZone,
      pixelSize: pixelSize,
      canvasSize: canvasSize
    };
  }

  return { generateMatrix, generateDetailed, renderToCanvas };
})();

// Camera Scanner Controller with native BarcodeDetector + jsQR fallback
class QRScannerController {
  constructor(videoElementId, onScanSuccess) {
    this.video = document.getElementById(videoElementId);
    this.onScanSuccess = onScanSuccess;
    this.stream = null;
    this.scanning = false;
    this.detector = window.BarcodeDetector ? new window.BarcodeDetector({ formats: ['qr_code'] }) : null;
    this.jsqrLoaded = !!window.jsQR;
    this.offscreenCanvas = null;
    this.offscreenCtx = null;
    this.lastScanTime = 0;
  }

  async loadJsQRFallback() {
    if (window.jsQR) {
      this.jsqrLoaded = true;
      return true;
    }
    if (typeof document === 'undefined') return false;
    return new Promise((resolve) => {
      const script = document.createElement('script');
      script.src = 'https://cdn.jsdelivr.net/npm/jsqr@1.4.0/dist/jsQR.js';
      script.async = true;
      script.onload = () => {
        this.jsqrLoaded = !!window.jsQR;
        resolve(this.jsqrLoaded);
      };
      script.onerror = () => resolve(false);
      document.head.appendChild(script);
    });
  }

  async start() {
    if (!this.video) return false;
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' }
      });
      this.video.srcObject = this.stream;
      await this.video.play();

      if (!this.detector) {
        await this.loadJsQRFallback();
        this.offscreenCanvas = document.createElement('canvas');
        this.offscreenCtx = this.offscreenCanvas.getContext('2d', { willReadFrequently: true });
      }

      this.scanning = true;
      this.scanLoop();
      return true;
    } catch (err) {
      console.warn('Camera access denied or unavailable:', err);
      return false;
    }
  }

  async scanLoop() {
    if (!this.scanning) return;
    const now = performance.now();

    if (this.detector) {
      if (this.video.readyState === this.video.HAVE_ENOUGH_DATA) {
        try {
          const barcodes = await this.detector.detect(this.video);
          if (barcodes && barcodes.length > 0 && barcodes[0].rawValue) {
            const rawValue = barcodes[0].rawValue;
            this.stop();
            if (this.onScanSuccess) this.onScanSuccess(rawValue);
            return;
          }
        } catch (e) {
          // Continue scanning
        }
      }
    } else if (this.jsqrLoaded && window.jsQR && this.offscreenCanvas && this.offscreenCtx) {
      // Throttle jsQR to ~6-8 fps to stay lightweight
      if (now - this.lastScanTime > 140 && this.video.readyState >= 2 && this.video.videoWidth > 0) {
        this.lastScanTime = now;
        try {
          const vw = this.video.videoWidth;
          const vh = this.video.videoHeight;
          const scale = Math.min(1, 640 / Math.max(vw, vh));
          const w = Math.round(vw * scale);
          const h = Math.round(vh * scale);
          this.offscreenCanvas.width = w;
          this.offscreenCanvas.height = h;
          this.offscreenCtx.drawImage(this.video, 0, 0, w, h);
          const imageData = this.offscreenCtx.getImageData(0, 0, w, h);
          const result = window.jsQR(imageData.data, w, h, { inversionAttempts: 'dontInvert' });
          if (result && result.data) {
            const rawValue = result.data;
            this.stop();
            if (this.onScanSuccess) this.onScanSuccess(rawValue);
            return;
          }
        } catch (e) {
          // Continue scanning
        }
      }
    }

    if (this.scanning) {
      requestAnimationFrame(() => this.scanLoop());
    }
  }

  stop() {
    this.scanning = false;
    if (this.stream) {
      this.stream.getTracks().forEach(track => track.stop());
      this.stream = null;
    }
    if (this.video) {
      this.video.srcObject = null;
    }
  }
}

window.QRCodeGenerator = QRCodeGenerator;
window.QRScannerController = QRScannerController;
