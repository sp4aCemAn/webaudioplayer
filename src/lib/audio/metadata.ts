/**
 * Pure, bounds-checked audio metadata parsing (ID3v2/ID3v1, FLAC, OGG/Opus,
 * MP4/M4A, WAV RIFF INFO) plus a small File helper that slices only the head
 * and tail so large files are never loaded fully.
 */

export interface TrackTags {
  title?: string;
  artist?: string;
  album?: string;
  year?: string;
  genre?: string;
}

const TAG_KEYS: readonly (keyof TrackTags)[] = [
  "title",
  "artist",
  "album",
  "year",
  "genre",
];

const HEAD_SLICE_BYTES = 1024 * 1024;
const ID3V1_BYTES = 128;
const MAX_VORBIS_COMMENTS = 8192;
const MAX_ATOMS = 4096;

const utf8Decoder = new TextDecoder("utf-8");
const utf16leDecoder = new TextDecoder("utf-16le");
const utf16beDecoder = new TextDecoder("utf-16be");

// ---------------------------------------------------------------------------
// Low-level helpers

function bytesMatch(bytes: Uint8Array, offset: number, expected: string): boolean {
  if (offset < 0 || offset + expected.length > bytes.length) return false;
  for (let i = 0; i < expected.length; i += 1) {
    if (bytes[offset + i] !== expected.charCodeAt(i)) return false;
  }
  return true;
}

function bytesEqual(bytes: Uint8Array, offset: number, needle: readonly number[]): boolean {
  if (offset < 0 || offset + needle.length > bytes.length) return false;
  for (let i = 0; i < needle.length; i += 1) {
    if (bytes[offset + i] !== needle[i]) return false;
  }
  return true;
}

function ascii(bytes: Uint8Array, offset: number, length: number): string {
  const end = Math.min(bytes.length, offset + length);
  let out = "";
  for (let i = offset; i < end; i += 1) {
    out += String.fromCharCode(bytes[i]);
  }
  return out;
}

function decodeLatin1(bytes: Uint8Array, start: number, end: number): string {
  const limit = Math.min(bytes.length, end);
  let out = "";
  const chunk = 4096;
  for (let pos = Math.max(0, start); pos < limit; pos += chunk) {
    const sliceEnd = Math.min(limit, pos + chunk);
    const codes: number[] = [];
    for (let i = pos; i < sliceEnd; i += 1) codes.push(bytes[i]);
    out += String.fromCharCode(...codes);
  }
  return out;
}

function decodeUtf8(bytes: Uint8Array, start: number, end: number): string {
  const limit = Math.min(bytes.length, end);
  if (start >= limit) return "";
  try {
    return utf8Decoder.decode(bytes.subarray(start, limit));
  } catch {
    return "";
  }
}

function readU24BE(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] & 0xff) << 16) |
    ((bytes[offset + 1] & 0xff) << 8) |
    (bytes[offset + 2] & 0xff)
  );
}

function readU32BE(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] & 0xff) * 0x1000000 +
      ((bytes[offset + 1] & 0xff) << 16) +
      ((bytes[offset + 2] & 0xff) << 8) +
      (bytes[offset + 3] & 0xff)) >>>
    0
  );
}

function readU32LE(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] & 0xff) +
      ((bytes[offset + 1] & 0xff) << 8) +
      ((bytes[offset + 2] & 0xff) << 16) +
      (bytes[offset + 3] & 0xff) * 0x1000000) >>>
    0
  );
}

function readSyncSafe(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] & 0x7f) << 21) |
    ((bytes[offset + 1] & 0x7f) << 14) |
    ((bytes[offset + 2] & 0x7f) << 7) |
    (bytes[offset + 3] & 0x7f)
  );
}

function indexOfBytes(
  bytes: Uint8Array,
  needle: readonly number[],
  from: number,
  limit = bytes.length,
): number {
  const max = Math.min(limit, bytes.length) - needle.length;
  if (max < from || needle.length === 0) return -1;
  for (let pos = Math.max(0, from); pos <= max; pos += 1) {
    if (bytesEqual(bytes, pos, needle)) return pos;
  }
  return -1;
}

function indexOfString(bytes: Uint8Array, needle: string, from: number, limit?: number): number {
  const codes: number[] = [];
  for (let i = 0; i < needle.length; i += 1) codes.push(needle.charCodeAt(i));
  return indexOfBytes(bytes, codes, from, limit ?? bytes.length);
}

function cleanText(value: string): string {
  return value
    .replace(/\uFEFF/g, "")
    .replace(/\0/g, "")
    .trim();
}

function makeTags(input: {
  title?: string;
  artist?: string;
  album?: string;
  year?: string;
  genre?: string;
}): TrackTags {
  const tags: TrackTags = {};
  if (input.title) tags.title = input.title;
  if (input.artist) tags.artist = input.artist;
  if (input.album) tags.album = input.album;
  if (input.year) tags.year = input.year;
  if (input.genre) tags.genre = input.genre;
  return tags;
}

function mergeTags(primary: TrackTags, fallback: TrackTags): TrackTags {
  const out: TrackTags = {};
  for (const key of TAG_KEYS) {
    const value = primary[key] ?? fallback[key];
    if (value) out[key] = value;
  }
  return out;
}

function hasAnyTag(tags: TrackTags): boolean {
  for (const key of TAG_KEYS) {
    if (tags[key]) return true;
  }
  return false;
}

// ---------------------------------------------------------------------------
// ID3v2

const ID3V2_FRAMES: Readonly<Record<string, keyof TrackTags>> = {
  TIT2: "title",
  TT2: "title",
  TPE1: "artist",
  TP1: "artist",
  TALB: "album",
  TAL: "album",
  TDRC: "year",
  TYER: "year",
  TYE: "year",
  TCON: "genre",
  TCO: "genre",
};

function isFrameId(id: string): boolean {
  if (id.length !== 3 && id.length !== 4) return false;
  for (let i = 0; i < id.length; i += 1) {
    const code = id.charCodeAt(i);
    const isDigit = code >= 0x30 && code <= 0x39;
    const isUpper = code >= 0x41 && code <= 0x5a;
    if (!isDigit && !isUpper) return false;
  }
  return true;
}

function splitDecodedText(decoded: string): string {
  const parted = decoded
    .split(/\0+/)
    .map((part) => cleanText(part))
    .filter((part) => part.length > 0);
  return parted.join(", ").trim();
}

function decodeId3TextFrame(bytes: Uint8Array, start: number, end: number): string {
  if (start >= end) return "";
  const encoding = bytes[start];
  const dataStart = start + 1;
  if (dataStart >= end) return "";

  try {
    if (encoding === 0) {
      return splitDecodedText(decodeLatin1(bytes, dataStart, end));
    }
    if (encoding === 3) {
      return splitDecodedText(utf8Decoder.decode(bytes.subarray(dataStart, end)));
    }
    if (encoding === 1 || encoding === 2) {
      let offset = dataStart;
      let limit = end;
      let decoder = utf16beDecoder;
      if (encoding === 1) {
        decoder = utf16leDecoder;
        if (limit - offset >= 2) {
          const b0 = bytes[offset];
          const b1 = bytes[offset + 1];
          if (b0 === 0xff && b1 === 0xfe) {
            decoder = utf16leDecoder;
            offset += 2;
          } else if (b0 === 0xfe && b1 === 0xff) {
            decoder = utf16beDecoder;
            offset += 2;
          }
        }
      }
      if (limit - offset < 2) return "";
      if ((limit - offset) % 2 !== 0) limit -= 1;
      return splitDecodedText(decoder.decode(bytes.subarray(offset, limit)));
    }
  } catch {
    return "";
  }
  return "";
}

function parseId3v2(bytes: Uint8Array): TrackTags | null {
  if (bytes.length < 10 || !bytesMatch(bytes, 0, "ID3")) return null;
  const major = bytes[3];
  if (major < 2 || major > 4) return null;
  const flags = bytes[5];
  const declaredSize = readSyncSafe(bytes, 6);
  if (declaredSize <= 0) return {};
  const tagEnd = Math.min(bytes.length, 10 + declaredSize);
  if (tagEnd <= 10) return {};

  let pos = 10;
  if ((flags & 0x40) !== 0) {
    if (major === 3) {
      if (pos + 4 > tagEnd) return {};
      const extSize = readU32BE(bytes, pos);
      pos += 4 + extSize;
    } else if (major === 4) {
      if (pos + 4 > tagEnd) return {};
      const extSize = readSyncSafe(bytes, pos);
      if (extSize < 4 || pos + extSize > tagEnd) return {};
      pos += extSize;
    } else {
      // ID3v2.2 compression flag is not supported.
      return {};
    }
  }
  if (pos < 10 || pos >= tagEnd) return {};

  const tags: TrackTags = {};
  let iterations = 0;
  while (pos < tagEnd && iterations < MAX_ATOMS) {
    iterations += 1;
    if (bytes[pos] === 0) break;

    let id: string;
    let frameStart: number;
    let frameSize: number;
    if (major === 2) {
      if (pos + 6 > tagEnd) break;
      id = ascii(bytes, pos, 3);
      if (!isFrameId(id)) break;
      frameSize = readU24BE(bytes, pos + 3);
      frameStart = pos + 6;
    } else {
      if (pos + 10 > tagEnd) break;
      id = ascii(bytes, pos, 4);
      if (!isFrameId(id)) break;
      const rawSize = major === 4 ? readSyncSafe(bytes, pos + 4) : readU32BE(bytes, pos + 4);
      if (rawSize <= 0) break;
      frameSize = rawSize;
      frameStart = pos + 10;
      const formatFlags = bytes[pos + 9];
      // v2.3 compression/encryption and v2.4 compression/encryption frames
      // carry non-text payloads we do not decode.
      if (major === 3 && (formatFlags & 0xc0) !== 0) {
        if (frameStart + frameSize > tagEnd) break;
        pos = frameStart + frameSize;
        continue;
      }
      if (major === 4 && (formatFlags & 0x0c) !== 0) {
        if (frameStart + frameSize > tagEnd) break;
        pos = frameStart + frameSize;
        continue;
      }
    }

    if (frameSize <= 0 || frameStart + frameSize > tagEnd) break;
    const frameEnd = frameStart + frameSize;
    const field = ID3V2_FRAMES[id];
    if (field && !tags[field]) {
      const value = decodeId3TextFrame(bytes, frameStart, frameEnd);
      if (value) tags[field] = value;
    }
    pos = frameEnd;
  }

  return tags;
}

// ---------------------------------------------------------------------------
// ID3v1

const ID3V1_GENRES: readonly string[] = [
  "Blues",
  "Classic Rock",
  "Country",
  "Dance",
  "Disco",
  "Funk",
  "Grunge",
  "Hip-Hop",
  "Jazz",
  "Metal",
  "New Age",
  "Oldies",
  "Other",
  "Pop",
  "R&B",
  "Rap",
  "Reggae",
  "Rock",
  "Techno",
  "Industrial",
  "Alternative",
  "Ska",
  "Death Metal",
  "Pranks",
  "Soundtrack",
  "Euro-Techno",
  "Ambient",
  "Trip-Hop",
  "Vocal",
  "Jazz+Funk",
  "Fusion",
  "Trance",
  "Classical",
  "Instrumental",
  "Acid",
  "House",
  "Game",
  "Sound Clip",
  "Gospel",
  "Noise",
  "AlternRock",
  "Bass",
  "Soul",
  "Punk",
  "Space",
  "Meditative",
  "Instrumental Pop",
  "Instrumental Rock",
  "Ethnic",
  "Gothic",
  "Darkwave",
  "Techno-Industrial",
  "Electronic",
  "Pop-Folk",
  "Eurodance",
  "Dream",
  "Southern Rock",
  "Comedy",
  "Cult",
  "Gangsta",
  "Top 40",
  "Christian Rap",
  "Pop/Funk",
  "Jungle",
  "Native American",
  "Cabaret",
  "New Wave",
  "Psychadelic",
  "Rave",
  "Showtunes",
  "Trailer",
  "Lo-Fi",
  "Tribal",
  "Acid Punk",
  "Acid Jazz",
  "Polka",
  "Retro",
  "Musical",
  "Rock & Roll",
  "Hard Rock",
  "Folk",
  "Folk-Rock",
  "National Folk",
  "Swing",
  "Fast Fusion",
  "Bebob",
  "Latin",
  "Revival",
  "Celtic",
  "Bluegrass",
  "Avantgarde",
  "Gothic Rock",
  "Progressive Rock",
  "Psychedelic Rock",
  "Symphonic Rock",
  "Slow Rock",
  "Big Band",
  "Chorus",
  "Easy Listening",
  "Acoustic",
  "Humour",
  "Speech",
  "Chanson",
  "Opera",
  "Chamber Music",
  "Sonata",
  "Symphony",
  "Booty Bass",
  "Primus",
  "Porn Groove",
  "Satire",
  "Slow Jam",
  "Club",
  "Tango",
  "Samba",
  "Folklore",
  "Ballad",
  "Power Ballad",
  "Rhythmic Soul",
  "Freestyle",
  "Duet",
  "Punk Rock",
  "Drum Solo",
  "A capella",
  "Euro-House",
  "Dance Hall",
  "Goa",
  "Drum & Bass",
  "Club-House",
  "Hardcore",
  "Terror",
  "Indie",
  "BritPop",
  "Afro-Punk",
  "Polsk Punk",
  "Beat",
  "Christian Gangsta Rap",
  "Heavy Metal",
  "Black Metal",
  "Crossover",
  "Contemporary Christian",
  "Christian Rock",
  "Merengue",
  "Salsa",
  "Thrash Metal",
  "Anime",
  "Jpop",
  "Synthpop",
];

function cleanId3v1Field(value: string): string {
  return value.replace(/\0+$/g, "").trim();
}

function parseId3v1(bytes: Uint8Array): TrackTags {
  if (bytes.length < ID3V1_BYTES) return {};
  const start = bytes.length - ID3V1_BYTES;
  if (!bytesMatch(bytes, start, "TAG")) return {};
  const title = cleanId3v1Field(decodeLatin1(bytes, start + 3, start + 33));
  const artist = cleanId3v1Field(decodeLatin1(bytes, start + 33, start + 63));
  const album = cleanId3v1Field(decodeLatin1(bytes, start + 63, start + 93));
  const year = cleanId3v1Field(decodeLatin1(bytes, start + 93, start + 97));
  const genreIndex = bytes[start + 127];
  const genre = genreIndex < ID3V1_GENRES.length ? ID3V1_GENRES[genreIndex] : undefined;
  return makeTags({ title, artist, album, year, genre });
}

// ---------------------------------------------------------------------------
// Vorbis comments (shared by FLAC and OGG/Opus)

function parseVorbisComments(bytes: Uint8Array, start: number, end: number): TrackTags {
  const limit = Math.min(bytes.length, end);
  let pos = start;
  if (pos + 4 > limit) return {};
  const vendorLength = readU32LE(bytes, pos);
  pos += 4;
  if (vendorLength > limit - pos) return {};
  pos += vendorLength;
  if (pos + 4 > limit) return {};
  const count = readU32LE(bytes, pos);
  pos += 4;
  if (count > MAX_VORBIS_COMMENTS) return {};

  const fields = new Map<string, string[]>();
  for (let i = 0; i < count; i += 1) {
    if (pos + 4 > limit) break;
    const length = readU32LE(bytes, pos);
    pos += 4;
    if (length > limit - pos) break;
    const raw = decodeUtf8(bytes, pos, pos + length);
    pos += length;
    const eq = raw.indexOf("=");
    if (eq <= 0) continue;
    const key = raw.slice(0, eq).trim().toUpperCase();
    const value = cleanText(raw.slice(eq + 1));
    if (!value) continue;
    const existing = fields.get(key);
    if (existing) existing.push(value);
    else fields.set(key, [value]);
  }

  const pick = (...keys: string[]): string | undefined => {
    for (const key of keys) {
      const values = fields.get(key);
      if (values && values.length > 0) return values.join(", ");
    }
    return undefined;
  };

  return makeTags({
    title: pick("TITLE"),
    artist: pick("ARTIST"),
    album: pick("ALBUM"),
    year: pick("DATE", "YEAR"),
    genre: pick("GENRE"),
  });
}

// ---------------------------------------------------------------------------
// FLAC

function parseFlac(bytes: Uint8Array): TrackTags {
  if (bytes.length < 8 || !bytesMatch(bytes, 0, "fLaC")) return {};
  let pos = 4;
  let guard = 0;
  while (pos + 4 <= bytes.length && guard < MAX_ATOMS) {
    guard += 1;
    const header = bytes[pos];
    const isLast = (header & 0x80) !== 0;
    const type = header & 0x7f;
    const length = readU24BE(bytes, pos + 1);
    const blockStart = pos + 4;
    const declaredEnd = blockStart + length;
    const blockEnd = Math.min(bytes.length, declaredEnd);
    if (type === 4) {
      return parseVorbisComments(bytes, blockStart, blockEnd);
    }
    if (type === 127 || declaredEnd > bytes.length || isLast) break;
    pos = declaredEnd;
  }
  return {};
}

// ---------------------------------------------------------------------------
// OGG / Opus / Vorbis

function parseOgg(bytes: Uint8Array): TrackTags {
  if (bytes.length < 4 || !bytesMatch(bytes, 0, "OggS")) return {};
  let tags: TrackTags = {};

  const opusPos = indexOfString(bytes, "OpusTags", 0);
  if (opusPos >= 0) {
    tags = parseVorbisComments(bytes, opusPos + 8, bytes.length);
  }

  const vorbisHeader = [1, 0x76, 0x6f, 0x72, 0x62, 0x69, 0x73];
  const vorbisPos = indexOfBytes(bytes, vorbisHeader, 0);
  if (vorbisPos >= 0) {
    // 7-byte packet header + 23 bytes of Vorbis identification fields.
    const commentStart = vorbisPos + 30;
    if (commentStart < bytes.length) {
      const vorbisTags = parseVorbisComments(bytes, commentStart, bytes.length);
      tags = mergeTags(tags, vorbisTags);
    }
  }

  return tags;
}

// ---------------------------------------------------------------------------
// MP4 / M4A

interface Mp4AtomInfo {
  type: string;
  contentStart: number;
  contentEnd: number;
}

function forEachAtom(
  bytes: Uint8Array,
  start: number,
  end: number,
  visit: (atom: Mp4AtomInfo) => void | false,
): void {
  const limit = Math.min(bytes.length, end);
  let pos = start;
  let guard = 0;
  while (pos + 8 <= limit && guard < MAX_ATOMS) {
    guard += 1;
    let size = readU32BE(bytes, pos);
    const type = ascii(bytes, pos + 4, 4);
    let headerSize = 8;
    if (size === 1) {
      if (pos + 16 > limit) return;
      const hi = readU32BE(bytes, pos + 8);
      const lo = readU32BE(bytes, pos + 12);
      size = hi * 4294967296 + lo;
      headerSize = 16;
    } else if (size === 0) {
      size = limit - pos;
    }
    if (size < headerSize) return;
    let atomEnd = pos + size;
    let truncated = false;
    if (!Number.isFinite(atomEnd) || atomEnd > limit) {
      atomEnd = limit;
      truncated = true;
    }
    const result = visit({ type, contentStart: pos + headerSize, contentEnd: atomEnd });
    if (result === false || truncated) return;
    pos = atomEnd;
  }
}

const MP4_ITEM_KEYS: Readonly<Record<string, keyof TrackTags>> = {
  "\u00A9nam": "title",
  "\u00A9ART": "artist",
  "\u00A9alb": "album",
  "\u00A9day": "year",
  "\u00A9gen": "genre",
};

function parseMp4Ilst(
  bytes: Uint8Array,
  start: number,
  end: number,
  tags: TrackTags,
): void {
  forEachAtom(bytes, start, end, (item) => {
    const field = MP4_ITEM_KEYS[item.type];
    if (!field || tags[field]) return;
    let found: string | undefined;
    forEachAtom(bytes, item.contentStart, item.contentEnd, (child) => {
      if (found || child.type !== "data") return;
      // `data` payload: 4-byte version/flags/type indicator + 4-byte locale.
      if (child.contentEnd - child.contentStart < 8) return;
      const value = cleanText(decodeUtf8(bytes, child.contentStart + 8, child.contentEnd));
      if (value) found = value;
    });
    if (found) tags[field] = found;
  });
}

function parseMp4Meta(
  bytes: Uint8Array,
  start: number,
  end: number,
  tags: TrackTags,
): void {
  if (end - start < 8) return;
  // ISO BMFF `meta` is a FullBox: skip 4-byte version/flags if present.
  // QuickTime variants omit it, in which case the first 4 bytes are an atom size.
  let childStart = start;
  if (readU32BE(bytes, start) === 0) {
    childStart = start + 4;
  }
  forEachAtom(bytes, childStart, end, (child) => {
    if (child.type === "ilst") parseMp4Ilst(bytes, child.contentStart, child.contentEnd, tags);
  });
}

function parseMp4(bytes: Uint8Array): TrackTags {
  if (bytes.length < 12 || !bytesMatch(bytes, 4, "ftyp")) return {};
  const tags: TrackTags = {};
  forEachAtom(bytes, 0, bytes.length, (atom) => {
    if (atom.type !== "moov") return;
    forEachAtom(bytes, atom.contentStart, atom.contentEnd, (child) => {
      if (child.type === "meta") {
        parseMp4Meta(bytes, child.contentStart, child.contentEnd, tags);
      } else if (child.type === "udta") {
        forEachAtom(bytes, child.contentStart, child.contentEnd, (udtaChild) => {
          if (udtaChild.type === "meta") {
            parseMp4Meta(bytes, udtaChild.contentStart, udtaChild.contentEnd, tags);
          } else if (udtaChild.type === "ilst") {
            parseMp4Ilst(bytes, udtaChild.contentStart, udtaChild.contentEnd, tags);
          }
        });
      } else if (child.type === "ilst") {
        parseMp4Ilst(bytes, child.contentStart, child.contentEnd, tags);
      }
    });
  });
  return tags;
}

// ---------------------------------------------------------------------------
// WAV RIFF INFO

const WAV_INFO_KEYS: Readonly<Record<string, keyof TrackTags>> = {
  INAM: "title",
  IART: "artist",
  IPRD: "album",
  ICRD: "year",
  IGNR: "genre",
};

function parseWavInfo(
  bytes: Uint8Array,
  start: number,
  end: number,
  tags: TrackTags,
): void {
  let pos = start;
  let guard = 0;
  while (pos + 8 <= end && guard < MAX_ATOMS) {
    guard += 1;
    const id = ascii(bytes, pos, 4);
    const size = readU32LE(bytes, pos + 4);
    const dataStart = pos + 8;
    const declaredEnd = dataStart + size;
    const dataEnd = Math.min(end, declaredEnd);
    const field = WAV_INFO_KEYS[id];
    if (field && !tags[field]) {
      const value = cleanText(decodeUtf8(bytes, dataStart, dataEnd));
      if (value) tags[field] = value;
    }
    if (declaredEnd > end) break;
    pos = dataStart + size + (size & 1);
  }
}

function parseWav(bytes: Uint8Array): TrackTags {
  if (bytes.length < 12 || !bytesMatch(bytes, 0, "RIFF") || !bytesMatch(bytes, 8, "WAVE")) {
    return {};
  }
  const tags: TrackTags = {};
  let pos = 12;
  let guard = 0;
  while (pos + 8 <= bytes.length && guard < MAX_ATOMS) {
    guard += 1;
    const id = ascii(bytes, pos, 4);
    const size = readU32LE(bytes, pos + 4);
    const dataStart = pos + 8;
    const declaredEnd = dataStart + size;
    const dataEnd = Math.min(bytes.length, declaredEnd);
    if (id === "LIST" && dataEnd - dataStart >= 4 && bytesMatch(bytes, dataStart, "INFO")) {
      parseWavInfo(bytes, dataStart + 4, dataEnd, tags);
    }
    if (declaredEnd > bytes.length) break;
    pos = dataStart + size + (size & 1);
  }
  return tags;
}

// ---------------------------------------------------------------------------
// Public API

export function parseAudioMetadata(bytes: Uint8Array, mimeType?: string): TrackTags {
  if (!(bytes instanceof Uint8Array) || bytes.length < 4) return {};
  try {
    if (bytesMatch(bytes, 0, "ID3")) {
      const v2 = parseId3v2(bytes) ?? {};
      return mergeTags(v2, parseId3v1(bytes));
    }
    if (bytesMatch(bytes, 0, "fLaC")) {
      return mergeTags(parseFlac(bytes), parseId3v1(bytes));
    }
    if (bytesMatch(bytes, 0, "OggS")) {
      return mergeTags(parseOgg(bytes), parseId3v1(bytes));
    }
    if (bytesMatch(bytes, 4, "ftyp")) {
      return mergeTags(parseMp4(bytes), parseId3v1(bytes));
    }
    if (bytesMatch(bytes, 0, "RIFF") && bytesMatch(bytes, 8, "WAVE")) {
      return parseWav(bytes);
    }

    // Fall back to the MIME hint when the container magic wasn't enough.
    const hint = (mimeType ?? "").toLowerCase();
    if (hint.includes("ogg") || hint.includes("opus") || hint.includes("vorbis")) {
      const tags = parseOgg(bytes);
      if (hasAnyTag(tags)) return tags;
    }
    if (hint.includes("flac")) {
      const tags = parseFlac(bytes);
      if (hasAnyTag(tags)) return tags;
    }
    if (hint.includes("wav") || hint.includes("wave")) {
      const tags = parseWav(bytes);
      if (hasAnyTag(tags)) return tags;
    }
    return parseId3v1(bytes);
  } catch {
    // Malformed input must never break adding a file.
    return {};
  }
}

async function readId3v1Tail(file: File): Promise<TrackTags> {
  if (file.size < ID3V1_BYTES) return {};
  try {
    const tail = await file.slice(file.size - ID3V1_BYTES, file.size).arrayBuffer();
    return parseId3v1(new Uint8Array(tail));
  } catch {
    return {};
  }
}

/** Read tags from a File using bounded head/tail slices (never the full file). */
export async function readFileMetadata(file: File): Promise<TrackTags> {
  try {
    if (!file || file.size <= 0) return {};
    const headSize = Math.min(file.size, HEAD_SLICE_BYTES);
    const headBuffer = await file.slice(0, headSize).arrayBuffer();
    const head = new Uint8Array(headBuffer);
    let tags = parseAudioMetadata(head, file.type);

    if (file.size > headSize) {
      const looksLikeOtherContainer =
        bytesMatch(head, 0, "fLaC") ||
        bytesMatch(head, 0, "OggS") ||
        (bytesMatch(head, 0, "RIFF") && bytesMatch(head, 8, "WAVE")) ||
        bytesMatch(head, 4, "ftyp");
      if (!looksLikeOtherContainer) {
        const tailTags = await readId3v1Tail(file);
        tags = mergeTags(tags, tailTags);
      }
    }
    return tags;
  } catch {
    return {};
  }
}
