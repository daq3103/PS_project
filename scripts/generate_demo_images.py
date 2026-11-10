"""Original CC0-1.0 geometric illustrations; run with Pillow, no external images."""

import argparse
from pathlib import Path

from PIL import Image, ImageDraw


def main(output: Path):
    output.mkdir(parents=True, exist_ok=True)
    for i in range(60):
        image = Image.new("RGB", (720, 720), ["#edf4ec", "#fff1df", "#eaf0fa", "#f7eafa"][i % 4])
        draw = ImageDraw.Draw(image)
        draw.rounded_rectangle(
            (190, 95, 530, 620), radius=35, fill=["#3e6554", "#b27645", "#547393", "#8e6084"][i % 4]
        )
        draw.rounded_rectangle((215, 120, 505, 590), radius=20, fill="#fffdf4")
        draw.ellipse((280, 245, 440, 395), fill="#dcae75")
        for points in [[(285, 280), (275, 215), (335, 253)], [(385, 253), (445, 215), (435, 280)]]:
            draw.polygon(points, fill="#dcae75")
        for bounds in [(315, 295, 330, 310), (390, 295, 405, 310), (350, 335, 370, 350)]:
            draw.ellipse(bounds, fill="#263e32")
        for xy, text, size in [
            ((280, 160), "PETHOME", 32),
            ((260, 445), "DEMO / MINH HOA", 22),
            ((270, 490), f"PET CARE {i + 1:02}", 26),
        ]:
            draw.text(xy, text, fill="#263e32", font_size=size)
        image.save(output / f"{i:02}.png")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    main(parser.parse_args().output)
