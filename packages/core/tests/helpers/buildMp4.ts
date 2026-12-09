import { Buffer } from "node:buffer";

/** One run of bytes inside an `mdat`: a chunk of some track. */
export type Mp4Piece = {
  /** Name the tracks use to refer to this chunk. */
  readonly key: string;
  /** The chunk's bytes. */
  readonly bytes: Uint8Array;
  /** Sizes of the samples in the chunk; one sample spanning the chunk when omitted. */
  readonly sampleSizes?: readonly number[];
};

/** One `mdat` atom of a synthetic file. */
export type Mp4Mdat = {
  /** Chunks stored in this `mdat`, in order. */
  readonly pieces: readonly Mp4Piece[];
  /** Header form: 32-bit size (default), 64-bit `largesize`, or size 0 ("to the end of the file"). */
  readonly form?: "large" | "toEnd";
};

/** One track of a synthetic file. */
export type Mp4TrackSpec = {
  /** `track_ID`. */
  readonly id: number;
  /** Handler type (`soun`, `text`, `vide`). */
  readonly handler: string;
  /** Type of the single sample entry (`mp4a`, `text`, `jpeg`). */
  readonly entry: string;
  /** Keys of the track's chunks, in order. */
  readonly chunks: readonly string[];
  /** Duration of each sample in ticks; 1 each when omitted. */
  readonly durations?: readonly number[];
  /** Ticks per second (`mdhd`); 1000 when omitted. */
  readonly timescale?: number;
  /** Boxes to put inside a `tref`; no `tref` when omitted. */
  readonly tref?: Uint8Array;
  /** A complete `edts` atom to put after `tkhd`. */
  readonly edts?: Uint8Array;
  /** Write the chunk offsets as `co64`. */
  readonly wideOffsets?: boolean;
};

/** Description of a synthetic MP4 file. */
export type Mp4Spec = {
  /** Top-level atoms after `ftyp`, in order: `"moov"`, an `mdat`, or raw atom bytes. */
  readonly layout: ReadonlyArray<"moov" | Mp4Mdat | Uint8Array>;
  /** Tracks, in `moov` order. */
  readonly tracks: readonly Mp4TrackSpec[];
  /** `next_track_ID`; one above the largest track ID when omitted. */
  readonly nextTrackId?: number;
  /** A complete `udta` atom; none when omitted. */
  readonly udta?: Uint8Array;
  /** Ticks per second of the movie (`mvhd`); 600 when omitted. */
  readonly movieTimescale?: number;
  /** `mvhd` version; 0 when omitted. */
  readonly mvhdVersion?: 0 | 1;
  /** Creation / modification time written to `mvhd`; 0 when omitted. */
  readonly movieTime?: number;
};

/** A synthetic MP4 file and where its chunks ended up. */
export type BuiltMp4 = {
  /** The file bytes. */
  readonly bytes: Uint8Array;
  /** Absolute offset of each chunk, by key. */
  readonly offsets: Readonly<Record<string, number>>;
};

/**
 * Build a single atom (`size + type + payload`).
 *
 * @param type - 4-character atom type (Latin-1).
 * @param parts - Payload, concatenated.
 * @returns The encoded box including its 8-byte header.
 */
export const atom = (type: string, ...parts: Uint8Array[]): Buffer => {
  const payload = Buffer.concat(parts);
  const head = Buffer.alloc(8);
  head.writeUInt32BE(8 + payload.length, 0);
  head.write(type, 4, 4, "latin1");
  return Buffer.concat([head, payload]);
};

/**
 * Encode big-endian u32 values.
 *
 * @param values - Values to encode.
 * @returns The values, four bytes each.
 */
export const u32 = (...values: number[]): Buffer => {
  const out = Buffer.alloc(values.length * 4);
  values.forEach((value, index) => {
    out.writeUInt32BE(value, index * 4);
  });

  return out;
};

/**
 * Build the `mdat` header for a payload of the given length.
 *
 * @param form - Header form.
 * @param payloadLength - Length of the payload that follows.
 * @returns The 8- or 16-byte header.
 */
const mdatHeader = (form: Mp4Mdat["form"], payloadLength: number): Buffer => {
  if (form === "large") {
    const head = Buffer.alloc(16);
    head.writeUInt32BE(1, 0);
    head.write("mdat", 4, 4, "latin1");
    head.writeBigUInt64BE(BigInt(16 + payloadLength), 8);
    return head;
  }

  const head = Buffer.alloc(8);
  head.writeUInt32BE(form === "toEnd" ? 0 : 8 + payloadLength, 0);
  head.write("mdat", 4, 4, "latin1");
  return head;
};

/** Arguments for {@link buildTrak}. */
type TrakArgs = {
  /** The track to build. */
  readonly track: Mp4TrackSpec;
  /** Every chunk of the file, by key. */
  readonly pieces: ReadonlyMap<string, Mp4Piece>;
  /** Absolute offset of each chunk, by key. */
  readonly offsets: Readonly<Record<string, number>>;
};

/**
 * Build one `trak` with a real sample table: one `stsc` entry and one chunk
 * offset per chunk.
 *
 * @returns The complete `trak` atom.
 */
const buildTrak = ({ track, pieces, offsets }: TrakArgs): Buffer => {
  const chunks = track.chunks.map((key) => {
    const piece = pieces.get(key);
    if (piece === undefined) {
      throw new Error(`buildMp4: track ${track.id} refers to unknown chunk "${key}"`);
    }

    return { piece, sizes: piece.sampleSizes ?? [piece.bytes.length], offset: offsets[key] ?? 0 };
  });
  const sizes = chunks.flatMap((chunk) => chunk.sizes);
  const durations = track.durations ?? sizes.map(() => 1);

  const stsd = atom("stsd", u32(0, 1), atom(track.entry, Buffer.from([0, 0, 0, 0, 0, 0, 0, 1])));
  const stts = atom("stts", u32(0, durations.length, ...durations.flatMap((ticks) => [1, ticks])));
  const stsc = atom(
    "stsc",
    u32(0, chunks.length, ...chunks.flatMap((chunk, index) => [index + 1, chunk.sizes.length, 1])),
  );
  const stsz = atom("stsz", u32(0, 0, sizes.length, ...sizes));
  const chunkOffsets = chunks.map((chunk) => chunk.offset);
  const stco =
    track.wideOffsets === true
      ? atom("co64", u32(0, chunkOffsets.length, ...chunkOffsets.flatMap((offset) => [0, offset])))
      : atom("stco", u32(0, chunkOffsets.length, ...chunkOffsets));

  const total = durations.reduce((sum, ticks) => sum + ticks, 0);
  const tkhd = atom("tkhd", u32(0, 0, 0, track.id, 0, total), Buffer.alloc(60));
  const mdhd = atom("mdhd", u32(0, 0, 0, track.timescale ?? 1000, total, 0));
  const hdlr = atom("hdlr", u32(0, 0), Buffer.from(track.handler, "latin1"), Buffer.alloc(13));
  const minf = atom("minf", atom("stbl", stsd, stts, stsc, stsz, stco));
  return atom(
    "trak",
    tkhd,
    track.edts ?? Buffer.alloc(0),
    track.tref === undefined ? Buffer.alloc(0) : atom("tref", track.tref),
    atom("mdia", mdhd, hdlr, minf),
  );
};

/**
 * Build the `mvhd` atom.
 *
 * @param spec - File description.
 * @returns The complete `mvhd` atom (version 0: 108 bytes, version 1: 120 bytes).
 */
const buildMvhd = (spec: Mp4Spec): Buffer => {
  const nextTrackId = spec.nextTrackId ?? Math.max(0, ...spec.tracks.map((track) => track.id)) + 1;
  const time = spec.movieTime ?? 0;
  const head =
    spec.mvhdVersion === 1
      ? u32(0x0100_0000, 0, time, 0, time, spec.movieTimescale ?? 600, 0, 0)
      : u32(0, time, time, spec.movieTimescale ?? 600, 0);
  return atom("mvhd", head, Buffer.alloc(76), u32(nextTrackId));
};

/**
 * Build a synthetic MP4 file with real sample tables, for tests that need a
 * layout no fixture has (several `mdat`s, interleaved chunks, an extended
 * `mdat` size, …).
 *
 * The size of `moov` does not depend on the chunk offsets, so it is built
 * once to learn where everything lies and once more with the real offsets.
 *
 * @param spec - File description.
 * @returns The file bytes and the absolute offset of every chunk.
 */
export const buildMp4 = (spec: Mp4Spec): BuiltMp4 => {
  const ftyp = atom("ftyp", Buffer.from("M4A \0\0\0\0isommp42", "latin1"));
  const pieces = new Map(
    spec.layout.flatMap((item) =>
      item === "moov" || item instanceof Uint8Array
        ? []
        : item.pieces.map((piece) => [piece.key, piece] as const),
    ),
  );

  /** Build `moov` from the offsets known so far. */
  const buildMoov = (offsets: Readonly<Record<string, number>>): Buffer =>
    atom(
      "moov",
      buildMvhd(spec),
      ...spec.tracks.map((track) => buildTrak({ track, pieces, offsets })),
      spec.udta ?? Buffer.alloc(0),
    );

  /** Lay the file out with the given `moov`, recording where each chunk lies. */
  const assemble = (moov: Buffer): BuiltMp4 => {
    const offsets: Record<string, number> = {};
    const parts: Uint8Array[] = [ftyp];
    let pos = ftyp.length;
    for (const item of spec.layout) {
      if (item === "moov" || item instanceof Uint8Array) {
        const bytes = item === "moov" ? moov : item;
        parts.push(bytes);
        pos += bytes.length;
        continue;
      }

      const payloadLength = item.pieces.reduce((sum, piece) => sum + piece.bytes.length, 0);
      const head = mdatHeader(item.form, payloadLength);
      parts.push(head);
      pos += head.length;
      for (const piece of item.pieces) {
        offsets[piece.key] = pos;
        parts.push(piece.bytes);
        pos += piece.bytes.length;
      }
    }

    return { bytes: new Uint8Array(Buffer.concat(parts)), offsets };
  };

  return assemble(buildMoov(assemble(buildMoov({})).offsets));
};
