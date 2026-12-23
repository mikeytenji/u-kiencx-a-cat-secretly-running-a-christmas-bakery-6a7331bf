// A Cat Secretly Running a Christmas Bakery — make.fun picture contest entry.
// Copies the bundled entry.png (1024x1024 PNG) into the output directory
// after validating its signature, dimensions, and size against the gate.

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

function validatePng(bytes: Buffer): void {
  if (bytes.length === 0) fail("entry.png is empty");
  if (bytes.length > MAX_BYTES) {
    fail("entry.png is " + bytes.length + " bytes, over the " + MAX_BYTES + " byte gate");
  }
  if (bytes.length < 24) fail("entry.png is too short to hold a PNG header");
  for (let i = 0; i < PNG_SIGNATURE.length; i++) {
    if (bytes[i] !== PNG_SIGNATURE[i]) fail("entry.png does not start with a PNG signature");
  }
  const ihdrType = bytes.toString("ascii", 12, 16);
  if (ihdrType !== "IHDR") fail("entry.png first chunk is " + ihdrType + ", expected IHDR");
  const width = bytes.readUInt32BE(16);
  const height = bytes.readUInt32BE(20);
  if (width !== EXPECTED_WIDTH || height !== EXPECTED_HEIGHT) {
    fail("entry.png is " + width + "x" + height + ", expected " + EXPECTED_WIDTH + "x" + EXPECTED_HEIGHT);
  }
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
  validatePng(bytes);
  mkdirSync(outputDir, { recursive: true });
  writeFileSync(targetPath, bytes);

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
  validatePng(written);

  console.log("wrote " + targetPath + " (" + bytes.length + " bytes, " + EXPECTED_WIDTH + "x" + EXPECTED_HEIGHT + " PNG, verified byte-identical on read-back)");
}

main();
