import test from "node:test";
import assert from "node:assert/strict";

import { parseAudioMetadata, readFileMetadata, type TrackTags } from "./metadata.ts";

// ---------------------------------------------------------------------------
// Test helpers

type Bytes = Uint8Array<ArrayBuffer>;

function concat(...parts: Uint8Array[]): Bytes {
  let total = 0;
  for (const part of parts) total += part.length;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

function asciiBytes(text: string): Bytes {
  const out = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i += 1) {
    out[i] = text.charCodeAt(i) & 0xff;
  }
  return out;
}

function utf8(text: string): Bytes {
  return new TextEncoder().encode(text);
}

function utf16le(text: string, bom = true): Bytes {
  const out = new Uint8Array(text.length * 2 + (bom ? 2 : 0));
  let offset = 0;
  if (bom) {
    out[0] = 0xff;
    out[1] = 0xfe;
    offset = 2;
  }
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    out[offset] = code & 0xff;
    out[offset + 1] = (code >> 8) & 0xff;
    offset += 2;
  }
  return out;
}

function utf16be(text: string): Bytes {
  const out = new Uint8Array(text.length * 2);
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    out[i * 2] = (code >> 8) & 0xff;
    out[i * 2 + 1] = code & 0xff;
  }
  return out;
}

function u32be(value: number): Bytes {
  return new Uint8Array([
    (value >>> 24) & 0xff,
    (value >>> 16) & 0xff,
    (value >>> 8) & 0xff,
    value & 0xff,
  ]);
}

function u32le(value: number): Bytes {
  return new Uint8Array([
    value & 0xff,
    (value >>> 8) & 0xff,
    (value >>> 16) & 0xff,
    (value >>> 24) & 0xff,
  ]);
}

function syncsafe(value: number): Bytes {
  return new Uint8Array([
    (value >>> 21) & 0x7f,
    (value >>> 14) & 0x7f,
    (value >>> 7) & 0x7f,
    value & 0x7f,
  ]);
}

function id3Frame(
  id: string,
  body: Uint8Array,
  version: 3 | 4 = 3,
): Bytes {
  return concat(
    asciiBytes(id),
    version === 4 ? syncsafe(body.length) : u32be(body.length),
    new Uint8Array([0, 0]),
    body,
  );
}

function id3v2Frame22(id: string, body: Uint8Array): Bytes {
  const size = body.length;
  return concat(asciiBytes(id), new Uint8Array([(size >> 16) & 0xff, (size >> 8) & 0xff, size & 0xff]), body);
}

function id3Tag(
  version: 2 | 3 | 4,
  frames: Uint8Array[],
  options: { flags?: number; bodyPrefix?: Uint8Array } = {},
): Bytes {
  const body = concat(options.bodyPrefix ?? new Uint8Array(0), ...frames);
  const header = new Uint8Array(10);
  header.set(asciiBytes("ID3"), 0);
  header[3] = version;
  header[4] = 0;
  header[5] = options.flags ?? 0;
  header.set(syncsafe(body.length), 6);
  return concat(header, body);
}

function id3v1Block(input: {
  title?: string;
  artist?: string;
  album?: string;
  year?: string;
  genre?: number;
}): Bytes {
  const block = new Uint8Array(128);
  block.set(asciiBytes("TAG"), 0);
  const writeField = (offset: number, width: number, value: string | undefined) => {
    const bytes = asciiBytes(value ?? "");
    block.set(bytes.subarray(0, width), offset);
  };
  writeField(3, 30, input.title);
  writeField(33, 30, input.artist);
  writeField(63, 30, input.album);
  writeField(93, 4, input.year);
  block[127] = input.genre ?? 255;
  return block;
}

function vorbisCommentBlock(comments: string[], vendor = "test-vendor"): Bytes {
  const vendorBytes = utf8(vendor);
  const parts: Uint8Array[] = [
    u32le(vendorBytes.length),
    vendorBytes,
    u32le(comments.length),
  ];
  for (const comment of comments) {
    const bytes = utf8(comment);
    parts.push(u32le(bytes.length), bytes);
  }
  return concat(...parts);
}

function flacBlock(type: number, payload: Uint8Array, last: boolean): Bytes {
  const header = new Uint8Array(4);
  header[0] = (last ? 0x80 : 0) | (type & 0x7f);
  header[1] = (payload.length >> 16) & 0xff;
  header[2] = (payload.length >> 8) & 0xff;
  header[3] = payload.length & 0xff;
  return concat(header, payload);
}

function mp4Atom(type: string, ...children: Uint8Array[]): Bytes {
  const payload = concat(...children);
  return concat(u32be(8 + payload.length), asciiBytes(type), payload);
}

function mp4DataAtom(text: string): Bytes {
  // 4-byte type indicator (1 = UTF-8) + 4-byte locale + text.
  return mp4Atom("data", u32be(1), u32be(0), utf8(text));
}

function wavChunk(id: string, payload: Uint8Array): Bytes {
  const pad = payload.length % 2 === 1 ? new Uint8Array([0]) : new Uint8Array(0);
  return concat(asciiBytes(id), u32le(payload.length), payload, pad);
}

// ---------------------------------------------------------------------------
// ID3v2

test("parseAudioMetadata reads ID3v2.3 text frames across encodings", () => {
  const tag = id3Tag(3, [
    id3Frame("TIT2", concat(new Uint8Array([3]), utf8("Tag Title"))),
    id3Frame("TPE1", concat(new Uint8Array([1]), utf16le("Tag Artist"))),
    id3Frame("TALB", concat(new Uint8Array([0]), asciiBytes("Caf\xe9 Album"))),
    id3Frame("TYER", concat(new Uint8Array([0]), asciiBytes("1999"))),
    id3Frame("TCON", concat(new Uint8Array([2]), utf16be("Jazz"))),
    new Uint8Array(16), // padding
  ]);
  assert.deepEqual(parseAudioMetadata(tag), {
    title: "Tag Title",
    artist: "Tag Artist",
    album: "Café Album",
    year: "1999",
    genre: "Jazz",
  });
});

test("parseAudioMetadata reads ID3v2.4 syncsafe frames, TDRC and multi-values", () => {
  const longTitle = "A".repeat(150);
  const tag = id3Tag(4, [
    id3Frame("TIT2", concat(new Uint8Array([3]), utf8(longTitle)), 4),
    id3Frame("TPE1", concat(new Uint8Array([3]), utf8("Artist One\0Artist Two")), 4),
    id3Frame("TALB", concat(new Uint8Array([3]), utf8("Album 4")), 4),
    id3Frame("TDRC", concat(new Uint8Array([3]), utf8("2024-05-01")), 4),
    id3Frame("TCON", concat(new Uint8Array([3]), utf8("Electronic\0House")), 4),
  ]);
  assert.deepEqual(parseAudioMetadata(tag), {
    title: longTitle,
    artist: "Artist One, Artist Two",
    album: "Album 4",
    year: "2024-05-01",
    genre: "Electronic, House",
  });
});

test("parseAudioMetadata skips unknown frames and extended headers", () => {
  const v23Ext = concat(u32be(6), new Uint8Array(6));
  const v23 = id3Tag(
    3,
    [
      id3Frame("XXXX", concat(new Uint8Array([0]), asciiBytes("garbage"))),
      id3Frame("TIT2", concat(new Uint8Array([3]), utf8("Ext 3"))),
    ],
    { flags: 0x40, bodyPrefix: v23Ext },
  );
  assert.deepEqual(parseAudioMetadata(v23), { title: "Ext 3" });

  const v24Ext = concat(syncsafe(6), new Uint8Array([1, 0]));
  const v24 = id3Tag(
    4,
    [id3Frame("TIT2", concat(new Uint8Array([3]), utf8("Ext 4")), 4)],
    { flags: 0x40, bodyPrefix: v24Ext },
  );
  assert.deepEqual(parseAudioMetadata(v24), { title: "Ext 4" });
});

test("parseAudioMetadata reads ID3v2.2 short frames", () => {
  const tag = id3Tag(2, [
    id3v2Frame22("TT2", concat(new Uint8Array([0]), asciiBytes("Old Title"))),
    id3v2Frame22("TP1", concat(new Uint8Array([0]), asciiBytes("Old Artist"))),
    id3v2Frame22("TAL", concat(new Uint8Array([0]), asciiBytes("Old Album"))),
    id3v2Frame22("TYE", concat(new Uint8Array([0]), asciiBytes("1985"))),
    id3v2Frame22("TCO", concat(new Uint8Array([0]), asciiBytes("Rock"))),
  ]);
  assert.deepEqual(parseAudioMetadata(tag), {
    title: "Old Title",
    artist: "Old Artist",
    album: "Old Album",
    year: "1985",
    genre: "Rock",
  });
});

test("parseAudioMetadata reads UTF-16BE BOM and raw UTF-16LE without BOM", () => {
  const tag = id3Tag(3, [
    id3Frame("TIT2", concat(new Uint8Array([1, 0xfe, 0xff]), utf16be("BE Title"))),
    id3Frame("TPE1", concat(new Uint8Array([1]), utf16le("LE Artist", false))),
  ]);
  assert.deepEqual(parseAudioMetadata(tag), {
    title: "BE Title",
    artist: "LE Artist",
  });
});

// ---------------------------------------------------------------------------
// ID3v1

test("parseAudioMetadata reads ID3v1 tags with genre mapping", () => {
  const bytes = concat(
    new Uint8Array([0xff, 0xfb, 0x90, 0x64]),
    id3v1Block({
      title: "V1 Title",
      artist: "V1 Artist",
      album: "V1 Album",
      year: "1994",
      genre: 17,
    }),
  );
  assert.deepEqual(parseAudioMetadata(bytes), {
    title: "V1 Title",
    artist: "V1 Artist",
    album: "V1 Album",
    year: "1994",
    genre: "Rock",
  });
});

test("parseAudioMetadata merges ID3v1 tail as fallback for missing ID3v2 fields", () => {
  const id3 = id3Tag(3, [id3Frame("TIT2", concat(new Uint8Array([3]), utf8("V2 Title")))]);
  const bytes = concat(
    id3,
    new Uint8Array(64),
    id3v1Block({
      title: "V1 Title",
      artist: "V1 Artist",
      album: "V1 Album",
      year: "2001",
      genre: 13,
    }),
  );
  assert.deepEqual(parseAudioMetadata(bytes), {
    title: "V2 Title",
    artist: "V1 Artist",
    album: "V1 Album",
    year: "2001",
    genre: "Pop",
  });
});

// ---------------------------------------------------------------------------
// FLAC / OGG

test("parseAudioMetadata reads FLAC Vorbis comments", () => {
  const flac = concat(
    asciiBytes("fLaC"),
    flacBlock(0, new Uint8Array(34), false),
    flacBlock(
      4,
      vorbisCommentBlock([
        "TITLE=Flac Song",
        "ARTIST=Flac Artist",
        "ALBUM=Flac Album",
        "DATE=2016",
        "GENRE=Ambient",
      ]),
      true,
    ),
  );
  assert.deepEqual(parseAudioMetadata(flac), {
    title: "Flac Song",
    artist: "Flac Artist",
    album: "Flac Album",
    year: "2016",
    genre: "Ambient",
  });
});

test("parseAudioMetadata reads OGG OpusTags comments", () => {
  const opus = concat(
    asciiBytes("OggS"),
    new Uint8Array(20),
    asciiBytes("OpusHead"),
    new Uint8Array(11),
    asciiBytes("OpusTags"),
    vorbisCommentBlock([
      "TITLE=Opus Song",
      "ARTIST=Opus Artist",
      "ALBUM=Opus Album",
      "DATE=2020",
      "GENRE=Electronic",
    ]),
  );
  assert.deepEqual(parseAudioMetadata(opus), {
    title: "Opus Song",
    artist: "Opus Artist",
    album: "Opus Album",
    year: "2020",
    genre: "Electronic",
  });
});

test("parseAudioMetadata reads OGG Vorbis comments", () => {
  const vorbis = concat(
    asciiBytes("OggS"),
    new Uint8Array(12),
    new Uint8Array([1]),
    asciiBytes("vorbis"),
    // 23 bytes of identification header fields before the comment block.
    new Uint8Array(23),
    vorbisCommentBlock([
      "TITLE=Vorbis Song",
      "ARTIST=Vorbis Artist",
      "ALBUM=Vorbis Album",
      "YEAR=1998",
      "GENRE=Rock",
    ]),
  );
  assert.deepEqual(parseAudioMetadata(vorbis), {
    title: "Vorbis Song",
    artist: "Vorbis Artist",
    album: "Vorbis Album",
    year: "1998",
    genre: "Rock",
  });
});

// ---------------------------------------------------------------------------
// MP4 / WAV

test("parseAudioMetadata reads MP4 moov/udta/meta/ilst tags", () => {
  const ilst = mp4Atom(
    "ilst",
    mp4Atom("\u00A9nam", mp4DataAtom("M4A Song")),
    mp4Atom("\u00A9ART", mp4DataAtom("M4A Artist")),
    mp4Atom("\u00A9alb", mp4DataAtom("M4A Album")),
    mp4Atom("\u00A9day", mp4DataAtom("2022")),
    mp4Atom("\u00A9gen", mp4DataAtom("Pop")),
  );
  const meta = mp4Atom("meta", u32be(0), ilst);
  const moov = mp4Atom("moov", mp4Atom("udta", meta));
  const ftyp = mp4Atom("ftyp", asciiBytes("M4A "), u32be(0), asciiBytes("M4A "));
  assert.deepEqual(parseAudioMetadata(concat(ftyp, moov)), {
    title: "M4A Song",
    artist: "M4A Artist",
    album: "M4A Album",
    year: "2022",
    genre: "Pop",
  });
});

test("parseAudioMetadata reads WAV RIFF INFO chunks", () => {
  const info = concat(
    asciiBytes("INFO"),
    wavChunk("INAM", concat(utf8("Wav Song"), new Uint8Array([0]))),
    wavChunk("IART", utf8("Wav Artist\0")),
    wavChunk("IPRD", utf8("Wav Album")),
    wavChunk("ICRD", utf8("2005")),
    wavChunk("IGNR", utf8("Jazz")),
  );
  const body = concat(
    asciiBytes("WAVE"),
    wavChunk("fmt ", new Uint8Array(16)),
    wavChunk("LIST", info),
  );
  const wav = concat(asciiBytes("RIFF"), u32le(body.length), body);
  assert.deepEqual(parseAudioMetadata(wav), {
    title: "Wav Song",
    artist: "Wav Artist",
    album: "Wav Album",
    year: "2005",
    genre: "Jazz",
  });
});

// ---------------------------------------------------------------------------
// Robustness

test("parseAudioMetadata handles malformed and truncated inputs safely", () => {
  const cases: Uint8Array[] = [
    new Uint8Array(0),
    new Uint8Array([1, 2, 3]),
    asciiBytes("random junk data that is not audio"),
    asciiBytes("ID3"),
    concat(asciiBytes("ID3"), new Uint8Array([4, 0, 0, 0, 0, 0, 0])),
    concat(asciiBytes("ID3"), new Uint8Array([3, 0, 0, 0, 0, 10, 0]), asciiBytes("TIT2")),
    concat(asciiBytes("ID3"), new Uint8Array([3, 0, 0, 0, 0, 0, 0x7f, 0x7f, 0x7f]), asciiBytes("TIT2")),
    concat(asciiBytes("fLaC"), new Uint8Array([0x84, 0x7f, 0xff, 0xff])),
    concat(asciiBytes("OggS"), asciiBytes("OpusTags"), new Uint8Array([0xff, 0xff, 0xff, 0xff])),
    concat(asciiBytes("RIFF"), u32le(4), asciiBytes("WAVE"), asciiBytes("LIST"), new Uint8Array([0xff, 0xff, 0xff, 0xff])),
    mp4Atom("ftyp", asciiBytes("M4A ")),
    concat(mp4Atom("ftyp", asciiBytes("M4A ")), new Uint8Array([0xff, 0xff, 0xff, 0xff]), asciiBytes("moov")),
  ];
  for (const input of cases) {
    const result: TrackTags = parseAudioMetadata(input);
    assert.equal(typeof result, "object");
    assert.equal(Array.isArray(result), false);
  }
  assert.deepEqual(parseAudioMetadata(new Uint8Array(0)), {});
  assert.deepEqual(parseAudioMetadata(asciiBytes("random junk data")), {});
  assert.deepEqual(parseAudioMetadata(cases[4]), {});
});

test("parseAudioMetadata does not throw on truncated head slices of valid files", () => {
  const id3 = id3Tag(3, [
    id3Frame("TIT2", concat(new Uint8Array([3]), utf8("Truncated Title"))),
    id3Frame("TPE1", concat(new Uint8Array([3]), utf8("Truncated Artist"))),
  ]);
  for (let length = 0; length < id3.length; length += 1) {
    const partial = id3.subarray(0, length);
    assert.doesNotThrow(() => parseAudioMetadata(partial));
  }

  const flac = concat(
    asciiBytes("fLaC"),
    flacBlock(4, vorbisCommentBlock(["TITLE=Cut", "ARTIST=Off"]), true),
  );
  for (let length = 0; length < flac.length; length += 1) {
    assert.doesNotThrow(() => parseAudioMetadata(flac.subarray(0, length)));
  }
});

// ---------------------------------------------------------------------------
// File helper

test("readFileMetadata reads small files and ID3v1 tails from large files", async () => {
  const small = new File(
    [id3Tag(3, [id3Frame("TIT2", concat(new Uint8Array([3]), utf8("Small Song")))])],
    "small.mp3",
    { type: "audio/mpeg", lastModified: 1700000000000 },
  );
  assert.deepEqual(await readFileMetadata(small), { title: "Small Song" });

  const oneMb = 1024 * 1024;
  const id3 = id3Tag(3, [id3Frame("TIT2", concat(new Uint8Array([3]), utf8("Big Title")))]);
  const body = new Uint8Array(oneMb - id3.length);
  const large = new File(
    [
      id3,
      body,
      id3v1Block({
        title: "Ignored V1 Title",
        artist: "V1 Artist",
        album: "V1 Album",
        year: "2003",
        genre: 17,
      }),
    ],
    "large.mp3",
    { type: "audio/mpeg", lastModified: 1700000000000 },
  );
  assert.deepEqual(await readFileMetadata(large), {
    title: "Big Title",
    artist: "V1 Artist",
    album: "V1 Album",
    year: "2003",
    genre: "Rock",
  });
});

test("readFileMetadata returns an empty object for empty or unreadable files", async () => {
  const empty = new File([], "empty.mp3", { type: "audio/mpeg" });
  assert.deepEqual(await readFileMetadata(empty), {});
});
