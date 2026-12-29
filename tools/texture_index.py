"""Regenerate the small CV2 lookup from an extracted ABC overlay, if replacing assets."""
import struct
import sys
from pathlib import Path
from zlib import crc32

def generate(files):
    rows = {}
    for name, data in files:
        depth,w,h,stride,encoded = struct.unpack_from('<BIIII',data)
        if depth not in (16,24,32) or encoded or not 0<w<=stride<=65535 or not 0<h<=65535:
            raise ValueError('Unsupported CV2 layout: '+name)
        crc = crc32(name.replace('\\','/').lower().encode('cp932')+b'\0')
        if crc in rows:
            raise ValueError('CV2 path collision: '+name)
        rows[crc]=(w,h,depth)
    lines=['// CV2 path CRC (including NUL), width, height, bit depth. See tools/texture_index.py.']
    for key,(w,h,bits) in sorted(rows.items()):
        lines.append(f'{{0x{key:08x}u,{w},{h},{bits}}},')
    path=Path(__file__).resolve().parents[1]/'src/web/cv2_sizes.inc'
    path.write_text('\n'.join(lines)+'\n',encoding='ascii')
    print(len(rows),'textures indexed')
if __name__=='__main__':
    root=Path(sys.argv[1])
    generate((p.relative_to(root).as_posix(),p.read_bytes()[:17]) for p in root.rglob('*') if p.suffix.lower()=='.cv2')
