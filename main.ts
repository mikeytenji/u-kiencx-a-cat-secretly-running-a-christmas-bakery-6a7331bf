// A Cat Secretly Running a Christmas Bakery — make.fun picture contest entry.
// Copies the bundled entry.png (1024x1024, PNG or JPEG bytes as the gate
// allows) into the output directory after validating its header,
// dimensions, and size against the gate, then reads the written file back
// and proves it byte-identical to the source by sha256.

import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const MAX_BYTES = 1048576;
const EXPECTED_WIDTH = 1024;
const EXPECTED_HEIGHT = 1024;
const PNG_SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];

function resolveDir(value: string | undefined, fallback: string): string {
  if (!value) return fallback;
  return isAbsolute(value) ? value : resolve(process.cwd(), value);
}

function fail(message: string): never {
  throw new Error("bakery entry: " + message);
}

function checkDimensions(width: number, height: number, format: string): void {
  if (width !== EXPECTED_WIDTH || height !== EXPECTED_HEIGHT) {
    fail(
      "entry.png (" + format + ") is " + width + "x" + height +
        ", expected " + EXPECTED_WIDTH + "x" + EXPECTED_HEIGHT
    );
  }
}

function validatePngImage(bytes: Buffer): void {
  if (bytes.length < 24) fail("entry.png is too short to hold a PNG header");
  const ihdrType = bytes.toString("ascii", 12, 16);
  if (ihdrType !== "IHDR") fail("entry.png first chunk is " + ihdrType + ", expected IHDR");
  checkDimensions(bytes.readUInt32BE(16), bytes.readUInt32BE(20), "PNG");
  // IHDR bit depth (byte 24) and color type (byte 25) must be a pair the
  // PNG spec allows, so a header with impossible pixel format is refused.
  const bitDepth = bytes[24];
  const colorType = bytes[25];
  const allowedDepths: Record<number, number[]> = {
    0: [1, 2, 4, 8, 16],
    2: [8, 16],
    3: [1, 2, 4, 8],
    4: [8, 16],
    6: [8, 16],
  };
  if (!allowedDepths[colorType] || !allowedDepths[colorType].includes(bitDepth)) {
    fail(
      "entry.png PNG IHDR declares bit depth " + bitDepth +
        " with color type " + colorType + ", not a valid PNG pixel format"
    );
  }
  // A whole PNG ends with the 12-byte IEND chunk; refuse a truncated file
  // even when its header and dimensions look right.
  const trailer = bytes.toString("ascii", bytes.length - 8, bytes.length - 4);
  if (trailer !== "IEND") fail("entry.png has no IEND trailer, so the PNG is truncated");
}

function validateJpegImage(bytes: Buffer): void {
  // Walk the JPEG marker segments until a start-of-frame segment gives the
  // pixel dimensions; the gate accepts JPEG bytes under the entry.png name.
  let offset = 2;
  let foundFrame = false;
  while (offset + 4 <= bytes.length) {
    if (bytes[offset] !== 0xff) {
      fail("entry.png JPEG marker at byte " + offset + " does not start with 0xff");
    }
    let marker = bytes[offset + 1];
    while (marker === 0xff && offset + 2 < bytes.length) {
      offset += 1;
      marker = bytes[offset + 1];
    }
    if (marker === 0xd9) break;
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) {
      offset += 2;
      continue;
    }
    const segmentLength = bytes.readUInt16BE(offset + 2);
    if (segmentLength < 2 || offset + 2 + segmentLength > bytes.length) {
      fail("entry.png JPEG segment at byte " + offset + " overruns the file");
    }
    const isFrame =
      marker >= 0xc0 && marker <= 0xcf &&
      marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
    if (isFrame) {
      if (segmentLength < 8) fail("entry.png JPEG frame segment is too short");
      const height = bytes.readUInt16BE(offset + 5);
      const width = bytes.readUInt16BE(offset + 7);
      checkDimensions(width, height, "JPEG");
      const components = bytes[offset + 9];
      if (components !== 1 && components !== 3 && components !== 4) {
        fail(
          "entry.png JPEG frame declares " + components +
            " components, expected 1, 3, or 4"
        );
      }
      foundFrame = true;
    }
    if (marker === 0xda) break;
    offset += 2 + segmentLength;
  }
  if (!foundFrame) fail("entry.png JPEG holds no start-of-frame segment");
  // A whole JPEG ends with the EOI marker; refuse a truncated file.
  if (bytes[bytes.length - 2] !== 0xff || bytes[bytes.length - 1] !== 0xd9) {
    fail("entry.png has no JPEG end-of-image marker, so the JPEG is truncated");
  }
}

function validateImage(bytes: Buffer): string {
  if (bytes.length === 0) fail("entry.png is empty");
  if (bytes.length > MAX_BYTES) {
    fail("entry.png is " + bytes.length + " bytes, over the " + MAX_BYTES + " byte gate");
  }
  let isPng = bytes.length >= PNG_SIGNATURE.length;
  for (let i = 0; i < PNG_SIGNATURE.length && isPng; i++) {
    if (bytes[i] !== PNG_SIGNATURE[i]) isPng = false;
  }
  if (isPng) {
    validatePngImage(bytes);
    return "PNG";
  }
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xd8) {
    validateJpegImage(bytes);
    return "JPEG";
  }
  fail("entry.png starts with neither a PNG signature nor a JPEG start-of-image marker");
}

function main(): void {
  const scriptDir = dirname(fileURLToPath(import.meta.url));
  const botDir = resolveDir(process.env.MAKEFUN_BOT_DIR, scriptDir);
  const outputDir = resolveDir(process.env.MAKEFUN_OUTPUT_DIR, "/output");
  const sourcePath = join(botDir, "entry.png");
  const targetPath = join(outputDir, "entry.png");

  let bytes: Buffer;
  try {
    bytes = readFileSync(sourcePath);
  } catch {
    fail("cannot read the bundled picture at " + sourcePath + " (check MAKEFUN_BOT_DIR)");
  }
  const format = validateImage(bytes);
  const sourceSha256 = createHash("sha256").update(bytes).digest("hex");
  console.log(
    "stage 1/3: source picture validated (" + format + ", " +
      EXPECTED_WIDTH + "x" + EXPECTED_HEIGHT + ", " + bytes.length +
      " bytes, sha256 " + sourceSha256 + ")"
  );

  mkdirSync(outputDir, { recursive: true });
  writeFileSync(targetPath, bytes);
  console.log("stage 2/3: wrote " + targetPath);

  // Read the written file back and verify it is byte-identical to the
  // validated source, so a truncated or corrupted write can never be
  // reported as success.
  let written: Buffer;
  try {
    written = readFileSync(targetPath);
  } catch {
    fail("cannot read back the written picture at " + targetPath);
  }
  if (written.length !== bytes.length) {
    fail(
      "written picture is " + written.length + " bytes, expected " +
        bytes.length + " bytes from the source"
    );
  }
  for (let i = 0; i < bytes.length; i++) {
    if (written[i] !== bytes[i]) {
      fail("written picture differs from the source at byte offset " + i);
    }
  }
  const writtenFormat = validateImage(written);
  if (writtenFormat !== format) {
    fail("written picture reads back as " + writtenFormat + ", expected " + format);
  }
  const writtenSha256 = createHash("sha256").update(written).digest("hex");
  if (writtenSha256 !== sourceSha256) {
    fail(
      "written picture sha256 " + writtenSha256 +
        " does not match the source sha256 " + sourceSha256
    );
  }
  console.log(
    "stage 3/3: read-back verified byte-identical (sha256 " +
      writtenSha256 + " matches the source)"
  );

  console.log("wrote " + targetPath + " (" + bytes.length + " bytes, " + EXPECTED_WIDTH + "x" + EXPECTED_HEIGHT + " " + format + ", verified byte-identical on read-back)");
}

main();
