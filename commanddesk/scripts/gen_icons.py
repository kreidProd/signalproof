#!/usr/bin/env python3
"""Generate valid RGBA PNGs, ICO, and macOS ICNS icons for CommandDesk."""

import os
import struct
import subprocess
import tempfile
import zlib

ICONS_DIR = os.path.abspath(
    os.path.join(os.path.dirname(__file__), "..", "src-tauri", "icons")
)


def make_chunk(chunk_type: bytes, data: bytes) -> bytes:
    chunk = chunk_type + data
    crc = zlib.crc32(chunk) & 0xFFFFFFFF
    return struct.pack(">I", len(data)) + chunk + struct.pack(">I", crc)


def pixel_rgba(x: int, y: int, size: int) -> tuple[int, int, int, int]:
    nx = (x + 0.5) / size
    ny = (y + 0.5) / size
    # Rounded square mask
    r = 0.22
    dx = max(0.0, abs(nx - 0.5) - (0.5 - r))
    dy = max(0.0, abs(ny - 0.5) - (0.5 - r))
    if dx * dx + dy * dy > r * r:
        return (0, 0, 0, 0)

    # Subtle border ring
    edge = dx * dx + dy * dy
    if edge > (r - 0.03) * (r - 0.03) or nx < 0.03 or nx > 0.97 or ny < 0.03 or ny > 0.97:
        return (94, 106, 210, 255)

    # Geometric Linear-inspired diagonal slash / command glyph in #5E6AD2 & #F7F8F8
    cx = nx - 0.5
    cy = ny - 0.5
    dist = (cx * cx + cy * cy) ** 0.5
    if 0.14 <= dist <= 0.26 and cx + cy > -0.05:
        return (94, 106, 210, 255)
    if abs(cx - cy) < 0.055 and dist <= 0.27:
        return (247, 248, 248, 255)
    return (16, 17, 19, 255)


def write_rgba_png(path: str, size: int) -> None:
    raw = bytearray()
    for y in range(size):
        raw.append(0)
        for x in range(size):
            r, g, b, a = pixel_rgba(x, y, size)
            raw.extend((r, g, b, a))

    ihdr = struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0)
    idat = zlib.compress(bytes(raw), level=6)
    png = b"\x89PNG\r\n\x1a\n"
    png += make_chunk(b"IHDR", ihdr)
    png += make_chunk(b"IDAT", idat)
    png += make_chunk(b"IEND", b"")
    with open(path, "wb") as f:
        f.write(png)


def write_ico(path: str, png_32_path: str) -> None:
    with open(png_32_path, "rb") as f:
        png_bytes = f.read()
    header = struct.pack("<HHH", 0, 1, 1)
    entry = struct.pack("<BBBBHHII", 32, 32, 0, 0, 1, 32, len(png_bytes), 22)
    with open(path, "wb") as f:
        f.write(header + entry + png_bytes)


def build_icns(icon_128_path: str, icon_256_path: str, icon_512_path: str, out_icns_path: str) -> None:
    chunks = []
    for ostype, src in [(b"ic07", icon_128_path), (b"ic08", icon_256_path), (b"ic09", icon_512_path)]:
        with open(src, "rb") as f:
            data = f.read()
        chunks.append(ostype + struct.pack(">I", len(data) + 8) + data)
    body = b"".join(chunks)
    with open(out_icns_path, "wb") as f:
        f.write(b"icns" + struct.pack(">I", len(body) + 8) + body)


def main() -> None:
    os.makedirs(ICONS_DIR, exist_ok=True)
    p32 = os.path.join(ICONS_DIR, "32x32.png")
    p128 = os.path.join(ICONS_DIR, "128x128.png")
    p256 = os.path.join(ICONS_DIR, "128x128@2x.png")
    p512 = os.path.join(ICONS_DIR, "icon.png")
    write_rgba_png(p32, 32)
    write_rgba_png(p128, 128)
    write_rgba_png(p256, 256)
    write_rgba_png(p512, 512)
    write_ico(os.path.join(ICONS_DIR, "icon.ico"), p32)
    build_icns(p128, p256, p512, os.path.join(ICONS_DIR, "icon.icns"))
    print(f"Generated icons in {ICONS_DIR}")


if __name__ == "__main__":
    main()
