"""Makes the icon from the drawing: cuts the sheep out, puts a dark line and a white rim round it, and
sets it on a rounded tile. Needs Pillow, numpy and scipy. Usage: python images/make_icon.py"""
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw
from scipy.ndimage import distance_transform_edt

HERE = Path(__file__).parent
ICONS = HERE.parent / "src-tauri" / "icons"
INK, RIM = (17, 14, 16), (255, 255, 255)
drawing = np.asarray(Image.open(HERE / "partysheep-icon-261228-01.png").convert("RGB")).astype(float)
green = np.median(drawing[:100].reshape(-1, 3), axis=0)

# Only the background is green, so how green a pixel is tells how much of it is background.
excess = lambda c: c[..., 1] - (c[..., 0] + c[..., 2]) / 2
solid = np.clip((1 - excess(drawing) / excess(green) - 0.15) / 0.7, 0, 1)
ys, xs = np.nonzero(solid > 0.5)
box = xs.min(), ys.min(), xs.max() + 1, ys.max() + 1
PAD = 160
solid = np.pad(solid[box[1]:box[3], box[0]:box[2]], PAD)
colour = np.pad(drawing[box[1]:box[3], box[0]:box[2]], ((PAD, PAD), (PAD, PAD), (0, 0)))
# Takes the green out of the pixels at the edge.
a = np.maximum(solid, 0.05)[..., None]
colour = np.clip((colour - (1 - a) * green) / a, 0, 255)
away = distance_transform_edt(solid <= 0.5)


def icon(size, line, rim, tile=True, fill=0.92):
    """line and rim are in pixels of the drawing."""
    out = np.zeros((*solid.shape, 4))
    for reach, paint in ((line + rim, RIM), (line, INK)):
        a = np.clip(reach + 0.5 - away, 0, 1)[..., None]
        out[..., :3] = paint * a + out[..., :3] * (1 - a)
        out[..., 3:] = a + out[..., 3:] * (1 - a)
    a = solid[..., None]
    out[..., :3] = colour * a + out[..., :3] * (1 - a)
    out[..., 3:] = a + out[..., 3:] * (1 - a)
    # `out` is premultiplied; where it is not empty it is nearly all opaque.
    out[..., :3] /= np.maximum(out[..., 3:], 1e-6)
    out[..., 3] *= 255
    sheep = Image.fromarray(np.clip(out, 0, 255).round().astype("uint8"), "RGBA")
    sheep = sheep.crop(sheep.getbbox())
    side = round(max(sheep.size) / fill)
    whole = Image.new("RGBA", (side, side))
    if tile:
        shape = Image.new("L", (side * 2, side * 2))
        ImageDraw.Draw(shape).rounded_rectangle((0, 0, side * 2 - 1, side * 2 - 1), side * 0.44, fill=255)
        whole.paste(tuple(int(v) for v in green), mask=shape.resize((side, side), Image.LANCZOS))
    whole.alpha_composite(sheep, ((side - sheep.width) // 2, (side - sheep.height) // 2))
    return whole.resize((size, size), Image.LANCZOS)


# Small ones need thicker lines and less space round the sheep.
WEIGHTS = {16: (34, 26, 1), 20: (32, 26, 1), 24: (30, 26, 0.98), 32: (28, 26, 0.97), 40: (26, 26, 0.96), 48: (24, 26, 0.95), 64: (22, 26, 0.94)}
make = lambda size, tile=True: icon(size, *WEIGHTS.get(size, (18, 26, 0.92))[:2], tile, WEIGHTS.get(size, (0, 0, 0.92))[2])

if __name__ == "__main__":
    make(1024).save(HERE / "partysheep-icon-tile.png")
    make(1024, False).save(HERE / "partysheep-icon-clear.png")
    make(512).save(ICONS / "icon.png")
    # The tray would shrink the largest picture of icon.ico, whose lines are too thin for that.
    make(32).save(ICONS / "tray.png")
    sizes = [16, 20, 24, 32, 40, 48, 64, 128, 256]
    images = [make(s) for s in sizes]
    images[-1].save(ICONS / "icon.ico", sizes=[(s, s) for s in sizes], append_images=images[:-1])
