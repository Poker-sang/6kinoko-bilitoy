"""Partition the Emscripten preload file without changing any packed bytes."""
from collections import Counter
import json
import lzma
import struct
import zlib

# Do not delay the opening, world 1, first level or short timed cues.
EARLY = set("title op wd1 st1 switch gameover dead clwd clst 8head".split())
# One background request at a time, in likely play order. A live request
# always takes priority over this order.
ORDER = "boss1 wd2 st2 wd3 st3 sta boss2 wd4 st4 wd5 st5 stb wd6 st6 wd7 st7 stc wd8 st8 boss3 wd9 ed".split()
PART = 2 * 1024 * 1024

def check(condition, text):
    if not condition:
        raise ValueError(text)

def expand(payload, expected, prop=93):
    # Same K6PACK04 directory encoding as pack/packed_file_service.cpp.
    decoder = lzma.LZMADecompressor(format=lzma.FORMAT_RAW, filters=[{
        "id": lzma.FILTER_LZMA1, "dict_size": 131072,
        "lc": prop % 9, "lp": prop // 9 % 5, "pb": prop // 45}])
    result = decoder.decompress(payload, max_length=expected + 1)
    check(decoder.eof and not decoder.unused_data and len(result) == expected, "Invalid directory")
    return result

def music_ranges(data):
    check(data[:8] == b"K6PACK04", "Expected /6kinoko.bin at the start of kinoko.data")
    header = struct.unpack_from("<10I", data, 8)
    counts, extra, packed, crc = header[4:7], *header[7:]
    start = 48 + packed + extra
    check(start <= len(data) and max(counts) <= 65536 and min(counts) > 0, "Invalid K6PACK04 header")
    check(zlib.crc32(data[48:start], zlib.crc32(data[:44])) == crc, "Invalid directory checksum")
    rows = list(struct.iter_unpack("<6I", expand(data[48:48+packed], 24 * sum(counts))))
    # Many OGG files share the same Vorbis header. Keep every shared page
    # in the initial download, even when its first reference is a late song.
    uses = Counter(row[1] for row in rows)
    songs = {}
    pos = 0
    for count in counts:
        table = rows[pos:pos+count]
        pos += count
        raw, address, size, _, method, _ = table[0]
        check(method & 255 == 6 and raw <= 131072, "Unsupported archive directory")
        directory = expand(data[start+address:start+address+size], raw, method >> 8 & 255)
        entries, length = struct.unpack_from("<HI", directory)
        check(length == len(directory) - 6, "Bad asset index length")
        index = 6
        for _ in range(entries):
            offset, length, n = struct.unpack_from("<IIB", directory, index)
            index += 9
            path = directory[index:index+n].lower().replace(b"\\", b"/")
            index += n
            if not path.startswith(b"data/bgm/") or not path.endswith(b".ogg"):
                continue
            name = path[9:-4].decode("ascii")
            pages = [row for row in table if row[5] == offset]
            check(sum(row[0] for row in pages) == length and name not in songs, "Unexpected music layout")
            spans = []
            for _, address, size, _, _, _ in pages:
                if uses[address] != 1:
                    continue
                at = start + address
                if spans and spans[-1][0] + spans[-1][1] == at:
                    spans[-1][1] += size
                else:
                    spans.append([at, size])
            songs[name] = spans
        check(index == len(directory), "Truncated archive directory")
    check(set(songs) == EARLY | set(ORDER) and all(songs.values()), "Review changed music list")
    return {name: songs[name] for name in ORDER}

def partition(data, wasm, wasm_url, emit):
    songs = music_ranges(data)
    # Cut up only the wire representation. Exact offsets still refer to
    # the original immutable archive, followed by fonts and translations.
    def file(url, body):
        return dict(url=url, size=len(body), crc=zlib.crc32(body))
    def part(name, spans):
        body = b"".join(data[at:at+size] for at, size in spans)
        return dict(**file(emit(name + ".data", body), body), spans=spans)
    chunks, spans, used, cursor = [], [], 0, 0
    late = sorted(span for ranges in songs.values() for span in ranges)
    for end, skip in late + [[len(data), 0]]:
        check(cursor <= end <= end + skip <= len(data), "Overlapping preload slices")
        while cursor < end:
            n = min(end - cursor, PART - used)
            spans.append([cursor, n])
            cursor += n
            used += n
            if used == PART:
                chunks.append(part("boot" + str(len(chunks)), spans))
                spans, used = [], 0
        cursor += skip
    if spans:
        chunks.append(part("boot" + str(len(chunks)), spans))
    tracks = {"data/bgm/" + key + ".ogg": part("music", ranges) for key, ranges in songs.items()}
    startup = sum(c["size"] for c in chunks)
    check(startup + sum(t["size"] for t in tracks.values()) == len(data), "Incomplete archive")
    print(f"Initial data {startup:,} of {len(data):,} bytes. {len(tracks)} tracks deferred.")
    return {"size": len(data), "parts": chunks, "tracks": tracks, "wasm": file(wasm_url, wasm)}

def wrap(loader, script, plan):
    check("musicReady" in loader and "getPreloadedPackage" in loader and "instantiateWasm" in loader,
          "Rebuild the browser engine before creating a streaming ZIP")
    # Keep the normal Emscripten factory and its supported preload hooks.
    # Only ZIP builds have this wrapper. Local and single-file builds still
    # supply the original, complete preloaded data.
    return loader + "\n;Kinoko = (" + script + "\n)(Kinoko," + json.dumps(plan, separators=(",", ":")) + ");\n"
