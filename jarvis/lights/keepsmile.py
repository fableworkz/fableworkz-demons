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


def _pad_xor(head):  # 20 bytes, last one is the XOR of the rest
    b = list(head) + [0] * (19 - len(head))
    x = 0
    for v in b:
        x ^= v
    return bytes(b + [x])


def _sum_cs(head):
    return bytes(list(head) + [sum(head) & 0xFF])


# Light languages to try on a light that doesn't say which it speaks (your star projector has the
# common FFE0/FFE1 and AE30/AE01 Bluetooth services). Each: (name, characteristic, colour(r, g, b), on, off).
CANDIDATES = [
    ("ELK 7E 00", "ffe1", lambda r, g, b: bytes([0x7E, 0x00, 0x05, 0x03, r, g, b, 0x00, 0xEF]), bytes.fromhex("7e0004f00001ff00ef"), bytes.fromhex("7e0004000000ff00ef")),
    ("ELK 7E 07", "ffe1", lambda r, g, b: bytes([0x7E, 0x07, 0x05, 0x03, r, g, b, 0x10, 0xEF]), bytes.fromhex("7e0404f00101ff00ef"), bytes.fromhex("7e0404100100ff00ef")),
    ("Triones 56", "ffe1", lambda r, g, b: bytes([0x56, r, g, b, 0x00, 0xF0, 0xAA]), bytes([0xCC, 0x23, 0x33]), bytes([0xCC, 0x24, 0x33])),
    ("Keepsmile 5A", "ffe1", lambda r, g, b: bytes([0x5A, 0x00, 0x01, pct(r), pct(g), pct(b), 0x00, 100, 0x00, 0xA5]), bytes([0x5B, 0xF0, 0x00, 0xB5]), bytes([0x5B, 0x0F, 0x00, 0xB5])),
    ("SP110E", "ffe1", lambda r, g, b: bytes([r, g, b, 0x1E]), bytes([0, 0, 0, 0xAA]), bytes([0, 0, 0, 0xAB])),
    ("Magic Home 31", "ffe1", lambda r, g, b: _sum_cs([0x31, r, g, b, 0x00, 0x00, 0x0F]), bytes([0x71, 0x23, 0x0F, 0xA3]), bytes([0x71, 0x24, 0x0F, 0xA4])),
    ("Mohuan 69 96", "ffe1", lambda r, g, b: bytes([0x69, 0x96, 0x05, 0x02, r, g, b]), bytes([0x69, 0x96, 0x02, 0x01, 0x01]), bytes([0x69, 0x96, 0x02, 0x01, 0x00])),
    ("Govee 33", "ffe1", lambda r, g, b: _pad_xor([0x33, 0x05, 0x02, r, g, b]), _pad_xor([0x33, 0x01, 0x01]), _pad_xor([0x33, 0x01, 0x00])),
    ("ELK 7E 00 on AE01", "ae01", lambda r, g, b: bytes([0x7E, 0x00, 0x05, 0x03, r, g, b, 0x00, 0xEF]), bytes.fromhex("7e0004f00001ff00ef"), bytes.fromhex("7e0004000000ff00ef")),
    ("Triones 56 on AE01", "ae01", lambda r, g, b: bytes([0x56, r, g, b, 0x00, 0xF0, 0xAA]), bytes([0xCC, 0x23, 0x33]), bytes([0xCC, 0x24, 0x33])),
    ("Keepsmile 5A on AE01", "ae01", lambda r, g, b: bytes([0x5A, 0x00, 0x01, pct(r), pct(g), pct(b), 0x00, 100, 0x00, 0xA5]), bytes([0x5B, 0xF0, 0x00, 0xB5]), bytes([0x5B, 0x0F, 0x00, 0xB5])),
]


def candidate_commands(n, c):
    name, char, colour, on_b, off_b = CANDIDATES[n - 1]
    out, b = [], max(1, min(100, int(c.get("brightness") or 100)))
    if c.get("on") is not None:
        out.append(on_b if c["on"] else off_b)
    if c.get("on") is False:
        return out
    rgb = c.get("rgb") or ([255, 255, 255] if c.get("effect") else None)
    if rgb:
        out.append(colour(*(max(0, min(255, round(int(x) * b / 100))) for x in rgb)))
    return out


def is_projector(name):
    if not name:
        return False
    return name == PROJECTOR if PROJECTOR else "KLD" in name.upper()
EFFECTS = {"rainbow": 0, "fade": 2, "flash": 4}  # jump through 7 colors, fade through 7 colors, flash
WANT = os.environ.get("LIGHTS_NAME", "").strip()  # optional: one exact light name, if there are several


def pct(v):  # 0-255 color value to the 0-100 the lights use
    return max(0, min(100, int(round(int(v) * 100 / 255))))


def commands(style, c):
    if str(style).startswith("cand:"):
        return candidate_commands(int(style[5:]), c)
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
        self.forced = None  # a light language you picked with the projector test (its number)
        self.heard = []  # what the light said back during a test, for working out its language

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
        if self.forced:
            ch = self.find_char(CANDIDATES[self.forced - 1][1])
            found = (ch, f"cand:{self.forced}", f"test {self.forced}") if ch else found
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

    def find_char(self, short):
        for s in self.client.services:
            for ch in s.characteristics:
                if ch.uuid[4:8] == short:
                    return ch
        return None

    async def listen(self):
        for short in ("ffe2", "ae02"):
            ch = self.find_char(short)
            if ch and short not in getattr(self, "_listening", set()):
                try:
                    await self.client.start_notify(ch, lambda _c, data: self.heard.append(bytes(data).hex()))
                    self._listening = getattr(self, "_listening", set()) | {short}
                except Exception:
                    pass

    async def try_candidate(self, n):
        """Projector test n: switch on, red, then blue, in light language n. You watch which one works."""
        if not 1 <= n <= len(CANDIDATES):
            return {"ok": False, "error": "bad_command"}
        self.missed = 0.0
        if not (self.client and self.client.is_connected) and not await self.connect(keep_unknown=True):
            return {"ok": False, "error": "not_found"}
        name, short, colour, on_b, off_b = CANDIDATES[n - 1]
        ch = self.find_char(short)
        if not ch:
            return {"ok": True, "n": n, "total": len(CANDIDATES), "name": name, "skipped": True}
        await self.listen()
        before = len(self.heard)
        for data in (on_b, colour(255, 0, 0)):
            await self.client.write_gatt_char(ch, data, response=False)
            await asyncio.sleep(0.15)
        await asyncio.sleep(2.0)
        await self.client.write_gatt_char(ch, colour(0, 0, 255), response=False)
        await asyncio.sleep(1.5)
        return {"ok": True, "n": n, "total": len(CANDIDATES), "name": name, "heard": self.heard[before:][:6]}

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
            if "proto" in c:  # the light language picked with the projector test
                proto = c.pop("proto")
                if proto != projector.forced:
                    projector.forced = proto
                    if projector.client:
                        try:
                            await projector.client.disconnect()
                        except Exception:
                            pass
                    projector.client = projector.char = None
                    projector.missed = 0.0
            if c.get("scan"):
                reply = await nearby()
            elif c.get("reconnect"):  # "connect to my light again": drop the old link and search right now
                if light.client:
                    try:
                        await light.client.disconnect()
                    except Exception:
                        pass
                light.client = light.char = None
                light.missed = 0.0
                ok = await light.connect()
                reply = {"ok": True, "device": light.name} if ok else {"ok": False, "error": "not_found"}
            elif c.get("try"):
                reply = await projector.try_candidate(int(c["try"]))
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
