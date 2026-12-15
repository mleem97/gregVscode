const pngSignature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const bitDepths: Readonly<Record<number, readonly number[]>> = {
  0: [1, 2, 4, 8, 16], 2: [8, 16], 3: [1, 2, 4, 8], 4: [8, 16], 6: [8, 16],
};
const excludedChunks = new Set(["acTL", "fcTL", "fdAT", "iCCP", "zTXt", "iTXt"]);

export function isBoundedPng(data: Buffer, maxDimension: number, maxPixels: number): boolean {
  if (data.length < 45 || !data.subarray(0, 8).equals(pngSignature) ||
    data.readUInt32BE(8) !== 13 || data.toString("latin1", 12, 16) !== "IHDR") return false;
  const width = data.readUInt32BE(16), height = data.readUInt32BE(20);
  if (!width || !height || width > maxDimension || height > maxDimension || width * height > maxPixels) return false;
  if (!bitDepths[data[25]]?.includes(data[24]) || data[26] !== 0 || data[27] !== 0 || data[28] > 1) return false;
  let imageData = false;
  for (let index = 33; index + 12 <= data.length;) {
    const length = data.readUInt32BE(index);
    const type = data.toString("latin1", index + 4, index + 8);
    index += length + 12;
    if (index > data.length || type === "IHDR" || excludedChunks.has(type)) return false;
    if (type === "IDAT") imageData = true;
    if (type === "IEND") return imageData && length === 0 && index === data.length;
  }
  return false;
}
