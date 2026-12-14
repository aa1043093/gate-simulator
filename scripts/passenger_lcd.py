"""Pack editable gate illustrations into the stand-alone passenger screens."""
import json
import re
import xml.etree.ElementTree as ET


def passenger_lcd_assets(directory):
    pack = json.loads((directory / "passenger_lcd.json").read_text(encoding="utf-8"))
    root = ET.parse(directory / "gates.svg").getroot()
    ET.register_namespace("", "http://www.w3.org/2000/svg")
    ET.register_namespace("xlink", "http://www.w3.org/1999/xlink")
    parts = {}
    for child in root.find("{*}defs"):
        key = child.attrib["id"]
        if key in parts or key in pack["defs"]:
            raise ValueError(f"Duplicate LCD asset: {key}")
        parts[key] = ET.tostring(child, encoding="unicode").strip()
    pack["defs"].update(parts)
    # A page contains just the definitions used by that page. Resolve both
    # <use> references and paint servers without copying the shared drawing.
    for name, (_, keys) in pack["screens"].items():
        for key in keys:
            if key not in pack["defs"]:
                raise ValueError(f"Missing LCD asset on {name}: {key}")
            if key not in parts:
                continue
            for ref in re.findall(r'(?:href="#|url\(#)([\w.-]+)', parts[key]):
                if ref not in keys:
                    keys.append(ref)
    return pack
