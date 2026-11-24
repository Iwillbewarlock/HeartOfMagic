"""Draw a saved spell tree (spell_tree.json shape) to a PNG: branches and spells, one colour per school."""
import json, sys
from PIL import Image, ImageDraw

SIZE = 1400
COLORS = {"Alteration": (60, 170, 90), "Conjuration": (150, 90, 210), "Destruction": (220, 70, 60),
          "Illusion": (60, 150, 220), "Restoration": (220, 180, 40)}

def draw(path: str, out: str) -> None:
    tree = json.load(open(path, encoding="utf-8"))
    nodes = [n for s in tree["schools"].values() for n in s["nodes"]]
    reach = max(max(abs(n["x"]), abs(n["y"])) for n in nodes) * 1.04
    scale = SIZE / 2 / reach
    to = lambda n: (SIZE / 2 + n["x"] * scale, SIZE / 2 + n["y"] * scale)
    img = Image.new("RGB", (SIZE, SIZE), (18, 18, 22))
    d = ImageDraw.Draw(img)
    for name, school in tree["schools"].items():
        col = COLORS.get(name, (160, 160, 160))
        by = {n["formId"]: n for n in school["nodes"]}
        for n in school["nodes"]:
            for cid in n.get("children", []):
                c = by.get(cid)
                if not c:
                    continue
                inward = (c["x"] ** 2 + c["y"] ** 2) < (n["x"] ** 2 + n["y"] ** 2) - 0.02
                d.line([to(n), to(c)], fill=(255, 255, 255) if inward else tuple(int(v * 0.6) for v in col), width=2 if inward else 1)
        for n in school["nodes"]:
            x, y = to(n)
            r = 5 if n.get("isRoot") else 3
            d.ellipse([x - r, y - r, x + r, y + r], fill=col)
    img.save(out)

if __name__ == "__main__":
    draw(sys.argv[1], sys.argv[2])
