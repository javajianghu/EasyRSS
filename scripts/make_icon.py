#!/usr/bin/env python3
"""生成 EasyRSS 应用图标：纯标准库绘制 PNG，再用 sips/iconutil 生成 icns。"""
import math
import os
import struct
import subprocess
import zlib

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BUILD = os.path.join(ROOT, "build")
S = 1024


def lerp(a, b, t):
    return tuple(int(a[i] + (b[i] - a[i]) * t) for i in range(3))


def main():
    os.makedirs(BUILD, exist_ok=True)
    c1, c2 = (255, 154, 61), (242, 87, 31)  # 橙渐变
    white = (255, 255, 255)
    margin, radius = 96, 200
    cx, cy = 340, 684  # RSS 符号圆心（左下）
    dot_r = 62
    arcs = [(252, 58), (430, 58)]  # (半径, 线宽)

    rows = []
    for y in range(S):
        row = bytearray()
        row.append(0)  # PNG filter: none
        for x in range(S):
            # 圆角矩形遮罩（SDF：到内缩矩形的距离）
            qx = abs(x - (S - 1) / 2) - ((S - 1) / 2 - margin - radius)
            qy = abs(y - (S - 1) / 2) - ((S - 1) / 2 - margin - radius)
            dist = math.hypot(max(qx, 0), max(qy, 0)) + min(max(qx, qy), 0)
            inside = dist <= radius
            if not inside:
                row.extend((0, 0, 0, 0))
                continue
            t = (x + y) / (2 * S)
            color = lerp(c1, c2, t)
            # RSS 符号：圆点 + 两道圆弧（右上象限）
            d = math.hypot(x - cx, y - cy)
            is_symbol = d <= dot_r
            if not is_symbol and x >= cx and y <= cy:
                for r, w in arcs:
                    if abs(d - r) <= w / 2:
                        is_symbol = True
                        break
            if is_symbol:
                color = white
            row.extend((color[0], color[1], color[2], 255))
        rows.append(bytes(row))

    raw = b"".join(rows)

    def chunk(tag, data):
        c = struct.pack(">I", len(data)) + tag + data
        return c + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)

    png = (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", struct.pack(">IIBBBBB", S, S, 8, 6, 0, 0, 0))
        + chunk(b"IDAT", zlib.compress(raw, 9))
        + chunk(b"IEND", b"")
    )
    png_path = os.path.join(BUILD, "icon.png")
    with open(png_path, "wb") as f:
        f.write(png)
    print("已生成", png_path)

    iconset = os.path.join(BUILD, "icon.iconset")
    os.makedirs(iconset, exist_ok=True)
    for name in os.listdir(iconset):
        os.remove(os.path.join(iconset, name))
    for size, scale in [(16, 1), (16, 2), (32, 1), (32, 2), (128, 1), (128, 2), (256, 1), (256, 2), (512, 1), (512, 2)]:
        px = size * scale
        suffix = "icon_%dx%d%s.png" % (size, size, "@2x" if scale == 2 else "")
        subprocess.run(["sips", "-z", str(px), str(px), png_path, "--out", os.path.join(iconset, suffix)],
                       check=True, stdout=subprocess.DEVNULL)
    subprocess.run(["iconutil", "-c", "icns", iconset, "-o", os.path.join(BUILD, "icon.icns")], check=True)
    print("已生成", os.path.join(BUILD, "icon.icns"))


if __name__ == "__main__":
    main()