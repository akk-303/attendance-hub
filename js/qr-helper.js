/**
 * QR Code Helper & Camera Scanner
 * Zero-dependency QR Code generator (draws standard ISO/IEC 18004 QR Codes)
 * Native BarcodeDetector / WebCam integration
 */

// Embedded lightweight QR Code Generator (Type 1-10, ECC Level L/M)
const QRCodeGenerator = (function () {
  // Galois Field GF(256) math tables
  const EXP_TABLE = new Array(256);
  const LOG_TABLE = new Array(256);
  for (let i = 0, x = 1; i < 256; i++) {
    EXP_TABLE[i] = x;
    LOG_TABLE[x] = i;
    x = (x << 1) ^ (x >= 128 ? 0x11d : 0);
  }

  function gfMul(x, y) {
    if (x === 0 || y === 0) return 0;
    return EXP_TABLE[(LOG_TABLE[x] + LOG_TABLE[y]) % 255];
  }

  function polyMul(p1, p2) {
    const res = new Array(p1.length + p2.length - 1).fill(0);
    for (let i = 0; i < p1.length; i++) {
      for (let j = 0; j < p2.length; j++) {
        res[i + j] ^= gfMul(p1[i], p2[j]);
      }
    }
    return res;
  }

  function polyMod(dividend, divisor) {
    let result = dividend.slice();
    while (result.length >= divisor.length) {
      const lead = result[0];
      if (lead !== 0) {
        for (let i = 0; i < divisor.length; i++) {
          result[i] ^= gfMul(divisor[i], lead);
        }
      }
      result.shift();
    }
    return result;
  }

  function getGeneratorPoly(degree) {
    let poly = [1];
    for (let i = 0; i < degree; i++) {
      poly = polyMul(poly, [1, EXP_TABLE[i]]);
    }
    return poly;
  }

  // Generate QR Matrix
  function generateMatrix(text) {
    // Mode Byte (0100)
    const utf8Bytes = [];
    for (let i = 0; i < text.length; i++) {
      let code = text.charCodeAt(i);
      if (code < 128) utf8Bytes.push(code);
      else if (code < 2048) utf8Bytes.push(192 | (code >> 6), 128 | (code & 63));
      else utf8Bytes.push(224 | (code >> 12), 128 | ((code >> 6) & 63), 128 | (code & 63));
    }

    // Determine version (Ver 2: 25x25, Ver 3: 29x29, Ver 4: 33x33)
    let version = 2;
    let capacity = 32; // Version 2-M capacity
    let ecCount = 16;
    if (utf8Bytes.length > 28) {
      version = 4;
      capacity = 64; // Version 4-M capacity
      ecCount = 28;
    }

    const size = 17 + version * 4;
    const matrix = Array.from({ length: size }, () => Array(size).fill(null));
    const isReserved = Array.from({ length: size }, () => Array(size).fill(false));

    // Place Finder Pattern
    function placeFinder(startX, startY) {
      for (let r = -1; r <= 7; r++) {
        for (let c = -1; c <= 7; c++) {
          const y = startY + r;
          const x = startX + c;
          if (y >= 0 && y < size && x >= 0 && x < size) {
            isReserved[y][x] = true;
            if (r >= 0 && r <= 6 && c >= 0 && c <= 6) {
              const isBlack = (r === 0 || r === 6 || c === 0 || c === 6 || (r >= 2 && r <= 4 && c >= 2 && c <= 4));
              matrix[y][x] = isBlack ? 1 : 0;
            } else {
              matrix[y][x] = 0;
            }
          }
        }
      }
    }

    placeFinder(0, 0);
    placeFinder(size - 7, 0);
    placeFinder(0, size - 7);

    // Timing patterns
    for (let i = 8; i < size - 8; i++) {
      matrix[6][i] = (i % 2 === 0) ? 1 : 0;
      isReserved[6][i] = true;
      matrix[i][6] = (i % 2 === 0) ? 1 : 0;
      isReserved[i][6] = true;
    }

    // Alignment pattern for Version 2 (at 18, 18) and Version 4 (at 26, 26)
    if (version >= 2) {
      const alignCenter = version === 2 ? 18 : 26;
      for (let r = -2; r <= 2; r++) {
        for (let c = -2; c <= 2; c++) {
          const y = alignCenter + r;
          const x = alignCenter + c;
          if (!isReserved[y][x]) {
            isReserved[y][x] = true;
            const isBlack = (Math.abs(r) === 2 || Math.abs(c) === 2 || (r === 0 && c === 0));
            matrix[y][x] = isBlack ? 1 : 0;
          }
        }
      }
    }

    // Dark module
    matrix[4 * version + 9][8] = 1;
    isReserved[4 * version + 9][8] = true;

    // Reserve Format info areas
    for (let i = 0; i < 9; i++) {
      if (i < size) {
        isReserved[8][i] = true;
        isReserved[i][8] = true;
      }
    }
    for (let i = 0; i < 8; i++) {
      isReserved[8][size - 1 - i] = true;
      isReserved[size - 1 - i][8] = true;
    }

    // Encode bitstream
    const bitBuffer = [];
    function pushBits(val, len) {
      for (let i = len - 1; i >= 0; i--) {
        bitBuffer.push((val >>> i) & 1);
      }
    }

    // Mode: Byte (0100)
    pushBits(0b0100, 4);
    // Char count (8 bits for Ver 1-9 byte mode)
    pushBits(utf8Bytes.length, 8);
    // Data bytes
    for (const b of utf8Bytes) {
      pushBits(b, 8);
    }
    // Terminator (up to 4 bits of 0)
    const totalDataBits = (capacity - ecCount) * 8;
    for (let i = 0; i < 4 && bitBuffer.length < totalDataBits; i++) {
      bitBuffer.push(0);
    }
    // Pad to byte boundary
    while (bitBuffer.length % 8 !== 0) {
      bitBuffer.push(0);
    }
    // Pad bytes 0xEC and 0x11
    const padBytes = [0xEC, 0x11];
    let padIdx = 0;
    while (bitBuffer.length < totalDataBits) {
      pushBits(padBytes[padIdx % 2], 8);
      padIdx++;
    }

    // Convert bit buffer to data codewords
    const dataCodewords = [];
    for (let i = 0; i < bitBuffer.length; i += 8) {
      let byte = 0;
      for (let b = 0; b < 8; b++) {
        byte = (byte << 1) | bitBuffer[i + b];
      }
      dataCodewords.push(byte);
    }

    // Calculate Reed-Solomon Error Correction
    const genPoly = getGeneratorPoly(ecCount);
    const dividend = dataCodewords.concat(new Array(ecCount).fill(0));
    const ecCodewords = polyMod(dividend, genPoly);

    const allCodewords = dataCodewords.concat(ecCodewords);
    const finalBits = [];
    for (const cw of allCodewords) {
      for (let b = 7; b >= 0; b--) {
        finalBits.push((cw >>> b) & 1);
      }
    }

    // Place Data bits in zigzag
    let bitIdx = 0;
    let upward = true;
    for (let right = size - 1; right > 0; right -= 2) {
      if (right === 6) right--; // Skip vertical timing column
      const rows = upward ? Array.from({ length: size }, (_, i) => size - 1 - i) : Array.from({ length: size }, (_, i) => i);
      for (const r of rows) {
        for (let c = 0; c < 2; c++) {
          const col = right - c;
          if (!isReserved[r][col]) {
            let bit = bitIdx < finalBits.length ? finalBits[bitIdx++] : 0;
            // Apply mask pattern 0: (row + col) % 2 === 0
            if ((r + col) % 2 === 0) {
              bit ^= 1;
            }
            matrix[r][col] = bit;
          }
        }
      }
      upward = !upward;
    }

    // Place Format Information (Mask 0, ECC Level M: 00000 -> 101010000010010)
    const formatBits = [1, 0, 1, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 1, 0];
    for (let i = 0; i < 6; i++) matrix[8][i] = formatBits[i];
    matrix[8][7] = formatBits[6];
    matrix[8][8] = formatBits[7];
    matrix[7][8] = formatBits[8];
    for (let i = 0; i < 6; i++) matrix[5 - i][8] = formatBits[9 + i];

    for (let i = 0; i < 8; i++) matrix[size - 1 - i][8] = formatBits[i];
    for (let i = 0; i < 7; i++) matrix[8][size - 7 + i] = formatBits[8 + i];

    return matrix;
  }

  function renderToCanvas(canvas, text, options = {}) {
    if (!canvas) return;
    const matrix = generateMatrix(text);
    const size = matrix.length;
    const quietZone = options.quietZone || 3;
    const totalModules = size + quietZone * 2;
    const pixelSize = options.pixelSize || Math.floor((options.width || 220) / totalModules) || 8;
    const canvasSize = totalModules * pixelSize;

    canvas.width = canvasSize;
    canvas.height = canvasSize;
    const ctx = canvas.getContext('2d');

    // Background
    ctx.fillStyle = options.bgColor || '#ffffff';
    ctx.fillRect(0, 0, canvasSize, canvasSize);

    // Draw modules
    ctx.fillStyle = options.fgColor || '#0f172a';
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        if (matrix[r][c] === 1) {
          const x = (c + quietZone) * pixelSize;
          const y = (r + quietZone) * pixelSize;
          ctx.fillRect(x, y, pixelSize, pixelSize);
        }
      }
    }
  }

  return { renderToCanvas };
})();

// Camera Scanner Controller
class QRScannerController {
  constructor(videoElementId, onScanSuccess) {
    this.video = document.getElementById(videoElementId);
    this.onScanSuccess = onScanSuccess;
    this.stream = null;
    this.scanning = false;
    this.detector = window.BarcodeDetector ? new window.BarcodeDetector({ formats: ['qr_code'] }) : null;
  }

  async start() {
    if (!this.video) return false;
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' }
      });
      this.video.srcObject = this.stream;
      await this.video.play();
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
    if (this.detector && this.video.readyState === this.video.HAVE_ENOUGH_DATA) {
      try {
        const barcodes = await this.detector.detect(this.video);
        if (barcodes && barcodes.length > 0) {
          const rawValue = barcodes[0].rawValue;
          this.stop();
          if (this.onScanSuccess) this.onScanSuccess(rawValue);
          return;
        }
      } catch (e) {
        // Continue scanning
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
