"""Jarvis light helper: controls Keepsmile Bluetooth LED strips (names starting KS03- or KS03~).

The Jarvis server starts this and sends one JSON command per line, for example
  {"on": true, "rgb": [0, 0, 255], "brightness": 80, "effect": null}
and reads one JSON reply per line. It keeps the Bluetooth connection open between commands.

The byte commands follow the open-source cheshire library by themooer1 (MIT licence),
https://github.com/themooer1/cheshire . Needs Python 3.10+ and: pip install bleak
Try it by hand:  py keepsmile.py scan
"""
import asyncio, json, os, sys, time

try:
    from bleak import BleakClient, BleakScanner
except ImportError:  # tell the server plainly, then keep answering so it never hangs
    for _ in sys.stdin:
        print(json.dumps({"ok": False, "error": "bleak_missing"}), flush=True)
    sys.exit(0)

# Name prefix -> (service, write characteristic, command style)
PROFILES = {"KS03-": ("fff0", "fff3", "old"), "KS03~": ("afd0", "afd1", "new")}
# Other cheap Bluetooth lights speak one of these. Found by the services the light offers, not by its name.
FAMILIES = [("afd0", "afd1", "new", "Keepsmile style"), ("fff0", "fff3", "old", "ELK-BLEDOM style"), ("ffd5", "ffd9", "triones", "Triones style")]
# Your star projector (a Rossetta RS-KLD10 shows up as RS-KLD10-APP). LIGHTS_PROJECTOR_NAME picks another one.
PROJECTOR = os.environ.get("LIGHTS_PROJECTOR_NAME", "").strip()


def is_projector(name):
    if not name:
        return False
    return name == PROJECTOR if PROJECTOR else "KLD" in name.upper()
EFFECTS = {"rainbow": 0, "fade": 2, "flash": 4}  # jump through 7 colors, fade through 7 colors, flash
WANT = os.environ.get("LIGHTS_NAME", "").strip()  # optional: one exact light name, if there are several


def pct(v):  # 0-255 color value to the 0-100 the lights use
    return max(0, min(100, int(round(int(v) * 100 / 255))))


def commands(style, c):
    out, b = [], max(1, min(100, int(c.get("brightness") or 100)))
    on, rgb, fx = c.get("on"), c.get("rgb"), c.get("effect")
    if style == "new":
        if on is not None:
            out.append(bytes([0x5B, 0xF0 if on else 0x0F, 0x00, 0xB5]))
        if on is False:
            return out
        if fx in EFFECTS:
            out.append(bytes([0x5C, 0x00, EFFECTS[fx] + 128, 0, b, 0x00, 0xC5]))
        elif rgb:
            # Some of these lights ignore the brightness byte, so the color itself is scaled by the brightness.
            r, g, bl = (max(0, min(100, round(pct(x) * b / 100))) for x in rgb)
            out.append(bytes([0x5A, 0x00, 0x01, r, g, bl, 0x00, 100, 0x00, 0xA5]))
    elif style == "triones":
        if on is not None:
            out.append(bytes([0xCC, 0x23 if on else 0x24, 0x33]))
        if on is False:
            return out
        if rgb or fx in EFFECTS:
            r, g, bl = (max(0, min(255, round(int(x) * b / 100))) for x in (rgb or [255, 255, 255]))
            out.append(bytes([0x56, r, g, bl, 0x00, 0xF0, 0xAA]))
    else:
        if on is not None:
            out.append(bytes.fromhex("7e0404f00101ff00ef" if on else "7e0404100100ff00ef"))
        if on is False:
            return out
        if fx in EFFECTS:
            out.append(bytes([0x7E, 0x05, 0x03, EFFECTS[fx] + 128, 0x03, 0xFF, 0xFF, 0x00, 0xEF]))
        elif rgb:
            r, g, bl = (pct(x) for x in rgb)
            out.append(bytes([0x7E, 0x07, 0x05, 0x03, r, g, bl, 0x00, 0xEF]))
        out.append(bytes([0x7E, 0x04, 0x01, b, 0xFF, 0xFF, 0xFF, 0x00, 0xEF]))
    return out


def matches(name):
    if not name:
        return None
    if WANT and name != WANT:
        return None
    return PROFILES.get(name[:5])


async def find(match=matches):
    found = await BleakScanner.discover(timeout=8.0)
    for d in found:
        if match(d.name):
            return d
    return None


def detect(client):
    """Which kind of light this is, from the services it offers: (characteristic, style, label) or None."""
    for service, char, style, label in FAMILIES:
        for s in client.services:
            if s.uuid[4:8] == service:
                for ch in s.characteristics:
                    if ch.uuid[4:8] == char:
                        return ch, style, label
    return None


def describe(client):
    return [{"uuid": s.uuid, "chars": [{"uuid": ch.uuid, "props": list(ch.properties)} for ch in s.characteristics]} for s in client.services]


class Light:
    def __init__(self, match=matches):
        self.client = self.char = self.style = self.name = self.label = None
        self.match = match
        self.missed = 0.0  # when the light was last not found
        self.unknown = False  # connected once, but it speaks no light language Jarvis knows

    async def connect(self, keep_unknown=False):
        if self.client and self.client.is_connected and (self.char or keep_unknown):
            return True
        # Not found a moment ago: don't search again for a minute. Searching over and over slowed the whole computer.
        if time.monotonic() - self.missed < 60:
            return False
        dev = await find(self.match)
        if not dev:
            self.missed = time.monotonic()
            return False
        self.client, self.name = BleakClient(dev), dev.name
        await self.client.connect(timeout=15.0)
        prof = matches(dev.name)
        found = detect(self.client)
        if prof and not found:
            raise RuntimeError("this light is not a kind I know")
        if found:
            self.char, self.style, self.label = found
            self.unknown = False
        else:
            self.char = None
            self.unknown = True
            if not keep_unknown:
                self.missed = time.monotonic()
                await self.client.disconnect()
                self.client = None
                return False
        return True

    async def probe(self, test=False):
        """Connect, list what the device offers and, if it speaks a known light language, flash red, blue, white."""
        self.missed = 0.0
        if not await self.connect(keep_unknown=True):
            return {"ok": False, "error": "not_found"}
        out = {"ok": True, "device": self.name, "family": self.label, "services": describe(self.client)}
        if test and self.char:
            for rgb in ([255, 0, 0], [0, 0, 255], [255, 255, 255]):
                for data in commands(self.style, {"on": True, "rgb": rgb, "brightness": 100}):
                    await self.client.write_gatt_char(self.char, data, response=False)
                    await asyncio.sleep(0.08)
                await asyncio.sleep(1.5)
        if not self.char:
            try:
                await self.client.disconnect()
            except Exception:
                pass
            self.client = None
        return out

    async def send(self, c):
        for attempt in (1, 2):
            try:
                if not await self.connect():
                    return {"ok": False, "error": "not_found"}
                for data in commands(self.style, c):
                    await self.client.write_gatt_char(self.char, data, response=False)
                    await asyncio.sleep(0.08)
                return {"ok": True, "device": self.name}
            except Exception as e:  # dropped connection: start over once
                try:
                    if self.client:
                        await self.client.disconnect()
                except Exception:
                    pass
                self.client = self.char = None
                if attempt == 2:
                    return {"ok": False, "error": "failed", "detail": str(e)[:200]}


async def nearby():
    """Look only: lists Bluetooth devices around, connects to nothing."""
    found = await BleakScanner.discover(timeout=8.0, return_adv=True)
    out = [{"name": (adv.local_name or d.name or "").strip(), "address": d.address, "rssi": adv.rssi,
            "keepsmile": bool(matches(adv.local_name or d.name)), "projector": is_projector(adv.local_name or d.name)} for d, adv in found.values()]
    out.sort(key=lambda x: x["rssi"] if x["rssi"] is not None else -999, reverse=True)
    return {"ok": True, "devices": out}


async def serve():
    light, projector, loop = Light(), Light(is_projector), asyncio.get_running_loop()
    busy, latest = None, [None]  # the projector's update on its way, and the newest one waiting

    async def follow():  # always ends on the newest colour, skipping ones that went stale while it was busy
        while latest[0] is not None:
            c2, latest[0] = latest[0], None
            await projector.send(c2)

    while True:
        line = await loop.run_in_executor(None, sys.stdin.readline)
        if not line:
            break
        try:
            c = json.loads(line)
            target = c.pop("target", "room")
            if c.get("scan"):
                reply = await nearby()
            elif c.get("probe"):
                reply = await projector.probe(test=bool(c.get("test")))
            elif target == "projector":
                reply = await projector.send(c)
                if not reply.get("ok") and projector.unknown:
                    reply = {"ok": False, "error": "unknown_kind"}
            else:
                reply = await light.send(c)
                if target == "all":  # the projector follows along in the background, so it never slows the room lights
                    latest[0] = dict(c)
                    if busy is None or busy.done():
                        busy = asyncio.create_task(follow())
        except ValueError:
            reply = {"ok": False, "error": "bad_command"}
        except Exception as e:  # Bluetooth off or busy: answer plainly
            reply = {"ok": False, "error": "failed", "detail": str(e)[:200]}
        print(json.dumps(reply), flush=True)


async def scan():
    for d in (await nearby())["devices"]:
        print(f'{d["rssi"]:>5}  {d["address"]}  {d["name"] or "(no name)"}' + ("   <- a Keepsmile light Jarvis can use" if d["keepsmile"] else ""))


if __name__ == "__main__":
    asyncio.run(scan() if sys.argv[1:] == ["scan"] else serve())
