"""Shared viewer sources and audio for all three builds."""
import base64
import json
from pathlib import Path
import wave

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / "src"
ASSETS = ROOT / "assets"
OUTPUT = ROOT / "dist/viewers"


def viewer_template():
    html = (SRC / "ui/viewer_3d.html").read_text(encoding="utf-8")
    manifest = json.loads((SRC / "viewer.json").read_text(encoding="utf-8"))
    for token, files in manifest.items():
        marker = f"__{token}__"
        if marker not in html:
            raise ValueError(f"Missing viewer integration point: {marker}")
        if isinstance(files, str):
            files = [files]
        body = "".join((SRC / file).read_text(encoding="utf-8") for file in files)
        html = html.replace(marker, body)
    return html


def recordings(model):
    audio = ASSETS / "audio"
    manifest = json.loads((audio / "manifest.json").read_text(encoding="utf-8"))
    sounds = {}
    for event, filename in manifest[model].items():
        with wave.open(str(audio / filename), "rb") as wav:
            if (wav.getnchannels(), wav.getsampwidth()) != (1, 2):
                raise ValueError(f"{filename} must be mono 16-bit PCM")
            sounds[event] = {
                "sampleRate": wav.getframerate(),
                "pcm": base64.b64encode(wav.readframes(wav.getnframes())).decode(),
            }
    return json.dumps(sounds)
