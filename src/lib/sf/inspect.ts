/** Header-level reader for Studio model files, with engine-limit checks. */
export type MdlInfo = {
  file: string;
  name: string;
  bytes: number;
  bones: string[];
  hitboxes: number;
  attachments: number;
  skinFamilies: number;
  sequences: { name: string; fps: number; frames: number }[];
  bodyparts: { name: string; models: number; triangles: number; vertices: number }[];
  textures: { name: string; width: number; height: number; url: string }[];
  problems: string[];
};

function textureUrl(bytes: Uint8Array, offset: number, w: number, h: number, masked: boolean) {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;
  const img = ctx.createImageData(w, h);
  const pal = offset + w * h;
  for (let i = 0; i < w * h; i++) {
    const c = bytes[offset + i];
    img.data.set([bytes[pal + c * 3], bytes[pal + c * 3 + 1], bytes[pal + c * 3 + 2], masked && c === 255 ? 0 : 255], i * 4);
  }
  ctx.putImageData(img, 0, 0);
  return canvas.toDataURL();
}

export function inspectMdl(file: string, bytes: Uint8Array): MdlInfo {
  const d = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  const int = (p: number) => d.getInt32(p, true);
  const str = (p: number, n: number) => {
    const s = bytes.subarray(p, p + n);
    const end = s.indexOf(0);
    return new TextDecoder().decode(end < 0 ? s : s.subarray(0, end));
  };
  if (bytes.length < 244 || str(0, 4) !== "IDST") throw Error("Not a Studio model (missing IDST header).");
  const version = int(4);
  if (version !== 10)
    throw Error(`MDL version ${version}${version >= 44 ? " is a Source engine model" : ""}. Only GoldSrc v10 can be inspected.`);
  /** Reads a count/offset pair and rejects tables that point outside the file. */
  const table = (countAt: number, size: number, offsetAt = countAt + 4) => {
    const n = int(countAt),
      start = int(offsetAt);
    if (n < 0 || n > 65536 || (n && (start < 0 || start + n * size > bytes.length))) throw Error("Corrupt or truncated MDL.");
    return Array.from({ length: n }, (_, i) => start + i * size);
  };
  const problems: string[] = [];
  const bones = table(140, 112).map((p) => str(p, 32));
  const sequences = table(164, 176).map((p) => ({ name: str(p, 32), fps: d.getFloat32(p + 32, true), frames: int(p + 56) }));
  const bodyparts = table(204, 76).map((p) => {
    const models = int(p + 64),
      start = int(p + 72);
    let triangles = 0,
      vertices = 0;
    if (models < 0 || models > 1024 || start < 0 || start + models * 112 > bytes.length) throw Error("Corrupt bodypart table.");
    for (let m = 0; m < models; m++) {
      const q = start + m * 112;
      const verts = int(q + 80);
      vertices += verts;
      if (verts > 2048) problems.push(`${str(p, 64)}: ${verts} vertices in one submodel (limit 2048)`);
      const meshes = int(q + 72),
        at = int(q + 76);
      for (let k = 0; k < meshes && at + k * 20 + 20 <= bytes.length; k++) triangles += int(at + k * 20);
    }
    return { name: str(p, 64), models, triangles, vertices };
  });
  const textures = table(180, 80).map((p) => {
    const flags = int(p + 64),
      width = int(p + 68),
      height = int(p + 72),
      at = int(p + 76);
    if (width < 1 || height < 1 || width > 4096 || height > 4096 || at < 0 || at + width * height + 768 > bytes.length)
      throw Error("Corrupt texture table.");
    if (width > 512 || height > 512) problems.push(`${str(p, 64)}: ${width}×${height} exceeds 512 px used by legacy engine builds`);
    return { name: str(p, 64), width, height, url: textureUrl(bytes, at, width, height, !!(flags & 0x40)) };
  });
  if (int(72) !== bytes.length) problems.push("Declared file length differs from the actual size");
  if (bones.length > 128) problems.push(`${bones.length} bones (limit 128)`);
  if (bodyparts.length > 32) problems.push(`${bodyparts.length} bodyparts (SDK compiler limit 32)`);
  if (textures.length > 100) problems.push(`${textures.length} textures (limit 100)`);
  if (!textures.length && bodyparts.length)
    problems.push("Textures are stored externally (…T.mdl). Geometry preview needs embedded textures.");
  return {
    file,
    name: str(8, 64),
    bytes: bytes.length,
    bones,
    hitboxes: int(156),
    attachments: int(212),
    skinFamilies: int(196),
    sequences,
    bodyparts,
    textures,
    problems,
  };
}
